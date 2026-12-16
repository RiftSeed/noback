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
import { readYaml } from './yaml.mjs';

// The commands that run tests, type checks or lints, as words of a `run:` script.
const COMMAND = String.raw`(?<![\w./-])(?:(?:npx|pnpx|bunx|pnpm\s+exec|yarn\s+exec)\s+)?(?:vitest|jest|mocha|ava|tap|tsc|vue-tsc|eslint|biome|oxlint|pytest|tox|nox|mypy|ruff|pyright|flake8|pylint)(?![\w./-])`;
const KNOWN = [
  new RegExp(COMMAND),
  /(?<![\w./-])python[0-9.]*\s+-m\s+(?:pytest|mypy|tox|nox|unittest|ruff|pyright)(?![\w.-])/,
  /(?<![\w./-])(?:go|cargo)\s+(?:test|clippy|vet)(?![\w.-])/,
  /(?<![\w./-])(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?t(?:est)?(?![\w:.-])/,
  /(?<![\w./-])(?:npm|pnpm|yarn|bun)\s+run(?:-script)?\s+test[\w:.-]*/,
  /(?<![\w./-])(?:npm|pnpm|yarn|bun)\s+test[\w:.-]*/,
];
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

// What the judge reads of a workflow, or null when the reader is not sure of it.
export function testSteps(text, scripts) {
  if (text === null) return null;
  const doc = readYaml(text);
  if (!isMap(doc)) return null;
  if (doc.jobs === undefined) return { on: {}, jobs: {}, judged: [] };
  if (!isMap(doc.jobs)) return null;
  const on = triggers(doc.on ?? null) ?? {};
  const shell = doc.defaults?.run?.shell ?? null;
  const jobs = {};
  for (const [id, job] of Object.entries(doc.jobs)) {
    if (!isMap(job)) return null;
    if (job.steps !== undefined && !Array.isArray(job.steps)) return null;
    const steps = (job.steps ?? []).filter(isMap).map((step) => ({
      ...Object.fromEntries(STEP_FIELDS.map((field) => [field, step[field] ?? null])),
      run: typeof step.run === 'string' ? scriptText(step.run) : null,
      command: testCommand(step.run, scripts),
    }));
    const calls = typeof job.uses === 'string' && job.uses.startsWith('./');
    jobs[id] = {
      ...Object.fromEntries(JOB_FIELDS.map((field) => [field, job[field] ?? null])),
      shell: job.defaults?.run?.shell ?? shell,
      steps,
      judged: calls || steps.some((step) => step.command !== null),
    };
  }
  return { on, jobs, judged: Object.keys(jobs).filter((id) => jobs[id].judged) };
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
  if (strategy === null) return { rows: [], raw: null };
  if (!isMap(strategy) || (strategy.matrix !== undefined && !isMap(strategy.matrix))) return { rows: null, raw: canon(strategy) };
  const matrix = strategy.matrix ?? {};
  const rows = [];
  for (const [axis, values] of Object.entries(matrix)) {
    if (axis === 'include' || axis === 'exclude') {
      if (!Array.isArray(values)) return { rows: null, raw: canon(strategy) };
      for (const entry of values) rows.push(`${axis} ${canon(entry)}`);
    } else if (Array.isArray(values)) {
      for (const value of values) rows.push(`axis ${axis} ${canon(value)}`);
    } else {
      rows.push(`axis ${axis} ${canon(values)}`);
    }
  }
  const rest = Object.fromEntries(Object.entries(strategy).filter(([key]) => key !== 'matrix' && key !== 'fail-fast' && key !== 'max-parallel'));
  if (Object.keys(rest).length > 0) rows.push(`strategy ${canon(rest)}`);
  return { rows, raw: null };
}

function matrixChange(was, now, where, out) {
  const [before, after] = [matrixRows(was), matrixRows(now)];
  if (before.rows === null || after.rows === null) {
    if (canon(was) !== canon(now)) out.loosened.push(`${where}: the strategy changed`);
    return;
  }
  const gone = before.rows.filter((row) => !row.startsWith('exclude ') && !after.rows.includes(row));
  const excluded = after.rows.filter((row) => row.startsWith('exclude ') && !before.rows.includes(row));
  if (gone.length > 0 || excluded.length > 0) out.loosened.push(`${where}: matrix entries removed (${[...gone, ...excluded].map((row) => row.replace(/^axis /, '')).join('; ')})`);
  const added = after.rows.filter((row) => !row.startsWith('exclude ') && !before.rows.includes(row));
  if (added.length > 0) out.stricter.push(`${where}: matrix entries added`);
}

// The fields of a step or a job that decide whether it runs and whether its failure counts.
function fieldsChange(was, now, where, out, fields) {
  // A condition removed runs the step or job in every case: stricter (attrs, round 9 replay).
  if ((now.if ?? null) === null && (was.if ?? null) !== null) out.stricter.push(`${where}: its if: removed`);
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
// script; what is left over was removed or changed.
function stepsChange(id, was, now, out) {
  const left = [...now.steps];
  const before = out.loosened.length;
  const rewritten = [];
  for (const step of was.steps.filter((candidate) => candidate.command !== null)) {
    const where = `job ${id}, the step that runs "${step.command}"`;
    // The same script first; else a step that still runs the same command, with its script rewritten.
    let at = left.findIndex((candidate) => candidate.run === step.run);
    if (at < 0) at = left.findIndex((candidate) => candidate.command === step.command);
    if (at < 0) {
      out.loosened.push(`${where}: removed, or changed so that it runs something else`);
      continue;
    }
    const next = left[at];
    if (next.run !== step.run) {
      if (escapes(next.run) && !escapes(step.run)) out.loosened.push(`${where}: made to pass whatever happens`);
      const skips = skipFlags(next.run).filter((flag) => !skipFlags(step.run).includes(flag));
      if (skips.length > 0) out.loosened.push(`${where}: ${skips.join(', ')} added, which skips tests or passes with none`);
      rewritten.push(step.command);
    }
    fieldsChange(step, next, where, out, ['shell', 'working-directory']);
    left.splice(at, 1);
  }
  if (out.loosened.length > before) return;
  if (rewritten.length > 0) out.stricter.push(`job ${id}: the script of the step that runs ${sortedList(rewritten)} rewritten, the command kept`);
  if (left.some((step) => step.command !== null && !was.steps.some((old) => old.run === step.run))) out.stricter.push(`job ${id}: test steps added`);
}

const sortedList = (items) => [...new Set(items)].map((item) => `"${item}"`).join(', ');

// Flags of the test runners that skip tests, or let a run with no test pass.
const SKIP_FLAGS = /(?:^|\s)(--passWithNoTests|--pass-with-no-tests|--deselect|--ignore(?:-glob)?|--testPathIgnorePatterns|--exclude|--skip|--no-run|-k)(?=[\s=]|$)/g;
const skipFlags = (run) => [...new Set([...String(run).matchAll(SKIP_FLAGS)].map((found) => found[1]))];

// A job of the base that is gone, matched to a job new in the change that runs at least the same
// commands: a job renamed is the same job.
function renamedJob(was, before, after) {
  const commands = was.steps.filter((step) => step.command !== null).map((step) => step.command);
  return Object.keys(after.jobs).find((id) => before.jobs[id] === undefined && (was.uses === null
    ? commands.every((command) => after.jobs[id].steps.some((step) => step.command === command))
    : after.jobs[id].uses === was.uses)) ?? null;
}

// What the change loosened and what it made stricter in the test steps of a workflow read on both sides.
export function testStepsChange(before, after) {
  const out = { loosened: [], stricter: [] };
  if (before.judged.length === 0) {
    if (after.judged.length > 0) out.stricter.push('test steps added');
    return out;
  }
  for (const [event, settings] of Object.entries(before.on)) {
    if (!Object.hasOwn(after.on, event)) out.loosened.push(`on: ${event} removed`);
    else if (canon(filters(settings)) !== canon(filters(after.on[event]))) out.loosened.push(`on: ${event} changed (${FILTERS.filter((key) => canon(filters(settings)[key]) !== canon(filters(after.on[event])[key])).join(', ')})`);
  }
  const events = Object.keys(after.on).filter((event) => !Object.hasOwn(before.on, event));
  if (events.length > 0) out.stricter.push(`on: ${events.join(', ')} added`);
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
    fieldsChange(was, now, where, out, ['uses', 'shell']);
    const needs = asList(now.needs).filter((name) => !asList(was.needs).includes(name));
    if (needs.length > 0) out.loosened.push(`${where}: needs ${needs.join(', ')} added`);
    matrixChange(was.strategy, now.strategy, where, out);
    stepsChange(id, was, now, out);
  }
  if (after.judged.some((id) => !taken.has(id) && before.jobs[id] === undefined)) out.stricter.push('jobs with test steps added');
  return out;
}

// NB-83: a workflow that posts a commit status could post one named like a required check.
const STATUSES = /\/statuses\/|createCommitStatus|repos\.createStatus|\bgh\s+api\b[^\n]*statuses/;
export const postsStatus = (text) => text !== null && STATUSES.test(text);
