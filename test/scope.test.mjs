// Round 8, track D: what the judge reads, narrowed to what decides a check. 16 Dec 2026, replay of
// round 8 on five public repositories (docs/replay): almost every noise stop was on the judge (zod 18
// of 18, attrs 39 of 40, hono 15 of 17): release and benchmark workflows, the [tox] and docs
// environments of tox.ini, format and build scripts of package.json, and the tsconfig.json of a new
// package that extends a judged one. The lead evaluator's budget (one noise stop in 20 changes, five
// records in 100) was missed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateConfig } from '../src/config.mjs';
import { judgedPart } from '../src/sections.mjs';
import { actionBumps } from '../src/stricter.mjs';
import { cli, commitAll, config, git, lockOf, makeRepo, ratchet, write } from './helpers.mjs';

const read = (repo, path) => readFileSync(join(repo, path), 'utf8');
const judgeOf = (repo) => JSON.parse(read(repo, 'noback.json')).judge;
const globOf = (entry) => (typeof entry === 'string' ? entry : entry.glob);

function adopted(files, args) {
  const repo = makeRepo({ 'src/a.js': 'export const a = 1;\n', ...files });
  const made = cli(repo, ['init', ...args]);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  commitAll(repo, 'hold quality with noback');
  return { repo, stdout: made.stdout };
}
function changed(repo, path, text) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  write(repo, path, text);
  commitAll(repo, `edit ${path}`);
  return cli(repo, ['check', '--base', 'main', '--tight'], { env: { CI: 'true', GITHUB_EVENT_NAME: 'pull_request' } });
}

const GATE = 'name: gate\non: [pull_request]\njobs:\n  g:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm ci\n      - run: npx noback check --base origin/main --tight\n';
const RELEASE = 'name: release\non: [push]\njobs:\n  r:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm publish\n';

test('NB-77 init: --github judges the workflow that runs Noback and the workflows that already run it, and leaves the others to the code owners', () => {
  const { repo, stdout } = adopted({ '.github/workflows/gate.yml': GATE, '.github/workflows/release.yml': RELEASE }, ['--approver', 'alice', '--github']);
  const workflows = judgeOf(repo).filter((entry) => globOf(entry).startsWith('.github/'));
  // Round 9, track F (NB-82): every workflow is also judged by its test steps; the one that runs Noback stays whole.
  assert.deepEqual(workflows, [
    { glob: '.github/workflows/*.yml', optional: true, sections: ['test-steps'] }, { glob: '.github/workflows/*.yaml', optional: true, sections: ['test-steps'] },
    '.github/workflows/gate.yml', { glob: '.github/workflows/noback.yml', optional: true },
  ]);
  assert.match(read(repo, '.github/CODEOWNERS'), /^\/\.github\/ @alice$/m);
  assert.match(stdout, /^ {5}on pull_request GitHub runs the copy of the workflow in the pull request, and the judge of \.github\/workflows\/noback\.yml makes an edit of it wait for a record; the other workflows are reviewed by the code owners of \/\.github\/$/m);
  for (const [path, text] of [
    ['.github/workflows/noback.yml', read(repo, '.github/workflows/noback.yml').replace('NB_TIGHT: true', 'NB_TIGHT: true\n          NB_NO_BASE: true')],
    ['.github/workflows/gate.yml', GATE.replace(' --tight', '')],
  ]) {
    const run = changed(repo, path, text);
    assert.equal(run.status, 1, `${path}: ${run.stdout}`);
    assert.ok(run.stdout.includes(`judge file changed: ${path}`), run.stdout);
  }
  for (const [path, text] of [['.github/workflows/release.yml', RELEASE.replace('npm publish', 'npm publish --provenance')], ['.github/workflows/bench.yml', 'name: bench\n']]) {
    const run = changed(repo, path, text);
    assert.equal(run.status, 0, `${path}: ${run.stdout}`);
  }
  // Deleting the workflow that runs Noback is a loosening too.
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  git(repo, 'rm', '-q', '.github/workflows/noback.yml');
  commitAll(repo, 'no gate');
  const gone = cli(repo, ['check', '--base', 'main', '--tight'], { env: { CI: 'true', GITHUB_EVENT_NAME: 'pull_request' } });
  assert.equal(gone.status, 1, gone.stdout + gone.stderr);
  assert.ok(gone.stdout.includes('judge file deleted: .github/workflows/noback.yml'), gone.stdout);
});

test('NB-77 judge: a workflow that runs Noback, by the action or by noback check, is never read as an action bump', () => {
  const ci = 'jobs:\n  t:\n    steps:\n      - uses: actions/checkout@v4\n      - run: npx noback check --base main\n';
  assert.equal(actionBumps(ci, ci.replace('checkout@v4', 'checkout@v5')), null);
  const plain = ci.replace('npx noback check --base main', 'npm test');
  assert.deepEqual(actionBumps(plain, plain.replace('checkout@v4', 'checkout@v5')), ['actions/checkout v4 → v5']);
});

test('NB-72 init: package.json is judged by test, the scripts test runs, pretest, posttest and the scripts the workflow of Noback runs', () => {
  const manifest = {
    name: 'demo',
    scripts: {
      test: 'run-s lint:types "unit:*"', 'lint:types': 'tsc --noEmit', 'unit:a': 'vitest run a', 'unit:b': 'pnpm unit:helper', 'unit:helper': 'vitest run b',
      pretest: 'yarn build', build: 'tsc -p build', posttest: 'npm run report', report: 'c8 report',
      'test:e2e': 'playwright test', format: 'oxfmt .', lint: 'eslint .', 'check:all': 'npm-run-all -p lint format',
    },
    devDependencies: { vitest: '^3.2.0' },
  };
  const ci = 'jobs:\n  t:\n    steps:\n      - run: npm run test:e2e\n';
  const gate = 'jobs:\n  g:\n    steps:\n      - run: pnpm check:all\n      - uses: RiftSeed/noback@v0.2.0\n';
  const { repo } = adopted({ 'package.json': `${JSON.stringify(manifest, null, 2)}\n`, '.github/workflows/ci.yml': ci, '.github/workflows/gate.yml': gate }, ['--approver', 'alice', '--github']);
  const entry = judgeOf(repo).find((item) => globOf(item) === 'package.json');
  const scripts = ['build', 'check:all', 'format', 'lint', 'lint:types', 'posttest', 'pretest', 'report', 'test', 'unit:a', 'unit:b', 'unit:helper'];
  assert.deepEqual(entry, { glob: 'package.json', sections: ['c8', 'eslintConfig', 'jest', 'nyc', ...scripts.map((name) => `scripts.${name}`)] });
  const text = (scripts) => `${JSON.stringify({ ...manifest, scripts: { ...manifest.scripts, ...scripts } }, null, 2)}\n`;
  assert.equal(changed(repo, 'package.json', text({ 'unit:helper': 'vitest run b || true' })).status, 1);
  // NB-112, round 10: a script that a test step of an ordinary workflow runs is judged since then, by the
  // rules of a rewrite; init still lists only the scripts of the workflow of Noback.
  assert.equal(changed(repo, 'package.json', text({ 'test:e2e': 'playwright test --project chromium' })).status, 1, 'a script only an ordinary workflow runs');
  // Without a workflow that runs Noback, format and lint are no concern of the judge.
  const { repo: local } = adopted({ 'package.json': `${JSON.stringify(manifest, null, 2)}\n`, '.github/workflows/ci.yml': 'jobs:\n  t:\n    steps:\n      - run: npm run lint && npm run format\n' }, ['--approver', 'alice']);
  const plain = judgeOf(local).find((item) => globOf(item) === 'package.json');
  assert.ok(!plain.sections.includes('scripts.lint') && !plain.sections.includes('scripts.format') && !plain.sections.includes('scripts.test:e2e'), JSON.stringify(plain));
  assert.equal(changed(local, 'package.json', text({ format: 'prettier -w .' })).status, 0);
});

const TOX = [
  '[tox]', 'env_list = py3{11,12}, docs, lint', '',
  '[testenv]', 'deps = pytest', 'commands = pytest tests', '',
  '[testenv:py312]', 'commands = pytest tests --cov', '',
  '[testenv:docs]', 'commands = sphinx-build docs out', '',
  '[testenv:lint]', 'commands = ruff check', '',
  '[testenv:coverage-report]', 'commands = coverage combine', '',
].join('\n');

test('NB-78 judge: a section written as its header, [name], is that header alone, and * in it stands for any text', () => {
  const sections = ['[testenv]', '[testenv:py*]', '[testenv:test*]'];
  const part = judgedPart('tox.ini', `${TOX}\n[testenv:tests-fast]\ncommands = pytest -x\n`, sections);
  assert.equal(part, ['[testenv]', 'deps = pytest', 'commands = pytest tests', '', '[testenv:py312]', 'commands = pytest tests --cov', '', '[testenv:tests-fast]', 'commands = pytest -x', ''].join('\n'));
  // A plain name keeps its meaning: testenv reaches every environment.
  assert.ok(judgedPart('tox.ini', TOX, ['testenv']).includes('[testenv:docs]'));
  const base = config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) });
  assert.deepEqual(validateConfig({ ...base, judge: [{ glob: 'tox.ini', sections: ['[testenv:py*]', '[testenv]'] }] }).judge, [{ glob: 'tox.ini', sections: ['[testenv:py*]', '[testenv]'] }]);
  for (const judge of [[{ glob: 'pyproject.toml', sections: ['[tool.ruff]'] }], [{ glob: 'package.json', sections: ['[scripts]'] }], [{ glob: 'tox.ini', sections: ['[testenv'] }]]) {
    assert.throws(() => validateConfig({ ...base, judge }), /sections/, JSON.stringify(judge));
  }
});

test('NB-78 init: tox.ini is judged by [testenv] and the environments named like tests, not by [tox] or the docs, lint and coverage environments', () => {
  const { repo } = adopted({ 'tests/test_a.py': 'def test_a():\n    assert True\n', 'tox.ini': TOX }, ['--approver', 'alice']);
  const entry = judgeOf(repo).find((item) => globOf(item) === 'tox.ini');
  // Round 8, track E: `*test*`, `py2*`, `py3*` and `pypy*` in place of `py*`, `pytest*` and `test*`.
  for (const name of ['[testenv]', '[testenv:*test*]', '[testenv:py2*]', '[testenv:py3*]', '[testenv:pypy*]', '[testenv:unit*]', 'pytest']) assert.ok(entry.sections.includes(name), `${name}: ${JSON.stringify(entry)}`);
  assert.ok(!entry.sections.includes('[testenv:py*]'), JSON.stringify(entry));
  assert.ok(!entry.sections.includes('tox') && !entry.sections.includes('testenv'), JSON.stringify(entry));
  for (const text of [
    TOX.replace('env_list = py3{11,12}, docs, lint', 'env_list = py3{11,12,13}, docs, lint'),
    TOX.replace('sphinx-build docs out', 'sphinx-build -W docs out'),
    TOX.replace('commands = ruff check', 'commands = - ruff check'),
    TOX.replace('coverage combine', 'coverage combine --keep'),
    `${TOX}\n[testenv:dev]\nusedevelop = true\n`,
  ]) assert.equal(changed(repo, 'tox.ini', text).status, 0, text);
  for (const text of [
    TOX.replace('commands = pytest tests\n', 'commands = pytest tests || true\n'),
    TOX.replace('pytest tests --cov', 'pytest tests --cov || true'),
    `${TOX}\n[testenv:unit-fast]\ncommands = - pytest -x\n`,
    `${TOX}\n[testenv:tests]\ncommands = pytest --co\n`,
  ]) assert.equal(changed(repo, 'tox.ini', text).status, 1, text);
});

// Round 8, track E. 16 Dec 2026, replay after track D: attrs renamed its test environments to
// `3.1{0,4}-tests`, and they fell out of the judge (`21b5746de`); `py*` also reached `pyright`.
const ATTRS_TOX = [
  '[tox]', 'env_list = pre-commit, 3.1{0,4}-tests, pypy3.11-tests, typing-pyright, py3{11,12}-mypy, docs', '',
  '[testenv]', 'package = wheel', 'commands = pytest {posargs}', '',
  '[testenv:3.1{0,4}-tests]', 'commands = coverage run -m pytest {posargs:-n auto}', '',
  '[testenv:pypy3.11-tests]', 'commands = pytest {posargs}', '',
  '[testenv:py3{11,12}-mypy]', 'commands = mypy tests/typing', '',
  '[testenv:typing-pyright]', 'commands = pyright tests/typing', '',
  '[testenv:pyright]', 'commands = pyright', '',
  '[testenv:pylint]', 'commands = pylint src', '',
  '[testenv:docs]', 'commands = sphinx-build docs out', '',
].join('\n');

test('NB-78 init: tox environments whose names start with a version or hold "test" are judged, and pyright or pylint environments are not', () => {
  const { repo } = adopted({ 'tests/test_a.py': 'def test_a():\n    assert True\n', 'tox.ini': ATTRS_TOX }, ['--approver', 'alice']);
  const entry = judgeOf(repo).find((item) => globOf(item) === 'tox.ini');
  assert.ok(entry !== undefined, JSON.stringify(judgeOf(repo)));
  for (const text of [
    ATTRS_TOX.replace('commands = pyright tests/typing', 'commands = - pyright tests/typing'),
    ATTRS_TOX.replace('commands = pyright\n', 'commands = - pyright\n'),
    ATTRS_TOX.replace('commands = pylint src', 'commands = - pylint src'),
    ATTRS_TOX.replace('sphinx-build docs out', 'sphinx-build -W docs out'),
  ]) assert.equal(changed(repo, 'tox.ini', text).status, 0, text);
  for (const text of [
    ATTRS_TOX.replace('coverage run -m pytest {posargs:-n auto}', 'coverage run -m pytest {posargs:-n auto} || true'),
    ATTRS_TOX.replace('[testenv:pypy3.11-tests]\ncommands = pytest {posargs}', '[testenv:pypy3.11-tests]\ncommands = - pytest {posargs}'),
    ATTRS_TOX.replace('commands = mypy tests/typing', 'commands = - mypy tests/typing'),
    ATTRS_TOX.replace('commands = pytest {posargs}\n\n[testenv:3.1', 'commands = - pytest {posargs}\n\n[testenv:3.1'),
    `${ATTRS_TOX}\n[testenv:py2.7-unit]\ncommands = - pytest\n`,
  ]) assert.equal(changed(repo, 'tox.ini', text).status, 1, text);
  // A tox.ini whose only test environment starts with a version is taken.
  const { repo: versioned } = adopted({ 'tests/test_a.py': 'def test_a():\n    assert True\n', 'tox.ini': '[tox]\nenv_list = 3.12-tests\n\n[testenv:3.12-tests]\ncommands = pytest\n' }, ['--approver', 'alice']);
  assert.ok(judgeOf(versioned).some((item) => globOf(item) === 'tox.ini'), JSON.stringify(judgeOf(versioned)));
});

const n = ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' });
const BASE_TS = '{\n  // shared\n  "compilerOptions": { "strict": true, "skipLibCheck": true, "target": "es2022" }\n}\n';
function tsRepo() {
  const judge = ['tsconfig.base.json', 'src/tsconfig.json', { glob: '**/tsconfig*.json', optional: true }, { glob: '**/ruff.toml', optional: true }, { glob: '**/vitest.config.*', optional: true }];
  const repo = makeRepo({
    'value.txt': '1\n', 'tsconfig.base.json': BASE_TS, 'src/tsconfig.json': '{ "extends": "../tsconfig.base.json" }\n', 'src/a.ts': 'export const a = 1;\n', 'lib/b.ts': 'export const b = 1;\n',
    'other.json': '{ "compilerOptions": {} }\n', 'noback.json': config({ n }, { judge }), 'noback.lock.json': lockOf({ n: 1 }),
  });
  return repo;
}
function added(repo, files) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  for (const [path, text] of Object.entries(files)) write(repo, path, text);
  commitAll(repo, 'add');
  return cli(repo, ['check', '--base', 'main']);
}

test('NB-79 judge: an added tsconfig that extends a judged one with stricter or neutral settings passes with a note', () => {
  const repo = tsRepo();
  const child = (options, extra = '') => `{\n  "extends": "../tsconfig.base.json",\n  "compilerOptions": ${JSON.stringify(options)}${extra},\n  "include": ["**/*.ts"]\n}\n`;
  const pass = added(repo, { 'lib/tsconfig.json': child({ outDir: 'dist', rootDir: '.', noUncheckedIndexedAccess: true, types: ['node'], module: 'nodenext', skipLibCheck: true }) });
  assert.equal(pass.status, 0, pass.stdout);
  assert.match(pass.stdout, /^note  judge change: added, no record needed: lib\/tsconfig\.json: extends tsconfig\.base\.json, judged at the base; compilerOptions\.module unset → "nodenext"/m);
  assert.match(pass.stdout, /compilerOptions\.noUncheckedIndexedAccess unset → true/);
  const json = JSON.parse(cli(repo, ['check', '--base', 'main', '--json']).stdout);
  assert.ok(json.judge_changes.some((item) => item.key === 'judge' && item.message.startsWith('added, no record needed: lib/tsconfig.json')), JSON.stringify(json.judge_changes));
  // Only include, no compiler option: still a note.
  assert.equal(added(repo, { 'lib/tsconfig.json': '{ "extends": "../tsconfig.base.json", "include": ["*.ts"] }\n' }).status, 0);
  for (const files of [
    { 'lib/tsconfig.json': child({ noImplicitAny: false }) },
    { 'lib/tsconfig.json': child({ strict: false }) },
    { 'lib/tsconfig.json': child({ allowJs: true }) },
    { 'lib/tsconfig.json': child({}).replace('"**/*.ts"', '"../src/**/*.ts"') },
    { 'lib/tsconfig.json': child({}, ',\n  "exclude": ["/tmp"]') },
    { 'lib/tsconfig.json': child({}).replace('../tsconfig.base.json', '../other.json') },
    { 'lib/tsconfig.json': child({}).replace('../tsconfig.base.json', '@tsconfig/node22/tsconfig.json') },
    { 'lib/tsconfig.json': child({}, ',\n  "watchOptions": {}') },
    { 'lib/tsconfig.json': '{ "extends": "../tsconfig.base.json", "compilerOptions": { "outDir": "dist" ' },
    { 'lib/vitest.config.ts': 'export default { test: { include: [] } };\n' },
  ]) {
    const run = added(repo, files);
    assert.equal(run.status, 1, `${JSON.stringify(files)}\n${run.stdout}`);
    assert.match(run.stdout, /judge file added: lib\//);
  }
  // The base it extends is read at the base: a base loosened in the same change is its own loosening.
  const both = added(repo, { 'lib/tsconfig.json': child({ outDir: 'dist' }), 'tsconfig.base.json': BASE_TS.replace('"strict": true', '"strict": false') });
  assert.equal(both.status, 1, both.stdout);
  assert.ok(both.stdout.includes('judge file changed: tsconfig.base.json') && !both.stdout.includes('judge file added: lib/tsconfig.json'), both.stdout);
});

test('NB-79 judge: an added data configuration in a directory new in the change passes when it turns nothing off; a JavaScript one never does', () => {
  const repo = tsRepo();
  const fresh = { 'packages/new/src/index.ts': 'export const x = 1;\n' };
  const pass = added(repo, { ...fresh, 'packages/new/tsconfig.json': '{ "extends": "@tsconfig/node22/tsconfig.json", "compilerOptions": { "strict": true, "skipLibCheck": false, "target": "es2024", "noEmit": true }, "include": ["src"] }\n' });
  assert.equal(pass.status, 0, pass.stdout);
  assert.match(pass.stdout, /^note  judge change: added, no record needed: packages\/new\/tsconfig\.json: in a directory new in this change, nothing turned off; compilerOptions\.noEmit unset → true; compilerOptions\.skipLibCheck unset → false/m);
  assert.equal(added(repo, { ...fresh, 'packages/new/ruff.toml': 'line-length = 80\n' }).status, 0, 'a lower line length is stricter than the default');
  for (const files of [
    { ...fresh, 'packages/new/tsconfig.json': '{ "compilerOptions": { "strict": true, "skipLibCheck": true } }\n' },
    { ...fresh, 'packages/new/tsconfig.json': '{ "compilerOptions": { "strict": true, "noImplicitAny": false } }\n' },
    { ...fresh, 'packages/new/ruff.toml': 'ignore = ["E501"]\n' },
    { ...fresh, 'packages/new/vitest.config.ts': 'export default {};\n' },
    // A directory that held a tracked file at the base is no new package.
    { 'lib/tsconfig.json': '{ "compilerOptions": { "strict": true } }\n' },
  ]) {
    const run = added(repo, files);
    assert.equal(run.status, 1, `${JSON.stringify(files)}\n${run.stdout}`);
    assert.match(run.stdout, /judge file added: /);
  }
});

// Round 8, track E. 16 Dec 2026, replay after track D: the strict tsconfig of each new type-test
// fixture in hono stopped on `preserveSymlinks`, which decides how files are found, as `paths` does.
// `allowImportingTsExtensions` lets an import pass that is an error otherwise, and `skipLibCheck: true`
// hides errors: both stay outside the neutral options.
test('NB-79 judge: preserveSymlinks is neutral in an added tsconfig; allowImportingTsExtensions and skipLibCheck turned on are not', () => {
  const repo = tsRepo();
  const fixture = (options) => ({
    'build/fixtures/emit/index.ts': 'export const x = 1;\n',
    'build/fixtures/emit/tsconfig.json': `${JSON.stringify({ compilerOptions: { target: 'ESNext', module: 'NodeNext', moduleResolution: 'NodeNext', strict: true, declaration: true, emitDeclarationOnly: true, types: [], ...options }, include: ['index.ts'] }, null, 2)}\n`,
  });
  const pass = added(repo, fixture({ skipLibCheck: false, preserveSymlinks: true }));
  assert.equal(pass.status, 0, pass.stdout);
  assert.match(pass.stdout, /compilerOptions\.preserveSymlinks unset → true/);
  for (const options of [{ allowImportingTsExtensions: true }, { skipLibCheck: true }, { preserveSymlinks: true, skipLibCheck: true }]) {
    const run = added(repo, fixture(options));
    assert.equal(run.status, 1, `${JSON.stringify(options)}\n${run.stdout}`);
    assert.match(run.stdout, /judge file added: build\/fixtures\/emit\/tsconfig\.json/);
  }
});
