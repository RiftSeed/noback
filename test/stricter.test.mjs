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
  // NB-366: the folder an exclude names holds a tracked file, so that excluding it leaves a file out.
  const repo = judged({ 'tsconfig.json': TSCONFIG, 'src/a.ts': 'export {};\n', 'src/legacy/old.ts': 'export {};\n' }, ['tsconfig.json']);
  const stricter = [
    TSCONFIG.replace('"target": "es2022",', '"target": "es2022", "strict": true,'),
    TSCONFIG.replace('"skipLibCheck": true,', '"skipLibCheck": false, "noUncheckedIndexedAccess": true,'),
    TSCONFIG.replace('"skipLibCheck": true, ', ''),
    // NB-365, round 17: the target decides what is emitted, not which errors are reported; it was a loosening until then.
    TSCONFIG.replace('"target": "es2022"', '"target": "es2017"'),
  ];
  for (const text of stricter) {
    const run = after(repo, 'tsconfig.json', text);
    assert.equal(run.status, 0, `${text}\n${run.stdout}`);
    assert.match(run.stdout, /^note  judge change: made stricter, no record needed: tsconfig\.json: compilerOptions\./m);
  }
  const looser = [
    TSCONFIG.replace('"noImplicitAny": true', '"noImplicitAny": false'),
    TSCONFIG.replace('"target": "es2022",', '"strict": true, "target": "es2022",').replace('"noImplicitAny": true', '"noImplicitAny": false'),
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
    // NB-323, round 16: an ignore added where the base puts no warning in error changes no outcome.
    PYPROJECT.replace('filterwarnings = ["ignore::DeprecationWarning"]', 'filterwarnings = ["ignore::DeprecationWarning", "ignore::UserWarning"]'),
  ];
  for (const text of stricter) {
    const run = after(repo, 'pyproject.toml', text);
    assert.equal(run.status, 0, `${text}\n${run.stdout}`);
    assert.match(run.stdout, /made stricter, no record needed: pyproject\.toml: tool\./);
  }
  const looser = [
    // NB-266, round 15: an ignore of a code the base did not select passes now; one the base enforced does not.
    PYPROJECT.replace('ignore = ["UP038", "E501"]', 'ignore = ["UP038", "E501", "F401"]'),
    PYPROJECT.replace('select = ["E", "F"]', 'select = ["E", "UP"]'),
    PYPROJECT.replace('"tests/*" = ["S101", "E402"]', '"tests/*" = ["S101", "E402"]\n"src/*" = ["ALL"]'),
    PYPROJECT.replace('warn_unused_ignores = false', 'warn_unused_ignores = false\nignore_errors = true'),
    PYPROJECT.replace('ignore_missing_imports = true', 'ignore_missing_imports = true\n\n[[tool.mypy.overrides]]\nmodule = "x"\ndisallow_untyped_defs = false'),
    PYPROJECT.replace('addopts = "-q"', 'addopts = "-q -m \'not slow\'"'),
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

// Round 13, track N. 16 Dec 2026, replay of round 12: four edits of .golangci.yml stopped where every
// check still ran: retired linters taken out, old names replaced by new ones, and the move to the version
// 2 schema. A second reader asked for a closed table of successors.
const GOLANGCI_V1 = 'run:\n  deadline: 5m\nlinters:\n  disable-all: true\n  enable:\n    - errcheck\n    - gas\n    - golint\n    - gosimple\n    - megacheck\n    - stylecheck\n    - goimports\n    - exportloopref\nlinters-settings:\n  govet:\n    enable:\n      - shadow\n';
const GOLANGCI_V2 = 'version: "2"\nrun:\n  timeout: 5m\nformatters:\n  enable:\n    - goimports\nlinters:\n  default: none\n  enable:\n    - errcheck\n    - gosec\n    - gosimple\n    - staticcheck\n    - unused\n    - copyloopvar\n  settings:\n    govet:\n      enable:\n        - shadow\n';
const golangci = (before, after, goFloor = null) => stricterNotes('.golangci.yml', before, after, null, { goFloor: () => goFloor });

test('NB-177 golangci: a retired linter removed, an old name replaced by its new one, a linter added, a disable removed and the move to version 2 pass with a note', () => {
  const v2 = golangci(GOLANGCI_V1, GOLANGCI_V2);
  assert.ok(v2 !== null);
  assert.match(v2.join('; '), /moved to version 2 of the schema.*gas → gosec; megacheck → gosimple, staticcheck, unused.*golint \(retired by golangci-lint, replaced by revive\) removed, which ran nothing/);
  assert.match(v2.join('; '), /exportloopref removed, which Go 1\.22 and later need not, or copyloopvar replaces/);
  const v1 = GOLANGCI_V1;
  for (const [after, floor, note] of [
    [v1.replace('    - golint\n', ''), null, /golint \(retired/],
    [v1.replace('    - errcheck\n', '    - errcheck\n    - misspell\n'), null, /linters\.enable: misspell added/],
    [v1.replace('    - exportloopref\n', ''), [1, 22], /exportloopref removed/],
    [v1.replace('  disable-all: true\n', '  disable-all: true\n  disable:\n    - dupl\n'), null, null],
    [v1.replace('  deadline: 5m', '  deadline: 10m\n  go: "1.22"'), null, null],
    [v1.replace('      - shadow\n', '      - shadow\n      - nilness\n'), null, /settings\.govet\.enable: nilness added/],
  ]) {
    const found = golangci(v1, after, floor);
    if (note === null && after.includes('disable:')) {
      assert.equal(found, null, 'a disable list added turns a linter off');
      continue;
    }
    assert.ok(found !== null, after);
    if (note !== null) assert.match(found.join('; '), note);
  }
  assert.deepEqual(golangci(`${v1}  disable:\n    - dupl\n`.replace('linters-settings:\n  govet:\n    enable:\n      - shadow\n', '').replace('  disable-all: true\n', '') + 'linters-settings: {}\n', v1.replace('  disable-all: true\n', '').replace('linters-settings:\n  govet:\n    enable:\n      - shadow\n', 'linters-settings: {}\n')), ['linters.disable: dupl removed']);
});

test('NB-177 attack: a linter added beside an exclusion, a live linter removed, the default lowered, an exclusion or a setting that drops checks stays a loosening', () => {
  const v1 = GOLANGCI_V1;
  for (const after of [
    v1.replace('    - errcheck\n', '    - errcheck\n    - misspell\n') + 'issues:\n  exclude-rules:\n    - path: _test\\.go\n      linters: [errcheck]\n',
    v1.replace('    - errcheck\n', ''),
    v1.replace('    - golint\n', '').replace('    - errcheck\n', ''),
    v1.replace('    - exportloopref\n', ''),
    v1.replace('  disable-all: true\n', '  disable-all: true\n  fast: true\n'),
    `${v1}issues:\n  exclude-dirs:\n    - internal\n`,
    `${v1}issues:\n  new-from-rev: HEAD~1\n`,
    `${v1}issues:\n  max-issues-per-linter: 0\n`,
    `${v1}issues:\n  exclude-use-default: true\n`.replace('exclude-use-default: true', 'exclude:\n    - "error return value"'),
    v1.replace('      - shadow\n', '').replace('    enable:\n', '    disable:\n      - shadow\n    enable:\n'),
    `${v1}run:\n  tests: false\n`.replace('run:\n  deadline: 5m\n', ''),
  ]) {
    assert.equal(golangci(v1, after, [1, 21]), null, after);
  }
  const v2 = GOLANGCI_V2;
  for (const after of [
    v2.replace('  default: none\n', '  default: none\n  exclusions:\n    presets:\n      - legacy\n'),
    v2.replace('  default: none\n', '  default: none\n  exclusions:\n    paths:\n      - gen\n'),
    v2.replace('    - staticcheck\n', ''),
    v2.replace('version: "2"\n', ''),
    v2.replace('  default: none\n', '  default: all\n  disable:\n    - gosec\n'),
  ]) {
    assert.equal(golangci(v2, after), null, after);
  }
  const all = 'linters:\n  enable-all: true\n  disable:\n    - dupl\n';
  assert.ok(golangci(all, 'linters:\n  enable-all: true\n') !== null, 'a disable removed with every linter on');
  assert.equal(golangci(all, 'linters:\n  enable-all: true\n  disable:\n    - dupl\n    - gosec\n'), null);
});
