// NB-216 to NB-219: Round 14, track Q. 16 Dec 2026, two fresh evaluators: "init --tests-by-name writes
// a workflow that cannot run on a fresh checkout": with pytest missing every pull request exits 2, and
// in a pnpm repository "npx canceled due to missing packages"; "the advice init prints, npm ci
// --ignore-scripts, is the wrong command for a pnpm repo". What each runner found needs before it can
// list the tests: a setup step, and an install that runs no lifecycle script of the change, read from
// the lockfile and the files of the project. The steps go in the job that lists the tests, never in
// the job of the check (setup.mjs).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const PNPM_SETUP = 'pnpm/action-setup@v6';
const BUN_SETUP = 'oven-sh/setup-bun@v2';
const PYTHON_SETUP = 'actions/setup-python@v7';
const UV_SETUP = 'astral-sh/setup-uv@v7';
const GO_SETUP = 'actions/setup-go@v6';

function readText(root, path) {
  try {
    return readFileSync(join(root, path), 'utf8');
  } catch {
    return null;
  }
}

function manifestOf(root) {
  try {
    const manifest = JSON.parse(readText(root, 'package.json') ?? 'null');
    return manifest !== null && typeof manifest === 'object' ? manifest : {};
  } catch {
    return {};
  }
}

// The major version of pnpm that writes a lockfile of this version, for a project that does not name its pnpm.
function pnpmVersion(lockfile) {
  const found = /^lockfileVersion:\s*['"]?(\d+)/m.exec(lockfile ?? '');
  const major = found === null ? 9 : Number(found[1]);
  return major >= 9 ? 10 : major >= 6 ? 8 : 7;
}

// NB-469: Round 18, track E4. 17 Dec 2026, a new-user evaluator (nuovo3-r6): "the generated
// tests-listed job has no build step", so the tests of a workspace that import what `tsc -b` builds
// list nothing. The step the test script depends on, as the root package.json shows it: its pretest
// script, else a build script that runs tsc -b (project references); else none, and init says where.
const TSC_BUILD = /\btsc[ \t]+(?:-b|--build)\b/;
function buildOf(root, runner) {
  const scripts = manifestOf(root).scripts ?? {};
  if (typeof scripts.pretest === 'string') return { run: `${runner} run pretest`, why: 'the pretest script of package.json' };
  if (typeof scripts.build === 'string' && TSC_BUILD.test(scripts.build)) return { run: `${runner} run build`, why: 'the build script of package.json runs tsc -b' };
  return null;
}

// NB-217: the package manager of the root, by its lockfile, then by the `packageManager` of package.json.
function nodePlan(root, tracked) {
  const has = (path) => tracked.includes(path);
  const named = String(manifestOf(root).packageManager ?? '').split('@')[0];
  if (has('pnpm-lock.yaml') || (named === 'pnpm' && !has('package-lock.json'))) {
    const install = has('pnpm-lock.yaml') ? 'pnpm install --frozen-lockfile --ignore-scripts' : 'pnpm install --ignore-scripts';
    const setup = named === 'pnpm' ? { uses: PNPM_SETUP } : { uses: PNPM_SETUP, with: { version: pnpmVersion(readText(root, 'pnpm-lock.yaml')) } };
    return { install, setup: [setup], runner: 'pnpm' };
  }
  if (has('bun.lock') || has('bun.lockb')) return { install: 'bun install --frozen-lockfile --ignore-scripts', setup: [{ uses: BUN_SETUP }], runner: 'bun' };
  if (has('yarn.lock')) {
    // Yarn 2 and later (berry) write `__metadata` in their lockfile; corepack gives the version the project names.
    const berry = has('.yarnrc.yml') || /^__metadata:/m.test(readText(root, 'yarn.lock') ?? '');
    return berry ? { install: 'yarn install --immutable --mode=skip-build', setup: [{ run: 'corepack enable' }], runner: 'yarn' } : { install: 'yarn install --frozen-lockfile --ignore-scripts', setup: [], runner: 'yarn' };
  }
  const locked = has('package-lock.json') || has('npm-shrinkwrap.json');
  return { install: locked ? 'npm ci --ignore-scripts' : 'npm install --ignore-scripts', setup: [], runner: 'npm' };
}

// The arrays of a table of pyproject.toml (`[project.optional-dependencies]`, `[dependency-groups]`),
// each name with the text of its array, read as text: a key, `=`, and a bracket that closes.
function tomlLists(text, header) {
  const start = new RegExp(`^\\[${header.replaceAll('.', '\\.')}\\][ \\t]*$`, 'm').exec(text);
  if (start === null) return [];
  const rest = text.slice(start.index + start[0].length);
  const next = /^\[/m.exec(rest);
  const body = next === null ? rest : rest.slice(0, next.index);
  return [...body.matchAll(/^[ \t]*["']?([A-Za-z0-9_.-]+)["']?[ \t]*=[ \t]*\[([^\]]*)\]/gm)].map(([, name, items]) => ({ name, items }));
}

const TEST_NAME = /^(?:test|tests|testing|dev|develop|development)$/i;
const NAMES_PYTEST = /["']pytest\b/;

// The extras or groups to install for the tests: those named like tests or development that name
// pytest, else those named like tests.
function testLists(lists) {
  const named = lists.filter(({ name }) => TEST_NAME.test(name));
  const withPytest = named.filter(({ items }) => NAMES_PYTEST.test(items));
  return (withPytest.length > 0 ? withPytest : named.filter(({ name }) => /^test/i.test(name))).map(({ name }) => name);
}

const REQUIREMENTS = /^(?:requirements[^/]*\.txt|requirements\/[^/]+\.txt)$/;
const FOR_TESTS = /test|dev/i;

// NB-218: uv where there is a uv.lock; else setup-python and pip, with the files of requirements named
// for tests (and the base one), the project itself with its extras, and its groups (pip 25.1 and later).
function pythonPlan(root, tracked) {
  const pyproject = tracked.includes('pyproject.toml') ? readText(root, 'pyproject.toml') ?? '' : '';
  const extras = testLists(tomlLists(pyproject, 'project.optional-dependencies'));
  const groups = testLists(tomlLists(pyproject, 'dependency-groups'));
  if (tracked.includes('uv.lock')) {
    const install = ['uv sync --locked', ...extras.map((name) => `--extra ${name}`), ...groups.map((name) => `--group ${name}`)].join(' ');
    const extra = NAMES_PYTEST.test(pyproject) ? [] : [{ run: 'uv pip install pytest' }];
    return { install, steps: [{ uses: UV_SETUP }, { run: install }, ...extra, { run: 'echo "$PWD/.venv/bin" >> "$GITHUB_PATH"' }] };
  }
  const files = tracked.filter((path) => REQUIREMENTS.test(path));
  const chosen = files.some((path) => FOR_TESTS.test(path)) ? files.filter((path) => FOR_TESTS.test(path) || path === 'requirements.txt') : files.filter((path) => path === 'requirements.txt');
  const project = /^\[project\]/m.test(pyproject) || tracked.includes('setup.py') || tracked.includes('setup.cfg');
  const sources = [...chosen.map((path) => readText(root, path) ?? ''), pyproject].join('\n');
  const named = NAMES_PYTEST.test(sources) || /^pytest\b/m.test(sources);
  const args = [
    ...chosen.sort().flatMap((path) => ['-r', path]),
    ...(project ? [extras.length > 0 ? `-e ".[${extras.join(',')}]"` : '-e .'] : []),
    ...groups.flatMap((name) => ['--group', name]),
    ...(named ? [] : ['pytest']),
  ];
  const install = `python -m pip install ${args.join(' ')}`;
  const version = tracked.includes('.python-version') ? { 'python-version-file': '.python-version' } : { 'python-version': '3.x' };
  return { install, steps: [{ uses: PYTHON_SETUP, with: version }, { run: 'python -m pip install --upgrade pip' }, { run: install }] };
}

// The steps the job of the listings runs before it lists, and the install named for each runner.
export function installPlan(root, tracked, places) {
  const steps = [];
  const advice = {};
  let build = null;
  let built = null;
  const runners = places.map(({ runner }) => runner);
  if (runners.some((runner) => runner === 'vitest' || runner === 'jest')) {
    const plan = nodePlan(root, tracked);
    const found = buildOf(root, plan.runner);
    steps.push(...plan.setup, { run: plan.install }, ...(found === null ? [] : [{ run: found.run }]));
    build = found?.run ?? null;
    built = found === null ? 'nothing' : found.why;
    for (const runner of runners.filter((name) => name === 'vitest' || name === 'jest')) advice[runner] = plan.install;
  }
  if (runners.includes('pytest')) {
    const python = pythonPlan(root, tracked);
    steps.push(...python.steps);
    advice.pytest = python.install;
  }
  // NB-219: Go at the version the go.mod of its first folder states; go downloads the modules as it lists.
  const go = places.find(({ runner }) => runner === 'go');
  if (go !== undefined) {
    const file = go.dirs[0] === '.' ? 'go.mod' : `${go.dirs[0]}/go.mod`;
    steps.push({ uses: GO_SETUP, with: { 'go-version-file': file } });
    advice.go = `${GO_SETUP.split('@')[0]} with go-version-file: ${file}`;
  }
  if (runners.includes('cargo')) advice.cargo = 'the Rust toolchain of the runner image';
  return { steps, advice, build, built };
}
