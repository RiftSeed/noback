// NB-112: the scripts of package.json that a judged test step runs. 16 Dec 2026, round 10: a script
// that only another workflow ran was not judged (NB-72), so `npm run test:unit` in ci.yml kept its
// step while `test:unit` became `vitest run || true`; and in a pnpm monorepo `pnpm -r lint` ran a
// `lint` script in each package that nothing judged, where `true` or `exit 0` passed (a new evaluator).
// The scripts a test step of a judged workflow runs, read at the base, are judged in the package.json
// of the step's working directory, or in every package.json for `pnpm -r`, `--filter`, `--workspaces`,
// `yarn workspaces foreach`, `lerna run`, `turbo run` and `nx run`, with the scripts those run in turn.
// A script rewritten is read by the rules of NB-110; a script added passes, one removed is a loosening.
import { posix } from 'node:path';
import { chainedChecks } from './chain.mjs';
import { leavesKept, leavesOf } from './expand.mjs';
import { hookMoves } from './hooks.mjs';
import { unwrapped } from './wrappers.mjs';
import { overridesChange, TOOL_OVERRIDES } from './overrides.mjs';
import { rewriteChange } from './rewrite.mjs';
import { workspaceList } from './stricter.mjs';
import { escapes, taskCalls, testCommand, testSteps } from './workflow.mjs';
import { cdTarget, EXEC_WORKSPACE, flagsBeforeRun, NPM_FLAGS } from './workspaceforms.mjs';

const RECURSIVE = /(?:^|\s)(?:-r|--recursive|recursive|multi|--filter|-F|-C|--dir|--cwd|--workspaces|-ws)(?=[\s=]|$)|\bworkspaces\b|\b(?:lerna|turbo|nx)\s+run\b/;
// NB-472: Round 0.2.1. 18 Dec 2026, the evaluators of the last round: `npm -w a run lint`, `npm run lint
// --workspaces` and `yarn workspace a lint` ran a script of a workspace package that nothing judged. The
// package a flag names is any: the script is judged wherever a package of the base defines it.
const CALLS = new RegExp(String.raw`\b(?:npm${NPM_FLAGS}\s+(?:run(?:-script)?\s+([\w:.-]+)|(test|t)\b)|(?:pnpm|yarn|bun)(?:\s+(?:workspaces(?:\s+foreach(?:\s+-\S+)*)?|workspace\s+\S+|-r|--recursive|recursive|multi|--parallel|--stream|--no-bail|-w|--workspace-root|(?:--filter|-F|-C|--dir|--cwd)(?:=|\s+)\S+))*\s+(?:run\s+)?([A-Za-z][\w:.-]*)|(?:lerna|turbo|nx)\s+run\s+([\w:.-]+))`, 'g');
const TRAILING_WORKSPACE = /\s(?:-ws|--workspaces|-w|--workspace)(?=[\s=]|$)/;
const WORKSPACE_FLAG = /^npm\b.*?\s(?:-w|--workspace|-C|--prefix)[\s=]|^yarn\s+workspace\s/;
const RUN_ALL = /\b(?:run-s|run-p|npm-run-all)\b((?:[ \t]+[^\s&|;]+)*)/g;

// Each script a text calls, with whether it runs in every package. With `judged`, only the parts of
// the text that run a test, type or lint command are read (`npm run lint && npm run format` runs lint).
function calls(text, judged = null) {
  const out = [];
  // NB-506 (18 Dec 2026, found by the 0.2.1 fresh-eyes attack): after a `cd`, the script of the package that directory holds is reached: every package.json is read.
  let moved = false;
  for (const raw of String(text).split(/&&|\|\||[;|\n]/)) {
    const [segment, here] = [flagsBeforeRun(raw), moved];
    moved = moved || cdTarget(raw) !== null;
    if (judged !== null && testCommand(segment, judged) === null) continue;
    const wide = here || EXEC_WORKSPACE.test(segment);
    for (const found of segment.matchAll(CALLS)) out.push({ name: found[1] ?? (found[2] === undefined ? found[3] ?? found[4] : 'test'), every: wide || RECURSIVE.test(found[0]) || WORKSPACE_FLAG.test(found[0]) || (found[0].startsWith('npm') && TRAILING_WORKSPACE.test(segment.slice(found.index))) });
    // NB-161: `turbo <task>`, `nx run-many -t <task>`, `lerna run <task>` run the script in every package.
    for (const { kind, tasks } of taskCalls(segment)) if (kind !== 'make' && kind !== 'just') for (const name of tasks) out.push({ name, every: true });
    for (const found of segment.matchAll(RUN_ALL)) {
      for (const name of found[1].trim().split(/\s+/).filter((word) => word !== '' && !word.startsWith('-') && !word.includes('*'))) out.push({ name, every: wide });
    }
  }
  return out;
}

const dirOf = (path) => (posix.dirname(path) === '.' ? '' : posix.dirname(path));

// The scripts judged in each package.json, from the workflows of the base. `manifests` maps the path of
// each package.json at the base to its scripts; `workflows` are the texts of the judged workflows.
export function stepScripts(manifests, workflows, judged) {
  const wanted = new Map([...manifests.keys()].map((path) => [path, new Set()]));
  const queue = [];
  const want = (path, name) => {
    if (!wanted.has(path) || typeof manifests.get(path)[name] !== 'string' || wanted.get(path).has(name)) return;
    wanted.get(path).add(name);
    queue.push([path, name]);
  };
  const call = (dir, found) => {
    for (const path of manifests.keys()) if (found.every || dirOf(path) === dir) want(path, found.name);
  };
  for (const text of workflows) {
    const steps = testSteps(text, judged);
    for (const id of steps?.judged ?? []) {
      const job = steps.jobs[id];
      for (const step of job.steps.filter((candidate) => candidate.run !== null && candidate.command !== null)) {
        const dir = posix.normalize(step['working-directory'] ?? job.dir ?? '.').replace(/^\.$/, '').replace(/^\.\//, '').replace(/\/$/, '');
        // NB-179: a directory written as an expression could be any: every package.json is reached.
        const anywhere = dir.includes('${{');
        for (const found of calls(step.run, judged)) call(dir, anywhere ? { ...found, every: true } : found);
      }
    }
  }
  while (queue.length > 0) {
    const [path, name] = queue.pop();
    for (const found of calls(manifests.get(path)[name])) call(dirOf(path), found);
  }
  return new Map([...wanted].filter(([, names]) => names.size > 0).map(([path, names]) => [path, [...names].sort()]));
}

// NB-414: a judged script whose commands, read through the scripts it calls on each side, are all
// still run by it, or, when it is removed, by every judged script of the base that called it: the note,
// or null.
function expandedKept(path, key, old, fresh, was, context) {
  if (typeof context?.scriptBase !== 'function' || typeof context?.scriptNow !== 'function' || old === null) return null;
  const baseOf = (name) => context.scriptBase(path, name);
  const nowOf = (name) => context.scriptNow(path, name);
  const name = key.slice('scripts.'.length);
  const before = leavesOf(old, baseOf);
  if (fresh !== null) {
    const added = leavesKept(before, leavesOf(fresh, nowOf));
    return added === null ? null : `${key}: runs every command it ran, read through the scripts it calls${added.length > 0 ? `, and adds ${added.join(', ')}` : ''}`;
  }
  const callers = [...was.keys()].filter((other) => other !== key && other.startsWith('scripts.') && typeof was.get(other) === 'string'
    && (leavesOf(was.get(other), (called) => (called === name ? '__noback_called__' : baseOf(called))) ?? []).includes('__noback_called__'));
  if (callers.length === 0) return null;
  const kept = callers.every((other) => leavesKept(before, leavesOf(nowOf(other.slice('scripts.'.length)), nowOf)) !== null);
  return kept ? `${key} removed, every command it ran still run by ${callers.join(', ')}` : null;
}

// What a change of the judged part of a package.json loosened and made stricter. `before` and `after`
// are the pairs of NB-60; a key outside `scripts` that changed, or a script that runs no command the
// judge knows, is a loosening.
export function scriptsChange(path, before, after, context) {
  const out = { loosened: [], stricter: [] };
  const [was, now] = [new Map(before), new Map(after)];
  // NB-327: commands moved between a script and its hooks, every one still run.
  const hooks = hookMoves(was, now);
  if (hooks !== null) out.stricter.push(hooks.note);
  for (const key of [...new Set([...was.keys(), ...now.keys()])].sort()) {
    const [old, fresh] = [was.get(key) ?? null, now.get(key) ?? null];
    if (JSON.stringify(old) === JSON.stringify(fresh) || hooks?.keys.has(key)) continue;
    // NB-208: the overrides of the test tools.
    if (key === TOOL_OVERRIDES) {
      const change = overridesChange(old, fresh);
      out.loosened.push(...change.loosened);
      out.stricter.push(...change.stricter);
      continue;
    }
    // NB-119: the packages of the workspace, a list (or `{ packages }`) that may only grow.
    if (key === 'workspaces') {
      const packages = (value) => (value !== null && typeof value === 'object' && !Array.isArray(value) ? value.packages : value);
      const others = (value) => JSON.stringify(value !== null && typeof value === 'object' && !Array.isArray(value) ? { ...value, packages: null } : null);
      let added = null;
      try {
        added = others(old) === others(fresh) ? workspaceList(packages(old), packages(fresh)) : null;
      } catch {
        added = null;
      }
      if (added === null) out.loosened.push('workspaces: a package left out');
      else out.stricter.push(`workspaces: ${added.join(', ')} added`);
      continue;
    }
    if (!key.startsWith('scripts.') || (old !== null && typeof old !== 'string') || (fresh !== null && typeof fresh !== 'string')) {
      out.loosened.push(`${key} changed`);
      continue;
    }
    // NB-414: the commands the script runs in the end, through the scripts it calls, all still run.
    const kept = expandedKept(path, key, old, fresh, was, context);
    if (kept !== null) {
      out.stricter.push(kept);
      continue;
    }
    if (old === null) {
      out.stricter.push(`${key} added`);
      continue;
    }
    if (fresh === null) {
      out.loosened.push(`${key} removed`);
      continue;
    }
    // NB-268: a check command added with `&&`, every command of the base kept in order.
    const chained = chainedChecks(old, fresh, (name) => context?.scriptNow?.(path, name) ?? null);
    if (chained !== null) {
      out.stricter.push(...chained.map((text) => `${key}: ${text}`));
      continue;
    }
    const command = testCommand(old, []);
    if (command === null) {
      out.loosened.push(`${key} changed, and it runs no command the judge reads`);
      continue;
    }
    // NB-326: the same commands through a wrapper that only formats or launches them.
    if (unwrapped(old) === unwrapped(fresh)) {
      out.stricter.push(`${key}: runs the same commands through a wrapper`);
      continue;
    }
    if (escapes(fresh) && !escapes(old)) out.loosened.push(`${key}: made to pass whatever happens`);
    const found = rewriteChange(old, fresh, command, context, dirOf(path));
    out.loosened.push(...found.loosened.map((text) => `${key}: ${text}`));
    out.stricter.push(...found.stricter.map((text) => `${key}: ${text}`));
    if (found.loosened.length === 0) out.stricter.push(`${key} rewritten, the command "${command}" kept`);
  }
  return out;
}
