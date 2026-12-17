// NB-320: Round 16, track Z1. 17 Dec 2026, replay of round 16: a Python library moved the Python
// versions of its tox.ini six times (3.5 and 2.7 dropped with the floor raised to 3.6, 3.6 dropped, 3.7
// dropped and 3.12 added, 3.13 and 3.14 added, 3.9 dropped), and each change stopped: the factor list in
// front of every command line of `[testenv]` changed (`py3{8,9}: pytest` to `py3{9,10}: pytest`), though
// every environment that stayed ran the same commands. A tox.ini is read here as what each environment
// runs: the environments are those of `env_list` and of the `[testenv:<name>]` sections, and each one's
// settings are those its section writes, else those of `[testenv]`, every line kept or dropped by the
// factor condition in front of it (`py3{8,9},pypy3:`, `!trio:`, `py312-trio:`). The edit passes with a
// note when the rest of `[tox]` is the same; every environment that stays runs the same commands (tox.mjs
// compares the rest of its settings as NB-141 does); and every environment dropped is one of a Python
// version: below the floor the change states or the base stated (`requires-python`, `python_requires`),
// or one whose version another environment still runs and whose other factors stay, with the same
// settings, on a version at least as new. The newest version of each flavour is not lowered. An environment
// added runs on a Python version what an environment of the base with the same other factors ran.
import { parseIni } from './configdata.mjs';
import { compareEnv, expandNames, listOf } from './tox.mjs';
import { compareVersions, flavourOf, versionOf } from './workflow.mjs';
import { NO_RENAMES } from './renames.mjs';
import { deepEqual } from './util.mjs';

const LIST_KEYS = ['env_list', 'envlist'];
// tox reads `<factors>: <text>` in front of a line of a setting as the condition that keeps it.
const CONDITION = /^([\w{}.!,-]+):\s+(.*)$/;
// `pypy` alone is the PyPy of Python 2, as tox names it: `pypy3` is the one of Python 3.
const versionFactor = (factor) => (factor === 'pypy' ? { flavour: 'pypy', version: [2] } : versionOf(factor) === null ? null : { flavour: flavourOf(factor), version: versionOf(factor) });

// The version an environment runs on and the factors beside it, or a group with no version.
function shapeOf(name) {
  const factors = name.split('-');
  const versions = factors.map(versionFactor).filter((found) => found !== null);
  if (versions.length !== 1) return { group: name, version: null };
  return { group: factors.filter((factor) => versionFactor(factor) === null).join('-'), ...versions[0] };
}

// Whether a condition holds for the factors of an environment: alternatives split by commas, each a set
// of factors joined by `-`, any of them negated by `!`, braces expanded.
function holds(condition, factors) {
  return listOf(condition).flatMap(expandNames).some((alternative) => alternative.split('-').every((factor) => (factor.startsWith('!') ? !factors.has(factor.slice(1)) : factors.has(factor))));
}

// A setting with the text it takes from another section (`{[testenv:black]deps}`) put in its place, up
// to a few levels; null when that section or key is missing.
const REFERENCE = /\{\[([^\]]+)\]([\w-]+)\}/g;
const MAX_DEPTH = 4;
function substituted(value, ini) {
  let text = value;
  for (let depth = 0; depth < MAX_DEPTH && text.includes('{['); depth += 1) {
    let missing = false;
    text = text.replace(REFERENCE, (_, section, key) => {
      const found = ini[section.trim()]?.[key.toLowerCase()];
      if (typeof found !== 'string') missing = true;
      return found ?? '';
    });
    if (missing) return null;
  }
  return text.includes('{[') ? null : text;
}

// The lines of a setting kept for one environment.
function resolve(value, factors) {
  const kept = [];
  for (const line of value.split('\n')) {
    const found = CONDITION.exec(line.trim());
    if (found === null) kept.push(line);
    else if (holds(found[1], factors)) kept.push(found[2]);
  }
  return kept.join('\n');
}

// Every environment of a tox.ini with the settings it runs, or null when the file is not read as data.
function environments(text) {
  const ini = parseIni(text);
  const names = new Set();
  for (const entry of listOf(ini.tox?.env_list ?? ini.tox?.envlist)) for (const name of expandNames(entry)) names.add(name);
  const sections = Object.keys(ini).filter((section) => section.startsWith('testenv:'));
  for (const section of sections) for (const name of expandNames(section.slice('testenv:'.length))) names.add(name);
  const envs = new Map();
  for (const name of names) {
    const own = sections.find((section) => expandNames(section.slice('testenv:'.length)).includes(name));
    const settings = { ...(ini.testenv ?? {}), ...(own === undefined ? {} : ini[own]) };
    const factors = new Set(name.split('-'));
    const read = {};
    for (const [key, value] of Object.entries(settings)) {
      const text = substituted(String(value), ini);
      if (text === null) return null;
      read[key] = resolve(text, factors);
    }
    envs.set(name, { ...shapeOf(name), settings: read });
  }
  const rest = Object.fromEntries(Object.entries(ini.tox ?? {}).filter(([key]) => !LIST_KEYS.includes(key)));
  return { envs, rest };
}

const below = (version, floor) => floor != null && (version[0] < floor[0] || (version.length > 1 && version[0] === floor[0] && version[1] < (floor[1] ?? 0)));
const shown = (version) => version.join('.');

// The notes of a tox.ini whose environments only moved with the supported versions, or null.
export function toxVersionMove(before, after, floor = null) {
  let was;
  let now;
  try {
    [was, now] = [environments(before), environments(after)];
  } catch {
    return null;
  }
  if (was === null || now === null || !deepEqual(was.rest, now.rest)) return null;
  const notes = [];
  const same = (from, to) => compareEnv('[testenv]', was.envs.get(from).settings, now.envs.get(to).settings, NO_RENAMES);
  for (const name of [...was.envs.keys()].filter((key) => now.envs.has(key))) {
    const found = same(name, name);
    if (found === null) return null;
    for (const note of found) if (!notes.includes(note)) notes.push(note);
  }
  const dropped = [...was.envs.keys()].filter((name) => !now.envs.has(name));
  const floors = [floor?.after, floor?.before].filter((value) => value != null);
  const kept = [...now.envs.values()];
  const belowFloor = [];
  const moved = [];
  for (const name of dropped) {
    const env = was.envs.get(name);
    if (env.version === null) return null;
    if (floors.some((value) => below(env.version, value))) {
      belowFloor.push(name);
      continue;
    }
    const stillRun = kept.some((other) => other.flavour === env.flavour && other.version !== null && compareVersions(other.version, env.version) === 0);
    const next = [...now.envs.keys()].find((other) => {
      const candidate = now.envs.get(other);
      return !was.envs.has(other) && candidate.group === env.group && candidate.flavour === env.flavour && candidate.version !== null
        && compareVersions(candidate.version, env.version) >= 0 && same(name, other) !== null;
    });
    if (!stillRun || next === undefined) return null;
    moved.push(`${name} → ${next}`);
  }
  // The newest version of each flavour is not lowered.
  for (const flavour of new Set([...was.envs.values()].filter((env) => env.version !== null).map((env) => env.flavour))) {
    const newest = (envs) => envs.filter((env) => env.flavour === flavour && env.version !== null).map((env) => env.version).sort(compareVersions).at(-1) ?? null;
    const [from, to] = [newest([...was.envs.values()]), newest(kept)];
    if (to === null || compareVersions(to, from) < 0) return null;
  }
  // 17 Dec 2026, npm test of round 16: an environment added with `- pytest` in a section of its own
  // passed as a version added. An environment added passes only on a Python version, running what an
  // environment of the base with the same other factors ran.
  const added = [...now.envs.keys()].filter((name) => !was.envs.has(name));
  for (const name of added) {
    const env = now.envs.get(name);
    if (env.version === null) return null;
    if (![...was.envs.keys()].some((other) => was.envs.get(other).version !== null && was.envs.get(other).group === env.group && same(other, name) !== null)) return null;
  }
  if (belowFloor.length === 0 && moved.length === 0 && added.length === 0 && notes.length === 0) return null;
  const floorText = floors.length > 0 ? ` ${shown(floors[0])}` : '';
  return [
    ...(belowFloor.length > 0 ? [`tox environments below the support floor${floorText} dropped: ${belowFloor.join(', ')}`] : []),
    ...(moved.length > 0 ? [`tox environments moved to a newer Python with the same settings, the older version still run: ${moved.join(', ')}`] : []),
    ...(added.length > 0 ? [`tox environments added: ${added.join(', ')}`] : []),
    'every tox environment that stays runs the same commands',
    ...notes,
  ];
}
