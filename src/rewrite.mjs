// NB-110, NB-114: a script rewritten that keeps its test command. 16 Dec 2026, round 10: the AI agents
// expert and a fresh reviewer found that a rewrite which kept the command passed with a note whatever
// it added: `npm test | tee out.txt`, `pytest -k fast`, `pytest tests/unit` for `pytest`, `mypy
// src/one.py` for `mypy src`. The script is read around its command, without running anything: a
// shell operator added on the line of the command or after it, or a control word added before it,
// is a loosening; so is an argument of the command added that narrows the run (a name filter, a path
// narrower than before, a flag that stops early or passes with no test) or that this version does not
// know to make the run stricter, a flag of the stricter list removed, and a switch to a configuration
// the base does not judge. Flags reordered, a wider path, a flag that only changes the output, and a
// flag of the stricter list added pass, the last with a note.
import { posix } from 'node:path';

// Shell operators, in the order a message names them. Text in quotes is no operator.
const OPERATORS = [
  ['if', /(?<![\w./-])if(?![\w./-])/g], ['then', /(?<![\w./-])then(?![\w./-])/g], ['case', /(?<![\w./-])case(?![\w./-])/g],
  ['while', /(?<![\w./-])while(?![\w./-])/g], ['until', /(?<![\w./-])until(?![\w./-])/g], ['for', /(?<![\w./-])for(?![\w./-])/g],
  ['(', /\(/g], ['`', /`/g], ['||', /\|\|/g], ['&&', /&&/g], ['|', /(?<!\|)\|(?!\|)/g], [';', /;/g],
  ['&', /(?<![&>0-9])&(?![&>])/g], ['!', /(?:^|\s)!(?=\s)/g],
];
// The words that can wrap a command written on a later line.
const WRAPPERS = new Set(['if', 'then', 'case', 'while', 'until', 'for', '(', '`', '!']);

const unquoted = (text) => text.replace(/'[^'\n]*'|"(?:[^"\\\n]|\\.)*"/g, 'Q').replace(/\$\{\{[^}]*\}\}/g, 'E');
const count = (text, pattern) => (unquoted(text).match(pattern) ?? []).length;

// Flags that only make a run stricter: added, they pass with a note; removed, they are a loosening.
const STRICTER = new Set([
  '--strict-markers', '--strict-config', '--strict', '-Werror', '-W=error', '-W error', '--coverage', '--ci', '--cov', '-race', '--race',
  '--forbid-only', '--forbid-pending', '--detectOpenHandles', '--check-untyped-defs', '--warn-unused-ignores', '--disallow-untyped-defs',
  '--max-warnings=0', '--max-warnings 0', '--isolatedModules', '--noUnusedLocals', '--noUnusedParameters', '--noImplicitAny', '--strictNullChecks',
]);
// Flags that change what is printed or how fast it runs, with any value: added or removed, they pass.
const NEUTRAL = new Set([
  '--reporter', '--reporters', '--maxWorkers', '--color', '--no-color', '--colors', '-v', '--verbose', '-q', '--quiet', '--silent', '--json',
  '--outputFile', '--output-file', '--junitxml', '--cov-report', '-n', '--numprocesses', '--tb', '--durations', '-count', '-coverprofile',
  '-covermode', '-cover', '-json', '-timeout', '--timeout', '--pretty', '--format', '-f', '--no-cache', '--cache', '--runInBand', '-i', '--pool',
  '--noEmit', '--incremental', '--diagnostics', '--extendedDiagnostics', '--show-error-codes', '--output-format', '--statistics', '--logHeapUsage',
  'run', '--', '-ra', '-rA', '--testTimeout', '--hookTimeout', '--no-file-parallelism', '--sequence.concurrent',
]);
// Flags that narrow the run, stop it early or let it pass: added, a loosening; removed, they pass.
const NARROW = new Set([
  '-t', '--testNamePattern', '--testPathPattern', '--testPathPatterns', '--testPathIgnorePatterns', '-k', '-m', '--grep', '--fgrep', '--invert',
  '--deselect', '--ignore', '--ignore-glob', '--exclude', '--skip', '-run', '-skip', '-short', '--bail', '-x', '--exitfirst', '--maxfail',
  '-failfast', '--failfast', '--passWithNoTests', '--pass-with-no-tests', '--no-run', '--only', '--changed', '--related', '--findRelatedTests',
  '--onlyChanged', '-o', '--lf', '--last-failed', '--sf', '--stepwise', '--shard', '--filter', '-F', '--issues-exit-code', '--new',
  '--new-from-rev', '--new-from-patch', '--disable-all', '--disable', '--fast', '--skip-dirs', '--skip-files', '--exit-zero', '--no-error-on-unmatched-pattern',
  '--allowOnly', '--testPathIgnorePattern', '--project-filter', '--dir', '--root', '-tags', '--tags',
]);
// Flags that name a configuration: a path there is judged as a switch of configuration (NB-114).
const CONFIG = new Set(['--config', '--config-file', '-c', '--project', '-p', '--rcfile', '--settings', '--workspace']);
// Flags written apart from their value: the next word is the value, unless it starts with a dash.
const VALUED = new Set([...CONFIG, '-t', '--testNamePattern', '--testPathPattern', '--testPathIgnorePatterns', '-k', '-m', '--grep', '--fgrep',
  '--deselect', '--ignore', '--ignore-glob', '--exclude', '--skip', '-run', '-skip', '--maxfail', '-o', '--shard', '--filter', '-F', '--reporter',
  '--maxWorkers', '--outputFile', '--output-file', '--junitxml', '--cov', '--cov-report', '-n', '--tb', '--durations', '-count', '-coverprofile',
  '-covermode', '-timeout', '--timeout', '--format', '-f', '-W', '--pool', '-tags', '--tags', '--dir', '--root', '--output-format', '--new-from-rev',
  '--issues-exit-code', '--testTimeout', '--hookTimeout', '--max-warnings']);
// Flags whose value is optional: the next word is the value only when it is a number.
const NUMBERED = new Set(['--bail', '--maxWorkers', '-n']);

// The words of a command line, quotes taken off.
function words(text) {
  const out = [];
  for (const found of text.matchAll(/'([^']*)'|"((?:[^"\\]|\\.)*)"|(\S+)/g)) out.push(found[1] ?? found[2] ?? found[3]);
  return out;
}

const commandPattern = (command) => new RegExp(`(?<![\\w./-])${command.split(' ').map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')}(?![\\w./-])`);

// Where the command stands in the script: its line, and the arguments after it up to an operator.
function locate(script, command) {
  const lines = script.split('\n');
  const pattern = commandPattern(command);
  for (let at = 0; at < lines.length; at += 1) {
    const found = pattern.exec(lines[at]);
    if (found === null) continue;
    const rest = lines[at].slice(found.index + found[0].length);
    const end = rest.search(/\s#|[|&;)<>`]/);
    return { line: at, args: words(end < 0 ? rest : rest.slice(0, end)) };
  }
  return null;
}

// The arguments as flags (each `name` or `name=value`) and positional words.
function parse(args) {
  const flags = [];
  const positional = [];
  for (let at = 0; at < args.length; at += 1) {
    const word = args[at];
    if (word === '--') continue;
    if (!word.startsWith('-') || word === '-') {
      if (NEUTRAL.has(word)) flags.push({ name: word, value: '' });
      else positional.push(word);
      continue;
    }
    const eq = word.indexOf('=');
    if (eq > 0) {
      flags.push({ name: word.slice(0, eq), value: word.slice(eq + 1) });
      continue;
    }
    const next = args[at + 1];
    const takes = NUMBERED.has(word) ? next !== undefined && /^\d+$/.test(next) : VALUED.has(word) && next !== undefined && !next.startsWith('-');
    flags.push({ name: word, value: takes ? next : '' });
    if (takes) at += 1;
  }
  return { flags, positional };
}

const shown = ({ name, value }) => (value === '' ? name : `${name} ${value}`);
const keyOf = ({ name, value }) => `${name}=${value}`;
const strict = (flag) => STRICTER.has(flag.name) || STRICTER.has(`${flag.name}=${flag.value}`) || STRICTER.has(`${flag.name} ${flag.value}`) || STRICTER.has(`${flag.name}${flag.value}`);
const isConfig = (flag) => CONFIG.has(flag.name) && /[./]/.test(flag.value) && !flag.value.includes(':');

// Positional words as paths: `./...` and `.` stand for everything, `x/...` for x and what is under it.
const pathOf = (word) => posix.normalize(word.replace(/^\.\//, '')).replace(/\/$/, '');
const isAll = (word) => ['.', '...', ''].includes(pathOf(word));
function covers(wide, narrow) {
  if (isAll(wide)) return true;
  const [outer, inner] = [pathOf(wide).replace(/\/\.\.\.$/, ''), pathOf(narrow).replace(/\/\.\.\.$/, '')];
  return inner === outer || inner.startsWith(`${outer}/`);
}

function minus(list, other) {
  const left = [...other];
  return list.filter((item) => {
    const at = left.indexOf(item);
    if (at < 0) return true;
    left.splice(at, 1);
    return false;
  });
}

function pathsChange(was, now, out) {
  const narrower = was.length === 0 ? now.filter((word) => !isAll(word))
    : now.length === 0 ? [] : was.some((old) => !now.some((word) => covers(word, old))) ? now.filter((word) => !was.includes(word)) : [];
  for (const word of narrower) out.loosened.push(`${word}: a narrower path than before`);
}

// `context.config(path)` tells where a configuration stands: `judged` (at the base), `base` (there, not
// judged), `added` (by this change), `missing`; and `empty` when it includes no file. `dir` is the
// working directory of the step.
function configChange(added, removed, context, dir, out) {
  for (const flag of added) {
    const path = posix.normalize(posix.join(dir ?? '.', flag.value));
    const found = context?.config ? context.config(path) : { path, state: 'judged', empty: false };
    if (found.state === 'judged') out.stricter.push(`${shown(flag)}, a configuration judged at the base`);
    else if (found.state === 'added') out.loosened.push(`switched to ${path}, a configuration added in this change${found.empty ? ', which includes no file' : ''}`);
    else if (found.state === 'base') out.loosened.push(`switched to ${path}, a configuration the base does not judge`);
    else out.loosened.push(`switched to ${path}, which is not in the tree`);
  }
  for (const flag of removed) out.stricter.push(`${shown(flag)} removed, back to the configuration found by default`);
}

function flagsChange(was, now, context, dir, out) {
  const [before, after] = [was.map(keyOf), now.map(keyOf)];
  const added = minus(after, before).map((key) => now.find((flag) => keyOf(flag) === key));
  const removed = minus(before, after).map((key) => was.find((flag) => keyOf(flag) === key));
  const neutral = (flag) => NEUTRAL.has(flag.name);
  configChange(added.filter(isConfig), removed.filter(isConfig), context, dir, out);
  for (const flag of added.filter((item) => !isConfig(item) && !neutral(item))) {
    if (strict(flag)) out.stricter.push(`${flag.name} added, which only makes the run stricter`);
    else if (NARROW.has(flag.name)) out.loosened.push(`${flag.name} added, which skips tests or passes with none`);
    else out.loosened.push(`${flag.name} added, an argument not known to make the run stricter`);
  }
  for (const flag of removed.filter((item) => !isConfig(item) && !neutral(item) && !NARROW.has(item.name))) {
    out.loosened.push(strict(flag) ? `${flag.name} removed, which made the run stricter` : `${flag.name} removed, an argument not known to leave the run as strict`);
  }
}

function operatorsChange(was, now, wasAt, nowAt, out) {
  const region = (script, at, wrapOnly) => script.split('\n').filter((_, index) => (wrapOnly ? index < at : index >= at)).join('\n');
  const added = OPERATORS.filter(([name, pattern]) => count(region(now, nowAt, false), pattern) > count(region(was, wasAt, false), pattern)
    || (WRAPPERS.has(name) && count(region(now, nowAt, true), pattern) > count(region(was, wasAt, true), pattern))).map(([name]) => name);
  if (added.length > 0) out.loosened.push(`a shell operator added around the test command (${added.join(', ')})`);
}

// What a rewrite of a script that runs `command` loosened and what it made stricter. A script where
// the command cannot be found is a loosening.
export function rewriteChange(was, now, command, context = null, dir = null) {
  const out = { loosened: [], stricter: [] };
  const [before, after] = [locate(String(was), command), locate(String(now), command)];
  if (before === null || after === null) {
    out.loosened.push(`no longer runs "${command}"`);
    return out;
  }
  operatorsChange(String(was), String(now), before.line, after.line, out);
  const [old, fresh] = [parse(before.args), parse(after.args)];
  flagsChange(old.flags, fresh.flags, context, dir, out);
  pathsChange(old.positional, fresh.positional, out);
  return out;
}

// The arguments of an action given as text (`with: args:`), compared as the flags of a command.
export function argsChange(was, now) {
  const out = { loosened: [], stricter: [] };
  flagsChange(parse(words(String(was ?? ''))).flags, parse(words(String(now ?? ''))).flags, null, null, out);
  return out;
}
