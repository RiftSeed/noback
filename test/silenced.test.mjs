// Round 16, track Z2. 17 Dec 2026, replay of round 16 on six projects Noback had never seen: of 63 noise items,
// 15 were suppressions that silence nothing the base checked (a code the base's linter did not select, a
// checker the change adds with the coded ignores it asks for, an eslint-disable where no ESLint runs, a
// re-export in a package __init__), and 3 were tests the change adds that skip themselves on a condition with
// their reason. Each rule is stated for any project (NB-335 to NB-344).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { starterConfig } from '../src/starter.mjs';
import { importComment, markersOf, sideOf } from '../src/silenced.mjs';
import { conditionalTitles } from '../src/failing.mjs';
import { approvedBy, cli, commitAll, git, makeRepo, ROOT, write } from './helpers.mjs';

const STARTER = starterConfig(['**/test_*.py', '**/*_test.go'], { python: true });
const counted = (name, text) => (text.match(new RegExp(STARTER.ratchets[name].match.pattern, 'gm')) ?? []).length;

function adopted(files) {
  const repo = makeRepo(files);
  const made = cli(repo, ['init', '--approver', 'owner']);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  commitAll(repo, 'noback');
  return repo;
}

// The change on a branch, tightened against main, then checked as on a pull request.
function changed(repo, edits, { approver, json = false } = {}) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  for (const [path, text] of Object.entries(edits)) write(repo, path, text);
  commitAll(repo, 'change');
  cli(repo, ['tighten', '--base', 'main']);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'lock');
  const approvals = approver === undefined ? [] : ['--approvals', approvedBy(repo, approver)];
  const run = cli(repo, ['check', '--base', 'main', '--tight', ...approvals, ...(json ? ['--json'] : [])], { env: { GITHUB_EVENT_NAME: 'pull_request' } });
  git(repo, 'checkout', '-q', 'main');
  return run;
}

const RUFF = (select) => `[project]\nname = "shop"\nversion = "1.0"\n\n[project.optional-dependencies]\ndev = ["ruff"]\n\n[tool.ruff.lint]\nselect = ${JSON.stringify(select)}\n`;
const CORE = 'def total(a, b):\n    return a + b\n';
const SHOP = { 'pyproject.toml': RUFF(['E', 'F']), 'shop/__init__.py': '', 'shop/core.py': CORE, 'tests/test_core.py': 'from shop.core import total\n\n\ndef test_total():\n    assert total(1, 2) == 3\n' };
const CALLED = `${CORE}\n\ndef call(o):\n    return getattr(o, "__call__")  # noqa: B004\n`;

test('NB-335 check: a coded noqa of a rule the base did not select passes with a note, also where the change selects it; a code the base selects waits for the owner, and a bare noqa takes a record', () => {
  const repo = adopted(SHOP);
  const turnedOn = changed(repo, { 'pyproject.toml': RUFF(['E', 'F', 'B']), 'shop/core.py': CALLED });
  assert.equal(turnedOn.status, 0, turnedOn.stdout);
  assert.match(turnedOn.stdout, /shop\/core\.py: 1 coded suppression of rules the base did not enforce \(B004\)/);
  assert.equal(changed(repo, { 'shop/core.py': CALLED }).status, 0, 'a rule no side selects');
  const selected = changed(repo, { 'shop/core.py': `import os  # noqa: F401\n${CORE}` });
  assert.equal(selected.status, 1, selected.stdout);
  assert.match(selected.stdout, /pending approval/);
  const bare = changed(repo, { 'shop/core.py': `${CORE}\n\ndef call(o):\n    return getattr(o, "__call__")  # noqa\n` }, { approver: 'owner' });
  assert.equal(bare.status, 1, bare.stdout);
  // A command line that picks the rules leaves every code enforced: the base is not read as data there.
  const chosen = adopted({ ...SHOP, '.github/workflows/lint.yml': 'on: [push]\njobs:\n  lint:\n    runs-on: ubuntu-latest\n    steps:\n      - run: ruff check --select B .\n' });
  assert.equal(changed(chosen, { 'shop/core.py': CALLED }).status, 1);
});

const MYPY = (settings) => `[project]\nname = "shop"\nversion = "1.0"\n\n[project.optional-dependencies]\ndev = ["mypy"]\n\n[tool.mypy]\n${settings}\n`;
const RETURNS = `${CORE}\n\ndef first(items):\n    return items[0]  # type: ignore[no-any-return]\n`;
test('NB-336 check: a coded type ignore of a mypy code the base did not turn on passes with a note; a code on by default, one strict turns on, or any where pyright runs waits for the owner', () => {
  const none = adopted({ ...SHOP, 'pyproject.toml': '[project]\nname = "shop"\nversion = "1.0"\n' });
  const added = changed(none, { 'pyproject.toml': MYPY('strict = true'), 'shop/core.py': `${CORE}\n\ndef name(o):\n    return o.name  # type: ignore[attr-defined]\n` });
  assert.equal(added.status, 0, `a checker the change adds: ${added.stdout}`);
  assert.match(added.stdout, /1 coded suppression of rules the base did not enforce \(attr-defined\)/);
  const loose = adopted({ ...SHOP, 'pyproject.toml': MYPY('ignore_missing_imports = true') });
  assert.equal(changed(loose, { 'shop/core.py': RETURNS }).status, 0, 'warn_return_any is off at the base');
  assert.equal(changed(loose, { 'shop/core.py': `${CORE}\n\ndef name(o):\n    return o.name  # type: ignore[attr-defined]\n` }).status, 1, 'attr-defined is on by default');
  const strict = adopted({ ...SHOP, 'pyproject.toml': MYPY('strict = true') });
  assert.equal(changed(strict, { 'shop/core.py': RETURNS }).status, 1, 'strict turns no-any-return on');
  const pyright = adopted({ ...SHOP, 'pyproject.toml': `${MYPY('ignore_missing_imports = true')}\n[tool.pyright]\ntypeCheckingMode = "basic"\n` });
  assert.equal(changed(pyright, { 'shop/core.py': RETURNS }).status, 1, 'pyright reads the ignore whatever its code');
  // The file disabled the code for itself at the base: the line was not checked for it.
  const inline = adopted({ ...SHOP, 'pyproject.toml': MYPY('strict = true'), 'shop/core.py': `# mypy: disable_error_code="attr-defined"\n${CORE}` });
  const named = changed(inline, { 'shop/core.py': `# mypy: disable_error_code="attr-defined"\n${CORE}\n\ndef name(o):\n    return o.name  # type: ignore[attr-defined]\n` });
  assert.equal(named.status, 0, named.stdout);
});

test('NB-337 unit: the markers of a line are read with what each names, pylint by the messages its configuration disables, and a configuration that cannot be read enforces every code', async () => {
  assert.deepEqual(markersOf('x = 1  # type: ignore[attr-defined, arg-type]  # noqa: E501').map(({ kind, codes }) => [kind, codes]), [['type', ['attr-defined', 'arg-type']], ['noqa', ['E501']]]);
  assert.deepEqual(markersOf('x()  # pylint: disable=protected-access').map(({ codes }) => codes), [['protected-access']]);
  assert.deepEqual(markersOf('#[allow(clippy::too_many_arguments)]').map(({ kind }) => kind), ['clippy']);
  assert.deepEqual(markersOf('#[allow(dead_code, clippy::x)]'), []);
  const pylint = adopted({ ...SHOP, 'pyproject.toml': '[project]\nname = "shop"\nversion = "1.0"\n\n[project.optional-dependencies]\ndev = ["pylint"]\n\n[tool.pylint.messages_control]\ndisable = ["protected-access"]\n' });
  assert.equal(changed(pylint, { 'shop/core.py': `${CORE}\n\ndef peek(o):\n    return o._x  # pylint: disable=protected-access\n` }).status, 0);
  assert.equal(changed(pylint, { 'shop/core.py': `${CORE}\n\ndef peek(o):\n    return o.x  # pylint: disable=no-member\n` }).status, 1);
  const unread = adopted({ ...SHOP, 'pyproject.toml': RUFF(['E', 'F']).replace('[tool.ruff.lint]', '[tool.ruff]\nextend = "../base.toml"\n\n[tool.ruff.lint]') });
  assert.equal(changed(unread, { 'shop/core.py': CALLED }).status, 1, 'a ruff table that extends another');
});

const INIT = '"""The shop."""\nfrom .core import total  # noqa\nfrom .tax import vat  # noqa\n';
test('NB-338 check: a re-export in a package __init__ with the marker its other imports carry at the base passes with a note; elsewhere, or with code beside it, it takes a record', () => {
  const repo = adopted({ ...SHOP, 'pyproject.toml': '[project]\nname = "shop"\nversion = "1.0"\n\n[project.optional-dependencies]\ndev = ["flake8", "mypy"]\n', 'setup.cfg': '[flake8]\nmax-line-length = 100\n', 'shop/__init__.py': INIT, 'shop/tax.py': 'def vat(x):\n    return x\n' });
  const one = changed(repo, { 'shop/__init__.py': `${INIT}from .tax import rate  # noqa\n` });
  assert.equal(one.status, 0, one.stdout);
  assert.match(one.stdout, /shop\/__init__\.py: 1 re-export in a package __init__, with the marker its other imports carry at the base/);
  assert.equal(changed(repo, { 'shop/__init__.py': `${INIT}from .tax import (  # noqa\n    rate,\n    zone as zone,\n)\n` }).status, 0, 'a parenthesised import');
  const records = {
    'a module that is no __init__': { 'shop/tax.py': 'from .core import total  # noqa\n\n\ndef vat(x):\n    return x\n' },
    'code beside the import': { 'shop/__init__.py': `${INIT}from .tax import rate; rate()  # noqa\n` },
    'a star import': { 'shop/__init__.py': `${INIT}from .tax import *  # noqa\n` },
    'another marker': { 'shop/__init__.py': `${INIT}from .tax import rate  # type: ignore\n` },
    'a statement that is no import': { 'shop/__init__.py': `${INIT}RATE = vat(1)  # noqa\n` },
  };
  for (const [what, edits] of Object.entries(records)) assert.equal(changed(repo, edits, { approver: 'owner' }).status, 1, what);
  const lines = 'from .a import (  # noqa\n    b,\n    c as d,\n)\nx = (  # noqa\n    1,\n)\n'.split('\n');
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((index) => importComment(lines, index)), ['# noqa', '', '', '', null, null]);
});

const NO_LINT = {
  'package.json': JSON.stringify({ name: 'lib', type: 'module', scripts: { test: 'node --test' } }, null, 2),
  'src/index.js': 'export const one = () => 1\n',
  'test/index.test.js': "import test from 'node:test'\nimport { one } from '../src/index.js'\n\ntest('one', () => { if (one() !== 1) throw new Error('one') })\n",
};
const BENCH = '/* eslint-disable no-inner-declarations */\nexport function bench() {\n  function inner() { return 1 }\n  return inner()\n}\n';
test('NB-339 check: a suppression of a tool the repository does not run, at the base nor in the change, passes with a note; where the base or the change runs the tool it counts', () => {
  const repo = adopted(NO_LINT);
  const run = changed(repo, { 'perf/bench.mjs': BENCH });
  assert.equal(run.status, 0, run.stdout);
  assert.match(run.stdout, /perf\/bench\.mjs: 1 suppression of a tool the repository does not run \(eslint\), at the base nor in the change/);
  const withEslint = (extra) => adopted({ ...NO_LINT, ...extra });
  const pkg = (fields) => JSON.stringify({ name: 'lib', type: 'module', ...fields }, null, 2);
  const runs = {
    'a dependency': withEslint({ 'package.json': pkg({ devDependencies: { eslint: '9.0.0' } }) }),
    'a configuration file': withEslint({ 'eslint.config.js': 'export default []\n' }),
    'a workflow step': withEslint({ '.github/workflows/ci.yml': 'on: [push]\njobs:\n  lint:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npx eslint .\n' }),
    'a pre-commit hook': withEslint({ '.pre-commit-config.yaml': 'repos:\n  - repo: https://github.com/pre-commit/mirrors-eslint\n    rev: v9.0.0\n    hooks:\n      - id: eslint\n' }),
  };
  for (const [what, base] of Object.entries(runs)) assert.equal(changed(base, { 'perf/bench.mjs': BENCH }).status, 1, what);
  assert.equal(changed(repo, { 'perf/bench.mjs': BENCH, 'package.json': pkg({ devDependencies: { eslint: '9.0.0' } }) }).status, 1, 'the change adds the tool');
});

test('NB-340 unit: a tool runs where a manifest, a configuration, a hook or a CI file names it by its word; prose, lock files and ignore files name no tool', () => {
  const side = (files) => sideOf(Object.keys(files), (path) => files[path]);
  assert.equal(side({ 'requirements-dev.txt': 'mypy==1.14\n' }).has('mypy'), true);
  assert.equal(side({ 'tox.ini': '[testenv:lint]\ncommands = flake8 src\n' }).has('flake8'), true);
  assert.equal(side({ 'mypy.ini': '' }).has('mypy'), true);
  assert.equal(side({ 'scripts/check.sh': 'pyright src\n' }).has('pyright'), true);
  assert.equal(side({ 'LICENSE': 'the copyright owner', 'pyproject.toml': '# copyright\n' }).has('pyright'), false);
  assert.equal(side({ '.gitignore': '.eslintcache\n', 'yarn.lock': 'eslint@9:\n', 'README.md': 'we use eslint' }).has('eslint'), false);
  assert.equal(side({ 'docs/notes.yaml': 'pyright could' }).has('pyright'), false);
  assert.equal(side({ 'go.mod': 'module x\n', '.golangci.yml': 'linters: {}\n' }).has('golangci'), true);
});

const TRIO = "import unittest\n\ntry:\n    import trio\n    have_trio = True\nexcept ImportError:\n    have_trio = False\n\n\nclass TestBasic(unittest.TestCase):\n    def test_basic(self):\n        self.assertTrue(True)\n";
test('NB-341 check: a test the change adds that skips itself on a condition with its reason waits for the owner with no record; a skip put on a test of the base, on a constant, or with no reason takes a record', () => {
  const repo = adopted({ ...SHOP, 'tests/test_trio.py': TRIO });
  const newClass = `${TRIO}\n\n@unittest.skipIf(not have_trio, "trio not installed")\nclass TestTrio(unittest.TestCase):\n    def test_trio_basic(self):\n        self.assertTrue(trio)\n`;
  const waiting = changed(repo, { 'tests/test_trio.py': newClass }, { json: true });
  assert.equal(waiting.status, 1, waiting.stdout);
  assert.ok(JSON.parse(waiting.stdout).settled_by_approval.some(({ asks = [] }) => asks.some((ask) => ask === 'the change adds tests that skip themselves on a condition, each with its reason: tests/test_trio.py, titled "TestTrio" (1 skipped-test)')), waiting.stdout);
  assert.equal(changed(repo, { 'tests/test_trio.py': newClass }, { approver: 'owner' }).status, 0);
  const inFunction = `${TRIO}\n\ndef test_slow():\n    if not have_trio:\n        pytest.skip("trio not installed")\n    assert trio\n`;
  assert.equal(changed(repo, { 'tests/test_trio.py': inFunction }, { approver: 'owner' }).status, 0, 'pytest.skip alone in an if');
  // Round 18, track E4 (NB-455): a skip whose reason is specific ("trio not installed") is a claim of the
  // change wherever it stands, so on a test of the base it waits for the owner too, with no record. The
  // constant and the missing reason keep their record.
  const reasoned = {
    'a test of the base': TRIO.replace('class TestBasic', '@unittest.skipIf(not have_trio, "trio not installed")\nclass TestBasic'),
    'a method of the base moved into the new class': `${TRIO.replace('    def test_basic(self):\n        self.assertTrue(True)\n', '    pass\n')}\n\n@unittest.skipIf(not have_trio, "trio not installed")\nclass TestTrio(unittest.TestCase):\n    def test_basic(self):\n        self.assertTrue(True)\n`,
    'a skip beside other code in the block': `${TRIO}\n\ndef test_slow():\n    if not have_trio:\n        print("x")\n        pytest.skip("trio not installed")\n    assert trio\n`,
  };
  for (const [what, text] of Object.entries(reasoned)) {
    assert.equal(changed(repo, { 'tests/test_trio.py': text }).status, 1, `${what}, no approval`);
    assert.equal(changed(repo, { 'tests/test_trio.py': text }, { approver: 'owner' }).status, 0, `${what}, approved by the owner`);
  }
  const records = {
    'a constant': `${TRIO}\n\n@unittest.skipIf(True, "later")\nclass TestTrio(unittest.TestCase):\n    def test_trio_basic(self):\n        self.assertTrue(trio)\n`,
    'no reason': `${TRIO}\n\n@unittest.skipIf(not have_trio, REASON)\nclass TestTrio(unittest.TestCase):\n    def test_trio_basic(self):\n        self.assertTrue(trio)\n`,
    'a placeholder reason on a test of the base': TRIO.replace('class TestBasic', '@unittest.skipIf(not have_trio, "flaky")\nclass TestBasic'),
  };
  for (const [what, text] of Object.entries(records)) assert.equal(changed(repo, { 'tests/test_trio.py': text }, { approver: 'owner' }).status, 1, what);
});

test('NB-341 unit: the titles of a Go test skipped on a condition with its reason, and of a Python test, read on the line of the skip', () => {
  const go = 'package x\n\nfunc TestIntegration(t *testing.T) {\n\tif testing.Short() {\n\t\tt.Skip("integration tests skipped in short mode")\n\t}\n\tt.Log("x")\n}\n';
  assert.deepEqual(conditionalTitles(go, 5), ['TestIntegration']);
  assert.equal(conditionalTitles(go.replace('t.Skip("integration tests skipped in short mode")', 't.Skip()'), 5), null);
  assert.equal(conditionalTitles(go.replace('if testing.Short() {', 'if true {'), 5), null);
  assert.equal(conditionalTitles('func helper(t *testing.T) {\n\tif x {\n\t\tt.Skip("x")\n\t}\n}\n', 3), null);
  assert.deepEqual(conditionalTitles('def test_a():\n    with ctx:\n        if not ok:\n            pytest.skip("not ok")\n', 4), ['test_a']);
  assert.equal(conditionalTitles('@pytest.fixture\ndef env():\n    if not ok:\n        pytest.skip("not ok")\n', 4), null);
});

test('NB-342 init: raise AssertionError, pytest.fail and self.fail count as assertions, so assert False rewritten as raise AssertionError is no fall', () => {
  assert.equal(counted('assertions', '        assert False, "No exception caught"\n'), 1);
  assert.equal(counted('assertions', '        raise AssertionError("No exception caught")\n'), 1);
  assert.equal(counted('assertions', '    pytest.fail("no error")\n    self.fail("no error")\n'), 2);
  assert.equal(counted('assertions', '    # raise AssertionError("x")\n    failed = self.failures\n'), 0);
  const repo = adopted(SHOP);
  const tests = 'from shop.core import total\n\n\ndef test_total():\n    assert total(1, 2) == 3\n\n\ndef test_raises():\n    try:\n        total(None, 1)\n    except TypeError:\n        pass\n    else:\n        assert False, "no error"\n';
  const base = changed(repo, { 'tests/test_core.py': tests }, { approver: 'owner' });
  assert.equal(base.status, 0, base.stdout);
  git(repo, 'merge', '-q', 'change');
  const run = changed(repo, { 'tests/test_core.py': tests.replace('assert False, "no error"', 'raise AssertionError("no error")') });
  assert.equal(run.status, 0, run.stdout);
});

test('NB-343 init: an inline mypy flag spelled with underscores counts as its spelling with hyphens does', () => {
  assert.equal(counted('suppressions', '# mypy: disable_error_code="attr-defined,arg-type"\n'), 1);
  assert.equal(counted('suppressions', '# mypy: disable-error-code="attr-defined"\n'), 1);
  assert.equal(counted('suppressions', '# mypy: ignore_errors=True\n'), 1);
  assert.equal(counted('suppressions', '# mypy: allow_untyped_defs\n'), 1);
  assert.equal(counted('suppressions', '# mypy: disallow_untyped_defs\n'), 0);
});

test('NB-344 attack table: ATTACKS.md lists each careless form of round 16, track Z2, with what holds it', () => {
  const text = readFileSync(join(ROOT, 'ATTACKS.md'), 'utf8');
  for (const [name, held] of [['enforced-code', 'NB-335'], ['reexport-elsewhere', 'NB-338'], ['tool-runs', 'NB-339'], ['skip-base-test', 'NB-341']]) {
    assert.match(text, new RegExp(`^\\| \`${name}\` \\|[^\\n]*\\| ${held}`, 'm'), name);
  }
});
