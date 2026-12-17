// What a workflow judged by its test steps (NB-82) reads beyond its own file: the support the project
// declares (NB-390), and the test steps other workflows run on every pull request (NB-388). Each is read
// from the files of the base and of the change, without running anything.
import { goFloorOf, nodeFloorOf, rangeFloorOf } from './floors.mjs';
import { floorOf } from './stricter.mjs';
import { escapes, runsWhenever, testSteps } from './workflow.mjs';

const isMap = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const compare = (a, b) => {
  for (let at = 0; at < Math.max(a.length, b.length); at += 1) if ((a[at] ?? 0) !== (b[at] ?? 0)) return (a[at] ?? 0) - (b[at] ?? 0);
  return 0;
};
const parsed = (text) => {
  try {
    return JSON.parse(text ?? 'null');
  } catch {
    return null;
  }
};

// NB-390: the lowest `Programming Language :: Python :: 3.<n>` classifier of a file, or null.
const CLASSIFIER = /Programming Language :: Python :: (\d+)\.(\d+)(?![\d.])/g;
function classifierFloor(text) {
  if (typeof text !== 'string') return null;
  return [...text.matchAll(CLASSIFIER)].map((found) => [Number(found[1]), Number(found[2])]).sort(compare)[0] ?? null;
}

// NB-390: the support a project declares for a runtime, at one side, read by `read(path)` at the root:
// for Python the highest of `requires-python` of pyproject.toml, `python_requires` of setup.cfg and of
// setup.py, and the lowest version classifier of each; `engines.node` of package.json for Node; the `go`
// line of go.mod for Go; and for `peer:<name>`, the range of `peerDependencies` package.json gives that
// package. Each with the file it comes from, or null.
function declaredAt(read, kind) {
  const stated = [];
  if (kind === 'python') {
    for (const path of ['pyproject.toml', 'setup.cfg', 'setup.py']) {
      const text = read(path);
      stated.push([floorOf(text), `${path} ${path === 'pyproject.toml' ? 'requires-python' : 'python_requires'}`], [classifierFloor(text), `the classifiers of ${path}`]);
    }
  } else if (kind === 'node') stated.push([nodeFloorOf(read('package.json')), 'engines.node of package.json']);
  else if (kind === 'go') stated.push([goFloorOf(read('go.mod')), 'the go line of go.mod']);
  else if (kind.startsWith('peer:')) {
    const name = kind.slice('peer:'.length);
    const peers = parsed(read('package.json'))?.peerDependencies;
    stated.push([isMap(peers) ? rangeFloorOf(peers[name]) : null, `peerDependencies.${name} of package.json`]);
  }
  const known = stated.filter(([floor]) => floor !== null);
  const highest = known.reduce((best, item) => (best === null || compare(item[0], best[0]) > 0 ? item : best), null);
  return highest === null ? null : { floor: highest[0], from: highest[1] };
}
export function declaredFloor(readBase, readNow, kind) {
  const [before, after] = [declaredAt(readBase, kind), declaredAt(readNow, kind)];
  return { before: before?.floor ?? null, after: after?.floor ?? null, from: after?.from ?? null };
}

// NB-388: a workflow runs on every pull request when it has `pull_request` with no filter.
const FILTERS = ['branches', 'branches-ignore', 'paths', 'paths-ignore', 'tags', 'tags-ignore', 'types'];
const onEveryPullRequest = (on) => Object.hasOwn(on, 'pull_request') && (on.pull_request === null || (isMap(on.pull_request) && FILTERS.every((key) => on.pull_request[key] === undefined || on.pull_request[key] === null)));
const truthy = (value) => value !== undefined && value !== null && value !== false && value !== 'false';

// The commands of the test steps a workflow runs on every pull request: in a job with no condition that
// needs only such jobs, in a step with no condition, whose failure counts and is not escaped.
function pullRequestCommands(text, scripts) {
  const read = text === null ? null : testSteps(text, scripts);
  if (read === null || !onEveryPullRequest(read.on)) return [];
  return read.judged.filter((id) => read.jobs[id].uses === null && runsWhenever(read.jobs, id) && !truthy(read.jobs[id]['continue-on-error']))
    .flatMap((id) => read.jobs[id].steps.filter((step) => step.command !== null && step.if === null && !truthy(step['continue-on-error']) && !(step.run !== null && escapes(step.run))).map((step) => step.command));
}

// NB-388: whether a command of a test step also runs on every pull request in another workflow, at the
// base and in the change: the same command, or a script of the root package.json, the same on both sides,
// whose commands are joined only by `&&` and each run so. `workflows` are the paths of the other
// workflows judged by their test steps; `manifest` the scripts of the root package.json on each side.
const SCRIPT_CALL = /^(?:npm run(?:-script)?|npm|pnpm(?: run)?|yarn(?: run)?|bun run) ([\w:.-]+)$/;
const MOST_CALLS = 4;
export function pullRequestRuns({ workflows, readBase, readNow, scripts, manifest }) {
  const [before, after] = [readBase, readNow].map((read) => new Set(workflows.flatMap((path) => pullRequestCommands(read(path), scripts))));
  const runs = (command) => before.has(command) && after.has(command);
  const covered = (command, depth) => {
    if (runs(command)) return true;
    const call = SCRIPT_CALL.exec(command);
    if (call === null || depth >= MOST_CALLS) return false;
    const [was, now] = [manifest.before?.[call[1]], manifest.after?.[call[1]]];
    if (typeof was !== 'string' || was !== now || /\|\||;|\||(?<!&)&(?!&)|\n/.test(was)) return false;
    return was.split('&&').map((part) => part.trim().replace(/\s+/g, ' ')).every((part) => part !== '' && covered(part, depth + 1));
  };
  return (command) => covered(command, 0);
}
