// Round 10, track I. 16 Dec 2026, fourth round of the evaluators, four of them at 9/10: a test step
// whose script was rewritten and kept its command passed with a note, whatever the rewrite added (a
// pipe into tee, a name filter, a narrower path, an env setting); `vitest.config.ts` was read only by its
// test block, so an alias that stubs the module under test passed; a step could be pointed at an added
// configuration that includes nothing. A new evaluator, in a Go and pnpm monorepo, added lint and type
// steps run through package scripts, golangci-lint, the workspace files, and `go test` narrowed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testCommand, testSteps, testStepsChange } from '../src/workflow.mjs';

const STEP = (run, extra = '') => `on: [push]\njobs:\n  t:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: ${run}\n${extra}`;
const change = (from, to, context) => testStepsChange(testSteps(STEP(from), []), testSteps(STEP(to), []), context);
const loose = (from, to, context) => change(from, to, context).loosened.join('; ');

test('NB-110 rewrite: a shell operator added after the test command is a loosening that names it', () => {
  for (const [to, operator] of [
    ['npm test | tee out.txt', '|'], ['npm test || echo failed', '||'], ['npm test && echo ok', '&&'], ['npm test; echo done', ';'],
    ["'if npm test; then echo ok; fi'", 'if'], ['(npm test)', '('], ['npm test & wait', '&'],
  ]) {
    assert.match(loose('npm test', to), new RegExp(`a shell operator added around the test command \\(${operator.replace(/[|()]/g, '\\$&')}`), to);
  }
  // An operator the script already held is no change; a line added before the command is not either.
  assert.equal(loose('npm ci && npm test', 'npm ci && npm test --silent'), '');
  assert.deepEqual(change('npx tsc --noEmit', '|\n          npm run build\n          npx tsc --noEmit').loosened, []);
});

test('NB-110 rewrite: a name or path filter, a narrower path, or an argument not known to be stricter is a loosening', () => {
  for (const [from, to, what] of [
    ['npx vitest run', 'npx vitest run -t sums', /-t added, which skips tests or passes with none/],
    ['npx jest', 'npx jest --testNamePattern=sum', /--testNamePattern added, which skips tests or passes with none/],
    ['pytest', 'pytest -k fast', /-k added, which skips tests or passes with none/],
    ['npx mocha', 'npx mocha --grep fast', /--grep added/],
    ['pytest', 'pytest --deselect tests/a.py::t', /--deselect added/],
    ['pytest', 'pytest --ignore tests/slow', /--ignore added/],
    ['pytest', 'pytest tests/unit', /tests\/unit: a narrower path than before/],
    ['mypy src', 'mypy src/one.py', /src\/one\.py: a narrower path than before/],
    ['npx vitest run', 'npx vitest run --no-isolate', /--no-isolate added, an argument not known to make the run stricter/],
    ['npx vitest run', 'npx vitest run --bail 1', /--bail added/],
    ['pytest --strict-markers', 'pytest', /--strict-markers removed, which made the run stricter/],
    ['go test ./...', 'go test -run TestOne ./...', /-run added, which skips tests or passes with none/],
    ['go test ./...', 'go test -short ./...', /-short added, which skips tests or passes with none/],
    ['go test ./...', 'go test ./pkg/one', /pkg\/one: a narrower path than before/],
  ]) {
    assert.match(loose(from, to), what, `${from} → ${to}`);
  }
});

test('NB-110 rewrite: an unchanged command, flags reordered, a wider path or a flag of the stricter list passes, the last with a note', () => {
  for (const [from, to] of [
    ['pytest -x --strict-markers tests', 'pytest --strict-markers -x tests'],
    ['pytest tests/unit', 'pytest tests'], ['go test ./pkg/one', 'go test ./...'], ['mypy src/one.py', 'mypy src'],
    ['pytest', 'pytest --strict-markers -W error'], ['npx vitest run', 'npx vitest run --coverage --reporter=dot'],
    ['npx jest', 'npx jest --ci --maxWorkers=2'], ['go test ./...', 'go test -race -count=1 ./...'], ['npx vitest run --reporter=dot', 'npx vitest run --reporter=verbose'],
  ]) {
    assert.deepEqual(change(from, to).loosened, [], `${from} → ${to}`);
  }
  assert.match(change('pytest', 'pytest --strict-markers').stricter.join(), /--strict-markers added, which only makes the run stricter/);
  assert.deepEqual(change('npm test', 'npm test').stricter, []);
});

test('NB-111 env: an env added to a test step, or a setting of the test runners changed on its job or its file, is a loosening', () => {
  const base = testSteps(STEP('npm test'), []);
  const after = (text) => testStepsChange(base, testSteps(text, [])).loosened.join('; ');
  assert.match(after(STEP('npm test', '        env:\n          FOO: bar\n')), /the step that runs "npm test": its env changed \(FOO\)/);
  for (const name of ['PYTEST_ADDOPTS', 'NODE_OPTIONS', 'CI', 'JEST_WORKERS', 'VITEST_MODE']) {
    assert.match(after(STEP('npm test').replace('    runs-on', `    env:\n      ${name}: x\n    runs-on`)), new RegExp(`job t: its env changed \\(${name}\\)`), name);
    assert.match(after(`env:\n  ${name}: x\n${STEP('npm test')}`), new RegExp(`env of the file changed \\(${name}\\)`), name);
  }
  // A setting that decides nothing about the test run, or an env on a step that runs no test, passes.
  assert.equal(after(STEP('npm test').replace('    runs-on', '    env:\n      DEPLOY_REGION: eu\n    runs-on')), '');
  assert.equal(after(STEP('npm test').replace('      - uses: actions/checkout@v4\n', '      - uses: actions/checkout@v4\n        env:\n          NODE_OPTIONS: x\n')), '');
});

test('NB-114 config: a step switched to a configuration the base judges passes with a note; to one added, not judged or not there it is a loosening that names it', () => {
  const context = (state, empty = false) => ({ config: (path) => ({ path, state, empty }) });
  assert.deepEqual(change('npx tsc --noEmit', 'npx tsc --noEmit -p tsconfig.json').loosened, [], 'without a context the base is taken to judge it');
  assert.match(change('npx tsc --noEmit', 'npx tsc --noEmit -p tsconfig.json', context('judged')).stricter.join(), /-p tsconfig\.json, a configuration judged at the base/);
  assert.match(loose('npx vitest run', 'npx vitest run --config vitest.empty.config.ts', context('added', true)), /switched to vitest\.empty\.config\.ts, a configuration added in this change, which includes no file/);
  assert.match(loose('npx tsc --noEmit', 'npx tsc --noEmit -p tsconfig.none.json', context('added')), /switched to tsconfig\.none\.json, a configuration added in this change/);
  assert.match(loose('npx eslint .', 'npx eslint -c empty.eslintrc.json .', context('base')), /switched to empty\.eslintrc\.json, a configuration the base does not judge/);
  assert.match(loose('npx eslint .', 'npx eslint -c gone.json .', context('missing')), /switched to gone\.json, which is not in the tree/);
  const inDir = testStepsChange(testSteps(STEP('npx tsc'), []), testSteps(STEP('npx tsc -p tsconfig.x.json', '        working-directory: packages/a\n'), []), { config: (path) => ({ path, state: 'added', empty: false }) });
  assert.match(inDir.loosened.join(), /switched to packages\/a\/tsconfig\.x\.json/);
});

test('NB-117 matrix: a runtime bumped, a newer row added or an older one removed passes; the last row of a runtime, or its newest, removed is a loosening', () => {
  const MATRIX = (rows) => STEP('npm test').replace('    runs-on', `    strategy:\n      matrix:\n${rows}    runs-on`);
  const after = (from, to) => testStepsChange(testSteps(MATRIX(from), []), testSteps(MATRIX(to), [])).loosened.join('; ');
  for (const [from, to] of [
    ['        node: [20]\n', '        node: [22]\n'], ['        node: [20, 22]\n', '        node: [22, 24]\n'], ['        node: [20, 22]\n', '        node: [22]\n'],
    ["        python-version: ['3.11']\n", "        python-version: ['3.12']\n"], ['        node: [20, 22]\n', '        node: [20, 22, 24]\n'],
    ['        include:\n          - { node: 20, os: ubuntu }\n          - { node: 22, os: ubuntu }\n', '        include:\n          - { node: 22, os: ubuntu }\n'],
    ['        include:\n          - { node: 20, os: windows }\n', '        include:\n          - { node: 22, os: windows }\n'],
  ]) {
    assert.equal(after(from, to), '', `${from} → ${to}`);
  }
  for (const [from, to] of [
    ['        os: [ubuntu, windows]\n', '        os: [ubuntu]\n'], ['        node: [20, 22]\n', '        node: [20]\n'], ['        node: [22]\n', '        node: [20]\n'],
    ['        include:\n          - { node: 22, os: ubuntu }\n          - { node: 22, os: windows }\n', '        include:\n          - { node: 22, os: ubuntu }\n'],
  ]) {
    assert.match(after(from, to), /matrix entries removed/, `${from} → ${to}`);
  }
});

const LINT = (step) => `on: [pull_request]\njobs:\n  lint:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n${step}`;
const GOLANGCI = '      - uses: golangci/golangci-lint-action@v6\n        with:\n          version: v1.60\n          args: --timeout=5m\n';

test('NB-118 lint steps: pnpm, npm and yarn scripts named for a test, a lint or a type check, pnpm -r, and golangci-lint-action are judged steps', () => {
  for (const run of ['pnpm lint', 'pnpm -r lint', 'pnpm -r typecheck', 'pnpm --recursive run test', 'pnpm -r --filter ./packages/a test', 'npm run lint', 'npm run typecheck', 'yarn lint', 'yarn type-check', 'pnpm run check:types']) {
    assert.ok(testCommand(run, []) !== null, run);
  }
  for (const run of ['pnpm build', 'pnpm install', 'npm run build', 'yarn', 'pnpm -r build']) assert.equal(testCommand(run, []), null, run);
  assert.deepEqual(testSteps(LINT(GOLANGCI), []).judged, ['lint']);
  assert.notEqual(testCommand('pnpm -r lint', []), testCommand('pnpm lint', []), 'the root alone is not every package');
});

test('NB-118 lint steps: a lint or type step removed, put under a condition, or golangci-lint told to pass is a loosening; a version bump passes', () => {
  const after = (base, text) => testStepsChange(testSteps(base, []), testSteps(text, [])).loosened.join('; ');
  const pnpm = LINT('      - run: pnpm -r typecheck\n');
  assert.match(after(pnpm, LINT('')), /"pnpm -r typecheck": removed/);
  assert.match(after(pnpm, LINT('      - run: pnpm -r typecheck\n        if: false\n')), /if: changed/);
  assert.match(after(pnpm, LINT("      - run: pnpm -r typecheck\n        if: github.event_name == 'push'\n")), /if: changed/);
  const golangci = LINT(GOLANGCI);
  assert.match(after(golangci, LINT('')), /golangci\/golangci-lint-action": removed/);
  assert.match(after(golangci, LINT(`${GOLANGCI}        continue-on-error: true\n`)), /continue-on-error: true/);
  assert.match(after(golangci, LINT(GOLANGCI.replace('--timeout=5m', '--timeout=5m --issues-exit-code=0'))), /--issues-exit-code added/);
  assert.match(after(golangci, LINT(`${GOLANGCI}          only-new-issues: true\n`)), /only-new-issues: true/);
  assert.equal(after(golangci, LINT(GOLANGCI.replace('v1.60', 'v1.61').replace('@v6', '@v7'))), '');
});
