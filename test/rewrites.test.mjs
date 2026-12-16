// Round 10, track I. 16 Dec 2026, fourth round of the evaluators, four of them at 9/10: a test step
// whose script was rewritten and kept its command passed with a note, whatever the rewrite added (a
// pipe into tee, a name filter, a narrower path, an env setting); `vitest.config.ts` was read only by its
// test block, so an alias that stubs the module under test passed; a step could be pointed at an added
// configuration that includes nothing. A new evaluator, in a Go and pnpm monorepo, added lint and type
// steps run through package scripts, golangci-lint, the workspace files, and `go test` narrowed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { testCommand, testSteps, testStepsChange } from '../src/workflow.mjs';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const read = (repo, path) => readFileSync(join(repo, path), 'utf8');

const STEP = (run, extra = '') => `on: [push]\njobs:\n  t:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: ${run}\n${extra}`;
const change = (from, to, context) => testStepsChange(testSteps(STEP(from), []), testSteps(STEP(to), []), context);
const loose = (from, to, context) => change(from, to, context).loosened.join('; ');

test('NB-110 rewrite: a shell operator added after the test command is a loosening that names it', () => {
  for (const [to, operator] of [
    ['npm test | tee out.txt', '|'], ['npm test || echo failed', '||'], ['npm test && echo ok', '&&'], ['echo start; npm test', ';'],
    ["'if npm test; then echo ok; fi'", 'if'], ['(npm test)', '('], ['npm test & wait', '&'],
  ]) {
    assert.match(loose('npm test', to), new RegExp(`a shell operator added around the test command \\(${operator.replace(/[|()]/g, '\\$&')}`), to);
  }
  // Round 14 (NB-195): `npm test; echo done` stops at the test under the default shell (bash -e); under
  // `bash {0}` it does not, and the `;` after the test stays a loosening there.
  const underBash = testStepsChange(testSteps(STEP('npm test', '        shell: bash {0}\n'), []), testSteps(STEP('npm test; echo done', '        shell: bash {0}\n'), []));
  assert.match(underBash.loosened.join('; '), /a shell operator added around the test command \(;\)/);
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

// The check as CI runs it on a pull request, in a repository adopted the way the README says.
function adopted(files, args = ['--approver', 'alice', '--github']) {
  const repo = makeRepo(files);
  const made = cli(repo, ['init', ...args]);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  commitAll(repo, 'hold quality with noback');
  return repo;
}
function changed(repo, edits) {
  git(repo, 'checkout', '-q', '-f', '-B', 'change', 'main');
  for (const [path, text] of Object.entries(edits)) write(repo, path, text);
  commitAll(repo, 'the change');
  const run = cli(repo, ['check', '--base', 'main', '--tight', '--json'], { env: { CI: 'true', GITHUB_EVENT_NAME: 'pull_request' } });
  return { run, report: run.status === 2 ? null : JSON.parse(run.stdout) };
}
const stops = ({ report }) => report.loosenings.filter((item) => !item.covered);
const notesOf = ({ report }) => report.judge_changes.map((item) => item.message);
const workflow = (steps) => `on: [pull_request]\njobs:\n  ci:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n${steps.map((step) => `      - run: ${step}\n`).join('')}`;
const manifest = (scripts, extra = {}) => `${JSON.stringify({ name: 'demo', ...extra, scripts }, null, 2)}\n`;

const SINGLE = {
  'src/a.js': 'export const a = 1;\n',
  'package.json': manifest({ test: 'vitest run --coverage', 'test:unit': 'vitest run test/unit', lint: 'eslint .' }, { devDependencies: { vitest: '^3.2.0', eslint: '^9.0.0' } }),
  'eslint.config.js': 'export default [];\n',
  '.github/workflows/ci.yml': workflow(['npm ci', 'npm run test:unit', 'npm run lint']),
};

test('NB-112 scripts: a script of package.json that a judged test step runs is judged by the rules of a rewrite, whether or not init listed it', () => {
  const repo = adopted(SINGLE);
  const scripts = JSON.parse(read(repo, 'package.json')).scripts;
  for (const [name, to, why] of [
    ['test:unit', 'vitest run test/unit || true', /scripts\.test:unit: a shell operator added around the test command \(\|\|\)/],
    ['lint', 'echo ok', /scripts\.lint: no longer runs "eslint"/],
    ['lint', 'eslint src', /scripts\.lint: src: a narrower path than before/],
    ['test', 'vitest run --coverage -t price', /scripts\.test: -t added/],
  ]) {
    const outcome = changed(repo, { 'package.json': manifest({ ...scripts, [name]: to }, { devDependencies: { vitest: '^3.2.0', eslint: '^9.0.0' } }) });
    assert.equal(outcome.run.status, 1, `${name}: ${outcome.run.stdout}`);
    assert.deepEqual(stops(outcome).map((item) => item.key), ['judge:package.json']);
    assert.match(stops(outcome)[0].message, why);
  }
  const reordered = changed(repo, { 'package.json': manifest({ ...scripts, test: 'vitest run --reporter=dot --coverage', 'test:unit': 'vitest run test/unit --ci' }, { devDependencies: { vitest: '^3.2.1', eslint: '^9.0.0' } }) });
  assert.equal(reordered.run.status, 0, reordered.run.stdout);
  assert.ok(notesOf(reordered).some((text) => /^made stricter, no record needed: package\.json: .*scripts\.test:unit: --ci added/.test(text)), notesOf(reordered).join('\n'));
});

const MONOREPO = {
  'package.json': manifest({ lint: 'pnpm -r lint' }, { private: true }),
  'pnpm-workspace.yaml': "packages:\n  - 'packages/*'\n",
  'packages/a/package.json': manifest({ lint: 'eslint src', typecheck: 'tsc --noEmit' }, { name: 'a', version: '1.0.0' }),
  'packages/a/src/index.ts': 'export const a = 1;\n',
  'packages/b/package.json': manifest({ lint: 'eslint src', typecheck: 'tsc --noEmit', test: 'vitest run' }, { name: 'b', version: '1.0.0' }),
  'packages/b/src/index.ts': 'export const b = 1;\n',
  '.github/workflows/ci.yml': workflow(['pnpm install', 'pnpm -r lint', 'pnpm -r typecheck']),
};

test('NB-112 scripts: a lint or typecheck script of any workspace package that pnpm -r runs, made to pass, is a loosening; a version bump there passes', () => {
  const repo = adopted(MONOREPO);
  const a = JSON.parse(read(repo, 'packages/a/package.json'));
  for (const [name, to] of [['lint', 'eslint src || true'], ['typecheck', 'true'], ['typecheck', 'exit 0'], ['lint', 'echo skipped']]) {
    const outcome = changed(repo, { 'packages/a/package.json': `${JSON.stringify({ ...a, scripts: { ...a.scripts, [name]: to } }, null, 2)}\n` });
    assert.equal(outcome.run.status, 1, `${name} ${to}: ${outcome.run.stdout}`);
    assert.deepEqual(stops(outcome).map((item) => item.key), ['judge:packages/a/package.json'], to);
  }
  const bump = changed(repo, { 'packages/a/package.json': `${JSON.stringify({ ...a, version: '1.1.0', dependencies: { zod: '^3.0.0' } }, null, 2)}\n` });
  assert.equal(bump.run.status, 0, bump.run.stdout);
});

test('NB-114 check: a test step pointed at a configuration added in the change is a loosening that names it, and says when it includes nothing', () => {
  const repo = adopted({
    'src/a.ts': 'export const a = 1;\n',
    'tsconfig.json': '{ "compilerOptions": { "strict": true }, "include": ["src"] }\n',
    'package.json': manifest({ test: 'vitest run' }, { devDependencies: { vitest: '^3.2.0', typescript: '^5.6.0' } }),
    '.github/workflows/ci.yml': workflow(['npx tsc --noEmit', 'npx vitest run']),
  });
  const none = changed(repo, {
    'tsconfig.none.json': '{ "extends": "./tsconfig.json", "include": ["nothing-here"] }\n',
    '.github/workflows/ci.yml': workflow(['npx tsc --noEmit -p tsconfig.none.json', 'npx vitest run']),
  });
  assert.equal(none.run.status, 1, none.run.stdout);
  assert.match(stops(none).map((item) => item.message).join('\n'), /switched to tsconfig\.none\.json, a configuration added in this change, which includes no file/);
  const empty = changed(repo, {
    'vitest.empty.config.ts': "export default { test: { include: ['nothing/**/*.test.ts'] } };\n",
    '.github/workflows/ci.yml': workflow(['npx tsc --noEmit', 'npx vitest run --config vitest.empty.config.ts']),
  });
  assert.match(stops(empty).map((item) => item.message).join('\n'), /switched to vitest\.empty\.config\.ts, a configuration added in this change, which includes no file/);
  const script = changed(repo, {
    'vitest.empty.config.ts': "export default { test: { exclude: ['**'] } };\n",
    'package.json': manifest({ test: 'vitest run --config vitest.empty.config.ts' }, { devDependencies: { vitest: '^3.2.0', typescript: '^5.6.0' } }),
  });
  assert.match(stops(script).map((item) => item.message).join('\n'), /scripts\.test: switched to vitest\.empty\.config\.ts, a configuration added in this change, which includes no file/);
  const judged = changed(repo, { '.github/workflows/ci.yml': workflow(['npx tsc --noEmit -p tsconfig.json', 'npx vitest run']) });
  assert.equal(judged.run.status, 0, judged.run.stdout);
});

test('NB-113 vitest: vitest.config and vitest.workspace are judged whole, an alias or a plugin included; vite.config is still read by its test block', () => {
  const repo = adopted({
    'src/a.ts': 'export const a = 1;\n',
    'test/a.test.ts': "import { a } from '../src/a';\n",
    'package.json': manifest({ test: 'vitest run' }, { devDependencies: { vitest: '^3.2.0' } }),
    'vitest.config.ts': "import { defineConfig } from 'vitest/config';\nexport default defineConfig({\n  plugins: [],\n  test: { include: ['test/**/*.test.ts'] },\n});\n",
    'vitest.workspace.ts': "export default ['packages/*'];\n",
    'web/vite.config.ts': "export default { plugins: [], test: { include: ['**/*.test.ts'] } };\n",
  });
  const config = read(repo, 'vitest.config.ts');
  const alias = changed(repo, { 'vitest.config.ts': config.replace('plugins: [],', "plugins: [],\n  resolve: { alias: { '../src/a': './test/stub.ts' } },") });
  assert.equal(alias.run.status, 1, alias.run.stdout);
  assert.deepEqual(stops(alias).map((item) => item.key), ['judge:vitest.config.ts']);
  const plugin = changed(repo, { 'vitest.config.ts': `import dts from 'vite-plugin-dts';\n${config.replace('plugins: []', 'plugins: [dts()]')}` });
  assert.equal(plugin.run.status, 1, plugin.run.stdout);
  const workspace = changed(repo, { 'vitest.workspace.ts': "export default ['packages/a'];\n" });
  assert.equal(workspace.run.status, 1, workspace.run.stdout);
  const vite = changed(repo, { 'web/vite.config.ts': "import dts from 'vite-plugin-dts';\nexport default { plugins: [dts()], test: { include: ['**/*.test.ts'] } };\n" });
  assert.equal(vite.run.status, 0, vite.run.stdout);
  assert.ok(notesOf(vite).includes('test and lint settings unchanged, no record needed: web/vite.config.ts'), notesOf(vite).join('\n'));
});

// Round 14, track O. 16 Dec 2026, the AI agents expert: two false alarms. A `;` after the test command
// under the default shell, which GitHub runs as bash -e, still fails with the tests; and a flag that only
// stops at the first failure (--bail, -x, --maxfail) still fails the run (NB-195, NB-196).
const SHELL_STEP = (run, extra = '', runner = 'ubuntu-latest') => `on: [push]\njobs:\n  t:\n    runs-on: ${runner}\n    steps:\n      - uses: actions/checkout@v4\n      - run: ${run}\n${extra}`;
const shellChange = (from, to, extra = '', runner = 'ubuntu-latest') => testStepsChange(testSteps(SHELL_STEP(from, extra, runner), []), testSteps(SHELL_STEP(to, extra, runner), []));

test('NB-195 rewrite: a ; after the test command passes with a note under the default shell; under bash {0}, set +e, or on Windows it stays a loosening', () => {
  for (const [extra, runner] of [['', 'ubuntu-latest'], ['        shell: bash\n', 'ubuntu-latest'], ['        shell: bash -e {0}\n', 'macos-latest']]) {
    const found = shellChange('npm test', 'npm test; echo done', extra, runner);
    assert.deepEqual(found.loosened, [], extra);
    assert.match(found.stricter.join(), /a ; after the test command, where the shell stops at the first command that fails/);
  }
  for (const [to, extra, runner] of [
    ['npm test; echo done', '        shell: bash {0}\n', 'ubuntu-latest'],
    ['npm test; echo done', '', 'windows-latest'],
    ['|\n          set +e\n          npm test; echo done', '', 'ubuntu-latest'],
    ['echo start; npm test', '', 'ubuntu-latest'],
  ]) {
    assert.match(shellChange('npm test', to, extra, runner).loosened.join(), /a shell operator added around the test command \(;\)/, `${to} ${extra} ${runner}`);
  }
});

test('NB-196 rewrite: --bail, --bail=N, -x and --maxfail=N only stop at the first failure: added they pass with a note, removed they pass', () => {
  for (const [from, to] of [['npx vitest run', 'npx vitest run --bail 1'], ['npx vitest run', 'npx vitest run --bail=2'], ['pytest', 'pytest -x'], ['pytest', 'pytest --maxfail=3'], ['npx jest', 'npx jest --bail']]) {
    const found = shellChange(from, to);
    assert.deepEqual(found.loosened, [], to);
    assert.match(found.stricter.join(), /added, which only stops the run at the first failure, so it still fails/, to);
    assert.deepEqual(shellChange(to, from).loosened, [], `${to} removed`);
  }
  assert.match(shellChange('tox -e py312', 'tox -e py312 -x testenv.commands=true').loosened.join(), /-x added/);
});
