// NB-141, NB-142: Round 11, track K. 16 Dec 2026, replay of round 10: the docs environment of a
// tox.ini, judged since round 8 because it runs the doctests, changed only its Python, its runner or the
// file it reads its Python from, and two test environments were renamed with the same commands; each
// was a stop. An environment of tox (`[testenv]`, `[testenv:<name>]`) is read key by key. A key that
// decides no command passes with a note: the Python, the runner, the dependencies (a pytest or pytest
// plugin added or repinned aside), the package and how it is installed, labels, depends, description,
// and a set_env entry that no test runner reads. `commands`, `commands_pre`, `commands_post`,
// `allowlist_externals`, a set_env entry a runner reads (NB-111), and any other key stay judged. A
// section renamed passes when it writes its own commands, the same on both sides, and its new name
// stands for at least as many environments with the same factors, versions aside.
import { mapWords } from './renames.mjs';
import { RUNNER_ENV } from './workflow.mjs';
import { parseIni } from './configdata.mjs';

const NEUTRAL_KEYS = new Set(['base_python', 'basepython', 'base_python_file', 'runner', 'deps', 'dependency_groups', 'extras', 'package',
  'use_develop', 'usedevelop', 'uv_seed', 'labels', 'depends', 'description', 'parallel_show_output', 'wheel_build_env']);
const COMMAND_KEYS = ['commands', 'commands_pre', 'commands_post', 'allowlist_externals'];
const SET_ENV = new Set(['set_env', 'setenv']);
const MAX_NAMES = 512;

export const isEnvSection = (name) => name === 'testenv' || name.startsWith('testenv:');

// `py3{9,10}-tests` and `3.1{0-5}-mypy`: the names one tox name stands for. A range is numeric.
export function expandNames(text) {
  const found = /\{([^{}]*)\}/.exec(text);
  if (found === null) return [text];
  const [head, tail] = [text.slice(0, found.index), text.slice(found.index + found[0].length)];
  const parts = found[1].split(',').flatMap((part) => {
    const range = /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(part);
    if (range === null) return [part.trim()];
    const [from, to] = [Number(range[1]), Number(range[2])];
    if (to < from || to - from > MAX_NAMES) return [part.trim()];
    return Array.from({ length: to - from + 1 }, (_, at) => String(from + at));
  });
  return parts.flatMap((part) => expandNames(`${head}${part}${tail}`)).slice(0, MAX_NAMES);
}

// Entries split on commas and new lines outside braces: `lint-{ruff,pre-commit}, docs` is two.
export function listOf(value) {
  const out = [];
  let depth = 0;
  let current = '';
  for (const char of String(value ?? '')) {
    if (char === '{') depth += 1;
    if (char === '}') depth = Math.max(0, depth - 1);
    if ((char === ',' || char === '\n') && depth === 0) {
      out.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  return [...out, current].map((item) => item.trim()).filter(Boolean);
}

// The environments a tox.ini defines (its env_list and its sections) and its labels, or null when the
// file cannot be read as data.
export function toxEnvs(text) {
  let ini;
  try {
    ini = parseIni(text);
  } catch {
    return null;
  }
  const envs = new Set();
  const labels = new Map();
  const label = (name, env) => {
    if (!labels.has(name)) labels.set(name, new Set());
    labels.get(name).add(env);
  };
  const tox = ini.tox ?? {};
  // NB-284: the default list, which `tox` with no selection runs.
  const list = new Set();
  for (const entry of listOf(tox.env_list ?? tox.envlist)) for (const name of expandNames(entry)) list.add(name);
  for (const name of list) envs.add(name);
  for (const line of String(tox.labels ?? '').split('\n')) {
    const pair = /^([^=]+)=(.*)$/.exec(line.trim());
    if (pair !== null) for (const entry of listOf(pair[2])) for (const name of expandNames(entry)) label(pair[1].trim(), name);
  }
  for (const [section, keys] of Object.entries(ini)) {
    if (!section.startsWith('testenv:')) continue;
    const names = expandNames(section.slice('testenv:'.length));
    for (const name of names) envs.add(name);
    for (const entry of listOf(keys.labels)) for (const name of names) label(entry, name);
  }
  return { envs, labels, list };
}

// NB-281: the command lines tox runs for one environment named on the command line: those its own
// section writes, else those of `[testenv]`; null when the file cannot be read, when no section and no
// list names the environment, or when a line takes its text from another section (`{[x]commands}`).
export function toxCommands(text, name) {
  let ini;
  try {
    ini = parseIni(text);
  } catch {
    return null;
  }
  const own = Object.entries(ini).find(([section]) => section.startsWith('testenv:') && expandNames(section.slice('testenv:'.length)).includes(name))?.[1];
  const listed = toxEnvs(text)?.list.has(name) ?? false;
  if (own === undefined && !listed) return null;
  const base = ini.testenv ?? {};
  const pick = (key) => (own !== undefined && Object.hasOwn(own, key) ? own[key] : base[key]);
  const out = COMMAND_KEYS.filter((key) => key !== 'allowlist_externals').flatMap((key) => lines(pick(key)));
  return out.some((line) => line.includes('{[')) ? null : out;
}

const VERSION_FACTOR = /^(?:py|pypy)?\d+(?:\.\d+)*t?$/;
const factorsOf = (names) => new Set(names.flatMap((name) => name.split('-')).filter((factor) => factor !== '' && !VERSION_FACTOR.test(factor)));

const lines = (value) => String(value ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
const shown = (value) => {
  const text = value === undefined ? 'unset' : JSON.stringify(value);
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
};

// set_env as entries KEY=VALUE; a line that is no entry (a file, a reference) is kept whole.
function envEntries(value) {
  const out = new Map();
  for (const line of lines(value)) {
    const at = line.indexOf('=');
    out.set(at < 0 ? line : line.slice(0, at).trim(), at < 0 ? '' : line.slice(at + 1).trim());
  }
  return out;
}

function setEnvChange(was, now) {
  const [before, after] = [envEntries(was), envEntries(now)];
  const moved = [...new Set([...before.keys(), ...after.keys()])].filter((key) => before.get(key) !== after.get(key));
  return moved.every((key) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) && !RUNNER_ENV.test(key)) ? moved : null;
}

// A dependency that names pytest or a plugin of it decides what the run collects: added or repinned,
// it stays judged. Removing one only takes a tool away, which the run then reports.
const PYTEST_DEP = /^(?:[\w.-]+:\s*)?pytest(?:[-_][\w.-]*)?(?![\w.-])/i;
function depsChange(was, now) {
  const before = new Set(lines(was));
  return lines(now).filter((line) => !before.has(line)).some((line) => PYTEST_DEP.test(line)) ? null : true;
}

// NB-373: Round 17, track A1. 17 Dec 2026, replay of round 17: `pytest tests` written `pytest
// {posargs:tests}` stopped as a loosening. tox puts the arguments given after `--` in place of
// `{posargs}`, and the text after the colon where none are given. Where no tracked file of the base or
// of the change runs tox with arguments after `--`, every run of CI gives none, and `{posargs:x}` reads
// as `x` and `{posargs}` as nothing. Arguments given anywhere keep the command judged as written.
const POSARGS = /\{posargs(?::([^{}]*))?\}/g;
const withoutPosargs = (line) => line.replace(POSARGS, (_, fallback) => fallback ?? '').replace(/\s+/g, ' ').trim();

// The notes of one environment whose keys moved, or null when a key that decides a command moved.
// `posargs`: no run gives tox arguments (NB-373).
export function compareEnv(label, was, now, renames, { posargs = false } = {}) {
  const notes = [];
  for (const key of [...new Set([...Object.keys(was), ...Object.keys(now)])].sort()) {
    if (was[key] === now[key]) continue;
    if (COMMAND_KEYS.includes(key)) {
      const mapped = lines(was[key]).map((line) => mapWords(line, renames));
      const same = JSON.stringify(mapped) === JSON.stringify(lines(now[key]));
      if (!same && !(posargs && JSON.stringify(mapped.map(withoutPosargs)) === JSON.stringify(lines(now[key]).map(withoutPosargs)))) return null;
      notes.push(same ? `${label} ${key} follows the renamed paths` : `${label} ${key} the same, {posargs} read as what tox puts there when no run gives it arguments`);
    } else if (SET_ENV.has(key)) {
      const moved = setEnvChange(was[key], now[key]);
      if (moved === null) return null;
      notes.push(`${label} ${key} ${moved.join(', ')}, which no test runner reads`);
    } else if (key === 'deps') {
      if (depsChange(was[key], now[key]) === null) return null;
      notes.push(`${label} deps ${shown(was[key])} → ${shown(now[key])}, no pytest or pytest plugin added`);
    } else if (NEUTRAL_KEYS.has(key)) {
      notes.push(`${label} ${key} ${shown(was[key])} → ${shown(now[key])}`);
    } else {
      return null;
    }
  }
  return notes;
}

const sameCommands = (was, now, renames) => COMMAND_KEYS.every((key) => JSON.stringify(lines(was[key]).map((line) => mapWords(line, renames))) === JSON.stringify(lines(now[key])));

// A section of the base gone, and one of the change new, that write the same commands of their own.
function renamedSection(name, was, after, before, renames, taken) {
  if (lines(was[name].commands).length === 0) return null;
  const oldNames = expandNames(name.slice('testenv:'.length));
  return Object.keys(after).find((candidate) => {
    if (!candidate.startsWith('testenv:') || Object.hasOwn(before, candidate) || taken.has(candidate)) return false;
    if (!sameCommands(was[name], after[candidate], renames)) return false;
    const newNames = expandNames(candidate.slice('testenv:'.length));
    const newFactors = factorsOf(newNames);
    return newNames.length >= oldNames.length && [...factorsOf(oldNames)].every((factor) => newFactors.has(factor));
  }) ?? null;
}

// The environments of tox in the part judged, read on both sides: notes, or null for a loosening.
export function toxSections(before, after, renames, options = {}) {
  const notes = [];
  const taken = new Set();
  for (const name of Object.keys(before)) {
    let target = name;
    if (!Object.hasOwn(after, name)) {
      target = name.startsWith('testenv:') ? renamedSection(name, before, after, before, renames, taken) : null;
      if (target === null) return null;
      taken.add(target);
      notes.push(`[${name}] renamed [${target}], its commands the same`);
    }
    const found = compareEnv(`[${target}]`, before[name], after[target], renames, options);
    if (found === null) return null;
    notes.push(...found);
  }
  if (Object.keys(after).some((name) => !Object.hasOwn(before, name) && !taken.has(name))) return null;
  return notes;
}
