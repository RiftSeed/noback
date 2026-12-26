// Round 14, track Q. 16 Dec 2026, two fresh evaluators: "init --tests-by-name writes a workflow that
// cannot run on a fresh checkout": with pytest missing every pull request exits 2, and in a pnpm
// repository "npx canceled due to missing packages"; "the advice init prints, npm ci --ignore-scripts,
// is the wrong command for a pnpm repo". The workflow now installs what the runners found need, in a
// job of its own that lists the tests, and the check reads that listing without running code of the change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runnerPlaces } from '../src/detect.mjs';
import { installPlan } from '../src/install.mjs';
import { workflowText } from '../src/setup.mjs';
import { readYaml } from '../src/yaml.mjs';
import { cli, commitAll, git, makeRepo, posixOnly, ratchet, write } from './helpers.mjs';

const tracked = (repo) => git(repo, 'ls-files').split('\n').filter(Boolean);
const planOf = (repo) => installPlan(repo, tracked(repo), runnerPlaces(repo, tracked(repo)));
const jobsOf = (text) => {
  const doc = readYaml(text);
  assert.notEqual(doc, null, 'the YAML reader of Noback reads the workflow');
  return doc.jobs;
};
const uses = (steps) => steps.filter((step) => step.uses !== undefined).map((step) => step.uses);
const runs = (steps) => steps.filter((step) => step.run !== undefined && !/noback-tool/.test(step.run)).map((step) => step.run);
const nobackSteps = (steps) => steps.filter((step) => /noback-tool/.test(step.run ?? ''));

const PNPM_GO = {
  'package.json': '{ "name": "root", "private": true }\n',
  'pnpm-workspace.yaml': "packages:\n  - 'packages/*'\n",
  'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
  'packages/cart/package.json': '{ "name": "cart", "devDependencies": { "vitest": "2.1.8" } }\n',
  'packages/cart/src/cart.test.ts': "it('adds', () => {\n  expect(1).toBe(1);\n});\n",
  'services/orders/go.mod': 'module example.com/orders\n\ngo 1.24\n',
  'services/orders/pricing_test.go': 'package orders\n\nimport "testing"\n\nfunc TestTotal(t *testing.T) {}\n',
};
const UV = {
  'pyproject.toml': '[project]\nname = "tide"\nversion = "0.1.0"\n\n[dependency-groups]\ntest = ["pytest>=8"]\nlint = ["ruff"]\n\n[tool.pytest.ini_options]\ntestpaths = ["tests"]\n',
  'uv.lock': 'version = 1\n',
  'src/tide/__init__.py': '',
  'tests/test_tide.py': 'def test_tide():\n    assert True\n',
};
const NPM = {
  'package.json': '{ "name": "plain", "devDependencies": { "jest": "29.7.0" } }\n',
  'package-lock.json': '{ "lockfileVersion": 3 }\n',
  'jest.config.js': 'module.exports = {};\n',
  'src/a.test.js': "test('a', () => {\n  expect(1).toBe(1);\n});\n",
};

test('NB-216 init: the workflow of the tests by name lists them in a job of its own, which installs what the runners need, and the check job reads that listing', () => {
  for (const [files, expected] of [
    [PNPM_GO, {
      uses: ['actions/checkout@v7', 'actions/setup-node@v7', 'pnpm/action-setup@v6', 'actions/setup-go@v6', 'actions/upload-artifact@v7'],
      runs: ['pnpm install --frozen-lockfile --ignore-scripts'],
    }],
    [UV, {
      uses: ['actions/checkout@v7', 'actions/setup-node@v7', 'astral-sh/setup-uv@v7', 'actions/upload-artifact@v7'],
      runs: ['uv sync --locked --group test', 'echo "$PWD/.venv/bin" >> "$GITHUB_PATH"'],
    }],
    [NPM, {
      uses: ['actions/checkout@v7', 'actions/setup-node@v7', 'actions/upload-artifact@v7'],
      runs: ['npm ci --ignore-scripts'],
    }],
  ]) {
    const repo = makeRepo(files);
    const jobs = jobsOf(workflowText('main', planOf(repo)));
    assert.deepEqual(Object.keys(jobs), ['tests-listed', 'noback']);
    const listed = jobs['tests-listed'].steps;
    assert.deepEqual(uses(listed), expected.uses);
    assert.deepEqual(runs(listed), expected.runs);
    const lister = nobackSteps(listed).at(-1);
    assert.equal(lister.run, 'bash "$RUNNER_TEMP/noback-tool/ci/noback.sh" list-tests');
    assert.equal(lister.env.NB_LISTINGS, '${{ runner.temp }}/noback-listings.json');
    assert.ok(listed.every((step) => step.env?.GH_TOKEN === undefined), 'no token where code of the change runs');
    const check = jobs.noback;
    assert.equal(check.needs, 'tests-listed');
    assert.equal(check.if, '${{ !cancelled() }}', 'the check runs when the listing failed, and fails closed');
    assert.deepEqual(uses(check.steps), ['actions/checkout@v7', 'actions/setup-node@v7', 'actions/download-artifact@v8']);
    assert.deepEqual(runs(check.steps), [], 'the check job runs no install and no command of the change');
    assert.deepEqual([check.steps.at(-1).env.NB_TIGHT, check.steps.at(-1).env.NB_LISTINGS], [true, '${{ runner.temp }}/listings/noback-listings.json']);
  }
  // Without the tests by name, the workflow is the one job it was.
  const jobs = jobsOf(workflowText('main'));
  assert.deepEqual(Object.keys(jobs), ['noback']);
});

test('NB-217 init: the package manager of the JavaScript runners is read from the lockfile, and it installs without lifecycle scripts', () => {
  const js = { 'vitest.config.ts': 'export default {};\n', 'src/a.test.ts': "it('a', () => {});\n" };
  const cases = [
    [{ 'package.json': '{ "packageManager": "pnpm@9.12.0" }\n', 'pnpm-lock.yaml': "lockfileVersion: '9.0'\n" }, 'pnpm install --frozen-lockfile --ignore-scripts', [{ uses: 'pnpm/action-setup@v6' }]],
    [{ 'package.json': '{}\n', 'pnpm-lock.yaml': "lockfileVersion: '6.0'\n" }, 'pnpm install --frozen-lockfile --ignore-scripts', [{ uses: 'pnpm/action-setup@v6', with: { version: 8 } }]],
    [{ 'package.json': '{}\n', 'yarn.lock': '# yarn lockfile v1\n' }, 'yarn install --frozen-lockfile --ignore-scripts', []],
    [{ 'package.json': '{}\n', 'yarn.lock': '__metadata:\n  version: 8\n', '.yarnrc.yml': 'nodeLinker: node-modules\n' }, 'yarn install --immutable --mode=skip-build', [{ run: 'corepack enable' }]],
    [{ 'package.json': '{}\n', 'bun.lock': '{}\n' }, 'bun install --frozen-lockfile --ignore-scripts', [{ uses: 'oven-sh/setup-bun@v2' }]],
    [{ 'package.json': '{}\n', 'package-lock.json': '{}\n' }, 'npm ci --ignore-scripts', []],
    [{ 'package.json': '{}\n' }, 'npm install --ignore-scripts', []],
  ];
  for (const [files, install, setup] of cases) {
    const plan = planOf(makeRepo({ ...js, ...files }));
    assert.equal(plan.advice.vitest, install, install);
    assert.deepEqual(plan.steps, [...setup, { run: install }], install);
  }
});

test('NB-218 init: pytest gets setup-python and an install of what the project names for its tests, or uv where there is a uv.lock', () => {
  const tests = { 'tests/test_a.py': 'def test_a():\n    assert True\n' };
  const cases = [
    // A project with an extra that names pytest: the project, editable, with that extra.
    [{ 'pyproject.toml': '[project]\nname = "a"\n\n[project.optional-dependencies]\ndev = ["pytest==9.1.1", "mypy"]\ndocs = ["sphinx"]\n' },
      ['python -m pip install --upgrade pip', 'python -m pip install -e ".[dev]"']],
    // Files of requirements: the base and those named for tests.
    [{ 'requirements.txt': 'attrs\n', 'requirements-test.txt': 'pytest\n', 'requirements-docs.txt': 'sphinx\n' },
      ['python -m pip install --upgrade pip', 'python -m pip install -r requirements-test.txt -r requirements.txt']],
    // A group of dependencies for the tests (PEP 735), read by pip from 25.1.
    [{ 'pyproject.toml': '[project]\nname = "a"\n\n[dependency-groups]\ntests = [\n  "pytest",\n]\n' },
      ['python -m pip install --upgrade pip', 'python -m pip install -e . --group tests']],
    // Nothing names pytest: it is installed by name.
    [{ 'setup.py': 'from setuptools import setup\nsetup()\n' },
      ['python -m pip install --upgrade pip', 'python -m pip install -e . pytest']],
  ];
  for (const [files, commands] of cases) {
    const plan = planOf(makeRepo({ ...tests, ...files }));
    assert.deepEqual(plan.steps, [{ uses: 'actions/setup-python@v7', with: { 'python-version': '3.x' } }, ...commands.map((run) => ({ run }))], commands.at(-1));
    assert.equal(plan.advice.pytest, commands.at(-1));
  }
  const pinned = planOf(makeRepo({ ...tests, '.python-version': '3.12\n', 'requirements.txt': 'pytest\n' }));
  assert.deepEqual(pinned.steps[0], { uses: 'actions/setup-python@v7', with: { 'python-version-file': '.python-version' } });
  const uv = planOf(makeRepo({ ...tests, 'uv.lock': 'version = 1\n', 'pyproject.toml': '[project]\nname = "a"\n\n[project.optional-dependencies]\ntest = ["pytest"]\n' }));
  assert.deepEqual(uv.steps, [{ uses: 'astral-sh/setup-uv@v7' }, { run: 'uv sync --locked --extra test' }, { run: 'echo "$PWD/.venv/bin" >> "$GITHUB_PATH"' }]);
  assert.equal(uv.advice.pytest, 'uv sync --locked --extra test');
});

test('NB-219 init: Go gets setup-go at the version of the go.mod of its first folder, Cargo the toolchain of the runner, and the advice names each', () => {
  const go = planOf(makeRepo({ 'services/api/go.mod': 'module example.com/api\n', 'services/api/a_test.go': 'package api\n' }));
  assert.deepEqual(go.steps, [{ uses: 'actions/setup-go@v6', with: { 'go-version-file': 'services/api/go.mod' } }]);
  assert.equal(go.advice.go, 'actions/setup-go with go-version-file: services/api/go.mod');
  const root = planOf(makeRepo({ 'go.mod': 'module example.com/a\n', 'a_test.go': 'package a\n' }));
  assert.deepEqual(root.steps, [{ uses: 'actions/setup-go@v6', with: { 'go-version-file': 'go.mod' } }]);
  const cargo = planOf(makeRepo({ 'Cargo.toml': '[package]\nname = "a"\n', 'src/lib.rs': 'pub fn a() {}\n' }));
  assert.deepEqual(cargo.steps, []);
  assert.equal(cargo.advice.cargo, 'the Rust toolchain of the runner image');
});

// A stand-in runner that writes a mark when it runs and prints pytest ids.
const LISTER = "import { writeFileSync } from 'node:fs';\nwriteFileSync('ran.txt', 'x');\nconsole.log(process.argv.slice(2).join('\\n'));\n";
const byName = (args) => ratchet({ type: 'set', better: 'higher', run: `node lister.mjs ${args}`, format: 'pytest-collect' });
function listedRepo() {
  const repo = makeRepo({
    'lister.mjs': LISTER,
    '.gitignore': 'ran.txt\nlistings.json\n',
    'noback.json': { version: 1, approval: { mode: 'record' }, ratchets: { 'tests-pytest': byName('t.py::test_a t.py::test_b') } },
    'noback.lock.json': { version: 1, ratchets: { 'tests-pytest': ['t.py::test_a', 't.py::test_b'] } },
  });
  git(repo, 'tag', 'base');
  return repo;
}

test('NB-220 list-tests: it runs the listing commands of the tests held by name, of the base and of the change, and writes what each printed, bound to HEAD', () => {
  const repo = listedRepo();
  write(repo, 'noback.json', { version: 1, approval: { mode: 'record' }, ratchets: { 'tests-pytest': byName('t.py::test_a t.py::test_b t.py::test_c'), other: ratchet({ type: 'number', better: 'lower', run: 'node -e "console.log(1)"' }) } });
  commitAll(repo, 'a new command');
  const { status, stdout, stderr } = cli(repo, ['list-tests', '--base', 'base', '--out', 'listings.json']);
  assert.equal(status, 0, stderr);
  const file = JSON.parse(readFileSync(join(repo, 'listings.json'), 'utf8'));
  assert.equal(file.schema, 'noback.listings/1');
  assert.equal(file.commit, git(repo, 'rev-parse', 'HEAD'));
  assert.deepEqual(file.listings.map((item) => [item.run, item.status, item.stdout.trim().split('\n').length]), [
    ['node lister.mjs t.py::test_a t.py::test_b', 0, 2],
    ['node lister.mjs t.py::test_a t.py::test_b t.py::test_c', 0, 3],
  ]);
  assert.match(stdout, /^listed 2 commands of the tests held by name into listings\.json$/m);
  // A command that fails is written with its status: the check fails on it, as if it had run there.
  write(repo, 'noback.json', { version: 1, approval: { mode: 'record' }, ratchets: { 'tests-pytest': ratchet({ type: 'set', better: 'higher', run: 'node -e "process.exit(3)"', format: 'pytest-collect' }) } });
  commitAll(repo, 'broken');
  assert.equal(cli(repo, ['list-tests', '--out', 'listings.json']).status, 0);
  assert.deepEqual(JSON.parse(readFileSync(join(repo, 'listings.json'), 'utf8')).listings.map((item) => item.status), [3]);
  assert.equal(cli(repo, ['list-tests']).status, 2, 'the file to write is named');
});

test('NB-221 check: with --listings it reads what the job of the listings printed and runs none of those commands; a listing of another commit, one missing or one that failed stops with exit 2', () => {
  const repo = listedRepo();
  write(repo, 'noback.lock.json', { version: 1, ratchets: { 'tests-pytest': ['t.py::test_a', 't.py::test_b'] } });
  const head = git(repo, 'rev-parse', 'HEAD');
  const listing = (listings, commit = head) => write(repo, 'listings.json', { schema: 'noback.listings/1', commit, listings });
  const run = 'node lister.mjs t.py::test_a t.py::test_b';
  listing([{ run, status: 0, stdout: 't.py::test_a\n' }]);
  const slipped = cli(repo, ['check', '--base', 'base', '--listings', 'listings.json']);
  assert.equal(slipped.status, 1, slipped.stdout + slipped.stderr);
  assert.match(slipped.stdout, /- t\.py::test_b {3}in the lock, missing now/);
  assert.equal(existsSync(join(repo, 'ran.txt')), false, 'the command of the ratchet did not run');
  listing([{ run, status: 0, stdout: 't.py::test_a\nt.py::test_b\n' }]);
  assert.equal(cli(repo, ['check', '--base', 'base', '--listings', 'listings.json']).status, 0);
  listing([{ run, status: 0, stdout: 't.py::test_a\nt.py::test_b\n' }], '0'.repeat(40));
  const other = cli(repo, ['check', '--base', 'base', '--listings', 'listings.json']);
  assert.equal(other.status, 2);
  assert.match(other.stderr, /--listings: listings\.json lists the tests of commit 0{40}, not of HEAD/);
  listing([{ run: 'node lister.mjs', status: 0, stdout: '' }]);
  const missing = cli(repo, ['check', '--base', 'base', '--listings', 'listings.json']);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /ratchet "tests-pytest": listings\.json holds no output of its command; noback list-tests writes it/);
  listing([{ run, status: 3, stdout: '', stderr: 'no module named pytest' }]);
  const failed = cli(repo, ['check', '--base', 'base', '--listings', 'listings.json']);
  assert.equal(failed.status, 2);
  assert.match(failed.stderr, /ratchet "tests-pytest": measure exited with status 3: no module named pytest/);
  write(repo, 'listings.json', '{"schema":"other"}\n');
  assert.match(cli(repo, ['check', '--base', 'base', '--listings', 'listings.json']).stderr, /--listings: listings\.json is not a file of noback list-tests \(schema noback\.listings\/1\)/);
  assert.equal(existsSync(join(repo, 'ran.txt')), false);
});

test('NB-216 init: --tests-by-name --github writes the workflow with the job of the listings, and the advice names the package manager found', posixOnly, () => {
  const repo = makeRepo({
    'package.json': '{\n  "packageManager": "pnpm@9.12.0",\n  "devDependencies": { "vitest": "^3.2.0" }\n}\n',
    'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
    'src/a.test.ts': 'test("adds", () => {\n  expect(1).toBe(1);\n});\n',
  });
  write(repo, 'node_modules/.bin/vitest', '#!/bin/sh\nprintf \'[{"name":"adds","file":"%s/src/a.test.ts"}]\\n\' "$PWD"\n');
  chmodSync(join(repo, 'node_modules/.bin/vitest'), 0o755);
  const { status, stdout, stderr } = cli(repo, ['init', '--github', '--tests-by-name']);
  assert.equal(status, 0, stdout + stderr);
  assert.match(stdout, /^tests-vitest runs "npx --no-install vitest list --json" on every check: that runs code of the change, so CI installs the dependencies first \(pnpm install --frozen-lockfile --ignore-scripts\); a test moved or renamed with the same body passes, any other test that goes needs a record$/m);
  assert.match(stdout, /^the workflow lists the tests in a job of its own, tests-listed, and the check reads that listing without running code of the change$/m);
  const jobs = jobsOf(readFileSync(join(repo, '.github/workflows/noback.yml'), 'utf8'));
  assert.deepEqual(runs(jobs['tests-listed'].steps), ['pnpm install --frozen-lockfile --ignore-scripts']);
});

test('NB-221 action: list-tests true runs noback list-tests into the file of listings, and otherwise that file is passed to the check', () => {
  const action = readFileSync(new URL('../action.yml', import.meta.url), 'utf8');
  assert.match(action, /^ {2}list-tests:\n(?: {4}.*\n)*? {4}default: 'false'$/m);
  assert.match(action, /^ {2}listings:\n(?: {4}.*\n)*? {4}default: ''$/m);
  assert.match(action, /noback\.mjs" list-tests "\$\{list_args\[@\]\}" --out "\$NB_LISTINGS"/);
  assert.match(action, /args\+=\(--listings "\$NB_LISTINGS"\)/);
  assert.match(action, /The input list-tests must be true or false/);
});

// Round 18, track E4. 17 Dec 2026, a new-user evaluator (nuovo3-r6): "the generated tests-listed job
// has no build step", so a workspace whose tests import what `tsc -b` builds lists nothing. The job
// runs the step the test script depends on when the root package.json shows it, and init says where
// to add one when it does not.
test('NB-469 init: the job of the listings runs the pretest script, else a build script that runs tsc -b, after the install; otherwise init says where to add the build', () => {
  const js = { 'vitest.config.ts': 'export default {};\n', 'src/a.test.ts': "it('a', () => {});\n", 'package-lock.json': '{}\n' };
  const cases = [
    [{ scripts: { pretest: 'node scripts/gen.mjs', build: 'tsc -b', test: 'vitest run' } }, 'npm run pretest'],
    [{ scripts: { build: 'tsc -b', test: 'vitest run' } }, 'npm run build'],
    [{ scripts: { build: 'tsc --build tsconfig.build.json', test: 'vitest run' } }, 'npm run build'],
    [{ scripts: { build: 'vite build', test: 'vitest run' } }, null],
    [{ scripts: { test: 'vitest run' } }, null],
  ];
  for (const [manifest, build] of cases) {
    const plan = planOf(makeRepo({ ...js, 'package.json': `${JSON.stringify(manifest)}\n` }));
    assert.deepEqual(runs(plan.steps), ['npm ci --ignore-scripts', ...(build === null ? [] : [build])], JSON.stringify(manifest));
    assert.equal(plan.build, build, JSON.stringify(manifest));
  }
  const { 'package-lock.json': _npm, ...bare } = js;
  const pnpm = planOf(makeRepo({ ...bare, 'pnpm-lock.yaml': "lockfileVersion: '9.0'\n", 'package.json': '{ "scripts": { "build": "tsc -b" } }\n' }));
  assert.deepEqual(runs(pnpm.steps), ['pnpm install --frozen-lockfile --ignore-scripts', 'pnpm run build']);
  // A Python runner alone builds nothing of Node.
  assert.equal(planOf(makeRepo({ 'tests/test_a.py': 'def test_a():\n    assert True\n', 'package.json': '{ "scripts": { "build": "tsc -b" } }\n' })).build, null);
});

test('NB-469 init: --tests-by-name --github names the build the job runs, or the place to add one', posixOnly, () => {
  for (const [scripts, line] of [
    [{ build: 'tsc -b' }, /^the job tests-listed runs "npm run build" after the install, since the build script of package\.json runs tsc -b$/m],
    [{}, /^the job tests-listed builds nothing before it lists the tests: when they import built files, add the build step after the install in \.github\/workflows\/noback\.yml$/m],
  ]) {
    const repo = makeRepo({
      'package.json': `${JSON.stringify({ scripts, devDependencies: { vitest: '^3.2.0' } })}\n`,
      'package-lock.json': '{}\n',
      'src/a.test.ts': 'test("adds", () => {\n  expect(1).toBe(1);\n});\n',
    });
    write(repo, 'node_modules/.bin/vitest', '#!/bin/sh\nprintf \'[{"name":"adds","file":"%s/src/a.test.ts"}]\\n\' "$PWD"\n');
    chmodSync(join(repo, 'node_modules/.bin/vitest'), 0o755);
    const { status, stdout, stderr } = cli(repo, ['init', '--github', '--tests-by-name']);
    assert.equal(status, 0, stdout + stderr);
    assert.match(stdout, line);
  }
});
