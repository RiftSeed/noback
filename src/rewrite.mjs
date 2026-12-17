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
  // NB-416: Round 18, track E1. 17 Dec 2026, replay of round 18: pre-commit's `--show-diff-on-failure`,
  // given to a lint step through tox, only prints what the hooks changed when they fail.
  '--show-diff-on-failure',
]);
// Flags that narrow the run, stop it early or let it pass: added, a loosening; removed, they pass.
const NARROW = new Set([
  '-t', '--testNamePattern', '--testPathPattern', '--testPathPatterns', '--testPathIgnorePatterns', '-k', '-m', '--grep', '--fgrep', '--invert',
  '--deselect', '--ignore', '--ignore-glob', '--exclude', '--skip', '-run', '-skip', '-short', '--passWithNoTests', '--pass-with-no-tests', '--no-run', '--only', '--changed', '--related', '--findRelatedTests',
  '--onlyChanged', '-o', '--lf', '--last-failed', '--sf', '--stepwise', '--shard', '--filter', '-F', '--issues-exit-code', '--new',
  '--new-from-rev', '--new-from-patch', '--disable-all', '--disable', '--fast', '--skip-dirs', '--skip-files', '--exit-zero', '--no-error-on-unmatched-pattern',
  '--allowOnly', '--testPathIgnorePattern', '--project-filter', '--dir', '--root', '-tags', '--tags',
]);
// NB-196: Round 14, track O. 16 Dec 2026, the AI agents expert: flags that only stop the run at the first
// failure (`--bail`, `--bail=N`, `-x`, `--maxfail=N`) still leave it failed when a test fails. Added, they
// pass with a note; removed, they pass. `-x` of tox sets a configuration value, and is no such flag there.
const STOP_FIRST = new Set(['--bail', '-x', '--exitfirst', '--maxfail', '-failfast', '--failfast']);
const COMMAND_NOT_STOP = { tox: new Set(['-x']) };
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

// NB-140: a command substitution `$(...)` and an expression `${{ ... }}` are one word: their spaces and
// operators are masked while the line is cut, and given back in the words.
const MASKS = new Map([[' ', '\u{F0000}'], ['\t', '\u{F0001}'], ['|', '\u{F0002}'], ['&', '\u{F0003}'], [';', '\u{F0004}'], [')', '\u{F0005}'], ['<', '\u{F0006}'], ['>', '\u{F0007}'], ['`', '\u{F0008}'], ['#', '\u{F0009}']]);
const UNMASK = new Map([...MASKS].map(([plain, masked]) => [masked, plain]));
const mask = (text) => text.replace(/\$\([^()]*\)|\$\{\{[^}]*\}\}/g, (found) => `${found.slice(0, 2)}${[...found.slice(2, -1)].map((char) => MASKS.get(char) ?? char).join('')}${found.at(-1)}`);
const unmask = (text) => [...text].map((char) => UNMASK.get(char) ?? char).join('');

// The words of a command line, quotes taken off.
function words(text) {
  const out = [];
  for (const found of text.matchAll(/'([^']*)'|"((?:[^"\\]|\\.)*)"|(\S+)/g)) out.push(unmask(found[1] ?? found[2] ?? found[3]));
  return out;
}

// NB-140: the flags of a launcher that take a value (`uv run --only-group tox`, `uvx --with=tox-uv`): a
// command word that is such a value is not the command.
const LAUNCHER_VALUED = new Set(['--only-group', '--group', '--with', '--from', '--python', '-p', '--extra', '--package', '--project', '--directory', '--env', '-e', '--with-requirements']);
const LAUNCHER_FLAG = /(?:^|\s)(--?[\w-]+)(?:=|\s+)$/;
const isLauncherValue = (line, index) => {
  const found = LAUNCHER_FLAG.exec(line.slice(0, index));
  return found !== null && LAUNCHER_VALUED.has(found[1]);
};
// The flags of a command that take a value, beyond those of every command: tox selects environments by
// name (-e), factor (-f) and label (-m), and runs them in parallel (-p); nox selects sessions (-s) and tags (-t).
const COMMAND_VALUED = {
  tox: new Set(['-e', '--env', '-f', '--factor', '-m', '--labels', '-p', '--parallel', '--installpkg', '-x', '--override']),
  nox: new Set(['-s', '--session', '--sessions', '-t', '--tags', '-p', '--python']),
};
const COMMAND_NEUTRAL = { tox: new Set(['-p', '--parallel', '--parallel-live', '-o', '--parallel-no-spinner']) };
const TOX_SELECT = new Map([['-e', 'e'], ['--env', 'e'], ['-f', 'f'], ['--factor', 'f'], ['-m', 'm'], ['--labels', 'm']]);
const commandWord = (command) => command.split(' ').at(-1);

// NB-282: Round 15, track V. 16 Dec 2026, replay of round 15: `pip install tox` beside `tox -e docs` was
// read as a second tox step, so moving the project from pip to uv (`uv run tox -e docs`) stopped. A
// command named in the arguments of an installer (`pip install`, `python -m pip install`, `uv pip install`,
// `uv tool install`, `uv add`, `pipx install`, `poetry add`, `pdm add`, `npm`, `pnpm`, `yarn` or `bun`
// `install`, `i`, `add` or `ci`, `go install`, `cargo install`, `gem`, `conda`, `mamba`, `brew` or
// `apt-get install`) is installed there, not run; the installer ends at the end of its line or at a shell
// operator.
const INSTALLER = /(?<![\w./-])(?:(?:python[0-9.]*[ \t]+-m[ \t]+)?pip[0-9.]*[ \t]+install|uv[ \t]+(?:pip|tool)[ \t]+install|uv[ \t]+add|pipx[ \t]+install|(?:poetry|pdm)[ \t]+add|(?:npm|pnpm|yarn|bun)[ \t]+(?:install|i|add|ci)|(?:go|cargo|gem|conda|mamba|brew)[ \t]+install|apt(?:-get)?[ \t]+install)(?![\w./-])[^\n|&;]*/g;
export const withoutInstalls = (text) => String(text).replace(INSTALLER, (found) => found.replace(/\S/g, ' '));
const inInstall = (line, index) => [...line.matchAll(INSTALLER)].some((found) => index >= found.index && index < found.index + found[0].length);

const commandPattern = (command) => new RegExp(`(?<![\\w./-])${command.split(' ').map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')}(?![\\w./-])`);

// Where the command stands in the script: its line, and the arguments after it up to an operator.
function locate(script, command) {
  const lines = script.split('\n');
  const pattern = new RegExp(commandPattern(command).source, 'g');
  for (let at = 0; at < lines.length; at += 1) {
    for (const found of lines[at].matchAll(pattern)) {
      if (isLauncherValue(lines[at], found.index) || inInstall(lines[at], found.index)) continue;
      const rest = mask(lines[at].slice(found.index + found[0].length));
      const end = rest.search(/\s#|[|&;)<>`]/);
      return { line: at, column: found.index + found[0].length, args: words(end < 0 ? rest : rest.slice(0, end)) };
    }
  }
  return null;
}

// The arguments as flags (each `name` or `name=value`) and positional words.
function parse(args, command = '') {
  const flags = [];
  const positional = [];
  const valued = COMMAND_VALUED[commandWord(command)] ?? new Set();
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
    const takes = NUMBERED.has(word) && !valued.has(word) ? next !== undefined && /^\d+$/.test(next) : (VALUED.has(word) || valued.has(word)) && next !== undefined && !next.startsWith('-');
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

function flagsChange(was, now, context, dir, out, command = '') {
  const [before, after] = [was.map(keyOf), now.map(keyOf)];
  const added = minus(after, before).map((key) => now.find((flag) => keyOf(flag) === key));
  const removed = minus(before, after).map((key) => was.find((flag) => keyOf(flag) === key));
  const own = COMMAND_NEUTRAL[commandWord(command)];
  const neutral = (flag) => NEUTRAL.has(flag.name) || Boolean(own?.has(flag.name));
  const stopsFirst = (flag) => STOP_FIRST.has(flag.name) && !COMMAND_NOT_STOP[commandWord(command)]?.has(flag.name);
  configChange(added.filter(isConfig), removed.filter(isConfig), context, dir, out);
  for (const flag of added.filter((item) => !isConfig(item) && !neutral(item))) {
    if (strict(flag)) out.stricter.push(`${flag.name} added, which only makes the run stricter`);
    else if (stopsFirst(flag)) out.stricter.push(`${flag.name} added, which only stops the run at the first failure, so it still fails`);
    else if (NARROW.has(flag.name)) out.loosened.push(`${flag.name} added, which skips tests or passes with none`);
    else out.loosened.push(`${flag.name} added, an argument not known to make the run stricter`);
  }
  for (const flag of removed.filter((item) => !isConfig(item) && !neutral(item) && !NARROW.has(item.name) && !stopsFirst(item))) {
    out.loosened.push(strict(flag) ? `${flag.name} removed, which made the run stricter` : `${flag.name} removed, an argument not known to leave the run as strict`);
  }
}

// NB-195: Round 14, track O. 16 Dec 2026, the AI agents expert: `npm test; echo done` under the default
// shell of a workflow (bash with -e) stops at the test when it fails, so a `;` after the test command
// takes nothing away. `errexit` says the step runs under such a shell; `set +e` in the script undoes it.
const ERREXIT_OFF = /(?<![\w-])set\s+(?:-[A-Za-z]+\s+)*(?:\+[A-Za-z]*e[A-Za-z]*|\+o\s+errexit)(?![\w-])/;
const tailOf = (script, at) => {
  const lines = script.split('\n');
  return [lines[at.line].slice(at.column), ...lines.slice(at.line + 1)].join('\n');
};
function operatorsChange(was, now, wasAt, nowAt, out, errexit = false) {
  const region = (script, at, wrapOnly) => script.split('\n').filter((_, index) => (wrapOnly ? index < at : index >= at)).join('\n');
  const added = OPERATORS.filter(([name, pattern]) => count(region(now, nowAt.line, false), pattern) > count(region(was, wasAt.line, false), pattern)
    || (WRAPPERS.has(name) && count(region(now, nowAt.line, true), pattern) > count(region(was, wasAt.line, true), pattern))).map(([name]) => name);
  const semicolon = OPERATORS.find(([name]) => name === ';')[1];
  const harmless = errexit && !ERREXIT_OFF.test(unquoted(now)) && added.includes(';')
    && count(now, semicolon) - count(tailOf(now, nowAt), semicolon) <= count(was, semicolon) - count(tailOf(was, wasAt), semicolon);
  const shown = harmless ? added.filter((name) => name !== ';') : added;
  if (harmless) out.stricter.push('a ; after the test command, where the shell stops at the first command that fails (bash -e), so the run still fails with the tests');
  if (shown.length > 0) out.loosened.push(`a shell operator added around the test command (${shown.join(', ')})`);
}

// What a rewrite of a script that runs `command` loosened and what it made stricter. A script where
// the command cannot be found is a loosening.
export function rewriteChange(was, now, command, context = null, dir = null, { errexit = false } = {}) {
  const out = { loosened: [], stricter: [] };
  const [before, after] = [locate(String(was), command), locate(String(now), command)];
  if (before === null || after === null) {
    out.loosened.push(`no longer runs "${command}"`);
    return out;
  }
  operatorsChange(String(was), String(now), before, after, out, errexit);
  const [old, fresh] = [parse(before.args, command), parse(after.args, command)];
  if (commandWord(command) === 'tox') {
    const [left, right] = [selection(old.flags), selection(fresh.flags)];
    toxSelectionChange(left.select, right.select, context?.tox?.(dir) ?? null, out);
    flagsChange(left.rest, right.rest, context, dir, out, command);
  } else {
    flagsChange(old.flags, fresh.flags, context, dir, out, command);
  }
  pathsChange(old.positional, fresh.positional, out);
  return out;
}

// NB-140: what a tox step selects: environments by name, factors and labels, each a list.
function selection(flags) {
  const select = { e: [], f: [], m: [] };
  const rest = [];
  for (const flag of flags) {
    const kind = TOX_SELECT.get(flag.name);
    if (kind === undefined) rest.push(flag);
    else select[kind].push(...flag.value.split(',').map((item) => item.trim()).filter(Boolean));
  }
  return { select, rest };
}

// A shell variable in an environment name stands for a value set elsewhere: two names that differ only
// in the variable they read select by the same factors.
const VARIABLE = /\$(?:\{\w+\}|\w+)/g;
const withoutVariables = (name) => name.replace(VARIABLE, '$V');
const hasVariable = (name) => /\$/.test(name);

// NB-140: a selection changed. Each environment the base named must still be selected: by the same
// name, by a name that reads another variable in its place, by a factor every one of its factors
// includes (tox -f), or by a label that tox.ini gives it (tox -m); a factor or a label filter of the
// base must stay. A filter that tox.ini cannot confirm to select something stays a loosening.
function toxSelectionChange(was, now, tox, out) {
  if (JSON.stringify(was) === JSON.stringify(now)) return;
  const selectedBy = (factor) => (tox === null ? [] : [...tox.envs].filter((env) => env.split('-').includes(factor)));
  const covered = (name) => {
    if (now.e.includes(name)) return 'kept';
    if (hasVariable(name) && now.e.some((other) => hasVariable(other) && withoutVariables(other) === withoutVariables(name))) return `${name} reads another variable in its place`;
    const factor = now.f.find((value) => name.split('-').includes(value) && selectedBy(value).length > 0);
    if (factor !== undefined) return `-e ${name} → -f ${factor}, which selects ${selectedBy(factor).join(', ')}`;
    const label = now.m.find((value) => tox?.labels.get(value)?.has(name));
    if (label !== undefined) return `-e ${name} → -m ${label}, which selects ${[...tox.labels.get(label)].join(', ')}`;
    return null;
  };
  const nothingBefore = was.e.length + was.f.length + was.m.length === 0;
  const nothingNow = now.e.length + now.f.length + now.m.length === 0;
  // NB-284: Round 15, track V. 16 Dec 2026: `tox` runs the default list of tox.ini (`env_list`), and
  // `tox -e` naming each environment of that list runs the same ones; the other way round too.
  // What the base ran is the list of its own tox.ini; what the change runs, the list of the change.
  const list = tox?.list === undefined ? [] : [...tox.list];
  if (nothingBefore) {
    const ran = tox?.baseList == null ? [] : [...tox.baseList];
    const all = ran.length > 0 && ran.every((name) => covered(name) !== null);
    if (all) out.stricter.push(`tox selection: every environment of the default list of the base selected (${ran.join(', ')})`);
    else out.loosened.push('tox environments selected where the step ran the default list');
    return;
  }
  for (const name of was.e) {
    const how = nothingNow && was.f.length + was.m.length === 0 && list.includes(name) ? `-e ${name} → the default list, which holds it` : covered(name);
    if (how === null) out.loosened.push(`-e ${name} no longer selected`);
    else if (how !== 'kept') out.stricter.push(`tox selection: ${how}`);
  }
  for (const kind of ['f', 'm']) for (const value of was[kind]) if (!now[kind].includes(value)) out.loosened.push(`-${kind} ${value} removed`);
}

// The arguments of an action given as text (`with: args:`), compared as the flags of a command.
export function argsChange(was, now) {
  const out = { loosened: [], stricter: [] };
  flagsChange(parse(words(String(was ?? ''))).flags, parse(words(String(now ?? ''))).flags, null, null, out);
  return out;
}
