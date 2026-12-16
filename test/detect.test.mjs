import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ownersOf, parseCodeowners } from '../src/codeowners.mjs';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const read = (repo, path) => readFileSync(join(repo, path), 'utf8');
const judgeOf = (repo) => JSON.parse(read(repo, 'noback.json')).judge;
const optional = (glob) => ({ glob, optional: true });
// Round 9, track F (NB-85): where a package.json is tracked, the settings that change how scripts run.
const SCRIPT_SETTINGS = [
  { glob: '**/.npmrc', optional: true, sections: ['ignore-scripts', 'node-options', 'script-shell', 'shell'] },
  { glob: '**/.yarnrc.yml', optional: true, sections: ['enableScripts', 'scriptShell'] },
  { glob: '**/bunfig.toml', optional: true, sections: ['run', 'test'] },
];
// NB-102: with pytest found, what the test run reads is judged too, added later or not.
const sectioned = (glob, sections) => ({ glob, optional: true, sections });
const CFG = ['coverage:', 'flake8', 'mypy', 'pytest', 'tool:pytest'];
const PYTHON_RUN = {
  '**/.coveragerc': optional('**/.coveragerc'), '**/.flake8': optional('**/.flake8'), '**/.mypy.ini': optional('**/.mypy.ini'),
  '**/.pytest.ini': optional('**/.pytest.ini'), '**/.ruff.toml': optional('**/.ruff.toml'), '**/conftest.py': sectioned('**/conftest.py', ['pytest-hooks']),
  '**/mypy.ini': optional('**/mypy.ini'), '**/pyproject.toml': sectioned('**/pyproject.toml', ['tool.coverage', 'tool.mypy', 'tool.pylint', 'tool.pyright', 'tool.pytest', 'tool.ruff']),
  '**/pyrightconfig.json': optional('**/pyrightconfig.json'), '**/ruff.toml': optional('**/ruff.toml'), '**/setup.cfg': sectioned('**/setup.cfg', CFG),
  // NB-200: a setup.py that registers a pytest plugin by pytest11.
  '**/setup.py': sectioned('**/setup.py', ['pytest-plugins']),
  '**/tox.ini': sectioned('**/tox.ini', ['[testenv:*test*]', '[testenv:py2*]', '[testenv:py3*]', '[testenv:pypy*]', '[testenv:unit*]', '[testenv]', ...CFG]),
};
// The optional entries of a list of globs, in the order init writes them.
const optionals = (globs) => [...globs].sort().map((glob) => PYTHON_RUN[glob] ?? optional(glob));

test('NB-53 init: the configurations of the linter, the type checker, the test runner and coverage go under judge by path, with optional globs for one added later', () => {
  const repo = makeRepo({
    'src/a.ts': 'export const a = 1;\n',
    'eslint.config.js': 'export default [];\n',
    'tsconfig.json': '{}\n',
    'packages/web/tsconfig.build.json': '{}\n',
    'vitest.config.ts': 'export default {};\n',
    '.golangci.yml': 'linters: {}\n',
    'pytest.ini': '[pytest]\n',
    '.nycrc.json': '{}\n',
  });
  const { status, stdout } = cli(repo, ['init', '--approver', 'alice']);
  assert.equal(status, 0, stdout);
  assert.deepEqual(judgeOf(repo), [
    '.golangci.yml', '.nycrc.json', 'eslint.config.js', 'packages/web/tsconfig.build.json', 'pytest.ini', 'tsconfig.json', 'vitest.config.ts',
    ...optionals([
      '**/.eslintrc*', '**/.golangci.*', '**/.nycrc*', '**/eslint.config.*', '**/jsconfig.json',
      '**/pytest.ini', '**/tsconfig*.json', '**/vitest.config.*', '**/vitest.workspace.*', ...Object.keys(PYTHON_RUN),
    ]),
  ]);
  assert.match(stdout, /^judge: a change to one of these files is a loosening, unless it only makes a configuration that is data stricter\n {2}\.golangci\.yml\n {2}\.nycrc\.json\n {2}eslint\.config\.js\n {2}packages\/web\/tsconfig\.build\.json\n {2}pytest\.ini\n {2}tsconfig\.json\n {2}vitest\.config\.ts\n {2}optional, for one added later: \*\*\/\.coveragerc, \*\*\/\.eslintrc\*, /m);
  const rules = parseCodeowners(read(repo, '.github/CODEOWNERS'), 'CODEOWNERS');
  for (const path of ['eslint.config.js', 'packages/web/tsconfig.build.json', 'packages/api/.eslintrc.json']) assert.deepEqual(ownersOf(rules, path), ['@alice'], path);
  assert.equal(cli(repo, ['check']).status, 0, 'the starter passes at once');
});

test('NB-53 init: then an eslint rule turned off exits 1, and so does a lint configuration added in a package', () => {
  const repo = makeRepo({ 'src/a.js': 'export const a = 1;\n', 'eslint.config.js': 'export default [{ rules: { eqeqeq: "error" } }];\n' });
  assert.equal(cli(repo, ['init']).status, 0);
  commitAll(repo, 'hold quality with noback');
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'eslint.config.js', 'export default [{ rules: { eqeqeq: "off" } }];\n');
  commitAll(repo, 'a rule off');
  const off = cli(repo, ['check', '--base', 'main']);
  assert.equal(off.status, 1, off.stdout);
  assert.match(off.stdout, /judge file changed: eslint\.config\.js/);
  git(repo, 'checkout', '-q', 'main');
  git(repo, 'checkout', '-q', '-b', 'second');
  write(repo, 'packages/api/.eslintrc.json', '{ "root": true }\n');
  commitAll(repo, 'a package with rules of its own');
  const added = cli(repo, ['check', '--base', 'main']);
  assert.equal(added.status, 1, added.stdout);
  assert.match(added.stdout, /judge file added: packages\/api\/\.eslintrc\.json/);
});

test('NB-53 init: a file that also holds dependencies goes under judge only when it holds the tool\'s own section, with a note', () => {
  const plain = makeRepo({
    'src/a.js': 'x\n',
    'package.json': '{\n  "name": "a",\n  "devDependencies": { "jest": "^29.0.0", "c8": "^9.0.0" }\n}\n',
    'pyproject.toml': '[project]\nname = "a"\n\n[tool.black]\nline-length = 100\n',
    'setup.cfg': '[metadata]\nname = a\n',
    'Cargo.toml': '[package]\nname = "a"\n',
    'vite.config.ts': 'export default { build: { target: "es2022" } };\n',
  });
  const quiet = cli(plain, ['init']);
  assert.equal(quiet.status, 0, quiet.stdout);
  // NB-59: jest is named among the dependencies and vite.config.ts is TypeScript, so a configuration
  // of their own added later is judged; no file is.
  // NB-104: c8 among the dependencies too.
  assert.deepEqual(judgeOf(plain), [optional('**/.c8rc*'), optional('**/jest.config.*'), optional('**/jsconfig.json'), optional('**/tsconfig*.json'), ...SCRIPT_SETTINGS]);
  assert.match(quiet.stdout, /^judge: no configuration of a linter, a type checker, a test runner or coverage found; list yours under "judge" in noback\.json$/m);

  const mixed = makeRepo({
    'src/a.js': 'x\n',
    'package.json': '{\n  "name": "a",\n  "jest": {\n    "testEnvironment": "node"\n  }\n}\n',
    'pyproject.toml': '[project]\nname = "a"\nversion = "1.0.0"\n\n[tool.pytest.ini_options]\naddopts = "-q"\n\n[tool.ruff.lint]\nselect = ["E"]\n',
    'vite.config.ts': 'export default {\n  test: {\n    environment: "node",\n  },\n};\n',
    'Cargo.toml': '[package]\nname = "a"\n\n[lints.clippy]\nunwrap_used = "deny"\n',
  });
  const told = cli(mixed, ['init']);
  assert.equal(told.status, 0, told.stdout);
  const judge = judgeOf(mixed);
  // NB-60: a file whose sections can be read is judged by the sections of the tools.
  for (const path of ['Cargo.toml', 'package.json', 'pyproject.toml']) assert.ok(judge.some((entry) => entry.glob === path && Array.isArray(entry.sections)), path);
  assert.ok(judge.includes('vite.config.ts'), 'vite.config.ts');
  for (const glob of ['**/jest.config.*', '**/pytest.ini', '**/ruff.toml', '**/vitest.config.*', '**/clippy.toml']) assert.ok(judge.some((entry) => entry.glob === glob), glob);
  assert.match(told.stdout, /^ {2}pyproject\.toml {3}holds \[tool\.pytest\] and \[tool\.ruff\]: a change to the sections of the tools needs a record, a version bump does not$/m);
  assert.match(told.stdout, /^ {2}package\.json {3}holds "jest": a change to the sections of the tools needs a record, a version bump does not$/m);
  assert.match(told.stdout, /^ {2}vite\.config\.ts {3}read by Vitest: a change to its test or lint settings needs a record, one to its aliases, plugins, define or transforms an approval \(a record outside mode review\), any other change passes with a note$/m);
});

test('NB-53 init: vendored configurations are not judged, and an optional glob that would reach one is not written', () => {
  const repo = makeRepo({
    'src/a.js': 'x\n',
    'eslint.config.js': 'export default [];\n',
    'vendor/lib/.eslintrc.json': '{}\n',
    'node_modules/dep/tsconfig.json': '{}\n',
  });
  const { status, stdout } = cli(repo, ['init']);
  assert.equal(status, 0, stdout);
  assert.deepEqual(judgeOf(repo), ['eslint.config.js', optional('**/eslint.config.*')]);
  assert.match(stdout, /not written: \*\*\/\.eslintrc\* \(it reaches vendor\/lib\/\.eslintrc\.json, vendored code\)/);
});

// 15 Dec 2026, attack corpus (vitest-exclude, tsconfig-loosen): in a project that named vitest only
// in package.json and had TypeScript files but no tsconfig, a new vitest.config.ts that loads no test
// and a new tsconfig.json that turns strict off both passed.
test('NB-59 init: a tool the project names without a configuration file of its own gets its optional globs, so that one added later is a loosening', () => {
  const repo = makeRepo({
    'package.json': '{\n  "name": "a",\n  "devDependencies": { "vitest": "^3.2.0", "typescript": "^5.6.0", "eslint": "^9.0.0", "@biomejs/biome": "^1.9.0", "c8": "^9.0.0" }\n}\n',
    'src/a.ts': 'export const a = 1;\n',
    'src/a.test.ts': 'test("a", () => {\n  expect(1).toBe(1);\n});\n',
    'tests/test_b.py': 'def test_b():\n    assert True\n',
  });
  const { status, stdout } = cli(repo, ['init', '--approver', 'alice']);
  assert.equal(status, 0, stdout);
  assert.deepEqual(judgeOf(repo), [
    ...optionals([
      '**/.eslintrc*', '**/biome.json*', '**/eslint.config.*', '**/jsconfig.json',
      // NB-72: Vitest among the dependencies reads a vite.config.* too. NB-104: c8 among them, NB-102: pytest found.
      '**/pytest.ini', '**/tsconfig*.json', '**/vite.config.*', '**/vitest.config.*', '**/vitest.workspace.*', '**/.c8rc*', ...Object.keys(PYTHON_RUN),
    ]),
    // NB-85: the settings that change how scripts run come after the optional globs.
    ...SCRIPT_SETTINGS,
  ]);
  assert.match(stdout, /^judge: no configuration of a linter, a type checker, a test runner or coverage found; list yours under "judge" in noback\.json\n {2}optional, for one added later: \*\*\/\.c8rc\*, \*\*\/\.coveragerc, \*\*\/\.eslintrc\*, /m);
  commitAll(repo, 'hold quality with noback');
  for (const [path, text] of [['vitest.config.ts', "export default { test: { exclude: ['src/**'] } };\n"], ['tsconfig.json', '{ "compilerOptions": { "strict": false } }\n']]) {
    git(repo, 'checkout', '-q', '-B', 'change', 'main');
    write(repo, path, text);
    commitAll(repo, `add ${path}`);
    const added = cli(repo, ['check', '--base', 'main']);
    assert.equal(added.status, 1, added.stdout);
    assert.ok(added.stdout.includes(`judge file added: ${path}`), added.stdout);
  }
  const typescriptOnly = makeRepo({ 'src/a.ts': 'export const a = 1;\n' });
  assert.equal(cli(typescriptOnly, ['init']).status, 0);
  assert.deepEqual(judgeOf(typescriptOnly), [optional('**/jsconfig.json'), optional('**/tsconfig*.json')]);
  const declarationsOnly = makeRepo({ 'src/a.js': 'x\n', 'types/a.d.ts': 'export declare const a: number;\n' });
  assert.equal(cli(declarationsOnly, ['init']).status, 0);
  assert.deepEqual(judgeOf(declarationsOnly), [], 'type declarations next to JavaScript are no TypeScript project');
});
