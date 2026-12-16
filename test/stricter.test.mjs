// NB-75, NB-76. 15 Dec 2026, second round of the evaluators: "A stricter lint change (a rule added, a
// severity raised) should be recognised as stricter" (the engineering lead); "making tsconfig
// stricter" still needs a record (the veteran). A workflow under the judge made every version bump of
// an action a loosening. A change that only makes a configuration that is data stricter passes with a
// note; anything not recognised stays a loosening.
import test from 'node:test';
import assert from 'node:assert/strict';
import { actionBumps, stricterNotes } from '../src/stricter.mjs';
import { cli, commitAll, config, git, lockOf, makeRepo, ratchet, write } from './helpers.mjs';

const n = ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' });

function judged(files, judge) {
  const repo = makeRepo({ 'value.txt': '1\n', ...files, 'noback.json': config({ n }, { judge }), 'noback.lock.json': lockOf({ n: 1 }) });
  git(repo, 'checkout', '-q', '-b', 'change');
  return repo;
}

function after(repo, path, text) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  write(repo, path, text);
  commitAll(repo, `edit ${path}`);
  return cli(repo, ['check', '--base', 'main']);
}

const TSCONFIG = '{\n  // the compiler\n  "compilerOptions": { "target": "es2022", "noImplicitAny": true, "skipLibCheck": true, },\n  "include": ["src"]\n}\n';

test('NB-75 judge: tsconfig made stricter passes with a note; looser, mixed or unknown stays a loosening', () => {
  const repo = judged({ 'tsconfig.json': TSCONFIG }, ['tsconfig.json']);
  const stricter = [
    TSCONFIG.replace('"target": "es2022",', '"target": "es2022", "strict": true,'),
    TSCONFIG.replace('"skipLibCheck": true,', '"skipLibCheck": false, "noUncheckedIndexedAccess": true,'),
    TSCONFIG.replace('"skipLibCheck": true, ', ''),
  ];
  for (const text of stricter) {
    const run = after(repo, 'tsconfig.json', text);
    assert.equal(run.status, 0, `${text}\n${run.stdout}`);
    assert.match(run.stdout, /^note  judge change: made stricter, no record needed: tsconfig\.json: compilerOptions\./m);
  }
  const looser = [
    TSCONFIG.replace('"noImplicitAny": true', '"noImplicitAny": false'),
    TSCONFIG.replace('"target": "es2022",', '"strict": true, "target": "es2022",').replace('"noImplicitAny": true', '"noImplicitAny": false'),
    TSCONFIG.replace('"target": "es2022"', '"target": "es2017"'),
    TSCONFIG.replace('"include": ["src"]', '"include": ["src"], "exclude": ["src/legacy"]'),
    TSCONFIG.replace('"skipLibCheck": true,', '"skipLibCheck": true, "allowUnreachableCode": true,'),
    TSCONFIG.replace('"compilerOptions"', '"compilerOptions": {}, "x"'),
  ];
  for (const text of looser) {
    const run = after(repo, 'tsconfig.json', text);
    assert.equal(run.status, 1, `${text}\n${run.stdout}`);
    assert.match(run.stdout, /loosening not covered: judge:tsconfig\.json/);
  }
});

test('NB-75 judge: the tool sections of pyproject.toml, ruff, mypy, pytest and coverage, the strict way only', () => {
  const PYPROJECT = [
    '[project]', 'version = "1.0"', '',
    '[tool.ruff.lint]', 'select = ["E", "F"]', 'ignore = ["UP038", "E501"]', '',
    '[tool.ruff.lint.per-file-ignores]', '"tests/*" = ["S101", "E402"]', '',
    '[tool.mypy]', 'warn_unused_ignores = false', '',
    '[[tool.mypy.overrides]]', 'module = "colorama.*"', 'ignore_missing_imports = true', '',
    '[tool.pytest.ini_options]', 'addopts = "-q"', 'filterwarnings = ["ignore::DeprecationWarning"]', '',
    '[tool.coverage.report]', 'fail_under = 80', '',
  ].join('\n');
  const sections = ['tool.coverage', 'tool.mypy', 'tool.pytest', 'tool.ruff'];
  const repo = judged({ 'pyproject.toml': PYPROJECT }, [{ glob: 'pyproject.toml', sections }]);
  const stricter = [
    PYPROJECT.replace('ignore = ["UP038", "E501"]', 'ignore = ["E501"]'),
    PYPROJECT.replace('select = ["E", "F"]', 'select = ["E", "F", "UP", "B"]'),
    PYPROJECT.replace('"tests/*" = ["S101", "E402"]', '"tests/*" = ["S101"]'),
    PYPROJECT.replace('warn_unused_ignores = false', 'strict = true'),
    PYPROJECT.replace('[[tool.mypy.overrides]]\nmodule = "colorama.*"\nignore_missing_imports = true\n', ''),
    PYPROJECT.replace('addopts = "-q"', 'addopts = "-q --strict-markers"'),
    PYPROJECT.replace('filterwarnings = ["ignore::DeprecationWarning"]', 'filterwarnings = ["error", "ignore::DeprecationWarning"]'),
    PYPROJECT.replace('fail_under = 80', 'fail_under = 90'),
    PYPROJECT.replace('version = "1.0"', 'version = "2.0"').replace('fail_under = 80', 'fail_under = 85'),
  ];
  for (const text of stricter) {
    const run = after(repo, 'pyproject.toml', text);
    assert.equal(run.status, 0, `${text}\n${run.stdout}`);
    assert.match(run.stdout, /made stricter, no record needed: pyproject\.toml: tool\./);
  }
  const looser = [
    PYPROJECT.replace('ignore = ["UP038", "E501"]', 'ignore = ["UP038", "E501", "B"]'),
    PYPROJECT.replace('select = ["E", "F"]', 'select = ["E", "UP"]'),
    PYPROJECT.replace('"tests/*" = ["S101", "E402"]', '"tests/*" = ["S101", "E402"]\n"src/*" = ["ALL"]'),
    PYPROJECT.replace('warn_unused_ignores = false', 'warn_unused_ignores = false\nignore_errors = true'),
    PYPROJECT.replace('ignore_missing_imports = true', 'ignore_missing_imports = true\n\n[[tool.mypy.overrides]]\nmodule = "x"\ndisallow_untyped_defs = false'),
    PYPROJECT.replace('addopts = "-q"', 'addopts = "-q -m \'not slow\'"'),
    PYPROJECT.replace('filterwarnings = ["ignore::DeprecationWarning"]', 'filterwarnings = ["ignore::DeprecationWarning", "ignore::UserWarning"]'),
    PYPROJECT.replace('fail_under = 80', 'fail_under = 70'),
    PYPROJECT.replace('[tool.mypy]', '[tool.mypy]\npython_version = "3.12"'),
    PYPROJECT.replace('[tool.coverage.report]', '[tool.black]\nline-length = 1\n\n[tool.coverage.report]').replace('fail_under = 80', 'fail_under = 81').replace('[tool.ruff.lint]', '[tool.ruff.lint]\nexclude = ["src"]'),
  ];
  for (const text of looser) {
    const run = after(repo, 'pyproject.toml', text);
    assert.equal(run.status, 1, `${text}\n${run.stdout}`);
    assert.match(run.stdout, /judge file changed: pyproject\.toml/);
  }
});

test('NB-75 judge: INI sections of mypy, flake8, pytest and coverage, and .eslintrc.json rules', () => {
  const CFG = '[metadata]\nname = a\n\n[flake8]\nextend-ignore = E203, W503\nmax-line-length = 100\n\n[mypy]\ndisallow_untyped_defs = False\n\n[mypy-yaml.*]\nignore_missing_imports = True\n\n[tool:pytest]\naddopts = -q\n';
  const repo = judged({ 'setup.cfg': CFG, '.eslintrc.json': '{ "extends": "eslint:recommended", "rules": { "no-console": "warn", "eqeqeq": "off" } }\n' }, [
    { glob: 'setup.cfg', sections: ['flake8', 'mypy', 'tool:pytest'] }, '.eslintrc.json',
  ]);
  for (const text of [
    CFG.replace('extend-ignore = E203, W503', 'extend-ignore = E203'), CFG.replace('max-line-length = 100', 'max-line-length = 88'),
    CFG.replace('disallow_untyped_defs = False', 'disallow_untyped_defs = True'), CFG.replace('[mypy-yaml.*]\nignore_missing_imports = True\n\n', ''),
    CFG.replace('addopts = -q', 'addopts = -q --strict-config'), CFG.replace('name = a', 'name = b'),
  ]) {
    const run = after(repo, 'setup.cfg', text);
    assert.equal(run.status, 0, `${text}\n${run.stdout}`);
  }
  for (const text of [CFG.replace('extend-ignore = E203, W503', 'extend-ignore = E203, W503, E501'), CFG.replace('[mypy-yaml.*]', '[mypy-yaml.*]\nignore_errors = True'), CFG.replace('addopts = -q', 'addopts = -q -p no:warnings')]) {
    const run = after(repo, 'setup.cfg', text);
    assert.equal(run.status, 1, `${text}\n${run.stdout}`);
  }
  const eslint = (rules) => `{ "extends": "eslint:recommended", "rules": ${rules} }\n`;
  for (const rules of ['{ "no-console": "error", "eqeqeq": "off" }', '{ "no-console": "warn", "eqeqeq": "off", "no-var": "error" }', '{ "no-console": "warn" }']) {
    assert.equal(after(repo, '.eslintrc.json', eslint(rules)).status, 0, rules);
  }
  for (const rules of ['{ "no-console": "off", "eqeqeq": "off" }', '{ "no-console": "warn", "eqeqeq": "off", "no-var": "warn" }', '{ "no-console": ["error", { "allow": ["log"] }], "eqeqeq": "off" }', '{ "eqeqeq": "off" }']) {
    assert.equal(after(repo, '.eslintrc.json', eslint(rules)).status, 1, rules);
  }
});

test('NB-75 judge: a file added or deleted, one that does not parse, and a JavaScript configuration stay loosenings', () => {
  assert.equal(stricterNotes('tsconfig.json', null, '{ "compilerOptions": { "strict": true } }'), null);
  assert.equal(stricterNotes('tsconfig.json', '{ "compilerOptions": {} }', null), null);
  assert.equal(stricterNotes('tsconfig.json', '{ "compilerOptions": {} ', '{ "compilerOptions": { "strict": true } }'), null);
  assert.equal(stricterNotes('eslint.config.js', 'export default [];', 'export default [{ rules: { eqeqeq: "error" } }];'), null);
  assert.equal(stricterNotes('vitest.config.ts', 'export default {}', 'export default { test: { bail: 1 } }'), null);
  assert.deepEqual(stricterNotes('tsconfig.json', '{ "compilerOptions": {} }', '{ "compilerOptions": { "strict": true } }'), ['compilerOptions.strict unset → true']);
  const repo = judged({ 'tsconfig.json': TSCONFIG }, [{ glob: 'tsconfig*.json', optional: true }]);
  const added = after(repo, 'tsconfig.test.json', '{ "compilerOptions": { "strict": true } }\n');
  assert.equal(added.status, 1, added.stdout);
  assert.match(added.stdout, /judge file added: tsconfig\.test\.json/);
});

const WORKFLOW = [
  'name: ci', 'on: [push]', 'jobs:', '  test:', '    runs-on: ubuntu-latest', '    steps:',
  '      - uses: actions/checkout@v4', '      - uses: actions/setup-node@0a44ba7841725637a19e28fa30b79a866c81b0a6 # v4.0.4',
  '      - uses: github/codeql-action/init@v3', '      - run: npm test', '',
].join('\n');

test('NB-76 judge: a workflow change that only raises the version of an action it uses is a note', () => {
  assert.deepEqual(actionBumps(WORKFLOW, WORKFLOW.replace('actions/checkout@v4', 'actions/checkout@v5')), ['actions/checkout v4 → v5']);
  assert.deepEqual(actionBumps(WORKFLOW, WORKFLOW.replace('@0a44ba7841725637a19e28fa30b79a866c81b0a6 # v4.0.4', '@39370e3970a6d050c480ffad4ff0ed4d3fdee5af # v4.1.0')), ['actions/setup-node 0a44ba7841725637a19e28fa30b79a866c81b0a6 → 39370e3970a6d050c480ffad4ff0ed4d3fdee5af']);
  assert.deepEqual(actionBumps(WORKFLOW, WORKFLOW.replace('init@v3', 'init@v4')), ['github/codeql-action/init v3 → v4']);
  // A tag pinned to a commit of the same version, as a pinning tool writes it.
  assert.deepEqual(actionBumps(WORKFLOW, WORKFLOW.replace('init@v3', 'init@0a44ba7841725637a19e28fa30b79a866c81b0a6 # v3.0.0')), ['github/codeql-action/init v3 → 0a44ba7841725637a19e28fa30b79a866c81b0a6']);
  // The workflow that runs Noback is the gate: any edit of it stays a loosening.
  const gate = WORKFLOW.replace('      - run: npm test', '      - uses: RiftSeed/noback@v0.2.0');
  assert.equal(actionBumps(gate, gate.replace('actions/checkout@v4', 'actions/checkout@v5')), null);
  for (const text of [
    WORKFLOW.replace('actions/checkout@v4', 'actions/checkout@v3'),
    WORKFLOW.replace('actions/checkout@v4', 'evil/checkout@v5'),
    WORKFLOW.replace('actions/checkout@v4', 'actions/checkout@main'),
    WORKFLOW.replace('actions/checkout@v4', 'actions/checkout@v5\n      - uses: other/step@v1'),
    WORKFLOW.replace('npm test', 'npm test || true'),
    WORKFLOW.replace('# v4.0.4', '# v3.9.0'),
    WORKFLOW.replace('@0a44ba7841725637a19e28fa30b79a866c81b0a6 # v4.0.4', '@39370e3970a6d050c480ffad4ff0ed4d3fdee5af # v4.0.4'),
    WORKFLOW.replace('init@v3', 'init@0a44ba7841725637a19e28fa30b79a866c81b0a6 # v2.9.0'),
  ]) assert.equal(actionBumps(WORKFLOW, text), null, text);
  const repo = judged({ '.github/workflows/ci.yml': WORKFLOW }, [{ glob: '.github/workflows/**', optional: true }]);
  const bump = after(repo, '.github/workflows/ci.yml', WORKFLOW.replace('actions/checkout@v4', 'actions/checkout@v5'));
  assert.equal(bump.status, 0, bump.stdout);
  assert.match(bump.stdout, /^note  judge change: made stricter, no record needed: \.github\/workflows\/ci\.yml: actions\/checkout v4 → v5$/m);
  const other = after(repo, '.github/workflows/ci.yml', WORKFLOW.replace('actions/checkout@v4', 'someone/checkout@v5'));
  assert.equal(other.status, 1, other.stdout);
  assert.match(other.stdout, /loosening not covered: judge:\.github\/workflows\/ci\.yml/);
});
