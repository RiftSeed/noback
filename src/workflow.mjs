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
import { argsChange, rewriteChange } from './rewrite.mjs';
import { readYaml } from './yaml.mjs';

// The commands that run tests, type checks or lints, as words of a `run:` script.
const COMMAND = String.raw`(?<![\w./-])(?:(?:npx|pnpx|bunx|pnpm\s+exec|yarn\s+exec)\s+)?(?:vitest|jest|mocha|ava|tap|tsc|vue-tsc|eslint|biome|oxlint|pytest|tox|nox|mypy|ruff|pyright|flake8|pylint)(?![\w./-])`;
// NB-118: a package script named for a test, a lint or a type check, run by pnpm (in the root, in
// every package with -r, or in those a filter names), npm, yarn or bun. The flags are part of the
// command, so that `pnpm -r lint` narrowed to `pnpm lint` runs something else.
const SCRIPT_WORD = String.raw`(?:test|lint|typecheck|type-check|types|check|tsc|vet)[\w:.-]*(?![\w:.-])`;
const PNPM_FLAGS = String.raw`(?:\s+(?:-r|--recursive|--parallel|--stream|--no-bail|-w|--workspace-root|(?:--filter|-F)(?:=|\s+)\S+))*`;
const KNOWN = [
  new RegExp(String.raw`(?<![\w./-])pnpm${PNPM_FLAGS}\s+(?:run\s+)?${SCRIPT_WORD}`),
  new RegExp(String.raw`(?<![\w./-])(?:npm\s+run(?:-script)?|yarn(?:\s+workspaces\s+foreach(?:\s+-\S+)*)?(?:\s+run)?|bun\s+run)\s+${SCRIPT_WORD}`),
  new RegExp(COMMAND),
  /(?<![\w./-])python[0-9.]*\s+-m\s+(?:pytest|mypy|tox|nox|unittest|ruff|pyright)(?![\w.-])/,
  /(?<![\w./-])(?:go|cargo)\s+(?:test|clippy|vet)(?![\w.-])/,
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

// The command a step runs that the judge reads, or null. `scripts` are the judged scripts of package.json.
export function testCommand(run, scripts) {
  if (typeof run !== 'string') return null;
  const text = scriptText(run);
  for (const pattern of KNOWN) {
    const found = pattern.exec(text);
    if (found !== null) return found[0].replace(/\s+/g, ' ');
  }
  for (const found of text.matchAll(RUNS_SCRIPT)) if (scripts.includes(found[1])) return found[0].replace(/\s+/g, ' ');
  return null;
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
    with: action === null ? null : (isMap(step.with) ? step.with : {}),
    env: envOf(step.env),
  };
}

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
      ...Object.fromEntries(JOB_FIELDS.map((field) => [field, job[field] ?? null])),
      shell: job.defaults?.run?.shell ?? shell,
      dir: job.defaults?.run?.['working-directory'] ?? doc.defaults?.run?.['working-directory'] ?? null,
      env: envOf(job.env),
      steps,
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
const versionOf = (value) => {
  const found = /^v?(\d+(?:\.\d+)*)(?:\.x)?$/.exec(String(value));
  return found === null ? null : found[1].split('.').map(Number);
};
const compareVersions = (a, b) => {
  for (let at = 0; at < Math.max(a.length, b.length); at += 1) if ((a[at] ?? 0) !== (b[at] ?? 0)) return (a[at] ?? 0) - (b[at] ?? 0);
  return 0;
};
const newest = (values) => values.map(versionOf).sort(compareVersions).at(-1);
// A row of `include` without its versions: the runtime it stands for.
const runtimeOf = (entry) => (isMap(entry) ? canon(Object.fromEntries(Object.entries(entry).filter(([, value]) => versionOf(value) === null))) : canon(entry));

// A row that may go: a version of an axis that keeps a version at least as new, or an include row
// whose runtime keeps another row.
function mayGo(row, before, after) {
  const axis = /^axis (\S+) /.exec(row);
  if (axis !== null) {
    const [was, now] = [before.axes[axis[1]] ?? [], after.axes[axis[1]] ?? []];
    if (now.length === 0 || ![...was, ...now].every((value) => versionOf(value) !== null)) return false;
    return compareVersions(newest(now), newest(was)) >= 0;
  }
  if (row.startsWith('include ')) {
    const entry = before.include.find((item) => `include ${canon(item)}` === row);
    return after.include.some((item) => runtimeOf(item) === runtimeOf(entry));
  }
  return false;
}

function matrixChange(was, now, where, out) {
  const [before, after] = [matrixRows(was), matrixRows(now)];
  if (before.rows === null || after.rows === null) {
    if (canon(was) !== canon(now)) out.loosened.push(`${where}: the strategy changed`);
    return;
  }
  const gone = before.rows.filter((row) => !row.startsWith('exclude ') && !after.rows.includes(row));
  const lost = gone.filter((row) => !mayGo(row, before, after));
  const excluded = after.rows.filter((row) => row.startsWith('exclude ') && !before.rows.includes(row));
  if (lost.length > 0 || excluded.length > 0) out.loosened.push(`${where}: matrix entries removed (${[...lost, ...excluded].map((row) => row.replace(/^axis /, '')).join('; ')})`);
  else if (gone.length > 0) out.stricter.push(`${where}: matrix rows replaced by newer versions of the same runtime`);
  const added = after.rows.filter((row) => !row.startsWith('exclude ') && !before.rows.includes(row));
  if (added.length > 0) out.stricter.push(`${where}: matrix entries added`);
}

// NB-111: the settings of the environment that the test runners read.
const RUNNER_ENV = /^(?:CI|NODE_OPTIONS|NODE_ENV|NODE_V8_COVERAGE|PYTEST_\w*|PYTHON\w*|PY_\w*|JEST_\w*|VITEST\w*|VITE_\w*|COVERAGE_\w*|MYPY\w*|RUFF_\w*|ESLINT\w*|TS_NODE_\w*|TSC_\w*|GO\w*|CGO_\w*|CARGO_\w*|RUST\w*|TOX_\w*|NOX_\w*|SKIP\w*|NPM_CONFIG_\w*|PNPM_\w*|YARN_\w*|GOLANGCI_\w*|BIOME_\w*|OXLINT\w*)$/i;
function envChange(was, now, where, out, every) {
  const keys = [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((key) => canon(was[key] ?? null) !== canon(now[key] ?? null));
  const judged = every ? keys : keys.filter((key) => RUNNER_ENV.test(key));
  if (judged.length > 0) out.loosened.push(`${where} changed (${judged.sort().join(', ')})`);
}

// NB-118: golangci-lint-action told to pass whatever it finds, or to look at new issues only.
const NEUTRAL_INPUTS = ['version', 'args', 'skip-cache', 'skip-save-cache', 'cache-invalidation-interval', 'install-mode', 'github-token', 'problem-matchers', 'verify'];
function actionChange(was, now, where, out) {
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
    if (canon(was[field]) !== canon(now[field])) out.loosened.push(`${where}: its ${field === 'shell' ? 'run shell' : field} changed`);
  }
}

// The steps of the base job that the judge reads, each matched to a step of the change with the same
// script; what is left over was removed or changed. NB-110: a script rewritten is read around its
// command; NB-111: the env of a test step is judged whole.
function stepsChange(id, was, now, out, context, events = null) {
  const left = [...now.steps];
  const before = out.loosened.length;
  const rewritten = [];
  for (const step of was.steps.filter((candidate) => candidate.command !== null)) {
    const where = `job ${id}, the step that runs "${step.command}"`;
    // The same script first; else a step that still runs the same command, with its script rewritten.
    let at = step.run === null ? -1 : left.findIndex((candidate) => candidate.run === step.run);
    if (at < 0) at = left.findIndex((candidate) => candidate.command === step.command);
    if (at < 0) {
      out.loosened.push(`${where}: removed, or changed so that it runs something else`);
      continue;
    }
    const next = left[at];
    if (step.with !== null) actionChange(step.with, next.with ?? {}, where, out);
    else if (next.run !== step.run) {
      if (escapes(next.run) && !escapes(step.run)) out.loosened.push(`${where}: made to pass whatever happens`);
      const found = rewriteChange(step.run, next.run, step.command, context, next['working-directory'] ?? now.dir);
      for (const text of found.loosened) out.loosened.push(`${where}: ${text}`);
      for (const text of found.stricter) out.stricter.push(`${where}: ${text}`);
      rewritten.push(step.command);
    }
    envChange(step.env, next.env, `${where}: its env`, out, true);
    fieldsChange(step, next, where, out, ['shell', 'working-directory'], events);
    left.splice(at, 1);
  }
  if (out.loosened.length > before) return;
  if (rewritten.length > 0) out.stricter.push(`job ${id}: the script of the step that runs ${sortedList(rewritten)} rewritten, the command kept`);
  if (left.some((step) => step.command !== null && !was.steps.some((old) => old.run === step.run && old.command === step.command))) out.stricter.push(`job ${id}: test steps added`);
}

const sortedList = (items) => [...new Set(items)].map((item) => `"${item}"`).join(', ');

// A job of the base that is gone, matched to a job new in the change that runs at least the same
// commands: a job renamed is the same job.
function renamedJob(was, before, after) {
  const commands = was.steps.filter((step) => step.command !== null).map((step) => step.command);
  return Object.keys(after.jobs).find((id) => before.jobs[id] === undefined && (was.uses === null
    ? commands.every((command) => after.jobs[id].steps.some((step) => step.command === command))
    : after.jobs[id].uses === was.uses)) ?? null;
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
function filtersChange(was, now) {
  const moves = FILTERS.map((key) => [key, listMove(key, was[key], now[key])]);
  return { narrowed: moves.filter(([, move]) => move === 'narrowed').map(([key]) => key), widened: moves.filter(([, move]) => move === 'widened').map(([key]) => key) };
}

// What the change loosened and what it made stricter in the test steps of a workflow read on both sides.
export function testStepsChange(before, after, context = null) {
  const out = { loosened: [], stricter: [] };
  const events = Object.keys(before.on);
  if (before.judged.length === 0) {
    prChecksDropped(before, after, out);
    if (after.judged.length > 0) out.stricter.push('test steps added');
    return out;
  }
  // NB-154: a workflow that ran only on a schedule or by hand decided nothing about a change.
  if (events.length > 0 && events.every((event) => OFFLINE.includes(event))) {
    out.offline = true;
    return out;
  }
  for (const [event, settings] of Object.entries(before.on)) {
    if (!Object.hasOwn(after.on, event)) {
      out.loosened.push(`on: ${event} removed`);
      continue;
    }
    const { narrowed, widened } = filtersChange(filters(settings), filters(after.on[event]));
    if (narrowed.length > 0) out.loosened.push(`on: ${event} changed (${narrowed.join(', ')})`);
    else if (widened.length > 0) out.stricter.push(`on: ${event} widened (${widened.join(', ')})`);
  }
  const fresh = Object.keys(after.on).filter((event) => !Object.hasOwn(before.on, event));
  if (fresh.length > 0) out.stricter.push(`on: ${fresh.join(', ')} added`);
  envChange(before.env ?? {}, after.env ?? {}, 'env of the file', out, false);
  const taken = new Set();
  for (const id of before.judged) {
    const was = before.jobs[id];
    const renamed = after.jobs[id] === undefined ? renamedJob(was, before, after) : null;
    const now = after.jobs[id] ?? (renamed === null ? undefined : after.jobs[renamed]);
    if (renamed !== null) {
      out.stricter.push(`job ${id} renamed ${renamed}`);
      taken.add(renamed);
    }
    if (now === undefined) {
      out.loosened.push(`job ${id}, which runs ${was.uses ?? was.steps.find((step) => step.command !== null).command}, removed`);
      continue;
    }
    const where = `job ${id}`;
    fieldsChange(was, now, where, out, ['uses', 'shell'], events);
    envChange(was.env ?? {}, now.env ?? {}, `${where}: its env`, out, false);
    const needs = asList(now.needs).filter((name) => !asList(was.needs).includes(name));
    if (needs.length > 0) out.loosened.push(`${where}: needs ${needs.join(', ')} added`);
    matrixChange(was.strategy, now.strategy, where, out);
    stepsChange(id, was, now, out, context, events);
  }
  if (after.judged.some((id) => !taken.has(id) && before.jobs[id] === undefined)) out.stricter.push('jobs with test steps added');
  return out;
}

// NB-83: a workflow that posts a commit status could post one named like a required check.
const STATUSES = /\/statuses\/|createCommitStatus|repos\.createStatus|\bgh\s+api\b[^\n]*statuses/;
export const postsStatus = (text) => text !== null && STATUSES.test(text);
