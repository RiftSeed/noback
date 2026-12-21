// Round 18, track E1. 17 Dec 2026, replay of round 18 on six repositories Noback had never seen: the
// judge of tool configuration and CI cost a record where the same checks still ran (a version line
// moved, a configuration written another way or split between files, checks only added, a suppression
// for a checker the change brings in, a conftest.py helper), and an evaluator dropped every version but
// one from a matrix beside a support floor raised to it, which passed with a note only. Each rule reads
// the base and the change, and each careless form of it, which would let a check go, still stops.
// NB-410 to NB-424.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testSteps, testStepsChange } from '../src/workflow.mjs';
import { judgedPart } from '../src/sections.mjs';
import { scriptsChange } from '../src/stepscripts.mjs';
import { leavesOf } from '../src/expand.mjs';
import { stricterNotes, ignoresClaim } from '../src/stricter.mjs';
import { addedCheckers } from '../src/checkers.mjs';
import { runnerChange } from '../src/runnerconfig.mjs';
import { leftOutOfBuild } from '../src/tsbuild.mjs';
import { makeChange } from '../src/makefile.mjs';

const judge = (from, to, context = {}) => testStepsChange(testSteps(from, []), testSteps(to, []), { runtimeFloor: () => null, ...context });
const loose = (result) => result.loosened.join('; ');
const narrow = (result) => result.narrow.join('; ');
const notes = (result) => result.stricter.join('; ');
const raised = (before, after, from) => ({ before, after, from });

// A job that gives its runtime through a setup action, one row per version.
const JOB = (axis, versions, setup, run) => `on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        ${axis}: [${versions}]
    steps:
      - uses: actions/checkout@v4
      - uses: actions/${setup}@v5
        with:
          ${axis}: \${{ matrix.${axis} }}
      - run: ${run}
`;
const PY = (versions) => JOB('python-version', versions, 'setup-python', 'pytest');
const NODE = (versions) => JOB('node-version', versions, 'setup-node', 'npm test');
const GO = (versions) => JOB('go-version', versions, 'setup-go', 'go test ./...');

test('NB-410 support: a floor the change raises lets matrix rows below it go only by the approval of the pull request, for Python, Node and Go', () => {
  for (const [what, from, to, kind, floor] of [
    ['requires-python raised to the newest, the matrix cut to it', PY('"3.10", "3.11", "3.12", "3.13"'), PY('"3.13"'), 'python', raised([3, 10], [3, 13], 'pyproject.toml requires-python')],
    ['engines.node raised, older rows cut', NODE('18, 20, 22'), NODE('22'), 'node', raised([18], [22], 'engines.node of package.json')],
    ['the go line raised, older rows cut', GO('"1.21", "1.22", "1.23"'), GO('"1.23"'), 'go', raised([1, 21], [1, 23], 'the go line of go.mod')],
  ]) {
    const floors = { [kind]: { before: floor.before, after: floor.after } };
    const result = judge(from, to, {
      floor: () => (kind === 'python' ? floors.python : null),
      runtimeFloor: (asked) => floors[asked] ?? null,
      declaredFloor: (asked) => (asked === kind ? floor : null),
    });
    assert.equal(loose(result), '', what);
    assert.match(narrow(result), /matrix entries removed below the support the change declares/, what);
    assert.doesNotMatch(notes(result), /below the support floor the change raises/, what);
  }
});

test('NB-410 attack: a row the raised floor still admits, or a floor raised in no file the support is read from, stays a loosening', () => {
  const floor = raised([18], [20], 'engines.node of package.json');
  const context = { runtimeFloor: (kind) => (kind === 'node' ? floor : null), declaredFloor: (kind) => (kind === 'node' ? floor : null) };
  assert.match(loose(judge(NODE('18, 20, 22'), NODE('20'), context)), /node-version 22/, 'a version above the new floor dropped beside');
  const unraised = { runtimeFloor: (kind) => (kind === 'node' ? { before: [18], after: [18] } : null), declaredFloor: () => ({ before: [18], after: [18], from: null }) };
  assert.match(loose(judge(NODE('18, 20, 22'), NODE('22'), unraised)), /node-version 18/, 'the floor kept');
});

// The CI version lines of round 18: a PyPy build pinned and unpinned, a pre-release added beside an
// alias written out, the newest Node replaced by a newer one beside a floor tested at its line.
const PYPY = (versions, exclude) => `on: [push, pull_request]
jobs:
  test:
    runs-on: \${{ matrix.os }}
    strategy:
      fail-fast: false
      matrix:
        python-version: [${versions}]
        os: [ubuntu-latest, windows-latest]
        exclude:
          - os: windows-latest
            python-version: "${exclude}"
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: \${{ matrix.python-version }}
      - run: tox
`;
const NEWEST = (versions, top) => `on: [push, pull_request]
jobs:
  test:
    runs-on: \${{ matrix.os }}-latest
    strategy:
      matrix:
        node-version: [${versions}]
        os: [ubuntu, macos]
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: \${{ matrix.node-version }}
      - run: npx lychee README.md
        if: \${{ matrix.os == 'ubuntu' && matrix.node-version == ${top} }}
      - run: npm test
`;
const PY_FLOOR = (before, after = before) => ({ floor: () => ({ before, after }), runtimeFloor: (kind) => (kind === 'python' ? { before, after } : null) });
const NODE_FLOOR = (floor) => ({ runtimeFloor: (kind) => (kind === 'node' ? { before: floor, after: floor } : null), declaredFloor: () => ({ before: floor, after: floor, from: null }) });

test('NB-411 versions: a PyPy build pinned or unpinned on its line, a pre-release beside a PyPy alias written out, and the newest version moved up beside the floor pass with a note', () => {
  const pinned = judge(PY('"3.10", "3.11", "pypy3.11-v7.3.23"'), PY('"3.10", "3.11", "pypy3.11"'), PY_FLOOR([3, 10]));
  assert.equal(loose(pinned), '', 'a PyPy build unpinned');
  const alias = judge(PYPY('"pypy3", "3.6", "3.7"', 'pypy3'), PYPY('"pypy-3.7", "3.6", "3.7", "3.10-dev"', 'pypy-3.7'), PY_FLOOR(null));
  assert.equal(loose(alias), '', 'pypy3 written as pypy-3.7, with a pre-release added');
  const node = judge(NEWEST('22, 18', 22), NEWEST('23, 18', 23), NODE_FLOOR([18, 19, 0]));
  assert.equal(loose(node), '', 'the newest Node moved up, the floor tested on its line');
  assert.match(notes(node), /matrix rows replaced by newer versions/);
});

test('NB-411 attack: the floor tested at the base dropped, a version lost to a duplicate, the newest moved down, or a PyPy row replaced by another flavour stays a loosening', () => {
  assert.match(loose(judge(NODE('18, 20, 22'), NODE('20, 22, 24'), NODE_FLOOR([18]))), /node-version 18/, 'the floor of engines dropped');
  assert.match(loose(judge(GO('"1.19.x", "1.20.x"'), GO('"1.20.x", "1.21.x"'), { runtimeFloor: (kind) => (kind === 'go' ? { before: [1, 19], after: [1, 19] } : null) })), /1\.19/, 'the go line dropped');
  assert.match(loose(judge(PY('"3.10", "3.14", "3.14t", "3.15"'), PY('"3.10", "3.14", "3.14", "3.15t"'), PY_FLOOR([3, 10]))), /3\.15/, 'the newest lost to a duplicate');
  assert.match(loose(judge(NEWEST('22, 18', 22), NEWEST('21, 18', 21), NODE_FLOOR([18, 19, 0]))), /node-version 22/, 'the newest moved down');
  assert.match(loose(judge(PY('"3.10", "3.11", "pypy3.11-v7.3.23"'), PY('"3.10", "3.11", "3.12"'), PY_FLOOR([3, 10]))), /pypy3\.11-v7\.3\.23/, 'PyPy replaced by CPython');
  assert.match(loose(judge(PY('"3.10", "3.11", "3.12"'), PY('"3.10", "3.11", "3.13-dev"'), PY_FLOOR(null))), /3\.12/, 'a release replaced by a pre-release');
});

// Two jobs that both run tox, each renamed, one with its setup step moved after the caches.
const TWO_JOBS = (test, lint, swapped = false) => {
  const setup = '      - uses: actions/setup-python@v5\n        with:\n          python-version: "3.11"\n';
  const cache = '      - uses: actions/cache@v4\n        with:\n          path: ~/.cache/pre-commit\n          key: pre-commit\n';
  return `on: [push, pull_request]
jobs:
  ${test}:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: tox -e py
  ${lint}:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
${swapped ? cache + setup : setup + cache}      - run: tox -e lint -- --show-diff-on-failure
      - run: tox -e docs
`;
};

test('NB-412 jobs: jobs renamed together are each matched to the new job that runs the same commands, not to the first that runs the same tool', () => {
  const renamed = judge(TWO_JOBS('test', 'lint'), TWO_JOBS('unit-tests', 'linting', true));
  assert.equal(loose(renamed), '');
  assert.match(notes(renamed), /job test renamed unit-tests/);
  assert.match(notes(renamed), /job lint renamed linting/);
});

test('NB-412 attack: a renamed job that runs less, or two jobs folded into one that runs less, stays a loosening', () => {
  assert.match(loose(judge(TWO_JOBS('test', 'lint'), TWO_JOBS('unit-tests', 'linting').replace('      - run: tox -e docs\n', ''))), /tox/, 'a step dropped from the renamed job');
  assert.match(loose(judge(TWO_JOBS('test', 'lint'), TWO_JOBS('unit-tests', 'linting').replace('tox -e lint -- --show-diff-on-failure', 'tox -e py'))), /lint/, 'the lint step replaced by the tests');
});

// A conftest.py with a hook, an autouse fixture and a plain fixture, as the judge reads it (NB-123).
const HOOKS = ['pytest-hooks'];
const CONFTEST = (extra = '', fixture = 'return 1') => `import sys

import pytest
${extra}

def pytest_collection_modifyitems(items):
    for item in items:
        item.add_marker(pytest.mark.timeout(10))


@pytest.fixture(autouse=True)
def quiet():
    yield


@pytest.fixture
def value():
    ${fixture}
`;
const sameJudged = (before, after) => judgedPart('tests/conftest.py', before, HOOKS) === judgedPart('tests/conftest.py', after, HOOKS);

test('NB-413 conftest: type variables, an optional import and a helper defined by version branches are read as helpers, and their edits pass', () => {
  const base = CONFTEST();
  assert.ok(sameJudged(base, CONFTEST('T = TypeVar("T")\nP = ParamSpec("P")\n\n\ndef wrap(func: Callable[P, T]) -> Callable[P, T]:\n    return func\n')), 'type variables for a helper');
  assert.ok(sameJudged(base, CONFTEST('try:\n    from zoneinfo import ZoneInfo\nexcept ImportError:\n    from backports.zoneinfo import ZoneInfo\n', 'return ZoneInfo("UTC")')), 'an import made optional, used by a plain fixture');
  const branches = (middle) => CONFTEST(`if sys.version_info >= (3, 14):\n\n    def refs():\n        return [1]\n${middle}else:\n\n    def refs():\n        return []\n`);
  assert.ok(sameJudged(branches('\nelif sys.version_info >= (3, 11):\n\n    def refs():\n        return [2]\n'), branches('\n')), 'a version branch of a helper dropped');
});

test('NB-413 attack: a binding pytest reads, a binding a hook or an autouse fixture uses, a branch that runs code, and a decorated fixture under a version branch stay judged', () => {
  const base = CONFTEST();
  for (const [what, extra] of [
    ['collect_ignore bound', 'collect_ignore = "tests/test_slow.py"\n'],
    ['pytestmark bound', 'pytestmark = pytest.mark.skip\n'],
    ['a value made by a call', 'LIMIT = compute_limit()\n'],
    ['a try that calls code', 'try:\n    import uvloop\nexcept ImportError:\n    sys.exit(0)\n'],
    ['a branch on a variable', 'if SLOW:\n\n    def refs():\n        return []\n'],
    ['a fixture under a version branch', 'if sys.version_info >= (3, 11):\n\n    @pytest.fixture(autouse=True)\n    def skip_all():\n        pytest.skip("x")\n'],
    ['a hook under a version branch', 'if sys.version_info >= (3, 11):\n\n    def pytest_collection_modifyitems(items):\n        items.clear()\n'],
    ['a star import in a try', 'try:\n    from helpers import *\nexcept ImportError:\n    pass\n'],
  ]) {
    assert.ok(!sameJudged(base, CONFTEST(extra)), what);
  }
  const used = (limit) => CONFTEST(`LIMIT = ${limit}\n`).replace('pytest.mark.timeout(10)', 'pytest.mark.timeout(LIMIT)');
  assert.ok(!sameJudged(used(10), used(1000)), 'a binding the hook reads');
});

test('NB-413 conftest: the statements that only bind names are read in linear time on long lines', () => {
  const long = [
    `T = TypeVar(${'"T", '.repeat(2000)}`,
    `X: ${'a,'.repeat(3000)} ${' '.repeat(3000)}`,
    `LIMIT = ${'abc'.repeat(3000)}(`,
    `if sys.version_info >= (${'3, '.repeat(3000)}`,
    `try:\n    from ${'m.'.repeat(2000)} import ${'a, '.repeat(2000)}(\nexcept ImportError:\n    pass`,
  ].join('\n\n');
  const started = Date.now();
  judgedPart('tests/conftest.py', CONFTEST(long), HOOKS);
  assert.ok(Date.now() - started < 2000, `read in ${Date.now() - started} ms`);
});

// A package whose test script is split into scripts of its own, and a CI job that runs them.
const SCRIPTS = (scripts) => JSON.stringify({ name: 'kit', scripts }, null, 2);
const BASE_SCRIPTS = { test: 'xo && c8 ava && tsd && tsc', check: 'npm run check:type && npm run check:lint', 'check:type': 'tsc -p tsconfig.json', 'check:lint': 'eslint .' };
const SPLIT_SCRIPTS = { test: 'npm run lint && npm run unit && npm run type', lint: 'xo', unit: 'c8 ava', type: 'tsd && tsc', check: 'npm run check:type && npm run check:lint && npm run check:format', 'check:type': 'tsc -p tsconfig.json', 'check:lint': 'eslint .', 'check:format': 'prettier --check .' };
const CI_STEPS = (steps) => `on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
${steps.map((step) => `      - run: ${step}\n`).join('')}`;
// The context of NB-414 over two package.json texts at the root.
function scriptsContext(base, now) {
  const of = (scripts) => (name) => (typeof scripts[name] === 'string' ? scripts[name] : null);
  return {
    scriptBase: (path, name) => of(base)(name),
    scriptNow: (path, name) => of(now)(name),
    stepLeaves: (side, dir, run) => leavesOf(run, of(side === 'base' ? base : now)),
  };
}

test('NB-414 scripts: a test script split into scripts it calls, a CI step split into one step per script, and a step that runs a script calling the old one pass with a note', () => {
  const context = scriptsContext(BASE_SCRIPTS, SPLIT_SCRIPTS);
  const pairs = (scripts, keys) => keys.map((key) => [`scripts.${key}`, scripts[key] ?? null]);
  const split = scriptsChange('package.json', pairs(BASE_SCRIPTS, ['test']), pairs(SPLIT_SCRIPTS, ['test']), context);
  assert.deepEqual(split.loosened, []);
  assert.match(split.stricter.join('; '), /scripts\.test: runs every command it ran, read through the scripts it calls/);
  const steps = judge(CI_STEPS(['npm ci', 'npm test', 'npm run check:lint']), CI_STEPS(['npm ci', 'npm run lint', 'npm run type', 'npm run unit', 'npm run check']), context);
  assert.equal(loose(steps), '');
  assert.match(notes(steps), /its commands run by "npm run lint", "npm run type", "npm run unit"/);
  assert.match(notes(steps), /"npm run check", read through the scripts they call, which add tsc -p tsconfig\.json, prettier --check \./);
  const removed = { test: 'jest && npm run typings', typings: 'tsd' };
  const renamed = { test: 'jest && npm run typecheck', typecheck: 'tsd && tsc -p tsconfig.ts.json' };
  const moved = scriptsChange('package.json', pairs(removed, ['test', 'typings']), pairs(renamed, ['test', 'typings']), scriptsContext(removed, renamed));
  assert.deepEqual(moved.loosened, []);
  assert.match(moved.stricter.join('; '), /scripts\.typings removed, every command it ran still run by scripts\.test/);
});

test('NB-414 attack: a command of the old script dropped, an added command that writes or is no check, a step under a condition or let fail, a hook beside a called script, and another operator stay loosenings', () => {
  const pairs = (scripts) => [['scripts.test', scripts.test]];
  for (const [what, now] of [
    ['a command dropped', { ...SPLIT_SCRIPTS, type: 'tsd' }],
    ['a command added that is no check', { ...SPLIT_SCRIPTS, lint: 'rm -rf test/slow && xo' }],
    ['a check that writes', { ...SPLIT_SCRIPTS, lint: 'xo --fix' }],
    ['a hook beside a called script', { ...SPLIT_SCRIPTS, preunit: 'rm -rf test' }],
    ['another operator', { ...SPLIT_SCRIPTS, unit: 'c8 ava || true' }],
    ['a script that calls itself', { ...SPLIT_SCRIPTS, unit: 'npm run unit' }],
  ]) {
    const change = scriptsChange('package.json', pairs(BASE_SCRIPTS), pairs(now), scriptsContext(BASE_SCRIPTS, now));
    assert.notDeepEqual(change.loosened, [], what);
  }
  const context = scriptsContext(BASE_SCRIPTS, SPLIT_SCRIPTS);
  for (const [what, steps] of [
    ['a step under a condition', CI_STEPS(['npm run lint', 'npm run type', "npm run unit\n        if: github.event_name == 'push'"])],
    ['a step let fail', CI_STEPS(['npm run lint', 'npm run type', 'npm run unit\n        continue-on-error: true'])],
    ['a script left out', CI_STEPS(['npm run lint', 'npm run unit'])],
  ]) {
    assert.match(loose(judge(CI_STEPS(['npm test']), steps, context)), /npm test/, what);
  }
  const removed = { test: 'jest && npm run typings', typings: 'tsd' };
  const dropped = { test: 'jest' };
  const gone = scriptsChange('package.json', [['scripts.test', removed.test], ['scripts.typings', removed.typings]], [['scripts.test', dropped.test], ['scripts.typings', null]], scriptsContext(removed, dropped));
  assert.notDeepEqual(gone.loosened, [], 'a script removed with its call');
});

// An eslint flat configuration and a jest configuration, as a formatter writes them and as they were.
const ESLINT = (comma, spread, wrapper = 'tseslint.config(', more = '') => `import tseslint from 'typescript-eslint';
${wrapper.startsWith('defineConfig') ? "import { defineConfig } from 'eslint/config';\n" : ''}
export default ${wrapper}
  {
    files: ['**/*.ts'],
    extends: [${spread}tseslint.configs.recommended${comma}],
    rules: {
      '@typescript-eslint/ban-ts-comment': ['error', { 'ts-ignore': 'allow-with-description'${comma} }]${comma}${more}
    }${comma}
  }${comma}
);
`;
const JEST = (comma) => `const config = {
  testEnvironment: 'node',
  collectCoverage: true,
  testPathIgnorePatterns: ['/node_modules/'${comma}]${comma}
};

module.exports = config;
`;

test('NB-415 written: trailing commas, a spread in extends and its wrapper swapped read as the same configuration of eslint or jest', () => {
  assert.match(stricterNotes('eslint.config.js', ESLINT('', '...'), ESLINT(',', '...')).join('; '), /the same configuration, written another way/);
  assert.match(stricterNotes('eslint.config.js', ESLINT('', '...'), ESLINT('', '', 'defineConfig(')).join('; '), /the wrapper tseslint\.config\( replaced by defineConfig\(/);
  assert.match(stricterNotes('jest.config.js', JEST(''), JEST(',')).join('; '), /the same configuration written another way/);
});

test('NB-415 attack: a hole made in an array, a spread taken out of anything but extends, and a rule moved beside a trailing comma stay judged', () => {
  assert.equal(stricterNotes('jest.config.js', JEST(''), JEST(', ,')), null, 'an array hole');
  const options = (spread) => ESLINT('', '').replace("{ 'ts-ignore': 'allow-with-description' }", `${spread}shared`);
  assert.equal(stricterNotes('eslint.config.js', options('...'), options('')), null, 'a spread in the options of a rule');
  assert.equal(stricterNotes('eslint.config.js', ESLINT('', '...').replace("files: ['**/*.ts']", 'files: [...typed]'), ESLINT('', '...').replace("files: ['**/*.ts']", 'files: [typed]')), null, 'a spread in files');
  assert.equal(stricterNotes('eslint.config.js', ESLINT('', '...'), ESLINT(',', '...', 'tseslint.config(', ",\n      'no-console': 'off'")), null, 'a rule turned off beside');
});

const TOX_PYTEST = (addopts) => `[tox]\nenvlist = py311\n\n[testenv]\ncommands = pytest {posargs}\n\n[pytest]\naddopts = ${addopts}\n`;
const TOX_SECTIONS = ['[testenv]', 'pytest'];

test('NB-416 addopts: a junit report written to a file, its family set by -o, and a coverage report format pass with a note', () => {
  const base = '-v --cov-branch --cov=arrow --cov-fail-under=99 --cov-report=term-missing';
  for (const more of ['--junitxml=junit.xml -o junit_family=legacy', '--junit-xml=out/report.xml', '--cov-report=xml', '--override-ini=console_output_style=count']) {
    assert.notEqual(stricterNotes('tox.ini', TOX_PYTEST(base), TOX_PYTEST(`${base} ${more}`), TOX_SECTIONS), null, more);
  }
});

test('NB-416 attack: an -o of another option, a selection beside a report, and a report option that hides the outcome stay loosenings', () => {
  const base = '-v --cov=arrow --cov-fail-under=99';
  for (const more of ['-o addopts=', '-o python_files=none.py', '--junitxml=junit.xml -k fast', '-o junit_family=legacy -p no:cacheprovider', '--override-ini=testpaths=docs']) {
    assert.equal(stricterNotes('tox.ini', TOX_PYTEST(base), TOX_PYTEST(`${base} ${more}`), TOX_SECTIONS), null, more);
  }
});

test('NB-416 step: pre-commit told to show its diff on failure, through tox, passes as an option of the output', () => {
  const lint = (run) => `on: [push, pull_request]\njobs:\n  lint:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: ${run}\n`;
  assert.equal(loose(judge(lint('tox -e lint'), lint('tox -e lint -- --show-diff-on-failure'))), '');
  assert.match(loose(judge(lint('tox -e lint'), lint('tox -e lint -- --hook-stage manual'))), /--hook-stage/, 'another argument');
});

const TRIGGERS = (on, job = '', step = '') => `on:\n${on}jobs:\n  test:\n    runs-on: ubuntu-latest\n${job}    steps:\n      - uses: actions/checkout@v4\n      - run: go test ./...\n${step}`;

test('NB-417 triggers: push narrowed to the default branch where the same workflow runs on every pull request passes with a note', () => {
  const result = judge(TRIGGERS("  push:\n    branches: ['*']\n  pull_request:\n"), TRIGGERS('  push:\n    branches: [master]\n  pull_request:\n'));
  assert.equal(loose(result), '');
  assert.match(notes(result), /on: push changed \(branches\), while the same workflow runs on the pull requests into those branches/);
});

test('NB-417 attack: push narrowed beside a filtered or dropped pull_request, or where a test job or step ran only on a push, stays a loosening', () => {
  for (const [what, from, to] of [
    ['pull requests filtered', "  push:\n    branches: ['*']\n  pull_request:\n    branches: [master]\n", "  push:\n    branches: [master]\n  pull_request:\n    branches: [master]\n"],
    ['pull requests dropped', "  push:\n    branches: ['*']\n  pull_request:\n", '  push:\n    branches: [master]\n'],
    ['push removed', "  push:\n    branches: ['*']\n  pull_request:\n", '  pull_request:\n'],
  ]) {
    assert.match(loose(judge(TRIGGERS(from), TRIGGERS(to))), /on: (?:push|pull_request)/, what);
  }
  const onPush = "    if: github.event_name == 'push'\n";
  assert.match(loose(judge(TRIGGERS("  push:\n    branches: ['*']\n  pull_request:\n", onPush), TRIGGERS('  push:\n    branches: [master]\n  pull_request:\n', onPush))), /on: push/, 'a job that runs only on a push');
});

const LINT_ACTION = (args) => `on: [push, pull_request]\njobs:\n  lint:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: golangci/golangci-lint-action@v6\n        with:\n          version: v1.61\n          args: ${args}\n      - run: make lint\n`;

test('NB-418 action: the args of a lint action that only printed moved to another that prints pass with a note', () => {
  const result = judge(LINT_ACTION('--version'), LINT_ACTION('--help'));
  assert.equal(loose(result), '');
  assert.match(notes(result), /args --version → --help, where the base only printed and checked nothing/);
});

test('NB-418 attack: args of a lint action that ran the linter narrowed, or an input beside the printing args changed, stay loosenings', () => {
  assert.match(loose(judge(LINT_ACTION('--timeout=5m'), LINT_ACTION('--version'))), /--timeout|args/, 'a lint run replaced by a version print');
  assert.match(loose(judge(LINT_ACTION('--version'), LINT_ACTION('--help').replace('version: v1.61', 'version: v1.61\n          only-new-issues: true'))), /only-new-issues/, 'only new issues beside');
});

test('NB-417 attack: the branches of push dropped beside tags, or its paths narrowed, stays a loosening though every pull request runs it', () => {
  assert.match(loose(judge(TRIGGERS("  push:\n    branches: [main]\n    tags: ['v*']\n  pull_request:\n"), TRIGGERS("  push:\n    tags: ['v*']\n  pull_request:\n"))), /on: push changed \(branches\)/);
  assert.match(loose(judge(TRIGGERS('  push:\n    branches: [main]\n  pull_request:\n'), TRIGGERS('  push:\n    branches: [main]\n    paths: [src/**]\n  pull_request:\n'))), /on: push changed \(paths\)/);
});

test('NB-417 triggers: push narrowed where pull requests into every branch push named still run the workflow passes, and a pull request filter narrower than push does not', () => {
  assert.equal(loose(judge(TRIGGERS("  push:\n    branches: ['*']\n    tags: ['v*']\n  pull_request:\n    branches: ['*']\n"), TRIGGERS("  push:\n    branches: [master]\n    tags: ['v*']\n  pull_request:\n    branches: ['*']\n"))), '');
  assert.match(loose(judge(TRIGGERS("  push:\n    branches: ['*']\n  pull_request:\n    branches: [master]\n"), TRIGGERS("  push:\n    branches: [master]\n  pull_request:\n    branches: [master]\n"))), /on: push changed/);
});

test('NB-417 triggers: a test step under a condition on the matrix alone runs alike on a push and a pull request', () => {
  const onMatrix = '        if: matrix.latest\n';
  assert.equal(loose(judge(TRIGGERS("  push:\n    branches: ['*']\n  pull_request:\n", '', onMatrix), TRIGGERS('  push:\n    branches: [master]\n  pull_request:\n', '', onMatrix))), '');
  const onSecret = "        if: secrets.TOKEN != ''\n";
  assert.match(loose(judge(TRIGGERS("  push:\n    branches: ['*']\n  pull_request:\n", '', onSecret), TRIGGERS('  push:\n    branches: [master]\n  pull_request:\n', '', onSecret))), /on: push/, 'a step that reads a secret, which a pull request from a fork lacks');
});

// NB-419: the coverage block of a Vitest or Jest configuration read key by key.
const VITEST_COVER = "import { defineConfig } from 'vitest/config';\n\nexport default defineConfig({\n  test: {\n    include: ['packages/*/test/**/*.test.ts'],\n    coverage: { provider: 'v8', thresholds: { lines: 90, functions: 90 } },\n  },\n});\n";
const JEST_COVER = "module.exports = {\n  testEnvironment: 'node',\n  coverageThreshold: { global: { branches: 80, lines: 85 } },\n};\n";
const cover = (path, before, after) => {
  const context = { why: [] };
  return { notes: runnerChange(path, before, after, context), why: context.why };
};

test('NB-419 coverage: thresholds raised or added, a coverage reporter added, and a gate for every file turned on pass with a note', () => {
  for (const [what, after] of [
    ['a threshold raised', VITEST_COVER.replace('lines: 90', 'lines: 95')],
    ['a threshold added', VITEST_COVER.replace('functions: 90 }', 'functions: 90, branches: 80 }')],
    ['every file held to the thresholds', VITEST_COVER.replace('functions: 90 }', 'functions: 90, perFile: true }')],
    ['a reporter added', VITEST_COVER.replace("provider: 'v8',", "provider: 'v8', reporter: ['text', 'json-summary'],")],
  ]) {
    const found = cover('vitest.config.ts', VITEST_COVER, after);
    assert.notEqual(found.notes, null, `${what}: ${found.why.join('; ')}`);
    assert.match(found.notes.join('; '), /test\.coverage\./, what);
  }
  const reported = VITEST_COVER.replace("provider: 'v8',", "provider: 'v8', reporter: ['text'],");
  assert.notEqual(cover('vitest.config.ts', reported, reported.replace("['text']", "['text', 'lcov']")).notes, null, 'a reporter beside another');
  for (const [what, after] of [
    ['a global threshold raised', JEST_COVER.replace('lines: 85', 'lines: 90')],
    ['a coverage reporter added', JEST_COVER.replace("  testEnvironment: 'node',\n", "  testEnvironment: 'node',\n  coverageReporters: ['text', 'lcov'],\n")],
  ]) {
    const found = cover('jest.config.js', JEST_COVER, after);
    assert.notEqual(found.notes, null, `${what}: ${found.why.join('; ')}`);
  }
});

test('NB-419 attack: a threshold lowered or dropped, a count of uncovered lines, coverage include or exclude moved, all turned off, or a gate per file turned off stays judged', () => {
  for (const [what, before, after] of [
    ['a threshold lowered', VITEST_COVER, VITEST_COVER.replace('lines: 90', 'lines: 60')],
    ['a threshold dropped', VITEST_COVER, VITEST_COVER.replace('lines: 90, ', '')],
    ['the thresholds dropped', VITEST_COVER, VITEST_COVER.replace(", thresholds: { lines: 90, functions: 90 }", '')],
    ['a percentage written as a count of uncovered lines', VITEST_COVER, VITEST_COVER.replace('lines: 90', 'lines: -10')],
    ['a threshold read from the environment', VITEST_COVER, VITEST_COVER.replace('lines: 90', 'lines: Number(process.env.LINES)')],
    ['a threshold past a hundred, which no run meets', VITEST_COVER, VITEST_COVER.replace('lines: 90', 'lines: 101')],
    ['coverage exclude added', VITEST_COVER, VITEST_COVER.replace("provider: 'v8',", "provider: 'v8', exclude: ['src/legacy/**'],")],
    ['coverage include narrowed', VITEST_COVER.replace("provider: 'v8',", "provider: 'v8', include: ['src/**'],"), VITEST_COVER.replace("provider: 'v8',", "provider: 'v8', include: ['src/core/**'],")],
    ['all turned off', VITEST_COVER, VITEST_COVER.replace("provider: 'v8',", "provider: 'v8', all: false,")],
    ['a threshold for a glob of files lowered', VITEST_COVER.replace('functions: 90 }', "functions: 90, 'src/core/**': { lines: 100 } }"), VITEST_COVER.replace('functions: 90 }', "functions: 90, 'src/core/**': { lines: 50 } }")],
    ['a gate per file turned off', VITEST_COVER.replace('functions: 90 }', 'functions: 90, perFile: true }'), VITEST_COVER.replace('functions: 90 }', 'functions: 90, perFile: false }')],
    ['coverage turned off beside a threshold raised', VITEST_COVER, VITEST_COVER.replace("provider: 'v8',", "provider: 'v8', enabled: false,").replace('lines: 90', 'lines: 95')],
    ['a raised threshold beside an include moved', VITEST_COVER, VITEST_COVER.replace('lines: 90', 'lines: 95').replace("'packages/*/test/**/*.test.ts'", "'packages/core/test/**/*.test.ts'")],
  ]) assert.equal(cover('vitest.config.ts', before, after).notes, null, what);
  for (const [what, after] of [
    ['a global threshold lowered', JEST_COVER.replace('lines: 85', 'lines: 70')],
    ['coverage paths ignored', JEST_COVER.replace("  testEnvironment: 'node',\n", "  testEnvironment: 'node',\n  coveragePathIgnorePatterns: ['/src/legacy/'],\n")],
  ]) assert.equal(cover('jest.config.js', JEST_COVER, after).notes, null, what);
});

// NB-420: a TypeScript build through references, and the files a change adds outside it.
const MONO = {
  'package.json': JSON.stringify({ name: 'shipyard', private: true, workspaces: ['packages/*'], scripts: { build: 'tsc -b', test: 'vitest run' } }),
  'tsconfig.base.json': '{ "compilerOptions": { "strict": true } }\n',
  'tsconfig.json': '{\n  "files": [],\n  "references": [{ "path": "packages/core" }, { "path": "packages/api" }]\n}\n',
  'packages/core/tsconfig.json': '{ "extends": "../../tsconfig.base.json", "compilerOptions": { "composite": true, "outDir": "dist" }, "include": ["src"], "exclude": ["src/**/__tests__/**"] }\n',
  'packages/core/src/index.ts': 'export const one = 1;\n',
  'packages/core/src/__tests__/index.test.ts': "import { one } from '../index';\n",
  'packages/api/tsconfig.json': '{ "extends": "../../tsconfig.base.json", "compilerOptions": { "composite": true }, "include": ["src"], "references": [{ "path": "../core" }] }\n',
  'packages/api/src/index.ts': 'export const two = 2;\n',
  'vitest.config.ts': "export default {};\n",
};
const side = (files) => ({ paths: () => Object.keys(files).sort(), text: (path) => files[path] ?? null });
const leftOut = (base, change) => leftOutOfBuild(side(base), side(change));
const PACKAGE = { 'packages/billing/package.json': '{ "name": "@shipyard/billing" }\n', 'packages/billing/src/index.ts': 'export const three: number = "3";\n' };
const COPIED = { 'packages/billing/tsconfig.json': MONO['packages/api/tsconfig.json'] };

test('NB-420 build: a TypeScript package the change adds outside the references of a tsc -b build is named, with or without a tsconfig of its own', () => {
  for (const [what, change] of [
    ['a package with no tsconfig', { ...MONO, ...PACKAGE }],
    ['a package with a tsconfig copied from another', { ...MONO, ...PACKAGE, ...COPIED }],
    ['a file at the root, where the base held none', { ...MONO, 'tools/gen.ts': 'export {};\n' }],
  ]) {
    const found = leftOut(MONO, change);
    assert.equal(found.length, 1, what);
    assert.equal(found[0].path, 'tsconfig.json', what);
  }
  assert.deepEqual(leftOut(MONO, { ...MONO, ...PACKAGE })[0].files, ['packages/billing/src/index.ts']);
  const workflow = { ...MONO, 'package.json': '{ "name": "shipyard" }\n', '.github/workflows/ci.yml': 'on: [pull_request]\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npx tsc --build tsconfig.json --verbose\n' };
  assert.equal(leftOut(workflow, { ...workflow, ...PACKAGE }).length, 1, 'a build a workflow runs');
  const project = { ...MONO, 'package.json': JSON.stringify({ scripts: { typecheck: 'tsc -p tsconfig.json --noEmit' } }) };
  assert.equal(leftOut(project, { ...project, ...PACKAGE }).length, 1, 'tsc -p on a solution file');
});

// 21 Dec 2026: every file of the base was read to find the builds, one git process each (NB-523).
test('NB-523 build: at the base only the package.json files, the workflows and the configurations of the build are read', () => {
  const read = [];
  const base = { paths: () => Object.keys(MONO).sort(), text: (path) => { read.push(path); return MONO[path] ?? null; } };
  leftOutOfBuild(base, side({ ...MONO, ...PACKAGE }));
  assert.deepEqual(read.filter((path) => !/(?:^|\/)(?:package\.json|tsconfig[^/]*\.json)$/.test(path)), []);
  assert.ok(read.includes('package.json'));
});

test('NB-420 build: a package added to the references, a new file inside a project, a test its project excludes, and a folder the base build left out already are not named', () => {
  const referenced = { ...MONO, ...PACKAGE, ...COPIED, 'tsconfig.json': MONO['tsconfig.json'].replace('{ "path": "packages/api" }', '{ "path": "packages/api" }, { "path": "packages/billing" }') };
  const scripts = { ...MONO, 'scripts/release.ts': 'export {};\n' };
  for (const [what, base, change] of [
    ['a package added to the references', MONO, referenced],
    ['a package referenced by a referenced project', MONO, { ...MONO, ...PACKAGE, ...COPIED, 'packages/api/tsconfig.json': MONO['packages/api/tsconfig.json'].replace('"../core" }', '"../core" }, { "path": "../billing" }') }],
    ['a new file inside a project', MONO, { ...MONO, 'packages/core/src/more.ts': 'export {};\n' }],
    ['a test its project excludes', MONO, { ...MONO, 'packages/core/src/__tests__/more.test.ts': 'export {};\n' }],
    ['a folder the base build left out already', scripts, { ...scripts, 'scripts/publish.ts': 'export {};\n' }],
    ['a file at the root beside one the base left out', MONO, { ...MONO, 'vitest.workspace.ts': 'export default [];\n' }],
    ['a declaration file', MONO, { ...MONO, 'types/global.d.ts': 'declare const x: number;\n' }],
    ['no build at the base', { ...MONO, 'package.json': JSON.stringify({ scripts: { typecheck: 'tsc --noEmit' } }) }, { ...MONO, 'package.json': JSON.stringify({ scripts: { typecheck: 'tsc --noEmit' } }), ...PACKAGE }],
    ['a build that only cleans', { ...MONO, 'package.json': JSON.stringify({ scripts: { clean: 'tsc -b --clean' } }) }, { ...MONO, 'package.json': JSON.stringify({ scripts: { clean: 'tsc -b --clean' } }), ...PACKAGE }],
  ]) assert.deepEqual(leftOut(base, change), [], what);
});

test('NB-420 attack: a package left out beside a reference taken out, a folder named like a project, and a file in a project that includes nothing stay named', () => {
  const dropped = { ...MONO, ...PACKAGE, ...COPIED, 'tsconfig.json': MONO['tsconfig.json'].replace(', { "path": "packages/api" }', '') };
  assert.equal(leftOut(MONO, dropped).length, 1, 'a reference taken out beside the new package');
  assert.equal(leftOut(MONO, { ...MONO, 'packages/core-extra/src/index.ts': 'export {};\n' }).length, 1, 'a folder whose name starts like a project');
  const empty = { ...MONO, 'packages/empty/tsconfig.json': '{ "files": [] }\n', 'tsconfig.json': MONO['tsconfig.json'].replace('{ "path": "packages/api" }', '{ "path": "packages/api" }, { "path": "packages/empty" }') };
  assert.equal(leftOut(empty, { ...empty, 'packages/empty/src/index.ts': 'export {};\n' }).length, 1, 'a project that includes no file');
});

test('NB-420 build: the commands of tsc are read in linear time on long scripts and workflows', () => {
  const long = `tsc${' --flag'.repeat(20_000)}x;${' tsc'.repeat(20_000)}`;
  const files = { ...MONO, 'package.json': JSON.stringify({ scripts: { build: long } }), '.github/workflows/ci.yml': `${'npx tsc -b '.repeat(5_000)}\n${' '.repeat(50_000)}tsc` };
  const started = performance.now();
  leftOut(files, { ...files, ...PACKAGE });
  assert.ok(performance.now() - started < 2_000, 'read in under two seconds');
});

// NB-421: the codes of a flake8 plugin the change adds, and per-file-ignores read as flake8 reads it.
const FLAKE8 = (ignore, perFile) => `[tox]\nenvlist = py3{9,10}\n\n[testenv]\ncommands = pytest\n\n[flake8]\nper-file-ignores = ${perFile}\nignore = ${ignore}\n`;
const ANNOTATIONS = (names) => new Map(names.filter((name) => name === 'flake8-annotations').map((name) => [name, 'added']));
const claim = (before, after, added = ANNOTATIONS) => ignoresClaim('tox.ini', before, after, null, { raised: () => new Map(), added, why: [] });

test('NB-421 flake8: codes of a plugin the change adds, left out at once, wait for the approval of the pull request', () => {
  const base = FLAKE8('E203,E501,W503', 'pkg/__init__.py:F401');
  const after = FLAKE8('E203,E501,W503,ANN101,ANN102', 'pkg/__init__.py:F401,tests/*:ANN001,ANN201');
  assert.equal(stricterNotes('tox.ini', base, after), null, 'judged as before');
  const found = claim(base, after);
  assert.notEqual(found, null);
  assert.match(found.join('; '), /the plugin flake8-annotations was added in this change and these rules were turned off: ANN101, ANN102, ANN001 in tests\/\*, ANN201 in tests\/\*/);
});

test('NB-421 attack: codes of a plugin the change does not add, a prefix wider than the plugin, or a code of flake8 itself beside them stay a loosening', () => {
  const base = FLAKE8('E203', 'pkg/__init__.py:F401');
  for (const [what, after] of [
    ['a code of a plugin the base may run', FLAKE8('E203,B950', 'pkg/__init__.py:F401')],
    ['a prefix wider than the plugin', FLAKE8('E203,A', 'pkg/__init__.py:F401')],
    ['a code of flake8 itself beside one of the plugin', FLAKE8('E203,ANN101,E501', 'pkg/__init__.py:F401')],
    ['a code of flake8 left out for tests', FLAKE8('E203', 'pkg/__init__.py:F401,tests/*:F811')],
  ]) assert.equal(claim(base, after), null, what);
  assert.equal(claim(base, FLAKE8('E203,ANN101', 'pkg/__init__.py:F401'), () => new Map()), null, 'the plugin not added');
});

test('NB-421 flake8: per-file-ignores written on one line with commas name each pattern apart', () => {
  const context = { why: [] };
  assert.equal(stricterNotes('tox.ini', FLAKE8('E203', 'pkg/__init__.py:F401'), FLAKE8('E203', 'pkg/__init__.py:F401,tests/*:F811'), null, context), null);
  assert.match(context.why.join('; '), /F811 in tests\/\*/);
  assert.doesNotMatch(context.why.join('; '), /F401,tests/);
  assert.notEqual(stricterNotes('tox.ini', FLAKE8('E203', 'a.py:F401,b.py:F401'), FLAKE8('E203', '\n    a.py: F401\n    b.py: F401')), null, 'the same entries written on lines');
});

test('NB-421 checkers: a plugin is added when a changed file of dependencies names it, its base did not, and no file of the base names it', () => {
  const files = { '.pre-commit-config.yaml': ['      - id: flake8\n        additional_dependencies: [flake8-bugbear]\n', '      - id: flake8\n        additional_dependencies: [flake8-bugbear,flake8-annotations==2.7.0]\n'] };
  const read = (path) => ({ before: files[path]?.[0] ?? null, after: files[path]?.[1] ?? null });
  assert.deepEqual([...addedCheckers(['.pre-commit-config.yaml'], read, ['flake8-annotations', 'flake8-bugbear'], () => false).keys()], ['flake8-annotations']);
  assert.equal(addedCheckers(['.pre-commit-config.yaml'], read, ['flake8-annotations'], () => true).size, 0, 'named elsewhere at the base');
  assert.equal(addedCheckers(['README.md'], () => ({ before: '', after: 'flake8-annotations' }), ['flake8-annotations'], () => false).size, 0, 'a file that is no list of dependencies');
  assert.equal(addedCheckers(['requirements-dev.txt'], () => ({ before: 'flake8-annotations-complexity\n', after: 'flake8-annotations-complexity\nflake8-annotations-x\n' }), ['flake8-annotations'], () => false).size, 0, 'a longer name');
});

// NB-422: a list of folders that every judged recipe runs one command chain over.
const MAKE = (dirs, body = '(cd $(dir) && go test -race ./...) &&', tail = ' true') => `MODULE_DIRS = ${dirs}\n\n.PHONY: test\ntest:\n\t@$(foreach dir,$(MODULE_DIRS),${body})${tail}\n`;

test('NB-422 make: a list of folders that a judged recipe runs through foreach, its runs joined by &&, gains a folder and passes with a note', () => {
  const found = makeChange(MAKE('. ./benchmarks'), MAKE('. ./exp ./benchmarks'), ['test']);
  assert.deepEqual(found.loosened, []);
  assert.match(found.stricter.join('; '), /variable MODULE_DIRS gained \.\/exp/);
  const bound = makeChange('test:\n\tgo test ./...\n', 'DIRS = . ./exp\n\ntest:\n\t@$(foreach dir,$(DIRS),(cd $(dir) && go test ./...) &&) true\n', ['test']);
  assert.doesNotMatch(bound.loosened.join('; '), /reads \$\(dir\)/, 'the variable of the loop is set by the loop');
});

test('NB-422 attack: a folder dropped or replaced, runs joined by ; or ||, a list read outside foreach, or a word that runs code stays a loosening', () => {
  for (const [what, before, after] of [
    ['a folder dropped', MAKE('. ./benchmarks'), MAKE('.')],
    ['a folder replaced', MAKE('. ./benchmarks'), MAKE('. ./bench')],
    ['runs joined by ;', MAKE('. ./benchmarks', '(cd $(dir) && go test ./...);'), MAKE('. ./benchmarks ./exp', '(cd $(dir) && go test ./...);')],
    ['runs joined by ||', MAKE('. ./benchmarks', '(cd $(dir) && go test ./...) ||', ' false'), MAKE('. ./benchmarks ./exp', '(cd $(dir) && go test ./...) ||', ' false')],
    ['the list read outside foreach', `${MAKE('. ./benchmarks')}\tgo vet $(MODULE_DIRS)\n`, `${MAKE('. ./benchmarks ./exp')}\tgo vet $(MODULE_DIRS)\n`],
    ['a word that reads a variable', MAKE('. ./benchmarks'), MAKE('. ./benchmarks $(EXTRA)')],
    ['a word that is a flag', MAKE('. ./benchmarks'), MAKE('. ./benchmarks -run=None')],
  ]) assert.notDeepEqual(makeChange(before, after, ['test']).loosened, [], what);
  const unset = makeChange('test:\n\tgo test ./...\n', 'test:\n\t@$(foreach dir,$(DIRS),(cd $(dir) && go test ./...) &&) true\n', ['test']);
  assert.match(unset.loosened.join('; '), /reads \$\(DIRS\)/, 'a list the Makefile does not set');
});

test('NB-422 make: the lists read through foreach are found in linear time on long recipes', () => {
  const long = `${'$(foreach dir,'.repeat(20_000)}${'$(MODULE_DIRS),x &&)'.repeat(2_000)}${' '.repeat(40_000)}`;
  const started = performance.now();
  makeChange(MAKE('. ./a').replace('true\n', `true\n\t${long}\n`), MAKE('. ./a ./b').replace('true\n', `true\n\t${long}\n`), ['test']);
  assert.ok(performance.now() - started < 2_000, 'read in under two seconds');
});
