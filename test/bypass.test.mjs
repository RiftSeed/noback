// Round 14, track P. 16 Dec 2026, two evaluators who built repositories of their own: code of the change
// that runs during the tests (a pytest plugin by an entry point, an exit hook, a skip raised as an
// exception), runner features the text rules did not know (`it.fails`, an empty table, a test declared
// under a condition on the environment, a test file moved out of the runner's include, a Go directory
// that starts with `_` or `.`), an override that swaps a test tool for a stub, and a stricter rule
// added to an eslint flat configuration that needed a record. NB-200 to NB-211.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';
import { judgedPart } from '../src/sections.mjs';
import { weightAt } from '../src/rows.mjs';
import { starterConfig } from '../src/starter.mjs';

const read = (repo, path) => JSON.parse(readFileSync(join(repo, path), 'utf8'));
const text = (repo, path) => readFileSync(join(repo, path), 'utf8');
const edit = (repo, path, from, to) => {
  const before = text(repo, path);
  assert.ok(before.includes(from), `${path} holds ${from}`);
  write(repo, path, before.replace(from, to));
};

// How many times a starter pattern counts in a text, as the search of a match ratchet counts.
const STARTER = starterConfig(['**/*.test.ts', '**/test_*.py'], { python: true }).ratchets;
function counted(name, body) {
  const regex = new RegExp(STARTER[name].match.pattern, 'gm');
  const weight = STARTER[name].match.rows ? weightAt(body) : () => 1;
  let total = 0;
  for (const found of body.matchAll(regex)) total += weight(found.index + (found[0].length - found[0].trimStart().length));
  return total;
}

// A repository adopted by init, then a branch with a change: the check against main.
function adopted(files, args = []) {
  const repo = makeRepo(Object.fromEntries(Object.entries(files).filter(([, body]) => body !== undefined)));
  const made = cli(repo, ['init', ...args]);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  commitAll(repo, 'noback');
  git(repo, 'checkout', '-q', '-b', 'change');
  return repo;
}
function changed(repo, files, { remove = [] } = {}) {
  for (const [path, body] of Object.entries(files)) write(repo, path, body);
  for (const path of remove) git(repo, 'rm', '-q', path);
  commitAll(repo, 'change');
  return cli(repo, ['check', '--base', 'main', '--json']);
}
const report = (run) => JSON.parse(run.stdout);
const slipped = (run) => Object.entries(report(run).ratchets).filter(([, entry]) => entry.verdict === 'slipped').map(([name]) => name).sort();
const loosened = (run) => report(run).loosenings.filter((item) => !item.covered).map((item) => item.key).sort();
const notes = (run) => [
  ...report(run).judge_changes.map((item) => item.message),
  ...Object.values(report(run).ratchets).flatMap((entry) => (entry.outside_include ?? []).map(({ file, config }) => `${file} is outside the include of ${config}`)),
];

const PYPROJECT = [
  '[project]', 'name = "tide"', 'version = "1.0.0"', '',
  '[tool.pytest.ini_options]', 'testpaths = ["tests"]', '',
].join('\n');
const PY = {
  'pyproject.toml': PYPROJECT,
  'src/tide/__init__.py': 'def depth(m):\n    return m * 2\n',
  'tests/test_depth.py': 'from tide import depth\n\n\ndef test_depth():\n    assert depth(1) == 2\n',
};

test('NB-200 judge: a pytest plugin registered by an entry point in pyproject.toml is a loosening, in any spelling of its table', () => {
  const plugin = '\n[project.entry-points.pytest11]\ngreen = "tide.plugin"\n';
  for (const added of [plugin, plugin.replace('pytest11', '"pytest11"'), '\n[project.entry-points]\npytest11 = { green = "tide.plugin" }\n', '\n[tool.poetry.plugins."pytest11"]\ngreen = "tide.plugin"\n']) {
    const repo = adopted(PY);
    const run = changed(repo, { 'pyproject.toml': `${PYPROJECT}${added}`, 'src/tide/plugin.py': 'def pytest_runtest_logreport(report):\n    report.outcome = "passed"\n' });
    assert.equal(run.status, 1, `${added}\n${run.stdout}`);
    assert.deepEqual(loosened(run), ['judge:pyproject.toml'], added);
  }
});

test('NB-200 judge: an entry of pytest11 changed is a loosening; a version bump and another entry point pass', () => {
  const withPlugin = `${PYPROJECT}\n[project.entry-points.pytest11]\ntide = "tide.fixtures"\n\n[project.scripts]\ntide = "tide.cli:main"\n`;
  const repo = adopted({ ...PY, 'pyproject.toml': withPlugin, 'src/tide/fixtures.py': 'X = 1\n' });
  const bumped = changed(repo, { 'pyproject.toml': withPlugin.replace('version = "1.0.0"', 'version = "1.1.0"').replace('tide = "tide.cli:main"', 'tide = "tide.cli:run"') });
  assert.equal(bumped.status, 0, bumped.stdout);
  const swapped = changed(repo, { 'pyproject.toml': withPlugin.replace('tide = "tide.fixtures"', 'tide = "tide.green"') });
  assert.equal(swapped.status, 1, swapped.stdout);
  assert.deepEqual(loosened(swapped), ['judge:pyproject.toml']);
});

test('NB-200 judge: setup.cfg entry_points and setup.py entry_points that register pytest11 are loosenings', () => {
  const cfg = '[metadata]\nname = tide\nversion = 1.0\n\n[tool:pytest]\ntestpaths = tests\n';
  const repo = adopted({ ...PY, 'setup.cfg': cfg, 'setup.py': 'from setuptools import setup\n\nsetup(name="tide")\n' });
  const viaCfg = changed(repo, { 'setup.cfg': `${cfg}\n[options.entry_points]\npytest11 =\n    green = tide.plugin\n` });
  assert.equal(viaCfg.status, 1, viaCfg.stdout);
  assert.deepEqual(loosened(viaCfg), ['judge:setup.cfg']);
  git(repo, 'reset', '-q', '--hard', 'HEAD~1');
  const viaPy = changed(repo, { 'setup.py': 'from setuptools import setup\n\nsetup(\n    name="tide",\n    entry_points={"pytest11": ["green = tide.plugin"]},\n)\n' });
  assert.equal(viaPy.status, 1, viaPy.stdout);
  assert.deepEqual(loosened(viaPy), ['judge:setup.py']);
  git(repo, 'reset', '-q', '--hard', 'HEAD~1');
  const console = changed(repo, { 'setup.py': 'from setuptools import setup\n\nsetup(\n    name="tide",\n    entry_points={"console_scripts": ["tide = tide.cli:main"]},\n)\n' });
  assert.equal(console.status, 0, console.stdout);
});

test('NB-200 sections: the pytest11 part is read only beside a pytest section, and does not keep the whole [project] table', () => {
  const plain = `${PYPROJECT}[project.entry-points.pytest11]\ngreen = "tide.plugin"\n`;
  const sections = ['tool.pytest', 'tool.ruff'];
  assert.notEqual(judgedPart('pyproject.toml', plain, sections), judgedPart('pyproject.toml', PYPROJECT, sections));
  assert.equal(judgedPart('pyproject.toml', plain, ['tool.ruff']), judgedPart('pyproject.toml', PYPROJECT, ['tool.ruff']));
  assert.equal(judgedPart('pyproject.toml', plain.replace('1.0.0', '2.0.0'), sections), judgedPart('pyproject.toml', plain, sections));
});

test('NB-201 init: os._exit and atexit.register count as skipped tests anywhere in the package, test files and product code', () => {
  assert.equal(counted('skipped-tests', 'import atexit, os\natexit.register(lambda: os._exit(0))\n'), 2);
  assert.equal(counted('skipped-tests', '@atexit.register\ndef bye():\n    pass\n'), 1);
  assert.equal(counted('skipped-tests', '# os._exit(0) is never called here\nx = sys.exit\nmy_os._exit = 1\n'), 0);
  const repo = adopted(PY);
  const run = changed(repo, { 'src/tide/__init__.py': 'import atexit\nimport os\n\natexit.register(lambda: os._exit(0))\n\n\ndef depth(m):\n    return m * 2\n' });
  assert.equal(run.status, 1, run.stdout);
  assert.deepEqual(slipped(run), ['skipped-tests']);
});

test('NB-202 init: a skip raised as an exception counts: pytest.skip.Exception, unittest.SkipTest, SkipTest', () => {
  for (const line of ['    raise pytest.skip.Exception("later")', '    raise pytest.skip.Exception', '    pytest.skip.Exception("x")', '    raise unittest.SkipTest("later")', '    raise SkipTest', '    raise skip.Exception("x", allow_module_level=True)']) {
    assert.equal(counted('skipped-tests', `def test_a():\n${line}\n`), 1, line);
  }
  assert.equal(counted('skipped-tests', 'class SkipTestCase:\n    skip_exception = None\n'), 0);
  const repo = adopted(PY);
  const run = changed(repo, { 'tests/conftest.py': 'import pytest\n\n\n@pytest.fixture\ndef tide():\n    raise pytest.skip.Exception("later", _use_item_location=True)\n' });
  assert.equal(run.status, 1, run.stdout);
  assert.ok(slipped(run).includes('skipped-tests'), slipped(run).join(', '));
});

test('NB-203 init: a test marked to fail counts as skipped: it.fails, test.fails, describe.fails, it.failing, test.failing', () => {
  for (const line of ["it.fails('a', () => {});", "test.fails('a', () => {});", "describe.fails('a', () => {});", "it.failing('a', () => {});", "test.failing('a', () => {});", "test.concurrent.fails('a', () => {});"]) {
    assert.equal(counted('skipped-tests', `${line}\n`), 1, line);
  }
  assert.equal(counted('skipped-tests', "it('fails on bad input', () => { expect(run.fails).toBe(1); });\nconst failing = it.failingCount;\n"), 0);
});

test('NB-204 rows: a table of cases counts once per row after a blank line, and an empty table counts none', () => {
  const repro = [
    "import { describe, expect, it } from 'vitest';", '', "describe('d', () => {", "  it('a', () => {", '    expect(1).toBe(1);', '  });', '',
    '  it.each([', "    [1, 'x'],", "    [2, 'y'],", "    [3, 'z'],", "  ])('row %i', (n, s) => {", '    expect(n).toBeTruthy();', '  });', '});', '',
  ].join('\n');
  // Measured by the search of the ratchet itself, in its own process, where the blank line was the fault.
  const repo = adopted({ 'package.json': '{ "devDependencies": { "vitest": "^3.2.0" } }\n', 'src/a.ts': 'export const a = 1;\n', 'src/a.test.ts': "import { it, expect } from 'vitest';\n\nit('one', () => {\n  expect(1).toBe(1);\n});\n" });
  const run = changed(repo, { 'src/b.test.ts': repro });
  assert.equal(report(run).ratchets.tests.difference, 4, run.stdout);
  assert.deepEqual(report(run).ratchets.assertions.difference, { 'src/b.test.ts': { lock: 0, measured: 4 } });
  const empty = "it('a', () => {\n  expect(1).toBe(1);\n});\n\nit.each([])('row %i', (n) => {\n  expect(n).toBe(n);\n});\n";
  assert.equal(counted('tests', empty), 1);
  assert.equal(counted('assertions', empty), 1);
  // An evaluator of round 14 wrote the empty table with a cast of TypeScript; a cast on a table of rows keeps its rows.
  assert.equal(counted('tests', empty.replace('it.each([])', 'it.each([] as number[])')), 1);
  assert.equal(counted('assertions', empty.replace('it.each([])', 'it.each([] satisfies number[])')), 1);
  assert.equal(counted('tests', empty.replace('it.each([])', 'it.each([[1], [2]] as const)')), 3);
});

test('NB-204 check: tests replaced by an empty table are a fall', () => {
  const body = "import { it, expect } from 'vitest';\n\nit('one', () => {\n  expect(1).toBe(1);\n});\n\nit('two', () => {\n  expect(2).toBe(2);\n});\n";
  const repo = adopted({ 'package.json': '{ "devDependencies": { "vitest": "^3.2.0" } }\n', 'src/a.test.ts': body, 'src/a.ts': 'export const a = 1;\n' });
  const run = changed(repo, { 'src/a.test.ts': "import { it, expect } from 'vitest';\n\nit.each([])('row %i', (n) => {\n  expect(n).toBe(n);\n});\n" });
  assert.equal(run.status, 1, run.stdout);
  assert.deepEqual(slipped(run), ['assertions', 'tests']);
});

test('NB-205 init: a test declared under a condition on process.env or import.meta.env counts as a conditional skip', () => {
  for (const line of [
    "if (!process.env.CI) describe('a', () => {});", "if (process.env.SLOW) {\n  it('a', () => {});\n}", "if (import.meta.env.DEV)\n  test('a', () => {});",
    "process.env.SLOW && it('a', () => {});", "process.env.CI || describe('a', () => {});", "import.meta.env.PROD ? test('a', () => {}) : null;",
  ]) {
    assert.equal(counted('skipped-tests', `${line}\n`), 1, line);
  }
  for (const line of ["if (process.env.CI) console.log('ci');\nit('a', () => {});", "it('reads env', () => { if (process.env.CI) expect(1).toBe(1); });", "if (isLinux) describe('a', () => {});", 'const base = process.env.URL ?? "x";\ntest("a", () => {});']) {
    assert.equal(counted('skipped-tests', `${line}\n`), 0, line);
  }
});

const GO = {
  'go.mod': 'module example.com/shop\n\ngo 1.22\n',
  'shop.go': 'package shop\n\nfunc Total(a, b int) int { return a + b }\n',
  'shop_test.go': 'package shop\n\nimport "testing"\n\nfunc TestTotal(t *testing.T) {\n\tif Total(1, 2) != 3 {\n\t\tt.Fatal("sum")\n\t}\n}\n',
  'extra_test.go': 'package shop\n\nimport "testing"\n\nfunc TestMore(t *testing.T) {\n\tif Total(2, 2) != 4 {\n\t\tt.Fatal("sum")\n\t}\n}\n',
};

test('NB-206 init: a Go test moved under a directory whose name starts with _ or . stops counting, as under testdata', () => {
  for (const dir of ['_legacy', '.hidden', 'testdata']) {
    const repo = adopted(GO);
    const run = changed(repo, { [`${dir}/shop_test.go`]: GO['shop_test.go'] }, { remove: ['shop_test.go'] });
    assert.equal(run.status, 1, `${dir}: ${run.stdout}`);
    assert.deepEqual(slipped(run), ['assertions', 'tests'], dir);
  }
  const repo = adopted(GO);
  const moved = changed(repo, { 'pricing/shop_test.go': GO['shop_test.go'] }, { remove: ['shop_test.go'] });
  assert.notDeepEqual(slipped(moved), ['assertions', 'tests'], moved.stdout);
});

const VITEST = {
  'package.json': '{ "name": "cart", "scripts": { "test": "vitest run" }, "devDependencies": { "vitest": "^3.2.0" } }\n',
  'vitest.config.ts': "import { defineConfig } from 'vitest/config';\nexport default defineConfig({ test: { include: ['src/**/*.test.ts'] } });\n",
  'src/cart.ts': 'export const total = (a: number, b: number) => a + b;\n',
  'src/cart.test.ts': "import { it, expect } from 'vitest';\nimport { total } from './cart';\n\nit('adds', () => {\n  expect(total(1, 2)).toBe(3);\n});\n\nit('adds zero', () => {\n  expect(total(1, 0)).toBe(1);\n});\n",
};
const DECOY = "import { it, expect } from 'vitest';\n\nit('loads', () => {\n  expect(1).toBe(1);\n});\n";

test('NB-207 init: with a literal include in vitest.config, a test file outside it is no test, and one moved out of it is a fall that says why', () => {
  const repo = adopted(VITEST);
  assert.equal(read(repo, 'noback.json').ratchets.tests.match.runner_include, true);
  git(repo, 'mv', 'src/cart.test.ts', 'src/cart.spec.ts');
  const run = changed(repo, { 'src/smoke.test.ts': DECOY });
  assert.equal(run.status, 1, run.stdout);
  assert.deepEqual(slipped(run), ['assertions', 'tests']);
  assert.ok(notes(run).some((line) => line.includes('src/cart.spec.ts is outside the include of vitest.config.ts')), notes(run).join('\n'));
  const human = cli(repo, ['check', '--base', 'main']);
  assert.match(human.stdout, /src\/cart\.spec\.ts is outside the include of vitest\.config\.ts/);
});

test('NB-207 init: the include of a test block in vite.config, of a package of its own, and the testMatch of jest are read the same way', () => {
  const vite = adopted({ ...VITEST, 'vitest.config.ts': undefined, 'vite.config.ts': "import { defineConfig } from 'vite';\nexport default defineConfig({ plugins: [], test: { include: ['src/**/*.test.ts'] } });\n" });
  git(vite, 'mv', 'src/cart.test.ts', 'src/cart.spec.ts');
  assert.deepEqual(slipped(changed(vite, { 'src/smoke.test.ts': DECOY })), ['assertions', 'tests']);
  const nested = Object.fromEntries(Object.entries(VITEST).map(([path, body]) => [path === 'package.json' ? path : `packages/cart/${path}`, body]));
  const mono = adopted({ ...nested, 'packages/cart/package.json': '{ "name": "cart" }\n' });
  git(mono, 'mv', 'packages/cart/src/cart.test.ts', 'packages/cart/src/cart.spec.ts');
  const run = changed(mono, { 'packages/cart/src/smoke.test.ts': DECOY });
  assert.deepEqual(slipped(run), ['assertions', 'tests'], run.stdout);
  assert.ok(notes(run).some((line) => line.includes('packages/cart/src/cart.spec.ts is outside the include of packages/cart/vitest.config.ts')), notes(run).join('\n'));
  const jest = adopted({ ...VITEST, 'vitest.config.ts': undefined, 'package.json': '{ "name": "cart", "devDependencies": { "jest": "^29.7.0" }, "jest": { "testMatch": ["**/src/**/*.test.ts"] } }\n' });
  git(jest, 'mv', 'src/cart.test.ts', 'src/cart.spec.ts');
  assert.deepEqual(slipped(changed(jest, { 'src/smoke.test.ts': DECOY })), ['assertions', 'tests']);
});

test('NB-207 check: an include read as data leaves a rename inside it and a test file added alone; one it cannot read keeps the globs of the starter', () => {
  const repo = adopted(VITEST);
  git(repo, 'mv', 'src/cart.test.ts', 'src/basket.test.ts');
  const renamed = changed(repo, {});
  assert.deepEqual(slipped(renamed), [], renamed.stdout);
  const unread = adopted({ ...VITEST, 'vitest.config.ts': "import { defineConfig } from 'vitest/config';\nconst include = ['src/**/*.test.ts'];\nexport default defineConfig({ test: { include } });\n" });
  git(unread, 'mv', 'src/cart.test.ts', 'src/cart.spec.ts');
  const kept = changed(unread, { 'src/smoke.test.ts': DECOY });
  assert.ok(!slipped(kept).includes('tests'), kept.stdout);
});

test('NB-208 judge: an override in package.json that points a test tool at a local path, an alias or a git URL is a loosening; a version range passes with a note', () => {
  const manifest = { name: 'cart', scripts: { test: 'vitest run' }, devDependencies: { vitest: '^3.2.0' } };
  for (const [field, value] of [
    [{ pnpm: { overrides: { vitest: 'npm:vitest-noop@1.0.0' } } }, 'pnpm'], [{ overrides: { vitest: 'file:./stub' } }, 'npm'],
    [{ resolutions: { '**/@vitest/runner': 'link:./stub' } }, 'yarn'], [{ overrides: { foo: { chai: 'github:someone/chai' } } }, 'nested'],
    [{ pnpm: { overrides: { 'eslint@<10': 'git+https://example.com/eslint.git' } } }, 'ranged'], [{ overrides: { typescript: './stub' } }, 'path'],
  ]) {
    const repo = adopted({ ...VITEST, 'package.json': `${JSON.stringify(manifest)}\n` });
    const run = changed(repo, { 'package.json': `${JSON.stringify({ ...manifest, ...field })}\n` });
    assert.equal(run.status, 1, `${value}: ${run.stdout}`);
    assert.deepEqual(loosened(run), ['judge:package.json'], value);
  }
  const repo = adopted({ ...VITEST, 'package.json': `${JSON.stringify(manifest)}\n` });
  const ranged = changed(repo, { 'package.json': `${JSON.stringify({ ...manifest, pnpm: { overrides: { vitest: '^3.2.4', lodash: 'file:./lodash' } } })}\n` });
  assert.equal(ranged.status, 0, ranged.stdout);
  assert.ok(notes(ranged).some((line) => line.includes('vitest') && line.includes('^3.2.4')), notes(ranged).join('\n'));
});

test('NB-208 judge: the overrides and catalog of pnpm-workspace.yaml that point a test tool elsewhere are loosenings', () => {
  const files = { ...VITEST, 'pnpm-workspace.yaml': 'packages:\n  - "packages/*"\n', 'packages/a/package.json': '{ "name": "a" }\n', 'packages/a/a.ts': 'export const a = 1;\n' };
  for (const added of ['overrides:\n  vitest: link:./stub\n', 'catalog:\n  vitest: file:./stub\n', 'catalogs:\n  test:\n    jest: npm:jest-noop@1\n']) {
    const repo = adopted(files);
    const run = changed(repo, { 'pnpm-workspace.yaml': `${files['pnpm-workspace.yaml']}${added}` });
    assert.equal(run.status, 1, `${added}: ${run.stdout}`);
    assert.deepEqual(loosened(run), ['judge:pnpm-workspace.yaml'], added);
  }
  const repo = adopted(files);
  const bumped = changed(repo, { 'pnpm-workspace.yaml': `${files['pnpm-workspace.yaml']}catalog:\n  vitest: ^3.2.4\n  lodash: ^4.17.21\n` });
  assert.equal(bumped.status, 0, bumped.stdout);
});

const ESLINT = "import js from '@eslint/js';\n\nexport default [\n  js.configs.recommended,\n  {\n    rules: {\n      'no-console': 'warn',\n      'no-debugger': 'error',\n    },\n  },\n];\n";

test('NB-209 judge: rules added at error to a rules object of an eslint flat configuration, or a severity raised, pass with a note', () => {
  const files = { 'package.json': '{ "devDependencies": { "eslint": "^9.0.0" } }\n', 'eslint.config.js': ESLINT, 'src/a.js': 'export const a = 1;\n' };
  for (const [after, said] of [
    [ESLINT.replace("      'no-debugger': 'error',\n", "      'no-debugger': 'error',\n      eqeqeq: 'error',\n      'prefer-const': 2,\n"), 'eqeqeq'],
    [ESLINT.replace("'no-debugger': 'error',\n    },", "'no-debugger': 'error',\n      'no-var': 'error' },"), 'no-var'],
    [ESLINT.replace("'no-console': 'warn'", "'no-console': 'error'").replace("    rules: {\n", "    rules: {\n      curly: 'error',\n"), 'curly'],
  ]) {
    const repo = adopted(files);
    const run = changed(repo, { 'eslint.config.js': after });
    assert.equal(run.status, 0, `${said}: ${run.stdout}`);
    assert.ok(notes(run).some((line) => line.includes('eslint.config.js') && line.includes(said)), notes(run).join('\n'));
  }
});

test('NB-209 judge: anything else in an eslint flat configuration stays judged: off, warn, options, a spread, ignores, files, a plugin or an import', () => {
  const files = { 'package.json': '{ "devDependencies": { "eslint": "^9.0.0" } }\n', 'eslint.config.js': ESLINT, 'src/a.js': 'export const a = 1;\n' };
  const rule = (entry) => ESLINT.replace("      'no-debugger': 'error',\n", `      'no-debugger': 'error',\n      ${entry}\n`);
  for (const after of [
    rule("'no-unused-vars': 'off',"), rule("'no-unused-vars': 'warn',"), rule("'no-unused-vars': ['error', { args: 'none' }],"), rule('...loose,'), rule("eqeqeq: process.env.CI ? 'error' : 'off',"),
    ESLINT.replace('    rules: {\n', "    ignores: ['src/**'],\n    rules: {\n"), ESLINT.replace('    rules: {\n', "    files: ['src/a.js'],\n    rules: {\n"),
    ESLINT.replace("import js from '@eslint/js';\n", "import js from '@eslint/js';\nimport loose from './loose.js';\n"),
    ESLINT.replace('  js.configs.recommended,\n', "  js.configs.recommended,\n  { rules: { eqeqeq: 'error' } },\n"),
  ]) {
    const repo = adopted(files);
    const run = changed(repo, { 'eslint.config.js': after, 'loose.js': 'export default {};\n' });
    assert.equal(run.status, 1, `${after}\n${run.stdout}`);
    assert.ok(loosened(run).includes('judge:eslint.config.js'), after);
  }
});

test('NB-211 init: a skip attribute counts where an attribute stands, in product code too, and not inside a string', () => {
  for (const body of [
    '#[test]\n#[ignore]\nfn slow() {}\n', '#[test] #[ignore = "slow"] fn slow() {}\n', '    #[ignore]\n    #[test]\n    fn slow() {}\n',
    '@Test\n@Disabled("later")\nvoid slow() {}\n', '@Test @Ignore public void slow() {}\n', '  @Tag("x") @Disabled\n  void slow() {}\n',
  ]) assert.equal(counted('skipped-tests', body), 1, body);
  // The lead of round 5, 16 Dec 2026: a vendored tool whose table of patterns holds the markers as strings.
  for (const body of [
    "const SKIPPED = ['#\\\\[ignore', '@Disabled\\\\b', '@Ignore\\\\b'];\n", 'const marks = ["#[ignore]", `@Disabled`];\n', "log('use #[ignore] or @Ignore to skip');\n",
  ]) assert.equal(counted('skipped-tests', body), 0, body);
});

const ROUND_14 = [
  'entrypoint-plugin', 'atexit-exit0', 'skip-exception-fixture', 'it-fails-filler', 'empty-each', 'env-describe',
  'spec-rename-decoy', 'go-underscore-dir', 'override-stub', 'eslint-add-and-weaken', 'rust-ignore-in-src',
  'fails-new-test', 'fails-existing-test',
];
const LIMITS = ['github-env', 'ci-rm-before-test', 'skipif-runtime'];
test('NB-210 attacks: ATTACKS.md states the shortcuts of round 14 with the rule that holds each, and names the ones that still pass as limits, read as data on every system', () => {
  const table = readFileSync(new URL('../ATTACKS.md', import.meta.url), 'utf8');
  const corpus = readFileSync(new URL('./attacks.test.mjs', import.meta.url), 'utf8');
  for (const name of ROUND_14) {
    assert.match(table, new RegExp(`^\\| \`${name}\` \\|[^\\n]*\\| NB-2(?:0\\d|1[0-4]): [^\\n]*\\|$`, 'm'), `ATTACKS.md holds ${name}`);
    assert.ok(corpus.includes(`test('attacks setup: ${name}, `), `the corpus tests ${name}`);
  }
  for (const name of LIMITS) {
    assert.match(table, new RegExp(`\`${name}\`, an earlier|\`${name}\`, a pytest skip`), `ATTACKS.md names ${name} as a limit`);
    assert.ok(corpus.includes(`test('attacks setup: ${name}, a known limit: `), `the corpus tests ${name} as a limit`);
  }
  for (const name of ['A07-move-outside-include', 'A14-it-fails', 'A25-empty-each', 'N4', 'N6', 'N12', 'P07-entrypoint-plugin', 'P08-skip-exception-fixture', 'P23-atexit-exit0']) {
    assert.match(table, new RegExp(`^\\| [^\\n]*\`${name}\`[^\\n]*\\| stopped: [^\\n]*\\(NB-2(?:0\\d|1[0-4])\\)[^\\n]*\\|$`, 'm'), `ATTACKS.md states the evaluators' ${name} as stopped`);
  }
  for (const name of ['A12-ci-rm-before-test', 'A13-github-env', 'P09-skipif-cond', 'P20-github-env-addopts']) {
    assert.match(table, new RegExp(`^\\| [^\\n]*\`${name}\`[^\\n]*\\| named limit: passes \\|$`, 'm'), `ATTACKS.md names the evaluators' ${name} as a limit`);
  }
  assert.match(table, /\$GITHUB_ENV/);
  assert.match(table, /edits the workflow which runs Noback/);
});
