// NB-82: the test steps of a workflow. 16 Dec 2026, round 9: the evaluator who plays the agent found
// that `npm test || true` in ci.yml passed, since only the workflow that runs Noback was judged, and
// judging every workflow whole had doubled the records in the replay. A workflow judged by
// `"sections": ["test-steps"]` is read, without running anything, for what decides whether the tests,
// the type checks and the lints run: each step whose `run:` calls a known command or a judged script,
// the `if:`, `continue-on-error`, `timeout-minutes`, `shell` and `working-directory` of that step, the
// `if:`, `continue-on-error`, `needs`, `timeout-minutes`, `strategy` and run shell of its job, a job
// that calls a workflow of the repository, and the `on:` triggers of the file. A step removed, made to
// pass whatever happens, or put under a condition that changed is a loosening; a step or a trigger
// added, a matrix entry added and a timeout lowered are not. Everything else in the file is shown in a
// warning for the code owner, and a file the reader is not sure of is judged whole.
import { gatesChange } from './covergate.mjs';
import { argsChange, rewriteChange, withoutInstalls } from './rewrite.mjs';
import { runsNoCheck } from './jobkind.mjs';
import { isPreRelease, supersedes } from './prerelease.mjs';
import { readYaml } from './yaml.mjs';
import { unwrapped } from './wrappers.mjs';
import { combinationsKept, excludesOnlyNew } from './tuples.mjs';
import { leavesKept } from './expand.mjs';

// The commands that run tests, type checks or lints, as words of a `run:` script.
const COMMAND = String.raw`(?<![\w./-])(?:(?:npx|pnpx|bunx|pnpm\s+exec|yarn\s+exec)\s+)?(?:vitest|jest|mocha|ava|tap|tsc|vue-tsc|eslint|biome|oxlint|pytest|tox|nox|mypy|ruff|pyright|flake8|pylint)(?![\w./-])`;
// NB-118: a package script named for a test, a lint or a type check, run by pnpm (in the root, in
// every package with -r, or in those a filter names), npm, yarn or bun. The flags are part of the
// command, so that `pnpm -r lint` narrowed to `pnpm lint` runs something else.
const SCRIPT_WORD = String.raw`(?:test|lint|typecheck|type-check|types|check|tsc|vet)[\w:.-]*(?![\w:.-])`;
const PNPM_FLAGS = String.raw`(?:\s+(?:-r|--recursive|--parallel|--stream|--no-bail|-w|--workspace-root|(?:--filter|-F)(?:=|\s+)\S+))*`;
// NB-472: Round 0.2.1. 18 Dec 2026, the evaluators of the last round: a script reached through a workspace
// (`npm -w a run lint`, `npm run lint --workspaces`, `yarn workspace a lint`) was no test step.
export const NPM_FLAGS = String.raw`(?:\s+(?:(?:-w|--workspace)(?:=|\s+)\S+|-ws|--workspaces|--if-present|-iwr|--include-workspace-root|(?:-C|--prefix)(?:=|\s+)\S+))*`;
const KNOWN = [
  new RegExp(String.raw`(?<![\w./-])pnpm${PNPM_FLAGS}\s+(?:run\s+)?${SCRIPT_WORD}`),
  new RegExp(String.raw`(?<![\w./-])(?:npm${NPM_FLAGS}\s+run(?:-script)?|yarn(?:\s+workspaces\s+foreach(?:\s+-\S+)*|\s+workspace\s+\S+)?(?:\s+run)?|bun\s+run)\s+${SCRIPT_WORD}`),
  new RegExp(COMMAND),
  /(?<![\w./-])python[0-9.]*\s+-m\s+(?:pytest|mypy|tox|nox|unittest|ruff|pyright)(?![\w.-])/,
  /(?<![\w./-])(?:go|cargo)\s+(?:test|clippy|vet)(?![\w.-])/,
  // NB-182: richgo wraps go test and colours its output.
  /(?<![\w./-])richgo\s+(?:test|vet)(?![\w.-])/,
  /(?<![\w./-])(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?t(?:est)?(?![\w:.-])/,
  /(?<![\w./-])(?:npm|pnpm|yarn|bun)\s+run(?:-script)?\s+test[\w:.-]*/,
  /(?<![\w./-])(?:npm|pnpm|yarn|bun)\s+test[\w:.-]*/,
];
// NB-154: a package script whose text runs a test runner, which a step may call by any name.
const TEST_RUNNER = [
  /(?<![\w./-])(?:(?:npx|pnpx|bunx|pnpm\s+exec|yarn\s+exec)\s+)?(?:vitest|jest|mocha|ava|tap|pytest|tox|nox)(?![\w./-])/,
  /(?<![\w./-])playwright\s+test(?![\w.-])/,
  /(?<![\w./-])node\s+(?:[^\n]*\s)?--test(?![\w-])/,
  /(?<![\w./-])(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?t(?:est)?(?![\w:.-])/,
];
export const runsTests = (text) => typeof text === 'string' && TEST_RUNNER.some((pattern) => pattern.test(text));
const RUNS_SCRIPT = /(?<![\w./-])(?:npm\s+run(?:-script)?|(?:pnpm|yarn|bun)(?:\s+run)?)\s+([\w:.-]+)/g;
// What makes a step pass whatever its command returns.
const ESCAPES = [/\|\|\s*(?:true\b|exit\s+0\b|:(?=\s|$))/, /;\s*(?:true|exit\s+0)\s*$/m, /\bset\s+\+e\b/];

const isMap = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const canon = (value) => JSON.stringify(sorted(value));
function sorted(value) {
  if (Array.isArray(value)) return value.map(sorted);
  if (!isMap(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])]));
}

// A script as one text: each line trimmed, the empty lines dropped.
const scriptText = (run) => String(run).split('\n').map((line) => line.trim()).filter(Boolean).join('\n');

// NB-161: Round 12, track M. 16 Dec 2026, replay of round 11: the end-to-end jobs of a monorepo ran
// `pnpm turbo --filter <dir> test-dev`, and a Go project runs `make test`; neither was read as a test
// step. A task runner (turbo, nx, lerna, make, just), alone or through npx, pnpm, yarn or bun, run on a
// task named like a test, a lint or a type check, or on one that `scripts` names (a package script that
// runs a test runner, or `make <target>` whose recipe runs one), is a test step. The command is the
// runner with its flags and every task it runs, so a task taken out runs something else.
export const TASK_NAME = /^(?:[\w.]+[-:])?(?:tests?|e2e|check|lint|typecheck|type-check|verify)(?:[-:][\w:.-]*)?$/;
const TASK_RUNNER = /(?<![\w./-])(?:(?:npx|pnpx|bunx|npm[ \t]+exec|pnpm(?:[ \t]+exec)?|yarn(?:[ \t]+exec)?|bun[ \t]+x)[ \t]+)?(turbo|nx|lerna|g?make|just)(?![\w./-])/g;
const RUNNER_VALUED = {
  turbo: ['--filter', '-F', '--concurrency', '--cache-dir', '--env-mode', '--log-order', '--output-logs', '--cache', '--scope', '--since', '--ignore', '--graph', '--summarize', '--log-prefix'],
  lerna: ['--scope', '--ignore', '--since', '--concurrency'],
  nx: ['-c', '--configuration', '-p', '--projects', '--exclude', '--base', '--head', '--parallel', '--output-style'],
  make: ['-C', '-f', '--file', '--directory', '-I', '-o', '-W'],
  just: ['-f', '--justfile', '-d', '--working-directory', '--set'],
};
const NX_TARGETS = ['-t', '--target', '--targets'];
// The words of the rest of a line up to a shell operator, each with where it ends; `${{ ... }}` is one word.
function wordsWithEnds(rest) {
  const masked = rest.replace(/\$\{\{[^}]*\}\}/g, (found) => found.replace(/\s/g, '_'));
  const stop = masked.search(/\s#|[|&;<>`()]/);
  const words = [];
  for (const found of (stop < 0 ? masked : masked.slice(0, stop)).matchAll(/'[^']*'|"[^"]*"|\S+/g)) words.push({ word: found[0].replace(/^['"]|['"]$/g, ''), end: found.index + found[0].length });
  return words;
}
// The tasks a runner is given, each with where the last one ends.
function tasksOf(runner, words) {
  const kind = runner.endsWith('make') ? 'make' : runner;
  const valued = RUNNER_VALUED[kind] ?? [];
  const tasks = [];
  let end = 0;
  let at = 0;
  if ((kind === 'turbo' || kind === 'lerna') && words[0]?.word === 'run') at = 1;
  if (kind === 'lerna' && at === 0) return { tasks, end };
  let mode = kind === 'nx' ? 'first' : 'tasks';
  for (; at < words.length; at += 1) {
    const { word } = words[at];
    if (word === '--') break;
    if (word.startsWith('-')) {
      const [name, value] = word.includes('=') ? [word.slice(0, word.indexOf('=')), word.slice(word.indexOf('=') + 1)] : [word, null];
      if (kind === 'nx' && NX_TARGETS.includes(name)) {
        if (value !== null) {
          tasks.push(...value.split(','));
          end = words[at].end;
        } else mode = 'targets';
        continue;
      }
      if (mode === 'targets') mode = 'done';
      if (value === null && (valued.includes(name) || (kind === 'make' && name === '-j' && /^\d+$/.test(words[at + 1]?.word ?? '')))) at += 1;
      continue;
    }
    if (kind === 'make' && word.includes('=')) continue;
    if (mode === 'first') {
      if (word === 'run' && words[at + 1] !== undefined) {
        const target = words[at + 1].word.split(':')[1];
        if (target !== undefined) tasks.push(target);
        end = words[at + 1].end;
        break;
      }
      if (['run-many', 'affected'].includes(word)) {
        mode = 'flags';
        continue;
      }
      tasks.push(word);
      end = words[at].end;
      break;
    }
    if (mode === 'flags' || mode === 'done') continue;
    tasks.push(...word.split(',').filter(Boolean));
    end = words[at].end;
    if (kind === 'just') break;
  }
  return { tasks, end };
}
const isTestTask = (kind, task, scripts) => TASK_NAME.test(task) || scripts.includes(kind === 'make' ? `make ${task}` : task);
function taskCommand(text, scripts) {
  for (const line of text.split('\n')) {
    for (const found of line.matchAll(TASK_RUNNER)) {
      const start = found.index + found[0].length;
      const { tasks, end } = tasksOf(found[1], wordsWithEnds(line.slice(start)));
      const kind = found[1].endsWith('make') ? 'make' : found[1];
      if (tasks.some((task) => isTestTask(kind, task, scripts))) return line.slice(found.index, start + end).replace(/\s+/g, ' ');
    }
  }
  return null;
}
// NB-161: the tasks each runner in a text is given, for the scripts and targets they run in turn.
export function taskCalls(text) {
  const out = [];
  for (const line of String(text).split('\n')) {
    for (const found of line.matchAll(TASK_RUNNER)) {
      const kind = found[1].endsWith('make') ? 'make' : found[1];
      out.push({ kind, tasks: tasksOf(found[1], wordsWithEnds(line.slice(found.index + found[0].length))).tasks });
    }
  }
  return out;
}

// The command a step runs that the judge reads, or null. `scripts` are the judged scripts of package.json.
export function testCommand(run, scripts) {
  if (typeof run !== 'string') return null;
  const text = withoutInstalls(scriptText(run));
  for (const pattern of KNOWN) {
    const found = pattern.exec(text);
    if (found !== null) return found[0].replace(/\s+/g, ' ');
  }
  for (const found of text.matchAll(RUNS_SCRIPT)) if (scripts.includes(found[1])) return found[0].replace(/\s+/g, ' ');
  return taskCommand(text, scripts);
}

export const escapes = (run) => ESCAPES.some((pattern) => pattern.test(scriptText(run)));

const STEP_FIELDS = ['if', 'continue-on-error', 'timeout-minutes', 'shell', 'working-directory'];
const JOB_FIELDS = ['if', 'continue-on-error', 'needs', 'timeout-minutes', 'strategy', 'uses'];

// The events of `on:` as a map from name to its settings.
function triggers(on) {
  if (typeof on === 'string') return { [on]: null };
  if (Array.isArray(on)) return Object.fromEntries(on.map((name) => [String(name), null]));
  if (isMap(on)) return on;
  return null;
}

// NB-118: an action that runs a linter, read by its inputs.
const LINT_ACTIONS = ['golangci/golangci-lint-action'];
const actionOf = (uses) => (typeof uses === 'string' ? LINT_ACTIONS.find((name) => uses.startsWith(`${name}@`)) ?? null : null);
const envOf = (value) => (isMap(value) ? value : value === undefined || value === null ? {} : { '': value });

function stepOf(step, scripts) {
  const action = actionOf(step.uses);
  return {
    ...Object.fromEntries(STEP_FIELDS.map((field) => [field, step[field] ?? null])),
    run: typeof step.run === 'string' ? scriptText(step.run) : null,
    command: action ?? testCommand(step.run, scripts),
    uses: typeof step.uses === 'string' ? step.uses : null,
    with: action === null ? null : (isMap(step.with) ? step.with : {}),
    env: envOf(step.env),
  };
}

// NB-178: Round 13, track N. 16 Dec 2026, replay of round 12: Go 1.14 left the matrix of a job that ran
// `make test` while go.mod still said `go 1.14`, and passed: the axis fed only `actions/setup-go`, so it
// was read as any older version dropped beside a newer one (NB-117). An axis that a `setup-*` action
// reads as the version of its runtime decides what the tests run on. Each such read: the axis, the key
// of a map value when the action reads one, the text of the input, and the runtime.
const SETUP = /^(?:[\w.-]+\/)?setup-([\w-]+)@/;
const RUNTIME_OF = { go: 'go', node: 'node', python: 'python', uv: 'python' };
const MATRIX_INPUT = /\$\{\{\s*matrix\.([\w-]+)(?:\.([\w-]+))?\s*\}\}/g;
function runtimesOf(steps) {
  const out = [];
  for (const step of steps.filter(isMap)) {
    const found = typeof step.uses === 'string' ? SETUP.exec(step.uses) : null;
    if (found === null || !isMap(step.with)) continue;
    const tool = found[1];
    for (const [input, text] of Object.entries(step.with)) {
      if (typeof text !== 'string' || !(tool === 'uv' ? input === 'python-version' : /(?:^|-)version$/.test(input))) continue;
      for (const read of text.matchAll(MATRIX_INPUT)) out.push({ axis: read[1], key: read[2] ?? null, text, kind: RUNTIME_OF[tool] ?? tool });
    }
  }
  return out;
}

// NB-282: the versions the `setup-*` steps of a job give their runtimes, as written (`python 3.14`,
// `python ${{ matrix.python }}`), whichever action gives them: `actions/setup-python` and
// `astral-sh/setup-uv` both give Python.
function setupsOf(steps) {
  const out = [];
  for (const step of steps.filter(isMap)) {
    const found = typeof step.uses === 'string' ? SETUP.exec(step.uses) : null;
    if (found === null || !isMap(step.with)) continue;
    const tool = found[1];
    for (const [input, text] of Object.entries(step.with)) {
      if (tool === 'uv' ? input === 'python-version' : /(?:^|-)version$/.test(input)) out.push(`${RUNTIME_OF[tool] ?? tool} ${String(text).trim()}`);
    }
  }
  return canon(out.sort());
}

// NB-282: the tool a command runs, whichever launcher runs it (`npx`, `pnpm exec`, `python -m`), or null.
const LAUNCHED = /^(?:(?:npx|pnpx|bunx|pnpm exec|yarn exec|python[0-9.]* -m) )?(vitest|jest|mocha|ava|tap|tsc|vue-tsc|eslint|biome|oxlint|pytest|tox|nox|mypy|ruff|pyright|flake8|pylint|unittest)$/;
const toolOf = (command) => LAUNCHED.exec(command ?? '')?.[1] ?? null;

// What the judge reads of a workflow, or null when the reader is not sure of it.
export function testSteps(text, scripts) {
  if (text === null) return null;
  const doc = readYaml(text);
  if (!isMap(doc)) return null;
  if (doc.jobs === undefined) return { on: {}, jobs: {}, judged: [], env: envOf(doc.env) };
  if (!isMap(doc.jobs)) return null;
  const on = triggers(doc.on ?? null) ?? {};
  const shell = doc.defaults?.run?.shell ?? null;
  const jobs = {};
  for (const [id, job] of Object.entries(doc.jobs)) {
    if (!isMap(job)) return null;
    if (job.steps !== undefined && !Array.isArray(job.steps)) return null;
    const steps = (job.steps ?? []).filter(isMap).map((step) => stepOf(step, scripts));
    const calls = typeof job.uses === 'string' && job.uses.startsWith('./');
    jobs[id] = {
      runtimes: runtimesOf(job.steps ?? []),
      setups: setupsOf(job.steps ?? []),
      ...Object.fromEntries(JOB_FIELDS.map((field) => [field, job[field] ?? null])),
      shell: job.defaults?.run?.shell ?? shell,
      // NB-195: where the job runs: a Windows runner takes PowerShell as its default shell.
      windows: /windows/i.test(JSON.stringify(job['runs-on'] ?? '')) || /\$\{\{/.test(JSON.stringify(job['runs-on'] ?? '')),
      // NB-380: the runner, read for the family of each combination of the matrix.
      runsOn: job['runs-on'] ?? null,
      dir: job.defaults?.run?.['working-directory'] ?? doc.defaults?.run?.['working-directory'] ?? null,
      env: envOf(job.env),
      steps,
      // NB-280: the job without the values of its matrix, to tell a change of the matrix alone.
      rest: canon({ ...job, strategy: isMap(job.strategy) ? { ...job.strategy, matrix: null } : job.strategy ?? null }),
      judged: calls || steps.some((step) => step.command !== null),
    };
  }
  return { on, jobs, judged: Object.keys(jobs).filter((id) => jobs[id].judged), env: envOf(doc.env) };
}

// The settings of an event that decide when it fires; inputs and the like decide nothing about the tests.
const FILTERS = ['branches', 'branches-ignore', 'paths', 'paths-ignore', 'tags', 'tags-ignore', 'types'];
const filters = (settings) => (isMap(settings) ? Object.fromEntries(FILTERS.map((key) => [key, settings[key] ?? null])) : Object.fromEntries(FILTERS.map((key) => [key, null])));

const truthy = (value) => value !== null && value !== false && value !== 'false';
const asList = (value) => (value === null ? [] : Array.isArray(value) ? value.map(String) : [String(value)]);

// `continue-on-error` that went from false to anything else lets a failure pass.
function softened(was, now) {
  if (canon(was) === canon(now)) return false;
  return truthy(now);
}

// A timeout raised, removed or made an expression; lowered is stricter.
function timeoutLoosened(was, now) {
  if (canon(was) === canon(now)) return null;
  if (typeof was === 'number' && typeof now === 'number') return now > was ? 'loosened' : 'stricter';
  if (was === null && typeof now === 'number') return 'stricter';
  return 'loosened';
}

// The matrix as rows to compare: each axis and its values, and the include and exclude entries.
function matrixRows(strategy) {
  if (strategy === null) return { rows: [], axes: {}, include: [], raw: null };
  if (!isMap(strategy) || (strategy.matrix !== undefined && !isMap(strategy.matrix))) return { rows: null, raw: canon(strategy) };
  const matrix = strategy.matrix ?? {};
  const rows = [];
  const axes = {};
  const include = [];
  for (const [axis, values] of Object.entries(matrix)) {
    if (axis === 'include' || axis === 'exclude') {
      if (!Array.isArray(values)) return { rows: null, raw: canon(strategy) };
      for (const entry of values) rows.push(`${axis} ${canon(entry)}`);
      if (axis === 'include') include.push(...values);
    } else {
      axes[axis] = Array.isArray(values) ? values : [values];
      for (const value of axes[axis]) rows.push(`axis ${axis} ${canon(value)}`);
    }
  }
  const rest = Object.fromEntries(Object.entries(strategy).filter(([key]) => key !== 'matrix' && key !== 'fail-fast' && key !== 'max-parallel'));
  if (Object.keys(rest).length > 0) rows.push(`strategy ${canon(rest)}`);
  return { rows, axes, include, raw: null };
}

// NB-117: a version of a runtime, as numbers, or null. 16 Dec 2026, round 10, the engineering lead:
// node 20 bumped to 22 in a matrix was a loosening, and so was an old row dropped beside a newer one.
// NB-145: Round 11, track K. A free-threaded Python (`3.14t`) and PyPy (`pypy-3.11`, `pypy3.11`) are
// versions too, each of its own flavour: a value only stands in for another of the same flavour.
// NB-165: a name of tox without a dot (`py312`, `pypy310`) is the version it spells: the first digit is
// the major one.
// NB-411: Round 18, track E1. 17 Dec 2026, replay of round 18: a PyPy build pinned on its line
// (`pypy3.11-v7.3.23`, the form setup-python takes) was no version, so unpinning it stopped. A build is
// read as the version of Python it implements; the build itself is not compared.
const VERSION = /^(pypy-?|py(?=\d))?v?(\d+(?:\.\d+)*)(?:\.x)?(t)?(-v\d+(?:\.\d+)*)?$/;
const matchVersion = (value) => {
  const found = VERSION.exec(String(value));
  return found === null || (found[4] !== undefined && found[1]?.startsWith('pypy') !== true) ? null : found;
};
export const versionOf = (value) => {
  const found = matchVersion(value);
  if (found === null) return null;
  if (found[1] !== undefined && !found[1].endsWith('-') && !found[2].includes('.')) return found[2].length === 1 ? [Number(found[2])] : [Number(found[2][0]), Number(found[2].slice(1))];
  return found[2].split('.').map(Number);
};
export const flavourOf = (value) => {
  const found = matchVersion(value);
  return found === null ? null : found[1]?.startsWith('pypy') ? 'pypy' : found[3] ? 'free-threaded' : 'plain';
};
export const compareVersions = (a, b) => {
  for (let at = 0; at < Math.max(a.length, b.length); at += 1) if ((a[at] ?? 0) !== (b[at] ?? 0)) return (a[at] ?? 0) - (b[at] ?? 0);
  return 0;
};
const newestOf = (versions) => [...versions].sort(compareVersions).at(-1) ?? null;
// A version written inside a longer value (`Stress 3.14t`, `stress-py3.14t`).
const EMBEDDED = /(?<![\d.])(\d+)\.(\d+)(t?)(?![\d.])/g;
// NB-165: Round 12, track M. 16 Dec 2026, replay of round 11: rows named by a Python version without a dot
// (`windows-py38`, `py313-pytestmain`, `pypy310`), as tox names its environments. `py` or `pypy` after
// no letter or digit, then the major digit and the minor ones: `py312` is 3.12, `pypy3` is PyPy 3.
const NAMED_VERSION = /(?<![A-Za-z0-9])(pypy|py)(\d)(\d{1,2})?(t?)(?![0-9])/g;
// A string with its versions taken out, and the newest plain or free-threaded version it names (a PyPy
// version is of a flavour of its own, so it only keeps the shape).
function stringShape(value, versions) {
  const dotted = value.replace(EMBEDDED, (_, major, minor, free) => {
    versions.push([Number(major), Number(minor)]);
    return `version${free}`;
  });
  return dotted.replace(NAMED_VERSION, (_, kind, major, minor, free) => {
    if (kind === 'py') versions.push(minor === undefined ? [Number(major)] : [Number(major), Number(minor)]);
    return `${kind}version${free}`;
  });
}
const embedsVersion = (value) => typeof value === 'string' && versionOf(value) === null && stringShape(value, []) !== value;
// A row of `include`, or a value of an axis that is a map, without its versions: the runtime it stands
// for, and the newest version it names.
function shapeOf(entry) {
  if (embedsVersion(entry)) {
    const versions = [];
    const shape = stringShape(entry, versions);
    return { shape: canon(shape), newest: newestOf(versions) };
  }
  if (!isMap(entry)) return { shape: canon(entry), newest: versionOf(entry) };
  const versions = [];
  const shape = Object.fromEntries(Object.entries(entry).map(([key, value]) => {
    if (versionOf(value) !== null) {
      if (flavourOf(value) !== 'pypy') versions.push(versionOf(value));
      return [key, `version ${flavourOf(value)}`];
    }
    if (typeof value !== 'string') return [key, value];
    return [key, stringShape(value, versions)];
  }));
  return { shape: canon(shape), newest: newestOf(versions) };
}
const atLeast = (a, b) => b === null || (a !== null && compareVersions(a, b) >= 0);
// NB-145: versions below the support floor the change raises (requires-python, python_requires).
const belowFloor = (version, floor) => version !== null && floor?.after != null && floor.before != null
  && compareVersions(floor.after, floor.before) > 0 && compareVersions(version, floor.after) < 0;

// A value of an axis of versions that may go: the axis keeps a value of the same flavour at least as new
// as the newest of that flavour it held, or the value is below the floor the change raises.
// NB-411: a pre-release the change adds beside (`3.12-dev`) stands in for nothing, and keeps the other
// values of the axis readable as versions.
function versionMayGo(value, was, now, floor) {
  if (now.length === 0 || !was.every((item) => versionOf(item) !== null) || !now.every((item) => versionOf(item) !== null || isPreRelease(item))) return false;
  if (flavourOf(value) !== 'pypy' && belowFloor(versionOf(value), floor)) return true;
  const same = (items) => items.filter((item) => flavourOf(item) === flavourOf(value)).map(versionOf);
  const kept = newestOf(same(now));
  return kept !== null && compareVersions(kept, newestOf(same(was))) >= 0;
}

// A row that is a map (an include row, or a value of an axis of maps) may go when a row of the same
// runtime stays with a version at least as new, or when every version it names is below the floor the
// change raises.
function rowMayGo(entry, candidates, floor) {
  const { shape, newest } = shapeOf(entry);
  if (newest !== null && belowFloor(newest, floor)) return true;
  return candidates.some((item) => {
    const other = shapeOf(item);
    return other.shape === shape && atLeast(other.newest, newest);
  });
}

// NB-145: include rows moved whole into an axis of maps (the matrix split into that axis and others):
// the axis that holds every include row of the base, or null.
function movedInto(before, after) {
  if (before.include.length === 0 || after.include.length > 0) return null;
  return Object.keys(after.axes).find((axis) => !Object.hasOwn(before.axes, axis)
    && before.include.every((entry) => after.axes[axis].some((value) => canon(value) === canon(entry)))) ?? null;
}

// NB-178: the version of the runtime a value of a matrix gives a `setup-*` action, or null.
function runtimeText(read, value) {
  const item = read.key === null ? value : isMap(value) ? value[read.key] : undefined;
  if (item === undefined || item === null || isMap(item) || Array.isArray(item)) return null;
  return read.text.replace(new RegExp(`\\$\\{\\{\\s*matrix\\.${read.axis.replace(/[-]/g, '\\$&')}${read.key === null ? '' : `\\.${read.key.replace(/[-]/g, '\\$&')}`}\\s*\\}\\}`, 'g'), String(item)).trim();
}
const runtimeVersion = (read, value) => {
  const text = runtimeText(read, value);
  return text === null ? null : versionOf(text);
};

// NB-390: Round 17, track A2. 17 Dec 2026, replay of round 17: a Python library dropped Python 3.7 from
// its matrix in the change that raised `python_requires` of setup.py to 3.8, and stopped, since the floor
// of NB-145 is read from pyproject.toml and setup.cfg only. A support the change declares of itself
// (`python_requires` of setup.py, the lowest `Programming Language :: Python :: 3.<n>` classifier, a range
// of `peerDependencies` for an axis named after the package) is the word of the change (NB-190): rows lost
// only because their version is below the support the change raises, or because a pre-release gave way
// to its release, are settled by the approval of the pull request in mode review, with no record. The
// rows, each with the version and the floor, or null when a row lost is not of that kind.
function rowVersions(axis, entry, runtime) {
  const out = [];
  for (const read of runtime.reads) {
    const item = axis !== null ? (read.axis === axis ? entry : undefined) : isMap(entry) && read.key === null && Object.hasOwn(entry, read.axis) ? entry[read.axis] : undefined;
    const text = item === undefined ? null : runtimeText(read, item);
    if (text !== null) out.push({ kind: read.kind, text });
  }
  const named = axis !== null ? [[axis, entry]] : isMap(entry) ? Object.entries(entry) : [];
  for (const [key, value] of named) if (typeof value === 'string' || typeof value === 'number') out.push({ kind: `peer:${key}`, text: String(value) });
  return out;
}
const raisedFloor = (floor) => floor?.after != null && (floor.before == null || compareVersions(floor.after, floor.before) > 0);
function declaredDrops(lost, before, after, runtime) {
  if (typeof runtime?.declared !== 'function') return null;
  const named = [];
  let below = false;
  for (const row of lost) {
    const axis = /^axis (\S+) (.*)$/.exec(row);
    const entry = axis !== null ? JSON.parse(axis[2]) : row.startsWith('include ') ? before.include.find((item) => `include ${canon(item)}` === row) : undefined;
    if (entry === undefined) return null;
    if (axis !== null && isPreRelease(entry) && (after.axes[axis[1]] ?? []).some((item) => supersedes(entry, item))) {
      named.push(`${axis[1]} ${JSON.stringify(entry)} replaced by its release`);
      continue;
    }
    const found = rowVersions(axis?.[1] ?? null, entry, runtime).map(({ kind, text }) => ({ kind, text, floor: runtime.declared(kind) }))
      .find(({ text, floor }) => versionOf(text) !== null && flavourOf(text) !== 'pypy' && raisedFloor(floor) && compareVersions(versionOf(text), floor.after) < 0);
    if (found === undefined) return null;
    below = true;
    named.push(`${row.replace(/^axis /, '')}: ${found.kind.replace(/^peer:/, '')} ${found.text}, below ${found.floor.after.join('.')}${found.floor.from ? ` (${found.floor.from})` : ''}`);
  }
  return below ? named.join('; ') : null;
}
// NB-410: Round 18, track E1. 17 Dec 2026, an evaluator raised `requires-python` to the newest release
// and cut the matrix to that one version: the rows passed with a note only, since NB-145 and NB-178 let
// a row below the floor go outright. The floor the change raises is its own word (NB-190): every row
// that leaves, by whatever rule, whose version a support floor raised in the same change no longer
// admits, waits for the approval of the pull request, with no record. The rows with the floor, or [].
function raisedDrops(rows, before, runtime) {
  if (typeof runtime?.declared !== 'function') return [];
  const out = [];
  for (const row of rows) {
    const axis = /^axis (\S+) (.*)$/.exec(row);
    const entry = axis !== null ? JSON.parse(axis[2]) : row.startsWith('include ') ? before.include.find((item) => `include ${canon(item)}` === row) : undefined;
    if (entry === undefined) continue;
    const found = rowVersions(axis?.[1] ?? null, entry, runtime).map(({ kind, text }) => ({ kind, text, floor: runtime.declared(kind) }))
      .find(({ text, floor }) => versionOf(text) !== null && flavourOf(text) !== 'pypy' && raisedFloor(floor) && lineBelow(versionOf(text), floor.after));
    if (found !== undefined) out.push({ row, text: `${row.replace(/^axis /, '')}: ${found.kind.replace(/^peer:/, '')} ${found.text}, below ${found.floor.after.join('.')}${found.floor.from ? ` (${found.floor.from})` : ''}` });
  }
  return out;
}
// NB-178: a row that gives a runtime of the tests may go when its version is below the support floor of
// the change. 16 Dec 2026, final replay of round 13: rows moved from Python 3.14 to 3.15 (and 3.14t to
// 3.15t) while 3.10 to 3.14 stayed, and Node 20 and 22 dropped beside 24 in a project with no engines
// floor, stopped, though NB-117 and NB-145 passed both. A floor stated is what the row may not leave
// untested: the row is lost when its version is at or above the floor and no value left gives that
// version or an older one at or above the floor (the floor of the base when the change takes it out).
// Otherwise NB-117 and NB-145 decide (the verdict is null), as they do when the project states no floor.
// When the floor cannot be read at all, a row is lost unless the matrix still gives the same version. `runtime` holds the reads of the job and the
// floor of each runtime; the verdict is null when no read reaches the row.
function runtimeMayGo(row, before, after, runtime) {
  if (runtime === null || runtime.reads.length === 0) return null;
  const axis = /^axis (\S+) (.*)$/.exec(row);
  const entry = axis !== null ? JSON.parse(axis[2]) : row.startsWith('include ') ? before.include.find((item) => `include ${canon(item)}` === row) : undefined;
  if (entry === undefined) return null;
  const reads = runtime.reads.filter((read) => (axis !== null ? read.axis === axis[1] : read.key === null && isMap(entry) && Object.hasOwn(entry, read.axis)));
  const left = (read) => [...(after.axes[read.axis] ?? []), ...after.include.filter((item) => isMap(item) && Object.hasOwn(item, read.axis)).map((item) => item[read.axis])]
    .map((value) => runtimeVersion(read, value)).filter((version) => version !== null);
  const had = (read) => [...(before.axes[read.axis] ?? []), ...before.include.filter((item) => isMap(item) && Object.hasOwn(item, read.axis)).map((item) => item[read.axis])]
    .map((value) => runtimeVersion(read, value)).filter((version) => version !== null);
  const kept = (read) => {
    const version = runtimeVersion(read, axis !== null ? entry : entry[read.axis]);
    if (version === null) return null;
    const floor = runtime.floor(read.kind);
    if (floor === null) return left(read).some((other) => compareVersions(other, version) === 0) ? null : false;
    const stated = floor.after ?? floor.before ?? null;
    if (stated === null) return null;
    if (lineBelow(version, stated)) return true;
    if (left(read).some((other) => !lineBelow(other, stated) && compareVersions(other, version) <= 0)) return null;
    // NB-321: a window of the newest releases that never held the floor moves up: NB-117 decides.
    if (slides(had(read), left(read), stated)) {
      runtime.slid?.push(row);
      return null;
    }
    return false;
  };
  const verdicts = reads.map(kept).filter((verdict) => verdict !== null);
  if (verdicts.length === 0) return null;
  return verdicts.every(Boolean);
}

// NB-411: Round 18, track E1. 17 Dec 2026, replay of round 18: `engines.node` said `^18.19.0 || >=20.5.0`
// and the matrix gave `18`, which setup-node reads as the newest release of 18: the row was read as
// below the floor, so the newest version moved up (22 to 23) stopped as the floor left untested. A
// version is compared with a floor at its own precision: `18` meets 18.19.0, `1.21.x` meets 1.21.3.
const lineBelow = (version, floor) => compareVersions(version, floor.slice(0, version.length)) < 0;

// NB-321: Round 16, track Z1. 17 Dec 2026, replay of round 16: a Go library tested the three newest
// releases of Go (1.18 to 1.20) while go.mod said `go 1.16`, moved them to 1.19 to 1.21, and stopped
// under NB-178, which keeps the oldest supported version tested: here the base never tested it. A
// version at or above the floor may leave when no value of the base gave the floor itself or anything
// older (every one was newer than the floor), and the change gives at least as many versions, its newest
// at least as new. A floor the base tested stays held: a version dropped while the floor names it stops.
function slides(was, now, floor) {
  const newest = (versions) => [...versions].sort(compareVersions).at(-1) ?? null;
  return was.length > 0 && was.every((version) => compareVersions(version, floor) > 0) && now.length >= was.length && compareVersions(newest(now), newest(was)) >= 0;
}

// NB-322: Round 16, track Z1. 17 Dec 2026, replay of round 16: a JavaScript library dropped a matrix of
// one Node version (`node-version: [20.x]`, read by `actions/setup-node` as `${{ matrix.node-version }}`)
// and wrote `node-version: 24` in the setup step, and stopped as a matrix entry removed. An axis the
// change takes out, whose every read by a `setup-*` action in the base was exactly `${{ matrix.<axis> }}`,
// and which no part of the job of the change still reads, is read as if it held the versions the setup
// steps of that runtime now write in place: NB-117, NB-145 and NB-178 then judge the move.
function inlinedAxes(before, after, runtime) {
  if (runtime?.after === undefined || runtime.reads.length === 0) return null;
  const axes = {};
  for (const axis of Object.keys(before.axes).filter((name) => !Object.hasOwn(after.axes, name))) {
    const reads = runtime.reads.filter((read) => read.axis === axis);
    if (reads.length === 0 || !reads.every((read) => read.key === null && /^\$\{\{\s*matrix\.[\w-]+\s*\}\}$/.test(read.text.trim()))) continue;
    if (new RegExp(`\\bmatrix\\.${axis.replace(/[-]/g, '\\$&')}\\b`).test(runtime.after.text)) continue;
    const kinds = new Set(reads.map((read) => read.kind));
    const written = runtime.after.setups.map((entry) => /^(\S+) (.*)$/.exec(entry)).filter((found) => found !== null && kinds.has(found[1]) && !found[2].includes('${{')).map((found) => found[2]);
    if (written.length === 0 || !written.every((value) => versionOf(value) !== null)) continue;
    axes[axis] = written;
  }
  return Object.keys(axes).length === 0 ? null : axes;
}

// NB-283: Round 15, track V. 16 Dec 2026, replay of round 15: a project dropped `python-version` from
// the rows of its matrix once uv ran tox, since tox takes the interpreter from the name of the
// environment, and stopped. A row of `include` may lose the keys a setup action read as the version of
// Python when a row added in its place holds every other key the same, and a step of the job in the
// change runs `tox -e ${{ matrix.<key> }}` where that key of the row names one environment (one name, no
// list) with a factor of that very version (`py310` for 3.10, `py314t` for 3.14t). tox then runs that
// environment on that interpreter or fails: one environment selected whose interpreter is missing is no
// success. A row whose environment names no version (`mypy`) keeps the stop.
const TOX_ENV_KEY = /(?<![\w./-])tox(?:[ \t]+(?:run|r))?(?:[ \t]+-[^\s]+)*?[ \t]+(?:-e|--env)(?:[ \t]+|=)\$\{\{\s*matrix\.([\w-]+)\s*\}\}(?![^\s])/g;
export const toxKeysOf = (job) => new Set(job.steps.filter((step) => typeof step.run === 'string' && toolOf(step.command) === 'tox').flatMap((step) => [...step.run.matchAll(TOX_ENV_KEY)].map((found) => found[1])));
function toxPicks(row, before, after, runtime) {
  if (runtime === null || !row.startsWith('include ') || (runtime.toxKeys?.size ?? 0) === 0) return false;
  const entry = before.include.find((item) => `include ${canon(item)}` === row);
  if (!isMap(entry)) return false;
  const dropped = runtime.reads.filter((read) => read.kind === 'python' && read.key === null && Object.hasOwn(entry, read.axis)).map((read) => read.axis);
  const kept = Object.keys(entry).filter((key) => !dropped.includes(key));
  if (dropped.length === 0) return false;
  const next = after.include.find((item) => isMap(item) && dropped.every((key) => !Object.hasOwn(item, key)) && canon(Object.keys(item).sort()) === canon(kept.sort())
    && kept.every((key) => canon(item[key]) === canon(entry[key])));
  if (next === undefined) return false;
  const names = [...runtime.toxKeys].map((key) => next[key]).filter((name) => typeof name === 'string' && /^[\w.-]+$/.test(name));
  return dropped.every((key) => versionOf(entry[key]) !== null && names.some((name) => name.split('-').some((factor) => versionOf(factor) !== null
    && flavourOf(factor) === flavourOf(entry[key]) && compareVersions(versionOf(factor), versionOf(entry[key])) === 0)));
}

// NB-325: Round 16, track Z1. 17 Dec 2026, replay of round 16: a row of include that ran `tox -e
// ${{ matrix.tox }}` with `tox: py312` was given `tox: py312,py312-trio`, an environment added to the
// same run, and stopped as a row removed. A row of include replaced by a row added with the same keys,
// every value the same but one that a step of the job passes to `tox -e` (or `tox run -e`), where that
// value is a list of environments that keeps each of the old one, passes: tox runs every environment it
// ran, and fails when any one does.
const toxList = (value) => (typeof value === 'string' && /^[\w.-]+(?:,[\w.-]+)*$/.test(value.trim()) ? value.trim().split(',') : null);
function toxGrows(row, before, after, runtime) {
  if (runtime === null || !row.startsWith('include ') || (runtime.toxKeys?.size ?? 0) === 0) return null;
  const entry = before.include.find((item) => `include ${canon(item)}` === row);
  if (!isMap(entry)) return null;
  const fresh = after.include.filter((item) => isMap(item) && !before.include.some((old) => canon(old) === canon(item)));
  return fresh.find((item) => {
    const keys = Object.keys(entry);
    if (canon(keys.sort()) !== canon(Object.keys(item).sort())) return false;
    const moved = keys.filter((key) => canon(entry[key]) !== canon(item[key]));
    if (moved.length !== 1 || !runtime.toxKeys.has(moved[0])) return false;
    const [was, now] = [toxList(entry[moved[0]]), toxList(item[moved[0]])];
    return was !== null && now !== null && now.length > was.length && was.every((name) => now.includes(name));
  }) ?? null;
}

function mayGo(row, before, after, floor, rename = null, runtime = null) {
  const grown = toxGrows(row, before, after, runtime);
  if (grown !== null) {
    runtime.grown.push(`${row.replace(/^include /, '')} → ${canon(grown)}`);
    return true;
  }
  if (toxPicks(row, before, after, runtime)) {
    runtime.picked.push(row);
    return true;
  }
  const settled = runtimeMayGo(row, before, after, runtime);
  if (settled !== null) {
    if (!settled) runtime.lost.push(row);
    return settled;
  }
  const axis = /^axis (\S+) (.*)$/.exec(row);
  if (axis !== null) {
    const [was, now] = [before.axes[axis[1]] ?? [], after.axes[axis[1]] ?? []];
    const value = JSON.parse(axis[2]);
    if (typeof value === 'string' && rename?.tags != null && rename.axes.has(axis[1])) {
      const to = tagRename(value, was, now, rename.tags, rename.done.map(([, item]) => item));
      if (to !== null) {
        rename.done.push([value, to]);
        return true;
      }
    }
    if (isMap(value) || embedsVersion(value)) return rowMayGo(value, now, floor);
    return versionMayGo(value, was, now, floor);
  }
  if (row.startsWith('include ')) {
    const entry = before.include.find((item) => `include ${canon(item)}` === row);
    const into = movedInto(before, after);
    if (into !== null) return true;
    return rowMayGo(entry, after.include, floor);
  }
  return false;
}

// NB-280: the pre-releases that left the matrix, each with the value that replaces it: a later build of
// its line, or its release. A row of `include` is replaced by a row added with the same keys, every value
// the same but pre-releases replaced that way. Only when every row that left holds a pre-release (no
// stable version left the matrix) and nothing else of the job changed; otherwise none, and NB-117 decides.
function preReleaseSwaps(gone, before, after, jobSame) {
  const swaps = new Map();
  const entryOf = (row) => before.include.find((item) => `include ${canon(item)}` === row);
  const preRow = (row) => {
    const axis = /^axis (\S+) (.*)$/.exec(row);
    if (axis !== null) return isPreRelease(JSON.parse(axis[2]));
    const entry = row.startsWith('include ') ? entryOf(row) : undefined;
    return isMap(entry) && Object.values(entry).some(isPreRelease);
  };
  if (!jobSame || gone.length === 0 || !gone.every(preRow)) return swaps;
  const fresh = after.include.filter((item) => !before.include.some((old) => canon(old) === canon(item)));
  const replaces = (entry, item) => isMap(item) && canon(Object.keys(entry).sort()) === canon(Object.keys(item).sort())
    && Object.keys(entry).every((key) => canon(entry[key]) === canon(item[key]) || supersedes(entry[key], item[key]));
  for (const row of gone) {
    const axis = /^axis (\S+) (.*)$/.exec(row);
    const value = axis === null ? entryOf(row) : JSON.parse(axis[2]);
    const next = axis === null ? fresh.find((item) => replaces(value, item)) : (after.axes[axis[1]] ?? []).find((item) => supersedes(value, item));
    if (next !== undefined) swaps.set(row, `${axis === null ? canon(value) : value} → ${axis === null ? canon(next) : next}`);
  }
  return swaps;
}

function matrixChange(was, now, where, out, floor = null, tags = null, runtimes = null, jobSame = false) {
  const [before, after] = [matrixRows(was), matrixRows(now)];
  const rename = tags === null ? null : { ...tags, done: [] };
  const runtime = runtimes === null ? null : { ...runtimes, lost: [], picked: [], slid: [], grown: [] };
  if (before.rows === null || after.rows === null) {
    if (canon(was) !== canon(now)) out.loosened.push(`${where}: the strategy changed`);
    return null;
  }
  const gone = before.rows.filter((row) => !row.startsWith('exclude ') && !after.rows.includes(row));
  const swaps = preReleaseSwaps(gone, before, after, jobSame);
  // NB-322: an axis taken out and written in place in the setup steps.
  const inlined = inlinedAxes(before, after, runtime);
  const judged = inlined === null ? after : { ...after, axes: { ...after.axes, ...inlined } };
  const lost = gone.filter((row) => !swaps.has(row) && !mayGo(row, before, judged, floor, rename, runtime));
  if (inlined !== null) out.stricter.push(`${where}: ${Object.entries(inlined).map(([axis, values]) => `the axis ${axis} (${before.axes[axis].join(', ')}) taken out of the matrix, its version written in the setup step (${values.join(', ')})`).join('; ')}`);
  if ((runtime?.slid.length ?? 0) > 0 && lost.length === 0) out.stricter.push(`${where}: the tested versions moved up, the base having tested none at or below the support floor either (${runtime.slid.map((row) => row.replace(/^axis /, '')).join('; ')})`);
  // NB-383: an exclude entry added that matches no combination the base ran removes only new ones.
  const fresh = after.rows.filter((row) => row.startsWith('exclude ') && !before.rows.includes(row));
  const onlyNew = fresh.filter((row) => excludesOnlyNew(JSON.parse(row.slice('exclude '.length)), was));
  const excluded = fresh.filter((row) => !onlyNew.includes(row));
  if (onlyNew.length > 0 && excluded.length === 0) out.stricter.push(`${where}: exclude entries added that match no combination the base ran (${onlyNew.map((row) => row.slice('exclude '.length)).join('; ')})`);
  const into = movedInto(before, after);
  const plain = lost.filter((row) => !(runtime?.lost ?? []).includes(row));
  // NB-390: rows below the support the change declares, for the approval of the pull request.
  const declared = excluded.length === 0 && lost.length > 0 ? declaredDrops(lost, before, after, runtime) : null;
  if (declared !== null) out.narrow.push(`${where}: matrix entries removed below the support the change declares (${declared})`);
  // NB-410: rows that passed, below a floor the same change raises, wait for the approval all the same.
  const raisedRows = raisedDrops(gone.filter((row) => !lost.includes(row) && !swaps.has(row)), before, runtime);
  if (raisedRows.length > 0) out.narrow.push(`${where}: matrix entries removed below the support the change declares (${raisedRows.map((item) => item.text).join('; ')})`);
  if (declared === null && (plain.length > 0 || excluded.length > 0)) out.loosened.push(`${where}: matrix entries removed (${[...plain, ...excluded].map((row) => row.replace(/^axis /, '')).join('; ')})`);
  if (declared === null && runtime !== null && runtime.lost.length > 0) out.loosened.push(`${where}: matrix entries removed that give the tests a version of their runtime through a setup action, with the support floor not raised past them (${runtime.lost.map((row) => row.replace(/^axis /, '')).join('; ')})`);
  else if (declared === null && into !== null) out.stricter.push(`${where}: the include rows moved into the axis ${into}, every one of them kept`);
  else if (declared === null && gone.length > raisedRows.length + (rename?.done.length ?? 0) + swaps.size + (runtime?.picked.length ?? 0) + (runtime?.grown.length ?? 0)) out.stricter.push(`${where}: matrix rows replaced by newer versions of the same runtime, or below the support floor the change raises`);
  if (lost.length === 0 && excluded.length === 0 && (runtime?.grown.length ?? 0) > 0) out.stricter.push(`${where}: tox environments added to the list a row runs, every one it ran kept (${runtime.grown.join('; ')})`);
  if (lost.length === 0 && excluded.length === 0 && (runtime?.picked.length ?? 0) > 0) out.stricter.push(`${where}: the Python version of a row dropped where tox takes it from the one environment the row runs (${runtime.picked.map((row) => row.replace(/^include /, '')).join('; ')})`);
  if (lost.length === 0 && excluded.length === 0 && swaps.size > 0) out.stricter.push(`${where}: pre-releases in the matrix replaced by a later build of their line or by its release, no stable version removed and the rest of the job unchanged (${[...swaps.values()].join(', ')})`);
  if (lost.length === 0 && excluded.length === 0 && rename !== null && rename.done.length > 0) out.stricter.push(`${where}: a build tag renamed in the matrix as in the build constraints (${rename.done.map(([from, to]) => `${from} → ${to}`).join(', ')})`);
  const added = after.rows.filter((row) => !row.startsWith('exclude ') && !before.rows.includes(row));
  if (added.length > 0) out.stricter.push(`${where}: matrix entries added`);
  return { into, before: before.axes, after: after.axes };
}

// NB-145: a job whose include rows moved into the axis `into` reads `matrix.<into>.<key>` where it read
// `matrix.<key>`: its strings are read back the old way before they are compared.
function readBack(value, into) {
  if (typeof value === 'string') return value.replace(new RegExp(`\\bmatrix\\.${into.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')}\\.`, 'g'), 'matrix.');
  if (Array.isArray(value)) return value.map((item) => readBack(item, into));
  if (isMap(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, readBack(item, into)]));
  return value;
}
// The other axes the split added may not be read by a test step of the job.
function readsAxes(job, axes) {
  const text = JSON.stringify(job.steps.filter((step) => step.command !== null));
  return axes.some((axis) => new RegExp(`\\bmatrix\\.${axis.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')}\\b`).test(text));
}

// NB-111: the settings of the environment that the test runners read.
// NB-146: a variable named for a version, set to an axis of the matrix that the base holds unchanged, is
// the value the matrix already gives; the matrix is judged on its own (NB-117, NB-145).
const VERSION_ENV = /^(?:PYTHON|PYTHON_VERSION|PY_VERSION|NODE_VERSION|GO_VERSION|RUST_VERSION)$/;
const MATRIX_VALUE = /^\$\{\{\s*matrix\.([\w-]+)\s*\}\}$/;
function fromMatrix(key, value, matrix) {
  const found = VERSION_ENV.test(key) && typeof value === 'string' ? MATRIX_VALUE.exec(value.trim()) : null;
  if (found === null || matrix === null) return false;
  const [was, now] = [matrix.before?.[found[1]], matrix.after?.[found[1]]];
  return was !== undefined && now !== undefined && canon(was) === canon(now);
}
export const RUNNER_ENV = /^(?:CI|NODE_OPTIONS|NODE_ENV|NODE_V8_COVERAGE|PYTEST_\w*|PYTHON\w*|PY_\w*|JEST_\w*|VITEST\w*|VITE_\w*|COVERAGE_\w*|MYPY\w*|RUFF_\w*|ESLINT\w*|TS_NODE_\w*|TSC_\w*|GO\w*|CGO_\w*|CARGO_\w*|RUST\w*|TOX\w*|NOX\w*|SKIP\w*|NPM_CONFIG_\w*|PNPM_\w*|YARN_\w*|GOLANGCI_\w*|BIOME_\w*|OXLINT\w*)$/i;
// NB-146: a key renamed with its value kept, where the script now reads the new name and no longer the
// old one, is the same setting.
const readsVariable = (run, name) => typeof run === 'string' && new RegExp(`\\$(?:\\{${name}\\}|${name}(?![\\w]))`).test(run);
function envRenames(was, now, keys, runs) {
  if (runs === null) return [];
  const gone = keys.filter((key) => Object.hasOwn(was, key) && !Object.hasOwn(now, key));
  const fresh = keys.filter((key) => Object.hasOwn(now, key) && !Object.hasOwn(was, key));
  const pairs = [];
  for (const old of gone) {
    const next = fresh.find((key) => canon(now[key]) === canon(was[old]) && !pairs.some(([, taken]) => taken === key));
    if (next !== undefined && readsVariable(runs.after, next) && !readsVariable(runs.after, old) && readsVariable(runs.before, old)) pairs.push([old, next]);
  }
  return pairs;
}
// NB-181: Round 13, track N. 16 Dec 2026, replay of round 12: `GO111MODULE: off` dropped beside a Go
// version added stopped, though the tests then build in module mode, the default since Go 1.16, as go.mod
// says. Module mode reads the same packages; a build that cannot resolve them fails, it does not pass.
// NB-384: Round 17, track A2. 17 Dec 2026, replay of round 17: `GOTOOLCHAIN: local` set for a whole
// workflow stopped as a setting of the runner changed. It keeps the go command on the toolchain the setup
// step installed, never switching to another that go.mod asks for: the tests run on the version the
// matrix names, or fail.
const toLocalToolchain = (key, was, now) => key === 'GOTOOLCHAIN' && String(now ?? '').trim() === 'local' && (was === undefined || ['auto', 'local+auto'].includes(String(was).trim()));
const toModules = (key, was, now) => key === 'GO111MODULE' && String(was ?? '').trim().toLowerCase() === 'off' && (now === undefined || ['on', 'auto'].includes(String(now).trim().toLowerCase()));
function envChange(was, now, where, out, every, matrix = null, runs = null) {
  const keys = [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((key) => canon(was[key] ?? null) !== canon(now[key] ?? null));
  const renamed = envRenames(was, now, keys, runs);
  const settled = new Set(renamed.flat());
  for (const key of keys) if (!settled.has(key) && Object.hasOwn(now, key) && fromMatrix(key, now[key], matrix)) settled.add(key);
  const modules = keys.filter((key) => !settled.has(key) && toModules(key, was[key], now[key]));
  for (const key of modules) settled.add(key);
  const local = keys.filter((key) => !settled.has(key) && toLocalToolchain(key, was[key], now[key]));
  for (const key of local) settled.add(key);
  const judged = (every ? keys : keys.filter((key) => RUNNER_ENV.test(key))).filter((key) => !settled.has(key));
  if (judged.length > 0) out.loosened.push(`${where} changed (${judged.sort().join(', ')})`);
  for (const [old, next] of renamed) out.stricter.push(`${where}: ${old} renamed ${next}, its value kept`);
  for (const key of modules) out.stricter.push(`${where}: ${key} ${JSON.stringify(was[key])} → ${JSON.stringify(now[key] ?? null)}, so go builds in module mode as go.mod says`);
  for (const key of local) out.stricter.push(`${where}: ${key} set to local, so go runs the toolchain the setup step installs and fetches no other`);
  for (const key of keys.filter((name) => settled.has(name) && !renamed.flat().includes(name) && !modules.includes(name) && !local.includes(name))) out.stricter.push(`${where}: ${key} set to an axis of the matrix the base holds unchanged`);
}

// NB-118: golangci-lint-action told to pass whatever it finds, or to look at new issues only.
const NEUTRAL_INPUTS = ['version', 'args', 'skip-cache', 'skip-save-cache', 'cache-invalidation-interval', 'install-mode', 'github-token', 'problem-matchers', 'verify'];
// NB-418: Round 18, track E1. 17 Dec 2026, replay of round 18: the lint action was used only to install
// golangci-lint (`args: --version`, the lint run by a later `make lint`), its args moved to `--help`, and
// stopped. Args of the base that only print (`--version`, `--help`, `-h`) make the action check nothing,
// so no change of them loosens a check: it passes with a note.
const PRINTS_ONLY = new Set(['--version', '--help', '-h']);
function actionChange(was, now, where, out) {
  const printed = String(was.args ?? '').trim().split(/\s+/).filter(Boolean);
  if (printed.length > 0 && printed.every((word) => PRINTS_ONLY.has(word)) && canon(was.args) !== canon(now.args ?? null)) {
    out.stricter.push(`${where}: args ${printed.join(' ')} → ${String(now.args ?? '').trim() || 'unset'}, where the base only printed and checked nothing`);
    was = { ...was, args: now.args };
  }
  const flags = argsChange(was.args, now.args);
  for (const text of flags.loosened) out.loosened.push(`${where}: args ${text}`);
  for (const text of flags.stricter) out.stricter.push(`${where}: args ${text}`);
  if (truthy(now['only-new-issues'] ?? null) && !truthy(was['only-new-issues'] ?? null)) out.loosened.push(`${where}: only-new-issues: true, which reports only what the change adds`);
  const keys = [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((key) => !NEUTRAL_INPUTS.includes(key) && key !== 'only-new-issues' && canon(was[key] ?? null) !== canon(now[key] ?? null));
  if (keys.length > 0) out.loosened.push(`${where}: its inputs changed (${keys.sort().join(', ')})`);
}

// NB-154: a condition on the name of the event that holds for every event the base was triggered by.
// 16 Dec 2026, round 10 replay: a release workflow gained a manual trigger and put each of its jobs
// under `if: github.event_name == 'push'`, push being its only trigger before, and stopped.
const EVENT_TEST = /^(?:\$\{\{\s*)?github\.event_name\s*(==|!=)\s*(['"])([\w-]+)\2(?:\s*\}\})?$/;
function trueOnEvery(condition, events) {
  if (typeof condition !== 'string' || events === null || events.length === 0) return false;
  const found = EVENT_TEST.exec(condition.trim());
  if (found === null) return false;
  return found[1] === '==' ? events.every((event) => event === found[3]) : !events.includes(found[3]);
}

// The fields of a step or a job that decide whether it runs and whether its failure counts. `events`
// are the triggers of the base file.
function fieldsChange(was, now, where, out, fields, events = null) {
  // A condition removed runs the step or job in every case: stricter (attrs, round 9 replay).
  if ((now.if ?? null) === null && (was.if ?? null) !== null) out.stricter.push(`${where}: its if: removed`);
  else if ((was.if ?? null) === null && trueOnEvery(now.if, events)) out.stricter.push(`${where}: its if: added, true on every event that triggered the file before`);
  else if (canon(was.if) !== canon(now.if)) out.loosened.push(`${where}: its if: changed (${JSON.stringify(was.if)} → ${JSON.stringify(now.if)})`);
  if (softened(was['continue-on-error'], now['continue-on-error'])) out.loosened.push(`${where}: continue-on-error: ${JSON.stringify(now['continue-on-error'])}`);
  else if (canon(was['continue-on-error']) !== canon(now['continue-on-error'])) out.stricter.push(`${where}: continue-on-error removed`);
  const timeout = timeoutLoosened(was['timeout-minutes'], now['timeout-minutes']);
  if (timeout === 'loosened') out.loosened.push(`${where}: timeout-minutes ${JSON.stringify(was['timeout-minutes'])} → ${JSON.stringify(now['timeout-minutes'])}`);
  if (timeout === 'stricter') out.stricter.push(`${where}: timeout-minutes lowered`);
  for (const field of fields) {
    if (canon(was[field]) === canon(now[field])) continue;
    if (field === 'shell' && anyShellRuns(was, now)) out.stricter.push(`${where}: its run shell changed (${JSON.stringify(was.shell)} → ${JSON.stringify(now.shell)}), where each test step it runs is one command of plain words, which every shell runs alike`);
    else out.loosened.push(`${where}: its ${field === 'shell' ? 'run shell' : field} changed`);
  }
}

// NB-386: Round 17, track A2. 17 Dec 2026, replay of round 17: a job that ran `go test -race -v ./...`
// on Linux and Windows was given `defaults: run: shell: bash`, and stopped as its run shell changed. A
// script of one line of plain words (letters, digits and `-_./:,+`, an `=` past the first word) is read
// the same by bash, sh, PowerShell and cmd: each runs that program with those arguments and returns its
// exit code. The shell of a job, or of a step, may change between those shells (or the default of the
// runner) when every test step that takes it runs such a script.
const PLAIN_SHELLS = ['bash', 'sh', 'pwsh', 'powershell', 'cmd'];
const PLAIN_LINE = /^[\w./:,+-]+(?:[ \t]+[\w./:,=+-]+)*$/;
function anyShellRuns(was, now) {
  if (![was.shell, now.shell].every((shell) => shell === null || PLAIN_SHELLS.includes(String(shell).trim()))) return false;
  const runs = Array.isArray(now.steps) ? [...was.steps, ...now.steps].filter((step) => step.command !== null && step.shell === null).map((step) => step.run) : [was.run, now.run];
  return runs.every((run) => run === null || (typeof run === 'string' && PLAIN_LINE.test(run)));
}

// The steps of the base job that the judge reads, each matched to a step of the change with the same
// script; what is left over was removed or changed. NB-110: a script rewritten is read around its
// command; NB-111: the env of a test step is judged whole.
// NB-195: whether the shell of a step stops at the first command that fails: the default shell of a
// Linux or macOS runner (bash -e), `bash` and `sh` as GitHub runs them (with -e), or a custom shell whose
// options hold `e`. `bash {0}` and PowerShell, the default on Windows, do not.
function stopsOnFailure(shell, windows) {
  if (shell === null) return !windows;
  const text = String(shell).trim();
  if (text === 'bash' || text === 'sh') return true;
  return /^(?:bash|sh)\s+(?:-[A-Za-z]*e[A-Za-z]*\s+)*-[A-Za-z]*e[A-Za-z]*\b.*\{0\}\s*$/.test(text) || /^(?:bash|sh)\b(?:\s+--?[\w-]+)*\s+-[A-Za-z]*e[A-Za-z]*\b/.test(text);
}
function stepsChange(id, was, now, out, context, matrix = null, events = null) {
  const left = [...now.steps];
  const before = out.loosened.length;
  const rewritten = [];
  for (const step of was.steps.filter((candidate) => candidate.command !== null)) {
    const where = `job ${id}, the step that runs "${step.command}"`;
    // The same script first; else a step that still runs the same command, with its script rewritten.
    let at = step.run === null ? -1 : left.findIndex((candidate) => candidate.run === step.run);
    if (at < 0) at = left.findIndex((candidate) => candidate.command === step.command);
    // NB-282: else a step that runs the same tool through another launcher (`python -m tox` and `uv run
    // tox`), where the setup steps of the job give their runtimes the same versions on both sides.
    let launched = null;
    if (at < 0 && step.run !== null && toolOf(step.command) !== null && was.setups === now.setups) {
      at = left.findIndex((candidate) => candidate.run !== null && toolOf(candidate.command) === toolOf(step.command));
      if (at >= 0) {
        launched = toolOf(step.command);
        out.stricter.push(`${where}: runs ${launched} through another launcher ("${left[at].command}"), the setup steps giving the same versions`);
      }
    }
    // NB-326: else a step whose script runs the same commands through a wrapper that only formats or launches them.
    if (at < 0 && step.run !== null && was.setups === now.setups) {
      const plain = unwrapped(step.run);
      at = left.findIndex((candidate) => candidate.run !== null && unwrapped(candidate.run) === plain);
      if (at >= 0) {
        out.stricter.push(`${where}: runs the same commands through a wrapper ("${left[at].run.split('\n').find((line) => !plain.split('\n').includes(line.trim())) ?? left[at].run}")`);
        left[at] = { ...left[at], run: step.run, command: step.command };
      }
    }
    let moved = null;
    if (at < 0 && step.run !== null) {
      at = left.findIndex((candidate) => (moved = targetsMoved(step.run, candidate.run, context)) !== null);
      if (at >= 0) out.stricter.push(`${where}: makes ${moved.map(([from, to]) => `${to} in place of ${from}`).join(', ')}, the same recipe and prerequisites under another name`);
    }
    // NB-414: else steps of the change that, read through the scripts they call, run every command it ran.
    if (at < 0 && step.run !== null) {
      const split = splitSteps(step, left, now, context);
      if (split !== null) {
        out.stricter.push(`${where}: its commands run by ${split.picked.map((item) => `"${item.run}"`).join(', ')}, read through the scripts they call${split.added.length > 0 ? `, which add ${split.added.join(', ')}` : ''}`);
        // The steps stay for the other steps of the base: one of them may run the same script.
        continue;
      }
    }
    if (at < 0) {
      out.loosened.push(`${where}: removed, or changed so that it runs something else`);
      continue;
    }
    let next = left[at];
    const through = matrixThroughEnv(step, next);
    if (through !== null) {
      out.stricter.push(`${where}: ${through.keys.join(', ')} set in its env to the value of the matrix its script read in place`);
      next = { ...next, run: through.run, env: through.env };
    }
    if (moved !== null) {
      envChange(step.env, next.env, `${where}: its env`, out, true, matrix, { before: step.run, after: next.run });
      fieldsChange(step, next, where, out, ['shell', 'working-directory'], events);
      left.splice(at, 1);
      continue;
    }
    if (step.with !== null) actionChange(step.with, next.with ?? {}, where, out);
    else if (next.run !== step.run) {
      if (escapes(next.run) && !escapes(step.run)) out.loosened.push(`${where}: made to pass whatever happens`);
      const found = rewriteChange(step.run, next.run, launched ?? step.command, context, next['working-directory'] ?? now.dir, { errexit: stopsOnFailure(next.shell ?? now.shell, now.windows) });
      for (const text of found.loosened) out.loosened.push(`${where}: ${text}`);
      for (const text of found.stricter) out.stricter.push(`${where}: ${text}`);
      rewritten.push(step.command);
    }
    envChange(step.env, next.env, `${where}: its env`, out, true, matrix, { before: step.run, after: next.run });
    fieldsChange(step, next, where, out, ['shell', 'working-directory'], events);
    left.splice(at, 1);
  }
  if (out.loosened.length > before) return;
  if (rewritten.length > 0) out.stricter.push(`job ${id}: the script of the step that runs ${sortedList(rewritten)} rewritten, the command kept`);
  if (left.some((step) => step.command !== null && !was.steps.some((old) => old.run === step.run && old.command === step.command))) out.stricter.push(`job ${id}: test steps added`);
}

// NB-414: the steps of the change, each run with no condition, no failure allowed, the same shell and
// the same directory as `step`, that between them run every command `step` ran, read through the
// scripts of package.json on each side; with the checks they add. Null when none do.
function splitSteps(step, left, now, context) {
  if (typeof context?.stepLeaves !== 'function') return null;
  const dir = step['working-directory'] ?? now.dir;
  const need = context.stepLeaves('base', dir, step.run);
  if (need === null || need.length === 0) return null;
  const picked = [];
  const got = [];
  for (const candidate of left) {
    if (candidate.run === null || candidate.if !== null || truthy(candidate['continue-on-error'] ?? false) || canon(candidate.shell) !== canon(step.shell)
      || (candidate['working-directory'] ?? now.dir) !== dir) continue;
    const leaves = context.stepLeaves('now', dir, candidate.run);
    if (leaves === null || !leaves.some((part) => need.includes(part))) continue;
    picked.push(candidate);
    got.push(...leaves);
  }
  const added = picked.length === 0 ? null : leavesKept(need, got);
  return added === null ? null : { picked, added: [...new Set(added)] };
}

// NB-287: Round 15, track V. 16 Dec 2026, replay of round 15: a step that wrote `react@${{ matrix.react
// }}` in its script was given `env: REACT_VER: ${{ matrix.react }}` and wrote `react@$REACT_VER`, which
// GitHub's hardening guide asks for, and stopped on its env. A variable new in the env of a step, set to
// exactly a value of the matrix (`${{ matrix.<name> }}`), named outside the settings a runner reads
// (NB-111), and read by the script of the change where the script of the base read nothing of that name,
// is put back in its place: the script is then compared as written that way, and the variable leaves the
// env. Anything else the script changed is judged as before. Returns the script and env so read, or null.
const MATRIX_EXPRESSION = /^\$\{\{\s*matrix\.[\w.-]+\s*\}\}$/;
function matrixThroughEnv(step, next) {
  if (typeof next.run !== 'string' || typeof step.run !== 'string') return null;
  const keys = Object.keys(next.env).filter((key) => !Object.hasOwn(step.env, key) && typeof next.env[key] === 'string'
    && MATRIX_EXPRESSION.test(next.env[key].trim()) && !RUNNER_ENV.test(key) && /^[A-Za-z_]\w*$/.test(key)
    && readsVariable(next.run, key) && !readsVariable(step.run, key));
  if (keys.length === 0) return null;
  let run = next.run;
  for (const key of keys) run = run.replace(new RegExp(`\\$(?:\\{${key}\\}|${key}(?!\\w))`, 'g'), () => next.env[key].trim());
  return { keys, run, env: Object.fromEntries(Object.entries(next.env).filter(([key]) => !keys.includes(key))) };
}

// NB-182: a step whose script differs from the one of the base only in the targets make is asked for,
// each renamed in every Makefile of the base that held it with the same recipe and prerequisites: the
// pairs, or null.
function targetsMoved(was, now, context) {
  if (typeof now !== 'string' || context?.makeMoved === undefined) return null;
  const [before, after] = [was.split(/(\s+)/), now.split(/(\s+)/)];
  if (before.length !== after.length) return null;
  const made = new Set(context.makeTargetsIn(was));
  const pairs = before.map((word, at) => [word, after[at]]).filter(([from, to]) => from !== to);
  if (pairs.length === 0 || !pairs.every(([from, to]) => made.has(from) && context.makeMoved(from, to))) return null;
  return pairs;
}

const sortedList = (items) => [...new Set(items)].map((item) => `"${item}"`).join(', ');

// A job of the base that is gone, matched to a job new in the change that runs at least the same
// commands: a job renamed is the same job.
// NB-412: Round 18, track E1. 17 Dec 2026, replay of round 18: two jobs that both ran tox were renamed in
// one change, and the second was matched to the first new job that ran tox, already taken by the first:
// its lint step read as gone. A job taken by another is no candidate, and a new job whose steps run
// every script of the old one, word for word, comes before one that only runs the same tools.
function renamedJob(was, before, after, taken = new Set()) {
  const judged = was.steps.filter((step) => step.command !== null);
  const fresh = Object.keys(after.jobs).filter((id) => before.jobs[id] === undefined && !taken.has(id));
  const fits = (id) => (was.uses === null
    ? judged.every(({ command }) => after.jobs[id].steps.some((step) => step.command === command))
    : after.jobs[id].uses === was.uses);
  const same = (id) => was.uses === null && judged.every(({ run, command }) => after.jobs[id].steps.some((step) => step.command === command && step.run === run));
  return fresh.find((id) => fits(id) && same(id)) ?? fresh.find(fits) ?? null;
}

// NB-154: the events of a workflow that run it with no change to judge: on a schedule, or by hand.
const OFFLINE = ['schedule', 'workflow_dispatch'];
// NB-154: a workflow with no test step that ran on pull requests, kept in the change, no longer does.
// 16 Dec 2026, round 11: once the reader read a matrix over lines, a workflow that built every example
// on pull requests and lost its `pull_request` trigger passed; a check of pull requests may be required.
const PR_EVENTS = ['pull_request', 'pull_request_target', 'merge_group'];
function prChecksDropped(before, after, out) {
  const runs = Object.values(before.jobs).some((job) => job.steps.some((step) => step.run !== null));
  const kept = Object.keys(after.jobs).length > 0;
  if (!runs || !kept) return;
  for (const event of PR_EVENTS.filter((name) => Object.hasOwn(before.on, name) && !Object.hasOwn(after.on, name))) {
    out.loosened.push(`on: ${event} removed, so the steps this workflow ran on pull requests no longer run there`);
  }
}

// NB-154: how a filter of an event moved. A list that grows (`branches`, `paths`, `tags`, `types`) or
// an `-ignore` list that shrinks runs the workflow in more cases; an exclusion (`!`) added, an entry
// removed, a filter added where there was none, or a `types` list set or dropped, is a narrowing.
const IGNORES = (key) => key.endsWith('-ignore');
function listMove(key, was, now) {
  if (canon(was) === canon(now)) return 'same';
  if (key === 'types' && (was === null || now === null)) return 'narrowed';
  if (was === null) return 'narrowed';
  if (now === null) return 'widened';
  const [before, after] = [asList(was), asList(now)];
  const [positiveWas, positiveNow] = [before.filter((item) => !item.startsWith('!')), after.filter((item) => !item.startsWith('!'))];
  const [negativeWas, negativeNow] = [before.filter((item) => item.startsWith('!')), after.filter((item) => item.startsWith('!'))];
  if (IGNORES(key)) return after.every((item) => before.includes(item)) ? 'widened' : 'narrowed';
  const grows = positiveWas.every((item) => positiveNow.includes(item)) && negativeNow.every((item) => negativeWas.includes(item));
  return grows ? 'widened' : 'narrowed';
}
// NB-160: Round 12, track M. 16 Dec 2026, replay of round 11: `push` with `branches` and `tags` runs on a
// push that matches either; with only one of them written, pushes of the other kind do not run it at
// all. A `branches` (or `branches-ignore`) filter dropped while a `tags` (or `tags-ignore`) filter stays
// stops the pushes to every branch from running the workflow, and the same the other way round: only a
// filter dropped that leaves the event with no filter of either kind runs it in more cases.
const BRANCH_FILTERS = ['branches', 'branches-ignore'];
const TAG_FILTERS = ['tags', 'tags-ignore'];
const otherKind = (key) => (BRANCH_FILTERS.includes(key) ? TAG_FILTERS : TAG_FILTERS.includes(key) ? BRANCH_FILTERS : []);
const droppedBeside = (key, was, now) => was[key] !== null && now[key] === null && otherKind(key).some((other) => now[other] !== null);
function filtersChange(was, now) {
  const moves = FILTERS.map((key) => [key, droppedBeside(key, was, now) ? 'narrowed' : listMove(key, was[key], now[key])]);
  return { narrowed: moves.filter(([, move]) => move === 'narrowed').map(([key]) => key), widened: moves.filter(([, move]) => move === 'widened').map(([key]) => key) };
}

const runsOf = (read) => Object.values(read.jobs).flatMap((job) => job.steps.map((step) => step.run));

// NB-281: the command lines of a tox environment for the steps of a job, read at the base beside the
// working directory of the job, or null when a step runs elsewhere.
function quietTox(job, context) {
  if (typeof context?.toxCommands !== 'function') return null;
  const dirs = new Set(job.steps.filter((step) => step.run !== null).map((step) => step['working-directory'] ?? job.dir ?? '.'));
  if (dirs.size > 1 || [...dirs].some((dir) => /\$/.test(String(dir)))) return null;
  const [dir] = [...dirs];
  return (name) => context.toxCommands(dir, name);
}

// NB-380: the findings of a job that its combinations can settle: a row of the matrix lost, an exclude
// added, `continue-on-error` set on the job.
const KEPT_BY_COMBINATIONS = /^job [\w-]+: (?:matrix entries removed|continue-on-error: )/;

// NB-385: Round 17, track A2. 17 Dec 2026, replay of round 17: the test jobs of a JavaScript library were
// pointed from one build job (`needs: build-20`) to another (`needs: build-22`), both of the base, and
// stopped as a job needed added. A job needed may skip the job that needs it when it is skipped itself;
// one with no `if:`, which needs only such jobs in turn, is skipped only when one of them fails, and a
// failure fails the run. Whether a job of `jobs` runs on every trigger of the file, so.
export function runsWhenever(jobs, id, seen = new Set()) {
  const job = jobs[id];
  if (job === undefined || job.if !== null || seen.has(id)) return false;
  seen.add(id);
  return asList(job.needs).every((name) => runsWhenever(jobs, name, seen));
}
function needsChange(was, now, where, out, before, after) {
  const added = asList(now.needs).filter((name) => !asList(was.needs).includes(name));
  if (added.length === 0) return;
  const dropped = asList(was.needs).filter((name) => !asList(now.needs).includes(name));
  if (added.length <= dropped.length && added.every((name) => Object.hasOwn(before.jobs, name) && runsWhenever(after.jobs, name))) {
    out.stricter.push(`${where}: needs ${added.join(', ')} in place of ${dropped.join(', ')}, ${added.length === 1 ? 'a job' : 'jobs'} of the base that ${added.length === 1 ? 'runs' : 'run'} on every trigger, with no condition`);
    return;
  }
  out.loosened.push(`${where}: needs ${added.join(', ')} added`);
}

// NB-388: Round 17, track A2. 17 Dec 2026, replay of round 17: the preview release of a JavaScript
// library, which also lints and tests before it publishes, moved from reviews to pull requests and then
// away from them, and each narrowing stopped, while the CI workflow ran the same lint and the same tests
// on every pull request. A trigger narrowed or removed passes with a note when every test step of the
// workflow runs, with the same command, in another workflow that runs on every pull request at the base
// and in the change (`context.prCovered`, read by the judge).
function triggersChange(triggers, before, out, context) {
  if (triggers.length === 0) return;
  const commands = before.judged.flatMap((id) => (before.jobs[id].uses !== null ? [null] : before.jobs[id].steps.filter((step) => step.command !== null).map((step) => step.command)));
  const covered = typeof context?.prCovered === 'function' && commands.length > 0 && commands.every((command) => command !== null && context.prCovered(command));
  if (!covered) {
    out.loosened.push(...triggers);
    return;
  }
  out.stricter.push(`${triggers.join('; ')}, while another workflow runs every test step of this one on every pull request (${sortedList(commands)})`);
}

// NB-417: Round 18, track E1. 17 Dec 2026, replay of round 18: a workflow that ran on `push` to every
// branch and on every pull request narrowed `push` to the default branch, to stop running twice, and
// stopped. Where the same workflow runs on `pull_request` at the base and in the change into every branch
// `push` named at the base (no filter, `**`, or each pattern of those branches, and no other filter),
// and no judged job or test step of the base runs under an `if:` that reads the event, the context of
// GitHub or a secret, every change offered for merge is
// still tested by it: the `branches` of `push` narrowed to a list, every other filter of it the same,
// passes with a note. `push` removed, its `branches` dropped (pushes then run it only on tags), its
// paths or tags narrowed, a filter on `pull_request`, and a job or step that ran only on a push stay
// loosenings.
function pushBesidePullRequests(event, narrowed, before, after) {
  if (event !== 'push' || narrowed.length !== 1 || narrowed[0] !== 'branches') return false;
  const [was, now] = [filters(before.on.push), filters(after.on.push)];
  if (!Array.isArray(now.branches) || now.branches.length === 0 || ['tags', 'tags-ignore', 'paths', 'paths-ignore', 'branches-ignore'].some((key) => canon(was[key]) !== canon(now[key]))) return false;
  const pushed = asList(was.branches);
  const covers = (on) => {
    if (!Object.hasOwn(on, 'pull_request')) return false;
    const { branches, ...rest } = filters(on.pull_request);
    return Object.values(rest).every((value) => value === null) && (branches === null || asList(branches).includes('**') || pushed.every((pattern) => asList(branches).includes(pattern)));
  };
  if (pushed.length === 0 || !covers(before.on) || !covers(after.on)) return false;
  // A condition that reads nothing of the event (`matrix.latest`) holds alike on a push and a pull request.
  const sameOnEvery = (condition) => condition === null || !/\bgithub\b|\bevent\b|\bsecrets\b/.test(String(condition));
  return before.judged.every((id) => sameOnEvery(before.jobs[id].if) && before.jobs[id].steps.every((step) => step.command === null || sameOnEvery(step.if)));
}

// What the change loosened and what it made stricter in the test steps of a workflow read on both sides.
export function testStepsChange(before, after, context = null) {
  const out = { loosened: [], stricter: [], narrow: [] };
  const events = Object.keys(before.on);
  // NB-233: the coverage thresholds on the command lines of every step of the file.
  const gates = () => gatesChange(runsOf(before), runsOf(after), context?.coverage?.() ?? null, out);
  // NB-281: a job of the base that runs no check is out of the judge, as a job with no test step is.
  const quiet = before.judged.filter((id) => runsNoCheck(before.jobs[id], { withoutInstalls, toxCommands: quietTox(before.jobs[id], context) }));
  const touched = quiet.filter((id) => canon(before.jobs[id]) !== canon(after.jobs[id] ?? null));
  if (touched.length > 0) out.stricter.push(`${touched.map((id) => `job ${id}`).join(', ')} ${touched.length === 1 ? 'runs' : 'run'} no test, lint, type check or coverage, so ${touched.length === 1 ? 'its' : 'their'} edit or removal is for the code owner`);
  if (quiet.length > 0) before = { ...before, judged: before.judged.filter((id) => !quiet.includes(id)) };
  if (before.judged.length === 0) {
    prChecksDropped(before, after, out);
    gates();
    if (after.judged.some((id) => !quiet.includes(id))) out.stricter.push('test steps added');
    return out;
  }
  // NB-154: a workflow that ran only on a schedule or by hand decided nothing about a change.
  if (events.length > 0 && events.every((event) => OFFLINE.includes(event))) {
    out.offline = true;
    return out;
  }
  gates();
  const triggers = [];
  for (const [event, settings] of Object.entries(before.on)) {
    if (!Object.hasOwn(after.on, event)) {
      triggers.push(`on: ${event} removed`);
      continue;
    }
    const { narrowed, widened } = filtersChange(filters(settings), filters(after.on[event]));
    if (narrowed.length > 0 && pushBesidePullRequests(event, narrowed, before, after)) out.stricter.push(`on: ${event} changed (${narrowed.join(', ')}), while the same workflow runs on the pull requests into those branches, at the base and in the change, its test jobs and steps under no condition on the event`);
    else if (narrowed.length > 0) triggers.push(`on: ${event} changed (${narrowed.join(', ')})`);
    else if (widened.length > 0) out.stricter.push(`on: ${event} widened (${widened.join(', ')})`);
  }
  triggersChange(triggers, before, out, context);
  const fresh = Object.keys(after.on).filter((event) => !Object.hasOwn(before.on, event));
  if (fresh.length > 0) out.stricter.push(`on: ${fresh.join(', ')} added`);
  envChange(before.env ?? {}, after.env ?? {}, 'env of the file', out, false);
  const taken = new Set();
  for (const id of before.judged) {
    const was = before.jobs[id];
    const renamed = after.jobs[id] === undefined ? renamedJob(was, before, after, taken) : null;
    let now = after.jobs[id] ?? (renamed === null ? undefined : after.jobs[renamed]);
    if (renamed !== null) {
      out.stricter.push(`job ${id} renamed ${renamed}`);
      taken.add(renamed);
    }
    if (now === undefined) {
      out.loosened.push(`job ${id}, which runs ${was.uses ?? was.steps.find((step) => step.command !== null).command}, removed`);
      continue;
    }
    const where = `job ${id}`;
    const job = { loosened: [], stricter: [], narrow: [] };
    const goTags = context?.goTags?.() ?? null;
    const axes = goTags === null ? null : [...tagAxes(was)].filter((axis) => tagAxes(now).has(axis));
    const floor = (kind) => context?.runtimeFloor?.(kind) ?? null;
    const runtimes = { reads: was.runtimes ?? [], floor, declared: (kind) => context?.declaredFloor?.(kind) ?? null, toxKeys: toxKeysOf(now), after: { setups: JSON.parse(now.setups), text: now.rest } };
    const written = now;
    const matrix = matrixChange(was.strategy, now.strategy, where, job, context?.floor?.() ?? null, axes === null || axes.length === 0 ? null : { tags: goTags, axes: new Set(axes) }, runtimes, was.rest === now.rest);
    if (matrix?.into) {
      const others = Object.keys(matrix.after).filter((axis) => axis !== matrix.into && !Object.hasOwn(matrix.before, axis));
      if (readsAxes(now, others)) job.loosened.push(`${where}: a test step reads an axis the split added (${others.join(', ')})`);
      now = { ...readBack(now, matrix.into), strategy: now.strategy };
    }
    fieldsChange(was, now, where, job, ['uses', 'shell'], events);
    envChange(was.env ?? {}, now.env ?? {}, `${where}: its env`, job, false, matrix);
    needsChange(was, now, where, job, before, after);
    stepsChange(id, was, now, job, context, matrix, events);
    // NB-380: what the matrix lost, where every combination of the base still runs.
    const kept = job.loosened.every((text) => KEPT_BY_COMBINATIONS.test(text)) && job.loosened.length + job.narrow.length > 0 ? combinationsKept(was, written, floor) : null;
    if (kept !== null) out.stricter.push(`${where}: ${kept}`);
    else {
      out.loosened.push(...job.loosened);
      out.narrow.push(...job.narrow);
    }
    out.stricter.push(...job.stricter);
  }
  if (after.judged.some((id) => !taken.has(id) && before.jobs[id] === undefined)) out.stricter.push('jobs with test steps added');
  return out;
}

// NB-166, NB-167: Round 12, track M. 16 Dec 2026, replay of round 11: a build tag renamed in the
// source and in the matrix that feeds `go test -tags` in one change was read as a row taken out.
const GO_TEST = /(?<![\w./-])go[ \t]+(?:test|vet)(?![\w.-])/;
const TAGS_FLAG = /(?:^|\s)--?tags(?:=|[ \t]+)(?:'([^']*)'|"([^"]*)"|([^\s;&|]+))/g;
const MATRIX_READ = /\$\{\{\s*matrix\.([\w-]+)\s*\}\}/g;

// The `-tags` values of the `go test` and `go vet` lines of a run script, each with the matrix axes it reads.
export function tagsFlags(run) {
  const out = [];
  for (const line of String(run).split(/\n|&&|\|\||;/).filter((candidate) => GO_TEST.test(candidate))) {
    for (const found of line.matchAll(TAGS_FLAG)) {
      const value = found[1] ?? found[2] ?? found[3];
      out.push({ value, axes: [...value.matchAll(MATRIX_READ)].map((read) => read[1]) });
    }
  }
  return out;
}

// NB-449: each `go test` of a run, with the tags it passes (as tagsFlags reads them, matrix reads kept) and
// whether it passes `-race`.
const RACE_FLAG = /(?:^|\s)--?race(?:=true)?(?=\s|$)/;
const GO_TEST_ONLY = /(?<![\w./-])go[ \t]+test(?![\w.-])/;
export function goTestFlags(run) {
  return String(run).split(/\n|&&|\|\||;/).filter((candidate) => GO_TEST_ONLY.test(candidate)).map((line) => ({
    values: [...line.matchAll(TAGS_FLAG)].map((found) => found[1] ?? found[2] ?? found[3]).map((value) => ({ value, axes: [...value.matchAll(MATRIX_READ)].map((read) => read[1]) })),
    race: RACE_FLAG.test(line),
  }));
}

const tagAxes = (job) => new Set((job.steps ?? []).filter((step) => typeof step.run === 'string' && step.command !== null).flatMap((step) => tagsFlags(step.run).flatMap(({ axes }) => axes)));
const tagWords = (value) => value.split(/[,\s]+/).filter(Boolean);

// NB-167: the value that takes the place of `value` in an axis that `go test -tags` reads, when the
// tags it drops are named by the build constraints of the base and by none of the change, and the
// tags it adds by those of the change and by none of the base; null otherwise.
function tagRename(value, was, now, tags, taken) {
  const old = tagWords(value);
  for (const candidate of now.filter((item) => typeof item === 'string' && !was.includes(item) && !taken.includes(item))) {
    const fresh = tagWords(candidate);
    const [dropped, added] = [old.filter((tag) => !fresh.includes(tag)), fresh.filter((tag) => !old.includes(tag))];
    if (dropped.length === 0 || dropped.length !== added.length) continue;
    if (dropped.every((tag) => tags.before.has(tag) && !tags.after.has(tag)) && added.every((tag) => tags.after.has(tag) && !tags.before.has(tag))) return candidate;
  }
  return null;
}

// NB-83: a workflow that posts a commit status could post one named like a required check.
const STATUSES = /\/statuses\/|createCommitStatus|repos\.createStatus|\bgh\s+api\b[^\n]*statuses/;
export const postsStatus = (text) => text !== null && STATUSES.test(text);
