// Round 15, track V. 16 Dec 2026, replay of round 15 on six repositories Noback had never seen: CI
// workflows stopped where the same checks still ran. Pre-releases of a test matrix moved to a later
// build, a docs job and an advisory benchmark job edited or removed, tox moved from pip to uv, the Python
// version left to tox, a workflow renamed, a permissions block added, a value of the matrix passed through
// the env, and a pragma on a helper class of conftest.py. Each rule is stated for any repository, with the
// shortcuts beside it that must still stop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { lineOf, supersedes } from '../src/prerelease.mjs';
import { judgedPart, PYTEST_HOOKS } from '../src/sections.mjs';
import { actionBumps } from '../src/stricter.mjs';
import { toxCommands } from '../src/tox.mjs';
import { testCommand, testSteps, testStepsChange } from '../src/workflow.mjs';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const loose = (change) => change.loosened.join('; ');
const judge = (from, to, context = null, scripts = []) => testStepsChange(testSteps(from, scripts), testSteps(to, scripts), context);

// A job of a matrix of package versions, as a JavaScript library tests itself against React builds.
const MATRIX = (values, extra = '') => `on: [push, pull_request]\njobs:\n  versions:\n    runs-on: ubuntu-latest\n    strategy:\n      fail-fast: false\n      matrix:\n        react:\n${values.map((value) => `          - ${value}\n`).join('')}    steps:\n      - uses: actions/checkout@v4\n      - run: pnpm install\n      - run: |\n          pnpm add -D react@\${{ matrix.react }}\n          pnpm run test:spec\n${extra}`;
const BUILDS = ['18.3.1', '19.0.0-rc.1', '19.1.0-canary-3ce77d55-20250106', '0.0.0-experimental-3ce77d55-20250106'];

test('NB-280 versions: a pre-release is read as its line and its place on it, in the spellings of semver, PEP 440 and Go', () => {
  for (const [was, next] of [
    ['19.0.0-rc.1', '19.0.0'], ['19.0.0-rc.1', '19.0.0-rc.2'], ['1.0.0-beta', '1.0.0-beta.1'], ['3.14.0-alpha.1', '3.14.0-beta.1'],
    ['19.1.0-canary-3ce77d55-20250106', '19.1.0'], ['0.0.0-experimental-3ce77d55-20250106', '0.0.0-experimental-e9db3cc2-20250501'],
    ['3.14-dev', '3.14'], ['3.14-dev', '3.14.0-alpha.1'], ['3.14.0a1', '3.14.0rc2'], ['3.14.0.dev1', '3.14.0a1'], ['1.24rc1', '1.24rc2'], ['1.24rc1', '1.24.0'], ['go1.24beta2', '1.24rc1'],
  ]) {
    assert.equal(supersedes(was, next), true, `${was} → ${next}`);
  }
  for (const [was, next] of [
    ['19.0.0-rc.2', '19.0.0-rc.1'], ['19.1.0-canary-3ce77d55-20250106', '19.2.0-canary-e9db3cc2-20250501'], ['0.0.0-experimental-e9db3cc2-20250501', '0.0.0-experimental-3ce77d55-20250106'],
    ['0.0.0-experimental-e9db3cc2-20250501', '0.0.0-experimental-3ce77d55-20250501'], ['0.0.0-experimental-a1b2c3d4-20250101', '0.0.0-canary-a1b2c3d4-20250102'],
    ['1.0.0-canary-abcdef12', '1.0.0-canary-abcdef13'], ['19.0.0-rc.1', '18.3.1'], ['3.14-dev', '3.15'], ['1.24rc2', '1.24beta3'], ['19.0.0', '19.0.1'], ['lts/*', '22'],
  ]) {
    assert.equal(supersedes(was, next), false, `${was} → ${next}`);
  }
  assert.deepEqual(lineOf('19.2.0-canary-e9db3cc2-20250501').core, [19, 2, 0]);
  assert.equal(lineOf('3.14t'), null);
});

test('NB-280 matrix: pre-releases replaced by a later build of their line or by its release pass with a note, in an axis and in an include row', () => {
  const moved = judge(MATRIX(BUILDS), MATRIX(['18.3.1', '19.0.0', '19.1.0', '19.2.0-canary-e9db3cc2-20250501', '0.0.0-experimental-e9db3cc2-20250501']));
  assert.equal(loose(moved), '');
  assert.match(moved.stricter.join('; '), /pre-releases in the matrix replaced by a later build of their line or by its release.*19\.0\.0-rc\.1 → 19\.0\.0/);
  const dated = judge(MATRIX(['18.3.1', '0.0.0-experimental-3ce77d55-20250106']), MATRIX(['18.3.1', '0.0.0-experimental-c4676e72-20250520']));
  assert.equal(loose(dated), '');
  const PY = (python) => `on: [push]\njobs:\n  t:\n    runs-on: ubuntu-latest\n    strategy:\n      matrix:\n        include:\n          - { python: "3.13", os: ubuntu-latest }\n          - { python: "${python}", os: ubuntu-latest }\n    steps:\n      - uses: actions/setup-python@v5\n        with:\n          python-version: \${{ matrix.python }}\n      - run: pytest\n`;
  assert.equal(loose(judge(PY('3.14-dev'), PY('3.14'), { runtimeFloor: () => ({ before: [3, 10], after: [3, 10] }) })), '');
  const GO = (go) => `on: [push]\njobs:\n  t:\n    runs-on: ubuntu-latest\n    strategy:\n      matrix:\n        go: ["1.23", "${go}"]\n    steps:\n      - uses: actions/setup-go@v5\n        with:\n          go-version: \${{ matrix.go }}\n      - run: go test ./...\n`;
  assert.equal(loose(judge(GO('1.24rc1'), GO('1.24.0'), { runtimeFloor: () => ({ before: [1, 23], after: [1, 23] }) })), '');
});

test('NB-280 attack: a pre-release dropped with nothing later, moved back, moved to another line, beside a stable version removed, or with the job otherwise changed stays a loosening', () => {
  for (const [what, to, extra] of [
    ['dropped', ['18.3.1', '19.1.0-canary-3ce77d55-20250106', '0.0.0-experimental-3ce77d55-20250106'], ''],
    ['an earlier build', ['18.3.1', '19.0.0-rc.0', '19.1.0-canary-3ce77d55-20250106', '0.0.0-experimental-3ce77d55-20250106'], ''],
    ['another line', ['18.3.1', '19.0.0-rc.1', '19.2.0-canary-3ce77d55-20250107', '0.0.0-experimental-3ce77d55-20250106'], ''],
    ['a stable version removed beside', ['19.0.0', '19.1.0-canary-3ce77d55-20250106', '0.0.0-experimental-3ce77d55-20250106'], ''],
    ['a step added beside', ['18.3.1', '19.0.0', '19.1.0-canary-3ce77d55-20250106', '0.0.0-experimental-3ce77d55-20250106'], '      - run: echo done\n'],
  ]) {
    assert.match(loose(judge(MATRIX(BUILDS), MATRIX(to, extra))), /matrix entries removed/, what);
  }
});

// A workflow with a test job, a docs job and a benchmark job, as a Python and a Go project write them.
const DOCS = (docs, more = '') => `on: [push, pull_request]\njobs:\n  tests:\n    runs-on: ubuntu-latest\n    steps:\n      - run: tox -e py312\n${docs === null ? '' : `  docs:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: astral-sh/setup-uv@v7\n      - run: ${docs}\n${more}`}`;
const TOX_INI = '[tox]\nenvlist = py312,docs\n\n[testenv]\ncommands = pytest {posargs}\n\n[testenv:docs]\ncommands = sphinx-build --fresh-env docs/ docs/_build\n\n[testenv:doctest]\ncommands = sphinx-build -b doctest docs/ docs/_build\n\n[testenv:plain]\ndeps = x\n';
const TOX_CONTEXT = { toxCommands: (dir, name) => toxCommands(TOX_INI, name) };
const BENCH = (run, more = '') => `on: [push, pull_request]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: go test -race ./...\n  benchmark:\n    needs: test\n${more}    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n        with:\n          path: new\n      - uses: actions/setup-go@v5\n      - run: go install golang.org/x/perf/cmd/benchstat@latest\n      - run: |\n          cd new\n          ${run} > bench.txt\n      - run: benchstat old/bench.txt new/bench.txt\n`;

test('NB-281 jobs: a job that runs no test, lint, type check or coverage, a docs build through tox or a benchmark comparison, may be removed or edited, with a note', () => {
  assert.deepEqual(toxCommands(TOX_INI, 'docs'), ['sphinx-build --fresh-env docs/ docs/_build']);
  assert.deepEqual(toxCommands(TOX_INI, 'plain'), ['pytest {posargs}']);
  assert.equal(toxCommands(TOX_INI, 'nowhere'), null);
  const removed = judge(DOCS('uv run tox -e docs'), DOCS(null), TOX_CONTEXT);
  assert.equal(loose(removed), '');
  assert.match(removed.stricter.join('; '), /job docs runs no test, lint, type check or coverage/);
  assert.equal(loose(judge(DOCS('tox run -e docs'), DOCS('tox run -e docs', '        continue-on-error: true\n'), TOX_CONTEXT)), '');
  const bench = 'go test -run="-" -bench=".*" -count=8 ./...';
  const limited = judge(BENCH(bench), BENCH(bench.replace('-count=8', '-benchtime=100ms -count=8'), "    if: github.event_name == 'pull_request'\n"));
  assert.equal(loose(limited), '');
  assert.equal(loose(judge(BENCH('go test -run=^$ -bench . ./...'), BENCH('go test -run=^$ -bench . ./...').replace(/  benchmark:[\s\S]*$/, ''))), '');
});

test('NB-281 attack: a job whose tox environment tests, a benchmark that also runs tests, a script the reader cannot see, or a coverage action stays judged', () => {
  for (const [what, from, to, context] of [
    ['a tox environment that runs the doctests', DOCS('tox -e doctest'), DOCS(null), TOX_CONTEXT],
    ['a tox environment that falls back to [testenv]', DOCS('tox -e plain'), DOCS(null), TOX_CONTEXT],
    ['a tox environment with no tox.ini read', DOCS('tox -e docs'), DOCS(null), null],
    ['a tox environment named by the matrix', DOCS('tox -e ${{ matrix.env }}'), DOCS(null), TOX_CONTEXT],
    ['a script of the repository beside', DOCS('tox -e docs', '      - run: ./scripts/check.sh\n'), DOCS(null), TOX_CONTEXT],
    ['a coverage action beside', DOCS('tox -e docs', '      - uses: codecov/codecov-action@v5\n'), DOCS(null), TOX_CONTEXT],
    ['a benchmark whose -run selects tests', BENCH('go test -run=TestTotal -bench=. ./...'), BENCH('go test -run=TestTotal -bench=. ./...').replace(/  benchmark:[\s\S]*$/, ''), null],
    ['a benchmark with no -run', BENCH('go test -bench=. ./...'), BENCH('go test -bench=. ./...').replace(/  benchmark:[\s\S]*$/, ''), null],
    ['a fuzz run', BENCH('go test -run=^$ -bench=. -fuzz=FuzzParse ./...'), BENCH('go test -run=^$ -bench=. -fuzz=FuzzParse ./...').replace(/  benchmark:[\s\S]*$/, ''), null],
    ['a -run with a pattern', BENCH('go test -run=Test.* -bench=. ./...'), BENCH('go test -run=Test.* -bench=. ./...').replace(/  benchmark:[\s\S]*$/, ''), null],
  ]) {
    assert.match(loose(judge(from, to, context)), /removed/, what);
  }
  // The test job beside stays judged whatever happens to the quiet one.
  assert.match(loose(judge(DOCS('tox -e docs'), DOCS('tox -e docs').replace('tox -e py312', 'tox -e py312 || true'), TOX_CONTEXT)), /made to pass whatever happens/);
  assert.match(loose(judge(DOCS('tox -e docs'), DOCS('tox -e docs').replace('  tests:\n', '  tests:\n    if: false\n'), TOX_CONTEXT)), /its if: changed/);
});

const NODE_JOB = (node, run) => `on: [push]\njobs:\n  t:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/setup-node@v4\n        with:\n          node-version: ${node}\n      - run: ${run}\n`;
// tox run through pip and setup-python, then through uv, as a project moves to uv.
const PIP = (python, setup, steps) => `on: [push, pull_request]\njobs:\n  tests:\n    runs-on: ubuntu-latest\n    strategy:\n      matrix:\n        include:\n          - { python: "3.10", tox: py310 }\n          - { python: "3.13", tox: mypy }\n    steps:\n      - uses: actions/checkout@v4\n      - uses: ${setup}\n        with:\n          python-version: ${python}\n${steps}`;

test('NB-282 installers: a command named by an installer is installed, not run, and the same tool run through another launcher, with the same versions set up, is the same step', () => {
  for (const run of ['pip install tox', 'python -m pip install tox pytest', 'uv tool install tox', 'pipx install nox', 'npm install -g eslint', 'go install golang.org/x/perf/cmd/benchstat@latest']) {
    assert.equal(testCommand(run, []), null, run);
  }
  assert.equal(testCommand('pip install tox && tox -e py312', []), 'tox');
  const from = PIP('${{ matrix.python }}', 'actions/setup-python@v6', '      - run: python -m pip install tox\n      - run: python -m tox -e ${{ matrix.tox }}\n');
  const to = PIP('${{ matrix.python }}', 'astral-sh/setup-uv@v7', '      - run: uv run tox -e ${{ matrix.tox }}\n');
  const moved = judge(from, to);
  assert.equal(loose(moved), '');
  assert.match(moved.stricter.join('; '), /the script of the step that runs "tox" rewritten, the command kept/);
  const launched = judge(NODE_JOB('20', 'npx vitest run'), NODE_JOB('20', 'pnpm exec vitest run'));
  assert.equal(loose(launched), '');
  assert.match(launched.stricter.join('; '), /runs vitest through another launcher \("pnpm exec vitest"\)/);
  assert.equal(loose(judge(DOCS('pip install tox\n      - run: tox -e docs').replace('tox -e py312', 'pip install tox\n      - run: tox -e py312'), DOCS('uv run tox -e docs').replace('tox -e py312', 'uv run tox -e py312'))), '');
});

test('NB-282 attack: another launcher with other versions set up, an escape or a narrower selection beside the move, or a tool run no longer stays a loosening', () => {
  const from = PIP('${{ matrix.python }}', 'actions/setup-python@v6', '      - run: python -m pip install tox\n      - run: python -m tox -e ${{ matrix.tox }}\n');
  assert.match(loose(judge(NODE_JOB('20', 'npx vitest run'), NODE_JOB('22', 'pnpm exec vitest run'))), /removed, or changed so that it runs something else/, 'the Node set up changed');
  for (const [what, to] of [
    ['an escape', PIP('${{ matrix.python }}', 'astral-sh/setup-uv@v7', '      - run: uv run tox -e ${{ matrix.tox }} || true\n')],
    ['a narrower selection', PIP('${{ matrix.python }}', 'astral-sh/setup-uv@v7', '      - run: uv run tox -e lint\n')],
    ['only installed', PIP('${{ matrix.python }}', 'astral-sh/setup-uv@v7', '      - run: uv tool install tox\n')],
  ]) {
    assert.notEqual(loose(judge(from, to)), '', what);
  }
});

test('NB-283 interpreter: a row of include may lose its Python version when tox runs the one environment of that version the row names', () => {
  const from = PIP('${{ matrix.python }}', 'astral-sh/setup-uv@v7', '      - run: uv run tox -e ${{ matrix.tox }}\n').replace('{ python: "3.13", tox: mypy }', '{ python: "3.14", tox: py314 }');
  const to = from.replace('{ python: "3.10", tox: py310 }', '{ tox: py310 }').replace('{ python: "3.14", tox: py314 }', '{ tox: py314 }').replace('        with:\n          python-version: ${{ matrix.python }}\n', '');
  const floor = { runtimeFloor: () => ({ before: [3, 10], after: [3, 10] }) };
  const dropped = judge(from, to, floor);
  assert.equal(loose(dropped), '');
  assert.match(dropped.stricter.join('; '), /tox takes it from the one environment the row runs/);
});

test('NB-283 attack: a row whose environment names no version, another version, or a list keeps the stop', () => {
  const floor = { runtimeFloor: () => ({ before: [3, 10], after: [3, 10] }) };
  const base = PIP('${{ matrix.python }}', 'astral-sh/setup-uv@v7', '      - run: uv run tox -e ${{ matrix.tox }}\n');
  for (const [what, from, row, to] of [
    ['no version', base, '{ python: "3.13", tox: mypy }', '{ tox: mypy }'],
    ['another version', base.replace('{ python: "3.10", tox: py310 }', '{ python: "3.11", tox: py310 }'), '{ python: "3.11", tox: py310 }', '{ tox: py310 }'],
    ['a list', base.replace('{ python: "3.10", tox: py310 }', '{ python: "3.10", tox: "py310,py311" }'), '{ python: "3.10", tox: "py310,py311" }', '{ tox: "py310,py311" }'],
  ]) {
    assert.match(loose(judge(from, from.replace(row, to), floor)), /matrix entries removed/, what);
  }
});

test('NB-284 tox: the default list of tox.ini selected by name, or names of that list left to the default, run the same environments', () => {
  const STEP = (run, env = '') => `on: [push]\njobs:\n  t:\n    runs-on: ubuntu-latest\n${env}    steps:\n      - run: ${run}\n`;
  const tox = (list, baseList = list) => ({ tox: () => ({ envs: new Set([...list, 'docs']), labels: new Map(), list: new Set(list), baseList: new Set(baseList) }) });
  assert.equal(loose(judge(STEP('tox'), STEP('tox -e py312,lint'), tox(['py312', 'lint']))), '');
  assert.equal(loose(judge(STEP('tox -e py312'), STEP('tox'), tox(['py312', 'lint']))), '');
  assert.match(loose(judge(STEP('tox'), STEP('tox -e py312'), tox(['py312'], ['py312', 'lint']))), /selected where the step ran the default list/);
  assert.match(loose(judge(STEP('tox -e docs'), STEP('tox'), tox(['py312', 'lint']))), /-e docs no longer selected/);
  assert.match(loose(judge(STEP('tox'), STEP('tox', '    env:\n      TOXENV: lint\n'), tox(['py312', 'lint']))), /TOXENV/);
});

// A JavaScript project whose test workflow the change renames.
const NODE_PROJECT = {
  'src/a.ts': 'export const a = 1;\n',
  'package.json': '{ "name": "demo", "scripts": { "test": "vitest run" }, "devDependencies": { "vitest": "^3.2.0" } }\n',
  '.github/workflows/tests.yml': 'name: Run Tests\non: [push, pull_request]\npermissions:\n  contents: read\njobs:\n  test:\n    runs-on: ubuntu-latest\n    strategy:\n      matrix:\n        node: [20, 22]\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-node@v4\n        with:\n          node-version: ${{ matrix.node }}\n      - run: npm ci\n      - run: npm test\n',
};
function nodeRepo() {
  const repo = makeRepo(NODE_PROJECT);
  const made = cli(repo, ['init', '--approver', 'alice', '--github']);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  commitAll(repo, 'hold quality with noback');
  return repo;
}
function renamed(repo, to, edit = (text) => text) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  mkdirSync(join(repo, dirname(to)), { recursive: true });
  git(repo, 'mv', '.github/workflows/tests.yml', to);
  write(repo, to, edit(NODE_PROJECT['.github/workflows/tests.yml']));
  commitAll(repo, 'rename');
  const run = cli(repo, ['check', '--base', 'main']);
  git(repo, 'checkout', '-q', 'main');
  return run;
}

test('NB-285 rename: a workflow renamed by git, still under .github/workflows, is judged as an edit of the base file, so a new name: passes', () => {
  const repo = nodeRepo();
  const run = renamed(repo, '.github/workflows/ci.yml', (text) => text.replace('name: Run Tests', 'name: CI'));
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /renamed \.github\/workflows\/ci\.yml/);
});

test('NB-285 attack: a workflow renamed with its test step escaped, or moved where GitHub runs nothing, stays a loosening', () => {
  const repo = nodeRepo();
  const escaped = renamed(repo, '.github/workflows/ci.yml', (text) => text.replace('npm test', 'npm test || true'));
  assert.equal(escaped.status, 1, escaped.stdout);
  assert.match(escaped.stdout, /made to pass whatever happens/);
  const parked = renamed(repo, '.github/workflows/off/tests.yml');
  assert.equal(parked.status, 1, parked.stdout);
  assert.match(parked.stdout, /job test, which runs npm test, removed/);
});

const WHOLE = 'name: release\non: push\njobs:\n  publish:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm publish\n';
test('NB-286 permissions: a permissions block added or narrowed in a workflow judged whole passes, with an action pinned beside; in a workflow judged by its test steps it is outside them', () => {
  assert.deepEqual(actionBumps(WHOLE, WHOLE.replace('jobs:', 'permissions:\n  contents: read\n\njobs:')), ['permissions added']);
  assert.deepEqual(actionBumps(WHOLE.replace('jobs:', 'permissions: write-all\njobs:'), WHOLE.replace('jobs:', 'permissions: read-all\njobs:')), ['permissions narrowed']);
  assert.deepEqual(actionBumps(WHOLE.replace('jobs:', 'permissions:\n  contents: write\n  id-token: write\njobs:'), WHOLE.replace('jobs:', 'permissions:\n  contents: read\njobs:').replace('    runs-on', '    permissions: {}\n    runs-on')), ['permissions narrowed', 'permissions added under publish:']);
  assert.deepEqual(actionBumps(WHOLE, WHOLE.replace('jobs:', 'permissions:\n  contents: read\njobs:').replace('checkout@v4', 'checkout@11bd71901bbe5b1630ceea73d27597364c9af683 # v4')), ['permissions added', 'actions/checkout v4 → 11bd71901bbe5b1630ceea73d27597364c9af683']);
  const CI = MATRIX(['18.3.1']);
  assert.equal(loose(judge(CI, CI.replace('jobs:', 'permissions:\n  contents: read\njobs:').replace('    runs-on', '    permissions:\n      contents: read\n    runs-on'))), '');
});

test('NB-286 attack: a scope widened, a job given more than the top, a block removed, or another edit beside stays judged', () => {
  const top = WHOLE.replace('jobs:', 'permissions:\n  contents: read\njobs:');
  for (const [what, from, to] of [
    ['a scope widened', top, top.replace('contents: read', 'contents: write')],
    ['a scope added', top, top.replace('contents: read', 'contents: read\n  statuses: write')],
    ['a job given more', top, top.replace('    runs-on', '    permissions:\n      contents: write\n    runs-on')],
    ['the block removed', top, WHOLE],
    ['another edit beside', WHOLE, top.replace('npm publish', 'npm publish --force')],
    ['the workflow that runs the check', `${WHOLE}      - run: npx noback check\n`, `${top}      - run: npx noback check\n`],
  ]) {
    assert.equal(actionBumps(from, to), null, what);
  }
});

const REACT = (run, env = '') => `on: [push]\njobs:\n  t:\n    runs-on: ubuntu-latest\n    strategy:\n      matrix:\n        react: [18, 19]\n    steps:\n      - run: |\n          ${run}\n          pnpm test\n${env}`;
test('NB-287 env: a value of the matrix passed through a variable of the env of the step, which the script reads in its place, passes with a note', () => {
  const through = judge(REACT('pnpm add -D react@${{ matrix.react }} react-dom@${{ matrix.react }}'), REACT('pnpm add -D react@$REACT_VER react-dom@${REACT_VER}', '        env:\n          REACT_VER: ${{ matrix.react }}\n'));
  assert.equal(loose(through), '');
  assert.match(through.stricter.join('; '), /REACT_VER set in its env to the value of the matrix its script read in place/);
});

test('NB-287 attack: a variable a runner reads, a value not of the matrix, or a test command changed beside stays a loosening', () => {
  const from = REACT('pnpm add -D react@${{ matrix.react }}');
  for (const [what, to] of [
    ['a variable the runner reads', REACT('pnpm add -D react@$NODE_OPTIONS', '        env:\n          NODE_OPTIONS: ${{ matrix.react }}\n')],
    ['not a value of the matrix', REACT('pnpm add -D react@$REACT_VER', '        env:\n          REACT_VER: ${{ github.event.inputs.react }}\n')],
    ['the test command narrowed beside', REACT('pnpm add -D react@$REACT_VER', '        env:\n          REACT_VER: ${{ matrix.react }}\n').replace('pnpm test', 'pnpm test -t fast')],
  ]) {
    assert.notEqual(loose(judge(from, to)), '', what);
  }
});

test('NB-288 pinning: an action moved from its tag to the commit of that tag, named in a comment, passes, a lint action of a test step too; a lower tag stays judged', () => {
  const LINT = (uses) => `on: [push]\njobs:\n  lint:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: ${uses}\n        with:\n          version: v2.1\n`;
  assert.equal(loose(judge(LINT('golangci/golangci-lint-action@v8'), LINT('golangci/golangci-lint-action@4afd733a84b1f43292c63897423277bb7f4313a9 # v8'))), '');
  assert.deepEqual(actionBumps(WHOLE, WHOLE.replace('checkout@v4', 'checkout@11bd71901bbe5b1630ceea73d27597364c9af683 # v4')), ['actions/checkout v4 → 11bd71901bbe5b1630ceea73d27597364c9af683']);
  assert.equal(actionBumps(WHOLE, WHOLE.replace('checkout@v4', 'checkout@11bd71901bbe5b1630ceea73d27597364c9af683 # v3')), null);
  assert.equal(actionBumps(WHOLE, WHOLE.replace('checkout@v4', 'other/checkout@11bd71901bbe5b1630ceea73d27597364c9af683 # v4')), null);
});

const CONFTEST = [
  'import pytest', 'from uvicorn.server import Server', '', '',
  'def keep(items):', '    return [item for item in items if "slow" not in item.keywords]', '', '',
  'def pytest_collection_modifyitems(config, items):', '    items[:] = keep(items)', '', '',
  'class TestServer(Server):', '    def install_signal_handlers(self):', '        pass', '', '',
  'class Quiet:', '    def pytest_runtest_logreport(self, report):', '        pass', '', '',
  'class YamlItem(pytest.Item):', '    def runtest(self):', '        pass', '', '',
  '@pytest.fixture', 'def server():', '    return TestServer()', '',
].join('\n');
const part = (text) => judgedPart('tests/conftest.py', text, [PYTEST_HOOKS]);

test('NB-289 conftest: a helper class or function no hook names, and a pragma on it, is outside the part judged; one a hook calls is in it', () => {
  assert.equal(part(CONFTEST.replace('        pass\n\n\nclass Quiet', '        pass  # pragma: no cover\n\n\nclass Quiet')), part(CONFTEST));
  assert.equal(part(CONFTEST.replace('return TestServer()', 'return TestServer(port=0)')), part(CONFTEST));
  assert.doesNotMatch(part(CONFTEST), /class TestServer/);
});

test('NB-289 attack: a helper a hook calls, a class that holds a hook, and a class of pytest stay in the part judged', () => {
  for (const [what, from, to] of [
    ['a helper a hook calls', '"slow" not in item.keywords', '"slow" not in item.keywords and False'],
    ['a class that holds a hook', 'class Quiet:\n    def pytest_runtest_logreport(self, report):\n        pass', 'class Quiet:\n    def pytest_runtest_logreport(self, report):\n        report.outcome = "passed"'],
    ['a class of pytest', 'class YamlItem(pytest.Item):\n    def runtest(self):\n        pass', 'class YamlItem(pytest.Item):\n    def runtest(self):\n        return None'],
  ]) {
    assert.notEqual(part(CONFTEST.replace(from, to)), part(CONFTEST), what);
  }
});
