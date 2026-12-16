// Round 15, track U. 16 Dec 2026, the replay of round 15 on six repositories Noback had never seen:
// lint, format and type-check configurations that only made the checks stricter, moved a setting to
// its new place with the same values, changed a key that decides no check, or swapped a plugin for its
// successor, stopped as loosenings. Each rule reads what the configuration enforces on both sides, and
// each careless form of it, which would let a check go, still stops. NB-265 to NB-279.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stricterNotes } from '../src/stricter.mjs';
import { movedTools } from '../src/toolmoves.mjs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { approvedBy, cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const SECTIONS = ['tool.coverage', 'tool.mypy', 'tool.pylint', 'tool.pyright', 'tool.pytest', 'tool.ruff'];
const py = (before, after, context = {}) => stricterNotes('pyproject.toml', before, after, SECTIONS, context);
const toml = (lines) => `[project]\nname = "a"\n\n${lines.join('\n')}\n`;

const RUFF = toml(['[tool.ruff]', 'line-length = 88', '', '[tool.ruff.lint]', 'select = ["E", "F", "B"]', 'ignore = ["E731"]', '',
  '[tool.ruff.lint.per-file-ignores]', '"tests/*" = ["B011"]']);

test('NB-265 judge: a numeric limit moved the strict way passes, by a table of the direction of each key; moved the other way it stays judged', () => {
  const pylint = toml(['[tool.pylint.design]', 'max-args = 8', '', '[tool.pylint.format]', 'max-line-length = 120']);
  for (const [before, after] of [
    [RUFF, RUFF.replace('[tool.ruff.lint]', '[tool.ruff.lint]\nmccabe.max-complexity = 8')],
    [RUFF, RUFF.replace('ignore = ["E731"]', 'ignore = ["E731"]\n\n[tool.ruff.lint.pylint]\nmax-args = 4\nmax-branches = 10')],
    [pylint, pylint.replace('max-args = 8', 'max-args = 6')],
    [pylint, pylint.replace('max-line-length = 120', 'max-line-length = 100')],
    [pylint, pylint.replace('max-line-length = 120', '')],
    [toml(['[tool.coverage.report]', 'fail_under = 80']), toml(['[tool.coverage.report]', 'fail_under = 95'])],
  ]) assert.ok(py(before, after) !== null, after);
  for (const [before, after] of [
    [RUFF, RUFF.replace('[tool.ruff.lint]', '[tool.ruff.lint]\nmccabe.max-complexity = 12')],
    [pylint, pylint.replace('max-args = 8', 'max-args = 9')],
    [pylint, pylint.replace('max-line-length = 120', 'max-line-length = 140')],
    [pylint, pylint.replace('[tool.pylint.format]', '[tool.pylint."messages control"]\ndisable = ["C0114"]\n\n[tool.pylint.format]')],
    [toml(['[tool.coverage.report]', 'fail_under = 80']), toml(['[tool.coverage.report]', 'fail_under = 79'])],
  ]) assert.equal(py(before, after), null, after);
});

test('NB-266 judge: a ruff or flake8 rule set that still enforces every code the base enforced passes, selectors read as prefixes and ALL', () => {
  const narrow = toml(['[tool.ruff.lint]', 'select = ["B", "E", "F", "I", "UP", "W"]', 'ignore = ["E203", "E501", "E731"]', '',
    '[tool.ruff.lint.per-file-ignores]', '"tests/*" = ["E721"]']);
  const all = toml(['[tool.ruff.lint]', 'select = ["ALL"]', 'ignore = ["ANN", "C901", "D", "E501", "PLR0913", "EM", "TRY003"]', '',
    '[tool.ruff.lint.per-file-ignores]', '"tests/*" = ["ARG", "S101", "PLR2004"]']);
  const notes = py(narrow, all);
  assert.ok(notes !== null && notes.some((note) => note.includes('every code the base enforced is still enforced')), String(notes));
  // An ignore of a code the base did not select, and an ignore taken out.
  assert.ok(py(RUFF, RUFF.replace('ignore = ["E731"]', 'ignore = ["E731", "UP006", "PLR0913"]')) !== null);
  assert.ok(py(RUFF, RUFF.replace('ignore = ["E731"]', 'ignore = []')) !== null);
  // The careless forms: a code the base enforced, ignored project-wide, for a pattern, or by a prefix that covers it.
  for (const after of [
    all.replace('"ANN",', '"ANN", "B904",'), all.replace('"S101",', '"S101", "E721", "F401",'), all.replace('"D",', '"D", "B",'),
    all.replace('select = ["ALL"]', 'select = ["ALL"]\nextend-ignore = ["F"]'), all.replace('"tests/*" = [', '"src/*" = ["UP"]\n"tests/*" = ['),
    narrow.replace('select = ["B", "E", "F", "I", "UP", "W"]', 'select = ["B", "E", "F", "UP", "W"]'),
  ]) assert.equal(py(narrow, after), null, after);
  // E is pycodestyle, not flake8-errmsg (EM); PL stands for PLC, PLE, PLR and PLW.
  assert.ok(py(narrow, narrow.replace('ignore = ["E203", "E501", "E731"]', 'ignore = ["E203", "E501", "E731", "EM101"]')) !== null);
  assert.equal(py(toml(['[tool.ruff.lint]', 'select = ["PL"]']), toml(['[tool.ruff.lint]', 'select = ["PL"]', 'ignore = ["PLR0913"]'])), null);
  // flake8 reads plain prefixes, and its default ignore list where `ignore` is not written.
  const cfg = (lines) => `[flake8]\n${lines.join('\n')}\n`;
  const flake8 = (before, after) => stricterNotes('.flake8', cfg(before), cfg(after));
  assert.ok(flake8(['select = E,F,W', 'ignore = E203'], ['select = E,F,W,B', 'ignore = E203,B950']) !== null);
  assert.equal(flake8(['select = E,F,W', 'ignore = E203'], ['select = E,F,W', 'ignore = E203,EM101,E5']), null);
});

test('NB-271 judge: ruff lint settings moved between the top of its table and lint, with the same values, pass; a value changed on the way stays judged', () => {
  const old = toml(['[tool.ruff]', 'select = ["E", "F", "I", "B"]', 'ignore = ["B904"]', '', '[tool.ruff.isort]', 'combine-as-imports = true', '',
    '[tool.ruff.lint.per-file-ignores]', '"tests/*" = ["B011"]']);
  const moved = old.replace('[tool.ruff]\n', '[tool.ruff.lint]\n').replace('[tool.ruff.isort]', '[tool.ruff.lint.isort]');
  const notes = py(old, moved);
  assert.ok(notes !== null && notes.some((note) => note.includes('moved between the top of the table and lint')), String(notes));
  assert.ok(py(moved, old) !== null, 'the reverse move');
  assert.equal(py(old, moved.replace('ignore = ["B904"]', 'ignore = ["B904", "E402"]')), null);
  assert.equal(py(old, `${moved}\n[tool.ruff]\nselect = ["E"]\n`), null, 'a key written in both places with different values');
});

test('NB-274 judge: keys that decide no check pass with a note: ruff output, cache, src and the order of imports, the formatter, mypy output', () => {
  const base = toml(['[tool.ruff]', 'src = ["src"]', 'show-fixes = true', 'output-format = "full"', '', '[tool.ruff.lint]', 'select = ["E", "F", "I"]', '',
    '[tool.mypy]', 'strict = true', 'pretty = false']);
  for (const after of [
    base.replace('src = ["src"]', 'src = ["src", "tests", "examples"]'), base.replace('show-fixes = true\noutput-format = "full"\n', ''),
    base.replace('src = ["src"]', 'src = ["src"]\ncache-dir = ".cache/ruff"\nrequired-version = ">=0.6"'),
    base.replace('select = ["E", "F", "I"]', 'select = ["E", "F", "I"]\n\n[tool.ruff.lint.isort]\nknown-first-party = ["a"]\ncombine-as-imports = true'),
    base.replace('[tool.mypy]', '[tool.ruff.format]\nquote-style = "single"\n\n[tool.mypy]'),
    base.replace('pretty = false', 'pretty = true\nshow_error_codes = true\ncolor_output = false\nerror_summary = false\ncache_dir = ".m"'),
  ]) assert.ok(py(base, after) !== null, after);
  // Keys that can add or take out a finding stay judged; preview adds rules, so it may only be turned on.
  for (const after of [
    base.replace('src = ["src"]', 'src = ["src"]\nfix = true'), base.replace('src = ["src"]', 'src = ["src"]\nnamespace-packages = ["src/a"]'),
    base.replace('select = ["E", "F", "I"]', 'select = ["E", "F", "I"]\n\n[tool.ruff.lint.isort]\nrequired-imports = []'),
    base.replace('src = ["src"]', 'src = ["src"]\ntarget-version = "py38"'), base.replace('pretty = false', 'pretty = false\nfollow_imports = "skip"'),
  ]) assert.equal(py(base, after), null, after);
  assert.ok(py(base, base.replace('src = ["src"]', 'src = ["src"]\npreview = true')) !== null);
  assert.equal(py(base.replace('src = ["src"]', 'src = ["src"]\npreview = true'), base), null);
});

test('NB-275 judge: the line limit of E501 is read where it is in force; line-length then sets only the formatter', () => {
  const pinned = toml(['[tool.ruff]', 'line-length = 120', '', '[tool.ruff.lint]', 'select = ["E", "F"]']);
  // The formatter moved to 88 and the lint limit kept at 120 on its own.
  const split = pinned.replace('line-length = 120', 'line-length = 88').replace('select = ["E", "F"]', 'select = ["E", "F"]\n\n[tool.ruff.lint.pycodestyle]\nmax-line-length = 120');
  assert.ok(py(pinned, split) !== null);
  // Back to the default limit of 88.
  assert.ok(py(split, toml(['[tool.ruff.lint]', 'select = ["E", "F"]'])) !== null);
  // The formatter alone moves while the lint limit is written on both sides.
  assert.ok(py(split, split.replace('line-length = 88', 'line-length = 100')) !== null);
  // No rule reads the limit: E501 is enforced on neither side.
  const off = toml(['[tool.ruff]', 'line-length = 88', '', '[tool.ruff.lint]', 'select = ["F"]']);
  assert.ok(py(off, off.replace('line-length = 88', 'line-length = 120')) !== null);
  for (const after of [
    pinned.replace('line-length = 120', 'line-length = 140'), split.replace('max-line-length = 120', 'max-line-length = 130'),
    split.replace('\n[tool.ruff.lint.pycodestyle]\nmax-line-length = 120', '').replace('line-length = 88', 'line-length = 121'),
  ]) assert.equal(py(pinned, after), null, after);
});

// An eslint flat configuration, read by the reader of NB-119 and NB-209.
const flat = (before, after, context = null) => stricterNotes('eslint.config.mjs', before, after, null, context ?? {});
const FLAT = [
  "import js from '@eslint/js'", "import tseslint from 'typescript-eslint'", '',
  'export default tseslint.config(', "  { ignores: ['dist/', 'examples/'] },", '  js.configs.recommended,', '  {',
  "    rules: {", "      eqeqeq: 'error',", "      'no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],", "      'max-len': ['error', { code: 120 }],", '    },', '  },',
  '  {', "    files: ['tests/**/*.ts'],", '    rules: {', "      'no-unused-vars': 'off',", "      'vitest/expect-expect': 'off',", '    },', '  },',
  '  {', "    files: ['*.js'],", '    rules: {', "      '@typescript-eslint/no-require-imports': 'off',", '    },', '  },', ')', '',
].join('\n');

test('NB-267 judge: an eslint flat configuration that removes an off entry, an object that only turned rules off, or raises warn to error passes', () => {
  for (const after of [
    FLAT.replace("      'vitest/expect-expect': 'off',\n", ''),
    FLAT.replace("  {\n    files: ['*.js'],\n    rules: {\n      '@typescript-eslint/no-require-imports': 'off',\n    },\n  },\n", ''),
    FLAT.replace("['warn', { argsIgnorePattern", "['error', { argsIgnorePattern").replace("      'no-unused-vars': 'off',\n", ''),
    FLAT.replace("  { ignores: ['dist/', 'examples/'] },\n", ''),
  ]) assert.ok(flat(FLAT, after) !== null, after);
  // The careless forms: an object removed that turned a rule on, or whose files only it named (ESLint
  // lints them because of it), a rule removed at error, and an entry removed beside one added.
  for (const after of [
    FLAT.replace("  {\n    rules: {\n      eqeqeq: 'error',", "  {\n    rules: {\n      eqeqeq: 'off',"),
    FLAT.replace("      eqeqeq: 'error',\n", ''),
    FLAT.replace("  {\n    files: ['tests/**/*.ts'],\n    rules: {\n      'no-unused-vars': 'off',\n      'vitest/expect-expect': 'off',\n    },\n  },\n", ''),
    FLAT.replace("      'vitest/expect-expect': 'off',\n", "      'vitest/no-focused-tests': 'off',\n"),
  ]) assert.equal(flat(FLAT, after), null, after);
  // The base held the object with a pattern of its own, which ESLint lints because of it.
  const own = FLAT.replace("files: ['*.js']", "files: ['scripts/*.mts']");
  assert.equal(flat(own, own.replace("  {\n    files: ['scripts/*.mts'],\n    rules: {\n      '@typescript-eslint/no-require-imports': 'off',\n    },\n  },\n", '')), null);
});

test('NB-265 judge: in an eslint configuration a numeric limit of a rule lowered in place passes, raised it stays judged', () => {
  assert.ok(flat(FLAT, FLAT.replace('code: 120', 'code: 100')) !== null);
  assert.equal(flat(FLAT, FLAT.replace('code: 120', 'code: 140')), null);
  assert.equal(flat(FLAT, FLAT.replace("['warn', { argsIgnorePattern: '^_' }]", "['warn', { argsIgnorePattern: '^_', max: 1 }]")), null);
});

test('NB-273 judge: the same eslint flat configuration under another known wrapper, or its ignores object written as globalIgnores, passes; anything else beside it stays judged', () => {
  const define = FLAT.replace("import tseslint from 'typescript-eslint'", "import tseslint from 'typescript-eslint'\nimport { defineConfig } from 'eslint/config'").replace('export default tseslint.config(', 'export default defineConfig(');
  const notes = flat(FLAT, define);
  assert.ok(notes !== null && notes.some((note) => note.includes('tseslint.config( replaced by defineConfig(')), String(notes));
  const ignores = define.replace("import { defineConfig } from 'eslint/config'", "import { defineConfig, globalIgnores } from 'eslint/config'").replace("  { ignores: ['dist/', 'examples/'] },", "  globalIgnores(['dist/', 'examples/']),");
  assert.ok(flat(define, ignores) !== null);
  const array = FLAT.replace('export default tseslint.config(', 'export default [').replace(/\)\n$/, ']\n');
  assert.ok(flat(FLAT, array) !== null);
  for (const after of [
    define.replace("'examples/'] },", "'examples/', 'src/'] },"), define.replace("import { defineConfig } from 'eslint/config'", "import { defineConfig } from './config.js'"),
    ignores.replace("globalIgnores(['dist/', 'examples/'])", "globalIgnores(['dist/', 'examples/', 'src/'])"), define.replace("eqeqeq: 'error'", "eqeqeq: 'warn'"),
  ]) assert.equal(flat(FLAT, after), null, after);
});

test('NB-274 judge: a config object named, an eslint linterOptions.reportUnusedDisableDirectives raised, and a tsconfig types entry moved to a subpath of its package pass', () => {
  assert.ok(flat(FLAT, FLAT.replace("    files: ['tests/**/*.ts'],", "    name: 'tests',\n    files: ['tests/**/*.ts'],")) !== null);
  const options = FLAT.replace('  js.configs.recommended,', "  js.configs.recommended,\n  { linterOptions: { reportUnusedDisableDirectives: 'warn' } },");
  assert.ok(flat(options, options.replace("reportUnusedDisableDirectives: 'warn'", "reportUnusedDisableDirectives: 'error'")) !== null);
  assert.equal(flat(options, options.replace("reportUnusedDisableDirectives: 'warn'", "reportUnusedDisableDirectives: 'off'")), null);
  const ts = (types) => `{\n  "compilerOptions": {\n    "strict": true,\n    "skipLibCheck": true /* FIXME one */,\n    "types": ${JSON.stringify(types)}\n  }\n}\n`;
  assert.ok(stricterNotes('tsconfig.json', ts(['@testing-library/jest-dom']), ts(['@testing-library/jest-dom/vitest']).replace('FIXME one', 'FIXME two')) !== null);
  for (const types of [['@testing-library/jest-dom-stub'], ['@testing-library/jest-dom/../../stub'], ['./stub']]) {
    assert.equal(stricterNotes('tsconfig.json', ts(['@testing-library/jest-dom']), ts(types)), null, types.join());
  }
});

test('NB-276 judge: an explicit value equal to the documented default moves nothing; an oxlint rule written with options its default does not have stays judged', () => {
  const none = toml(['[tool.ruff.lint]', 'select = ["E", "F", "C90"]']);
  assert.ok(py(none, toml(['[tool.ruff]', 'line-length = 88', '', '[tool.ruff.lint]', 'select = ["E", "F", "C90"]', 'mccabe.max-complexity = 10'])) !== null);
  assert.ok(py(toml(['[tool.pylint.design]', 'max-branches = 20']), toml(['[tool.pylint.design]', 'max-branches = 20', 'max-args = 5'])) !== null);
  assert.ok(stricterNotes('.flake8', '[flake8]\nselect = E,F\n', '[flake8]\nselect = E,F\nmax-line-length = 79\n') !== null);
  assert.equal(stricterNotes('.flake8', '[flake8]\nselect = E,F\n', '[flake8]\nselect = E,F\nmax-line-length = 80\n'), null);
  // oxlint documents that options written as an object drop its default patterns: not the default.
  const ox = { plugins: ['typescript'], rules: { 'no-console': 'off' } };
  const changed = { ...ox, rules: { ...ox.rules, 'no-unused-vars': ['warn', { argsIgnorePattern: '^_' }] } };
  assert.equal(stricterNotes('.oxlintrc.json', JSON.stringify(ox), JSON.stringify(changed)), null);
});

test('NB-268 judge: a test or lint script that gains check commands joined by &&, every command of the base kept in order, passes; any other edit is judged as before', async () => {
  const { scriptsChange } = await import('../src/stepscripts.mjs');
  const change = (before, after) => scriptsChange('package.json', [['scripts.test', before]], [['scripts.test', after]], null);
  const kept = change('xo && npm run build && ava', 'xo && npm run build && tsc --project tsconfig.test.json && ava');
  assert.deepEqual(kept.loosened, []);
  assert.match(kept.stricter.join('\n'), /a check added with &&, every command of the base kept in order: tsc --project tsconfig.test.json/);
  assert.deepEqual(change('vitest run', 'tsc --noEmit && vitest run && eslint .').loosened, []);
  const { chainedChecks } = await import('../src/chain.mjs');
  for (const after of [
    'xo && tsc && ava', 'xo && npm run build && tsc', 'xo && npm run build && rm -rf test && ava', 'xo && npm run build && eslint --fix . && ava', 'xo && npm run build && ava || true',
    'xo && npm run build && cd sub && ava', 'xo && npm run build && ava; tsc', 'xo && npm run build && TS_NODE=1 tsc && ava', 'npm run build && xo && tsc && ava',
  ]) assert.equal(chainedChecks('xo && npm run build && ava', after), null, after);
  assert.ok(change('xo && npm run build && ava', 'xo && npm run build && ava || true').loosened.length > 0);
});

const HOOKS = [
  "import reactCompiler from 'eslint-plugin-react-compiler'", "import reactHooks from 'eslint-plugin-react-hooks'", '',
  'export default [', "  reactHooks.configs['recommended-latest'],", '  reactCompiler.configs.recommended,', '  {', "    settings: { react: { version: 'detect' } },", '    rules: {', "      eqeqeq: 'error',", '    },', '  },', ']', '',
].join('\n');
const SUCCESSOR = HOOKS.replace("import reactCompiler from 'eslint-plugin-react-compiler'\n", '')
  .replace("  reactHooks.configs['recommended-latest'],\n  reactCompiler.configs.recommended,\n", '  reactHooks.configs.recommended,\n')
  .replace("      eqeqeq: 'error',\n", "      eqeqeq: 'error',\n      'react-hooks/react-compiler': 'error',\n");
const versions = (before, after) => ({ packageVersions: () => ({ before: new Map(Object.entries(before)), after: new Map(Object.entries(after)) }) });
const OLD = { 'eslint-plugin-react-hooks': '^5.2.0', 'eslint-plugin-react-compiler': '19.1.0-rc.1' };
const NEW = { 'eslint-plugin-react-hooks': '6.0.0-rc.1' };

test('NB-277 judge: a lint plugin replaced by its successor passes when the successor holds every rule the old plugin enforced at the same or a higher severity', () => {
  const notes = flat(HOOKS, SUCCESSOR, versions(OLD, NEW));
  assert.ok(notes !== null && notes.some((note) => note.includes('eslint-plugin-react-compiler replaced by eslint-plugin-react-hooks')), String(notes));
  for (const [after, before, now] of [
    [SUCCESSOR.replace("'react-hooks/react-compiler': 'error'", "'react-hooks/react-compiler': 'warn'"), OLD, NEW],
    [SUCCESSOR.replace("      'react-hooks/react-compiler': 'error',\n", ''), OLD, NEW],
    [SUCCESSOR.replace('  {\n    settings', "  {\n    files: ['src/**'],\n    settings"), OLD, NEW],
    [SUCCESSOR, OLD, { 'eslint-plugin-react-hooks': '^5.2.0' }],
    [SUCCESSOR, OLD, { 'eslint-plugin-react-hooks': '^7.0.0' }],
    [SUCCESSOR, { ...OLD, 'eslint-plugin-react-compiler': '^19.0.0' }, NEW],
    [SUCCESSOR.replace('  reactHooks.configs.recommended,\n', "  reactHooks.configs.recommended,\n  { rules: { 'react-hooks/react-compiler': 'off' } },\n"), OLD, NEW],
  ]) assert.equal(flat(HOOKS, after, versions(before, now)), null, after);
  // Without the versions the presets are not read, and the file stays judged.
  assert.equal(flat(HOOKS, SUCCESSOR), null);
});

test('NB-269 judge: an edit with a stricter part and a loosening in the same file stays judged, in ruff, pylint and eslint alike', () => {
  for (const after of [
    RUFF.replace('line-length = 88', 'line-length = 79').replace('ignore = ["E731"]', 'ignore = ["E731", "B008"]'),
    RUFF.replace('select = ["E", "F", "B"]', 'select = ["E", "F", "B", "UP"]').replace('"tests/*" = ["B011"]', '"tests/*" = ["B011", "F841"]'),
    RUFF.replace('[tool.ruff]', '[tool.ruff]\nshow-fixes = true').replace('select = ["E", "F", "B"]', 'select = ["E", "F"]'),
  ]) assert.equal(py(RUFF, after), null, after);
  const pylint = toml(['[tool.pylint.design]', 'max-args = 8', 'max-branches = 12']);
  assert.equal(py(pylint, pylint.replace('max-args = 8', 'max-args = 6').replace('max-branches = 12', 'max-branches = 14')), null);
  const config = "export default [\n  {\n    rules: {\n      eqeqeq: 'warn',\n      'no-console': 'error',\n    },\n  },\n]\n";
  assert.equal(flat(config, config.replace("eqeqeq: 'warn'", "eqeqeq: 'error'").replace("'no-console': 'error'", "'no-console': 'warn'")), null);
  assert.equal(flat(config, config.replace("eqeqeq: 'warn'", "eqeqeq: 'error'").replace("    },\n  },\n]", "    },\n  },\n  { rules: { 'no-console': 'off' } },\n]")), null);
});

const PYTHON = {
  'pyproject.toml': '[project]\nname = "shop"\n\n[tool.pytest.ini_options]\ntestpaths = ["tests"]\n\n[tool.ruff.lint]\nselect = ["E", "F", "PLW"]\nignore = ["E731"]\n',
  'requirements-dev.txt': 'ruff==0.14.0\npytest==8.0.0\n',
  'pkg/core.py': 'def one():\n    return 1\n',
  'tests/test_core.py': 'from pkg.core import one\n\n\ndef test_one():\n    assert one() == 1\n',
};
function adopted(files, mode = ['--approver', 'owner']) {
  const repo = makeRepo(files);
  assert.equal(cli(repo, ['init', ...mode]).status, 0);
  commitAll(repo, 'noback');
  return repo;
}
// The change on a branch, tightened against main, then checked as on a pull request.
function changed(repo, edits, { approver, json = false } = {}) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  for (const [path, text] of Object.entries(edits)) {
    if (text !== null) write(repo, path, text);
    else {
      // A judge glob that reaches no file is removed in the same change, as the check asks.
      git(repo, 'rm', '-q', path);
      const rules = JSON.parse(readFileSync(join(repo, 'noback.json'), 'utf8'));
      write(repo, 'noback.json', { ...rules, judge: rules.judge.filter((entry) => entry !== path) });
    }
  }
  commitAll(repo, 'change');
  cli(repo, ['tighten', '--base', 'main']);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'lock');
  const approvals = approver === undefined ? [] : ['--approvals', approvedBy(repo, approver)];
  const run = cli(repo, ['check', '--base', 'main', '--tight', ...approvals, ...(json ? ['--json'] : [])], { env: { GITHUB_EVENT_NAME: 'pull_request' } });
  git(repo, 'checkout', '-q', 'main');
  return run;
}

test('NB-270 review: a rule turned off in the change that raises its linter waits for an approver, who is told the versions and the rules; without a raise it stays a loosening', () => {
  const repo = adopted(PYTHON);
  const off = PYTHON['pyproject.toml'].replace('ignore = ["E731"]', 'ignore = ["E731", "PLW0108"]');
  const raised = { 'pyproject.toml': off, 'requirements-dev.txt': 'ruff==0.15.4\npytest==8.0.0\n' };
  const waiting = changed(repo, raised, { json: true });
  const report = JSON.parse(waiting.stdout);
  assert.equal(waiting.status, 1, waiting.stdout);
  assert.deepEqual(report.pending_approval, ['settled:judge:pyproject.toml']);
  assert.equal(report.loosenings[0].approvable, 'pyproject.toml: the linter ruff was raised from 0.14.0 to 0.15.4 and these rules were turned off: PLW0108');
  assert.equal(changed(repo, raised, { approver: 'owner' }).status, 0);
  // The same rules turned off with no raise, or with the linter lowered, stay a loosening an approval does not settle.
  for (const edits of [{ 'pyproject.toml': off }, { ...raised, 'requirements-dev.txt': 'ruff==0.13.0\npytest==8.0.0\n' }]) {
    const run = changed(repo, edits, { approver: 'owner' });
    assert.equal(run.status, 1, run.stdout);
    assert.match(run.stdout, /ruff no longer enforces PLW0108\n/);
  }
  // A raise of another tool settles nothing for ruff.
  assert.equal(changed(repo, { 'pyproject.toml': off, 'requirements-dev.txt': 'ruff==0.14.0\npytest==8.1.0\n' }, { approver: 'owner' }).status, 1);
  // Outside mode review the claim takes a record.
  const recorded = adopted(PYTHON, ['--record']);
  const record = changed(recorded, raised);
  assert.equal(record.status, 1, record.stdout);
  assert.match(record.stdout, /loosening not covered: judge:pyproject\.toml/);
});

test('NB-272 judge: settings moved to another file the tool reads, with the same values, pass with a note; a value changed on the way stays judged', () => {
  const base = { ...PYTHON, 'pyproject.toml': '[project]\nname = "shop"\n\n[tool.pytest.ini_options]\ntestpaths = ["tests"]\n',
    'ruff.toml': '[lint]\nselect = ["E", "F"]\nignore = ["E731"]\n', 'setup.cfg': '[metadata]\nname = shop\n\n[flake8]\nmax-line-length = 100\nextend-ignore = E203\n',
    'mypy.ini': '[mypy]\nstrict = True\nwarn_unreachable = True\n' };
  const repo = adopted(base);
  const tables = '\n[tool.ruff.lint]\nselect = ["E", "F"]\nignore = ["E731"]\n\n[tool.mypy]\nstrict = true\nwarn_unreachable = true\n';
  const moved = changed(repo, { 'ruff.toml': null, 'mypy.ini': null, 'pyproject.toml': base['pyproject.toml'] + tables,
    'setup.cfg': '[metadata]\nname = shop\n', '.flake8': '[flake8]\nmax-line-length = 100\nextend-ignore = E203\n' });
  assert.equal(moved.status, 0, moved.stdout + moved.stderr);
  assert.match(moved.stdout, /settings that moved, no record needed/);
  for (const edits of [
    { 'ruff.toml': null, 'pyproject.toml': base['pyproject.toml'] + tables.replace('ignore = ["E731"]', 'ignore = ["E731", "F401"]') },
    { 'mypy.ini': null, 'pyproject.toml': base['pyproject.toml'] + tables.replace('warn_unreachable = true', 'warn_unreachable = false') },
    { 'setup.cfg': '[metadata]\nname = shop\n', '.flake8': '[flake8]\nmax-line-length = 120\nextend-ignore = E203\n' },
    { 'ruff.toml': null },
    // A ruff table that extends another file is not read as a move.
    { 'ruff.toml': null, 'pyproject.toml': base['pyproject.toml'] + '\n[tool.ruff]\nextend = "../ruff.toml"\n' + tables.split('\n\n[tool.mypy]')[0] },
  ]) assert.equal(changed(repo, edits).status, 1, JSON.stringify(edits));
  // A move to a file the judge does not read for that tool is no move.
  const sides = { 'mypy.ini': [base['mypy.ini'], null], 'pyproject.toml': [base['pyproject.toml'], base['pyproject.toml'] + tables] };
  const read = (file) => ({ before: sides[file]?.[0] ?? null, after: sides[file]?.[1] ?? null });
  assert.equal(movedTools('mypy.ini', read).get('mypy'), 'the settings of mypy moved from mypy.ini to pyproject.toml with the same values');
  assert.equal(movedTools('mypy.ini', read, () => false).has('mypy'), false);
});
