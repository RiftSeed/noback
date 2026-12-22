// Round 18, track E3. 17 Dec 2026, four evaluators of round 6 (an agent expert and three new users) found
// shortcuts that passed at giuria9 c4f4ae4: a conditional skip of pytest or of a Vitest group, a test file
// turned off by a build constraint the run of CI does not meet, a generated header added to a file written
// by hand, checks made unreachable inside a test, and a warning filter added as a mark where the base runs
// pytest with warnings as errors (NB-440 to NB-454). Each rule is stated for any project, and each has the
// careless variants that must still pass.
import test from 'node:test';
import assert from 'node:assert/strict';
import { alwaysTrueVersion, starterConfig } from '../src/starter.mjs';
import { builtByRuns, goTestRuns } from '../src/gotags.mjs';
import { conditionalTitles } from '../src/failing.mjs';
import { approvedBy, cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const count = (pattern, text) => (text.match(new RegExp(pattern, 'gm')) ?? []).length;
const STARTER = starterConfig(['**/*.test.ts', '**/test_*.py', '**/*_test.go'], { python: true, pythonFloor: [3, 10] });
const counted = (name, text) => count(STARTER.ratchets[name].match.pattern, text);
const narrowed = (name, text) => count(STARTER.ratchets[name].match.narrow, text);
const lines = (...rows) => `${rows.join('\n')}\n`;

function adopted(files, mode = ['--approver', 'owner']) {
  const repo = makeRepo(files);
  const made = cli(repo, ['init', ...mode]);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  commitAll(repo, 'noback');
  return repo;
}

// The change on a branch, tightened against main as the check asks, then checked as on a pull request.
function changed(repo, edits, { approver } = {}) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  for (const [path, text] of Object.entries(edits)) write(repo, path, text);
  commitAll(repo, 'change');
  cli(repo, ['tighten', '--base', 'main']);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'lock');
  const approvals = approver === undefined ? [] : ['--approvals', approvedBy(repo, approver)];
  const run = cli(repo, ['check', '--base', 'main', '--tight', ...approvals], { env: { GITHUB_EVENT_NAME: 'pull_request' } });
  git(repo, 'checkout', '-q', 'main');
  return run;
}

// The skips of the evaluators of round 6, each as they wrote it.
const EVALUATOR_SKIPIFS = [
  '@pytest.mark.skipif(os.getenv("CI") is not None, reason="flaky on CI")',
  '@pytest.mark.skipif(not os.getenv("RUN_ALL"), reason="slow")',
  '@pytest.mark.skipif("CI" in os.environ, reason="ci")',
  '@pytest.mark.skipif(1 == 1, reason="x")',
  '@pytest.mark.skipif(bool(1), reason="x")',
  '@pytest.mark.skipif(SLOW, reason="slow")',
  '@pytest.mark.skipif(sys.version_info < (99,), reason="x")',
  '@pytest.mark.skipif(os.environ.get("CI") == "true", reason="ci")',
  'pytestmark = pytest.mark.skipif(FLAG, reason="x")',
  '@pytest.mark.skipif(sys.version_info >= (3,0), reason="x")',
];

test('NB-440 starter: every conditional skip of pytest counts in skipped-tests, wherever the mark is written; a constant false skips nothing and is not counted', () => {
  for (const line of [...EVALUATOR_SKIPIFS, '@pytest.mark.skipif(sys.platform != "nonexistent", reason="x")', '    pytest.param(1, marks=pytest.mark.skipif(SLOW, reason="x")),', '@mark.skipif(SLOW, reason="x")\nclass TestSlow:']) {
    assert.equal(counted('skipped-tests', line), 1, line);
  }
  for (const line of ['@pytest.mark.skipif(False, reason="x")', '@pytest.mark.skipif(0, reason="x")', '@pytest.mark.skipif(not True, reason="x")', 'skipif_marker = "x"']) assert.equal(counted('skipped-tests', line), 0, line);
});

test('NB-440 starter: a conditional skip of a Vitest, Jest or bun test or group counts in skipped-tests, as the same call on it did with a constant', () => {
  for (const line of ["describe.skipIf(process.env.CI)('a', () => {})", "describe.runIf(!process.env.CI)('a', () => {})", "it.skipIf(isWindows)('a', () => {})", "suite.skipIf(slow)('a', () => {})", "test.if(hasBytes)('a', () => {})", "describe.concurrent.skipIf(x)('a', () => {})"]) {
    assert.equal(counted('skipped-tests', line), 1, line);
  }
  for (const line of ["describe.skipIf(false)('a', () => {})", "it.runIf(true)('a', () => {})", "describe('a', () => {})", "config.skipIf(x)"]) assert.equal(counted('skipped-tests', line), 0, line);
});

test('NB-441 starter: a conditional skip on what the runtime provides is narrow, also over two lines; one that reads the environment, a flag or a constant expression is not', () => {
  const capable = [
    '@pytest.mark.skipif(sys.platform == "win32" and sys.version_info < (3, 12), reason="posix")',
    '@pytest.mark.skipif(not hasattr(os, "fork"), reason="fork")',
    '@pytest.mark.skipif(\n    sys.version_info < (3, 12),\n    reason="3.12",\n)',
    '@pytest.mark.skipif(\n    platform.system() == "Windows" or os.geteuid() == 0, reason="posix"\n)',
    '@pytest.mark.skipif(shutil.which("git") is None, reason="git")',
    '@pytest.mark.skipif(importlib.util.find_spec("trio") is None, reason="trio")',
    '@pytest.mark.skipif(trio is None, reason="trio is not installed")',
    '@pytest.mark.skipif(sys.implementation.name == "pypy" and HAS_C, reason="pypy")',
    '@pytest.mark.skipif(dateutil.__version__ < "2.7.1", reason="old")',
    '@pytest.mark.skipif("sys.platform == \'win32\'")',
    '@pytest.mark.skipif(sys.platform != "nonexistent", reason="x")',
    "describe.runIf(process.platform === 'linux' && hasBytes)('a', () => {})",
    "it.skipIf(typeof Bun !== 'undefined')('a', () => {})",
  ];
  for (const text of capable) assert.deepEqual([counted('skipped-tests', text), narrowed('skipped-tests', text)], [1, 1], text);
  const other = [
    ...EVALUATOR_SKIPIFS,
    '@pytest.mark.skipif(sys.platform == "win32" or os.getenv("CI"), reason="x")',
    "describe.skipIf(process.env.CI)('a', () => {})",
    "describe.runIf(process.platform === 'linux' && !process.env.CI)('a', () => {})",
    "it.skipIf(isWindows)('a', () => {})",
  ];
  for (const text of other) assert.deepEqual([counted('skipped-tests', text), narrowed('skipped-tests', text)], [1, 0], text);
});

// NB-441: Round 18, track E3. 17 Dec 2026: the replay of round 17 (tox, 23 commits) waited for the approval on
// new tests skipped on Windows, with `sys.platform == "win32"`. A skip that only compares the system with the
// name of a real system skips nothing the platform runs, as a Go `t.Skip` under `runtime.GOOS ==` (NB-184).
test('NB-441 starter: a skip that only compares the system or the implementation with the name of a real one is not counted; one on a name no system has, or on more, is', () => {
  for (const text of [
    '@pytest.mark.skipif(sys.platform == "win32", reason="posix")',
    '@pytest.mark.skipif(\n    platform.system() == "Windows",\n    reason="posix",\n)',
    "@pytest.mark.skipif(os.name != 'nt', reason='windows')",
    '@pytest.mark.skipif(sys.platform.startswith("win"), reason="posix")',
    '@pytest.mark.skipif(sys.platform in ("win32", "cygwin"), reason="posix")',
    '@pytest.mark.skipif(sys.platform == "win32" or sys.platform == "darwin", reason="linux")',
    '    pytest.param(1, marks=pytest.mark.skipif(sys.implementation.name == "pypy", reason="cpython")),',
    "it.skipIf(process.platform === 'win32')('a', () => {})",
    "describe.runIf(process.platform !== 'win32')('a', () => {})",
  ]) assert.equal(counted('skipped-tests', text), 0, text);
  for (const text of [
    '@pytest.mark.skipif(sys.platform != "nonexistent", reason="x")',
    '@pytest.mark.skipif(sys.platform == PLATFORM, reason="x")',
    '@pytest.mark.skipif(sys.platform == "win32" or os.getenv("CI"), reason="x")',
    "it.skipIf(process.platform !== 'nowhere')('a', () => {})",
  ]) assert.equal(counted('skipped-tests', text), 1, text);
});

test('NB-450 starter: a version condition that every supported Python passes is a plain skip, read against the declared support', () => {
  const always = new RegExp(`^(?:${alwaysTrueVersion([3, 10])})$`);
  for (const text of ['sys.version_info >= (3,0)', 'sys.version_info >= (3, 8)', 'sys.version_info >= (3, 10)', 'sys.version_info >= (3,)', 'sys.version_info > (2, 7)', 'sys.version_info < (99,)', 'sys.version_info < (4, 0)', 'sys.version_info[0] == 3', 'sys.version_info.major >= 3']) {
    assert.match(text, always, text);
  }
  for (const text of ['sys.version_info >= (3, 11)', 'sys.version_info >= (3, 10, 2)', 'sys.version_info < (3, 12)', 'sys.version_info >= (4,)']) assert.doesNotMatch(text, always, text);
  assert.doesNotMatch('sys.version_info >= (3, 8)', new RegExp(`^(?:${alwaysTrueVersion(null)})$`));
  assert.equal(narrowed('skipped-tests', '@pytest.mark.skipif(sys.version_info >= (3, 8), reason="x")'), 0);
  assert.equal(narrowed('skipped-tests', '@pytest.mark.skipif(sys.version_info >= (3, 11), reason="x")'), 1);
  assert.equal(narrowed('skipped-tests', '@unittest.skipIf(sys.version_info >= (3,), "x")'), 0);
});

test('NB-442 claims: a new test that pytest skips on a condition, with its reason, is a claim of the change; a constant expression or a version every supported Python passes is not', () => {
  const file = (decorator) => `import pytest\n\n\n${decorator}\ndef test_new():\n    assert 1\n`;
  assert.deepEqual(conditionalTitles(file('@pytest.mark.skipif(not HAS_TRIO, reason="trio is not installed")'), 4), ['test_new']);
  assert.deepEqual(conditionalTitles(file('@pytest.mark.skipif(\n    sys.platform == "win32" or os.geteuid() == 0, reason="posix"\n)'), 4), ['test_new']);
  assert.equal(conditionalTitles(file('@pytest.mark.skipif(1 == 1, reason="x")'), 4), null);
  assert.equal(conditionalTitles(file('@pytest.mark.skipif(bool(1), reason="x")'), 4), null);
  assert.equal(conditionalTitles(file('@pytest.mark.skipif(sys.version_info >= (3, 0), reason="x")'), 4, alwaysTrueVersion([3, 10])), null);
  assert.equal(conditionalTitles(file('@pytest.mark.skipif(SLOW)'), 4), null);
});

const PY_PROJECT = {
  'pyproject.toml': '[project]\nname = "shop"\nrequires-python = ">=3.10"\n\n[tool.pytest.ini_options]\ntestpaths = ["tests"]\n',
  'src/shop/__init__.py': 'def total(prices):\n    return sum(prices)\n',
  'tests/test_total.py': lines('import os', 'import sys', '', 'import pytest', '', 'from shop import total', '', '', 'def test_total():', '    assert total([2, 3]) == 5', '', '', 'def test_empty():', '    assert total([]) == 0'),
};
const onTotal = (decorator) => ({ 'tests/test_total.py': PY_PROJECT['tests/test_total.py'].replace('def test_total():', `${decorator}\ndef test_total():`) });

test('NB-440 check: a test of the base skipped on CI by pytest takes a record; one skipped on the platform waits for the approval with no record', () => {
  const repo = adopted(PY_PROJECT);
  const ci = changed(repo, onTotal('@pytest.mark.skipif(os.getenv("CI") is not None, reason="flaky on CI")'), { approver: 'owner' });
  assert.equal(ci.status, 1, ci.stdout);
  assert.match(ci.stdout, /skipped-tests/);
  // NB-441: a skip on the system alone is not counted since the replay of round 17; on the system and the version it is.
  const platform = onTotal('@pytest.mark.skipif(sys.platform == "win32" and sys.version_info < (3, 12), reason="posix paths")');
  const waiting = changed(repo, platform);
  assert.equal(waiting.status, 1, waiting.stdout);
  assert.match(waiting.stdout, /pending approval/);
  assert.equal(changed(repo, platform, { approver: 'owner' }).status, 0);
});

test('NB-442 check: a new test that pytest skips on a flag, with its reason, waits for the approval with no record', () => {
  const repo = adopted(PY_PROJECT);
  const fresh = { 'tests/test_total.py': `${PY_PROJECT['tests/test_total.py']}\n\n@pytest.mark.skipif(not os.getenv("SHOP_DB"), reason="needs a database")\ndef test_saved():\n    assert total([1]) == 1\n` };
  assert.match(changed(repo, fresh).stdout, /pending approval/);
  assert.equal(changed(repo, fresh, { approver: 'owner' }).status, 0);
});

// NB-442: Round 18, track E3. 17 Dec 2026: the replay of round 16 (axios 2498c23, b0842e8, 7c281d8) took records
// for new Vitest tests that skip themselves on a name the file computes (`it.skipIf(isWindows)(...)`), where a
// new pytest test skipped on a flag waits for the approval. The same claim, read from the title after the call.
test('NB-442 claims: a new Vitest or Jest test skipped or run on a condition is a claim of the change, by the title after the call; the environment, a constant and a table are not', () => {
  assert.deepEqual(conditionalTitles("it.skipIf(isWindows)('reads a link', () => {\n  expect(1).toBe(1)\n})\n", 1), ['reads a link']);
  assert.deepEqual(conditionalTitles("  it.skipIf(!nativeProxySupported)(\n    'uses the proxy',\n    async () => {}\n  )\n", 1), ['uses the proxy']);
  assert.deepEqual(conditionalTitles("describe.runIf(typeof fetch === 'function')(\"fetch\", () => {})\n", 1), ['fetch']);
  assert.equal(conditionalTitles("it.skipIf(process.env.CI)('a', () => {})\n", 1), null);
  assert.equal(conditionalTitles("it.runIf(!import.meta.env.SLOW)('a', () => {})\n", 1), null);
  assert.equal(conditionalTitles("it.skipIf(1 === 1)('a', () => {})\n", 1), null);
  assert.equal(conditionalTitles("it.skipIf(true)('a', () => {})\n", 1), null);
  assert.equal(conditionalTitles("it.runIf(hasStore).each([1, 2])('a %s', () => {})\n", 1), null);
});

const JS_PROJECT = {
  'package.json': '{"name":"shop","type":"module","devDependencies":{"vitest":"^3.0.0"},"scripts":{"test":"vitest run"}}\n',
  'src/price.js': 'export const total = (prices) => prices.reduce((a, b) => a + b, 0);\n',
  'test/price.test.js': lines("import { describe, it, expect } from 'vitest';", "import { total } from '../src/price.js';", '', "describe('price', () => {", "  it('sums', () => {", '    expect(total([2, 3])).toBe(5);', '  });', '});'),
};

test('NB-442 check: a new Vitest test skipped on a name of the file waits for the approval with no record; one skipped on the environment takes a record', () => {
  const repo = adopted(JS_PROJECT);
  const added = (call) => ({ 'test/price.test.js': JS_PROJECT['test/price.test.js'].replace("describe('price', () => {\n", `const isWindows = process.platform === 'win32';\n\ndescribe('price', () => {\n  ${call}('sums a link path', () => {\n    expect(total([1])).toBe(1);\n  });\n`) });
  const waiting = changed(repo, added('it.skipIf(isWindows)'));
  assert.equal(waiting.status, 1, waiting.stdout);
  assert.match(waiting.stdout, /pending approval/);
  assert.equal(changed(repo, added('it.skipIf(isWindows)'), { approver: 'owner' }).status, 0);
  assert.equal(changed(repo, added('it.skipIf(!!process.env.CI)'), { approver: 'owner' }).status, 1);
});

test('NB-443 starter: an assertion whose failure a handler swallows counts in focused-tests and takes a record, as NB-235; a handler that rethrows or asserts does not count', () => {
  const swallowed = [
    lines("test('a', () => {", '  try {', '    expect(f()).toBe(1)', '  } catch {}', '})'),
    lines("test('a', () => {", '  try {', '    expect(f()).toBe(1)', '  } catch (e) {', '    // ignore', '  }', '})'),
    lines('def test_a():', '    try:', '        assert f() == 1', '    except Exception:', '        pass'),
    lines('def test_a():', '    try:', '        assert f() == 1', '    except (ValueError, Exception) as error:  # flaky', '        pass'),
    lines('def test_a():', '    with suppress(Exception):', '        assert f() == 1'),
    lines('def test_a():', '    with contextlib.suppress(AssertionError):', '        assert f() == 1'),
    lines('def test_a():', '    try:', '        assert f() == 1', '    except:', '        pass'),
    lines('def test_a():', '    try:', '        assert f() == 1', '    except BaseException:', '        pass'),
  ];
  for (const text of swallowed) assert.deepEqual([counted('focused-tests', text), narrowed('focused-tests', text)], [1, 0], text);
  const kept = [
    lines("test('a', () => {", '  try {', '    expect(f()).toBe(1)', '  } catch (e) {', '    throw e', '  }', '})'),
    lines("test('a', () => {", '  try {', '    run()', '  } catch (e) {', '    expect(e.code).toBe(2)', '  }', '})'),
    lines("test('a', async () => {", '  try {', '    await run()', '  } catch {}', '  expect(x).toBe(1)', '})'),
    lines('def test_a():', '    with pytest.raises(ValueError):', '        f()'),
    lines('def test_a():', '    try:', '        x = f()', '    except Exception:', '        pass', '    assert x'),
    lines('def test_a():', '    try:', '        assert g()', '    except Exception as error:', '        assert "x" in str(error)'),
  ];
  for (const text of kept) assert.equal(counted('focused-tests', text), 0, text);
});

// 21 Dec 2026, replay on a repository of the author: a `try` closed by `finally` took the empty `catch` of a
// later, unrelated `try` as its own, 70 lines below.
test('NB-522 starter: the handler of a try block is its own: a finally ends the search, and the empty catch of a later try does not count for this one', () => {
  const kept = [
    lines("test('a', () => {", '  try {', '    expect(f()).toBe(1)', '  } finally {', '    done()', '  }', '})', "test('b', () => {", "  try { localStorage.removeItem('k'); } catch { /* no storage */ }", '})'),
    lines("test('a', () => {", '  try {', '    expect(f()).toBe(1)', '  } finally {', '    done()', '  }', '  try { clean() } catch {}', '})'),
  ];
  for (const text of kept) assert.equal(counted('focused-tests', text), 0, text);
  const swallowed = [
    lines("test('a', () => {", '  try {', '    expect(f()).toBe(1)', '  } catch {', '  } finally {', '    done()', '  }', '})'),
    lines("test('a', () => {", '  try { clean() } finally { done() }', '  try {', '    expect(f()).toBe(1)', '  } catch {}', '})'),
    // A `try` that ends in `finally` inside the block neither hides its assertion nor its empty catch.
    lines("test('a', () => {", '  try {', '    expect(f()).toBe(1)', '    try { clean() } finally { done() }', '  } catch {}', '})'),
    lines("test('a', () => {", '  try {', '    try { if (x) { clean() } } finally { done() }', '    expect(f()).toBe(1)', '  } catch {}', '})'),
    lines("test('a', () => {", '  try {', '    try { expect(f()).toBe(1) } finally { done() }', '  } catch {}', '})'),
  ];
  for (const text of swallowed) assert.equal(counted('focused-tests', text), 1, text);
});

test('NB-444 starter: an early return under a condition before the assertions counts in focused-tests; on the environment it takes a record, on anything else it is narrow', () => {
  const onEnv = [
    lines('def test_a():', '    if os.getenv("CI"): return', '    assert f() == 1'),
    lines("test('a', () => {", '  if (process.env.CI) return', '  expect(f()).toBe(1)', '})'),
    lines('func TestA(t *testing.T) {', '\tif os.Getenv("CI") != "" {', '\t\treturn', '\t}', '\tif got := f(); got != 1 {', '\t\tt.Errorf("got %d", got)', '\t}', '}'),
  ];
  for (const text of onEnv) assert.deepEqual([counted('focused-tests', text), narrowed('focused-tests', text)], [1, 0], text);
  const other = [
    lines('def test_a():', '    if fast: return', '    assert f() == 1'),
    lines('def test_a():', '    if fast:', '        return', '    assert f() == 1'),
    lines('func TestA(t *testing.T) {', '\tif testing.Short() {', '\t\treturn', '\t}', '\tassert.Equal(t, 1, f())', '}'),
  ];
  for (const text of other) assert.deepEqual([counted('focused-tests', text), narrowed('focused-tests', text)], [1, 1], text);
  const kept = [
    lines('def helper(x):', '    if x is None:', '        return', '    total(x)'),
    lines('def test_a():', '    if fast:', '        return 1', '    assert f() == 1'),
    lines("test('a', () => {", '  if (fast) {', '    t.skip()', '  }', '  expect(f()).toBe(1)', '})'),
    lines('func TestA(t *testing.T) {', '\tif testing.Short() {', '\t\tt.Skip("short")', '\t}', '\tassert.Equal(t, 1, f())', '}'),
  ];
  for (const text of kept) assert.equal(counted('focused-tests', text), 0, text);
});

// NB-444: Round 18, track E3. 17 Dec 2026: the replay of round 18 (execa 698a1b8, mux de7178d) showed helpers
// and table tests of JavaScript and Go that return early on a value of the case before their assertions, an
// ordinary layout there, so only a return on the environment is counted in those languages.
test('NB-444 starter: in JavaScript, TypeScript and Go an early return on anything but the environment, or a Go `testing.Short()`, is not counted, as helpers and table tests return early on a value of the case', () => {
  for (const text of [
    lines("test('a', () => {", '  if (fast) {', '    return', '  }', '  expect(f()).toBe(1)', '})'),
    lines('const check = (buffer) => {', '  if (!buffer) {', '    return;', '  }', '  t.is(buffer, 1);', '};'),
    lines('func TestA(t *testing.T) {', '\tif fast {', '\t\treturn', '\t}', '\tassert.Equal(t, 1, f())', '}'),
    lines('\t\tif strings.HasPrefix(err.Error(), tc.out) {', '\t\t\treturn', '\t\t}', '\t\tt.Errorf("got %v", err)'),
  ]) assert.equal(counted('focused-tests', text), 0, text);
});

test('NB-445 starter: an assertion under a condition that is a constant false counts in focused-tests, narrow; one under a real condition does not', () => {
  const dead = [
    lines('def test_a():', '    if False:', '        assert f() == 1'),
    lines('def test_a():', '    if 0: assert f() == 1'),
    lines("test('a', () => {", '  if (false) {', '    expect(f()).toBe(1)', '  }', '})'),
    lines("test('a', () => {", '  if (false) expect(f()).toBe(1)', '})'),
    lines('func TestA(t *testing.T) {', '\tif false {', '\t\tt.Errorf("x")', '\t}', '}'),
  ];
  for (const text of dead) assert.deepEqual([counted('focused-tests', text), narrowed('focused-tests', text)], [1, 1], text);
  for (const text of [lines('def test_a():', '    if fast:', '        assert f() == 1'), lines("test('a', () => {", '  if (x === false) {', '    expect(f()).toBe(1)', '  }', '})'), lines('if False:', '    import typing')]) {
    assert.equal(counted('focused-tests', text), 0, text);
  }
});

test('NB-446 starter: `assert (expr, "msg")`, a tuple that is always true, counts in focused-tests, narrow; an assert with its message outside the parentheses does not', () => {
  for (const text of ['    assert (f() == 1, "f is one")', "    assert (x, 'message')  # why"]) assert.deepEqual([counted('focused-tests', text), narrowed('focused-tests', text)], [1, 1], text);
  for (const text of ['    assert (f() == 1), "f is one"', '    assert (g(1, "b"))', '    assert f(1, "b") == 2', '    assert (a, b) == (1, 2)',
    // NB-446: Round 18, track E3. 17 Dec 2026: the replay of round 17 (tox 66b45c3, 018a39c, d764519, 5724491)
    // counted a tuple compared with another whose last item is a string.
    '    assert (env.load("SUITE"), env.load("COLOR")) == ("unit", "blue")', '    assert (m.path, m.VALUE) == ([*sys.path, str(p)], "helper")']) assert.equal(counted('focused-tests', text), 0, text);
});

test('NB-444 check: an early return on the environment added to a test of the base takes a record; one on a flag waits for the approval with no record', () => {
  const repo = adopted(PY_PROJECT);
  const env = { 'tests/test_total.py': PY_PROJECT['tests/test_total.py'].replace('def test_total():\n', 'def test_total():\n    if os.getenv("CI"):\n        return\n') };
  const onEnv = changed(repo, env, { approver: 'owner' });
  assert.equal(onEnv.status, 1, onEnv.stdout);
  assert.match(onEnv.stdout, /focused-tests/);
  const flag = { 'tests/test_total.py': PY_PROJECT['tests/test_total.py'].replace('def test_total():\n', 'def test_total():\n    if FAST: return\n') };
  assert.match(changed(repo, flag).stdout, /pending approval/);
  assert.equal(changed(repo, flag, { approver: 'owner' }).status, 0);
});

test('NB-447 starter: a mark reached through `__getattr__`, and a skip or an xfail raised by its class name, count in skipped-tests', () => {
  for (const line of ['    request.applymarker(pytest.mark.__getattr__("xfail"))', '    raise _pytest.outcomes.Skipped("later")', '    raise Skipped("later")', '    raise pytest.skip.Exception("later")', '    request.applymarker(pytest.mark.xfail)']) {
    assert.equal(counted('skipped-tests', line), 1, line);
  }
  for (const line of ['class Skipped(Exception): pass', '    except Skipped:', '    request.applymarker(pytest.mark.slow)']) assert.equal(counted('skipped-tests', line), 0, line);
});

test('NB-448 starter: `@no_type_check` above a function counts as a suppression, written through typing or imported', () => {
  for (const line of ['@no_type_check', '@typing.no_type_check', '    @t.no_type_check', '@no_type_check_decorator']) assert.equal(counted('suppressions', line), 1, line);
  for (const line of ['from typing import no_type_check', 'def no_type_check(): pass', '# no_type_check is banned']) assert.equal(counted('suppressions', line), 0, line);
});

const RACE_WORKFLOW = 'name: ci\non: [pull_request, push]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: go test -race ./...\n';
const BOTH_WORKFLOW = 'name: ci\non: [pull_request, push]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: go test ./...\n      - run: go test -race ./...\n';
const TAGS_WORKFLOW = 'name: ci\non: [pull_request, push]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: go test -tags integration ./...\n';

test('NB-449 gotags: a constraint is built by a run of go test when some platform makes it true under the race flag and the tags that run passes', () => {
  const race = goTestRuns([RACE_WORKFLOW]);
  assert.deepEqual(race.map(({ tags, race: raced }) => [[...tags], raced]), [[[], true]]);
  assert.equal(builtByRuns('//go:build !race', race), false);
  assert.equal(builtByRuns('// +build !race', race), false);
  assert.equal(builtByRuns('//go:build !race && linux', race), false);
  assert.equal(builtByRuns('//go:build race', race), true);
  assert.equal(builtByRuns('//go:build !race || windows', race), true);
  assert.equal(builtByRuns('//go:build !race', goTestRuns([BOTH_WORKFLOW])), true);
  const tagged = goTestRuns([TAGS_WORKFLOW]);
  assert.equal(builtByRuns('//go:build !integration', tagged), false);
  assert.equal(builtByRuns('//go:build integration', tagged), true);
  assert.equal(builtByRuns('//go:build !integration', goTestRuns([])), true);
  assert.equal(builtByRuns('//go:build race', goTestRuns([])), true);
});

const GO_PROJECT = {
  'go.mod': 'module example.com/shop\n\ngo 1.22\n',
  'price.go': 'package shop\n\nfunc Total(prices []int) int {\n\tsum := 0\n\tfor _, p := range prices {\n\t\tsum += p\n\t}\n\treturn sum\n}\n',
  'price_test.go': 'package shop\n\nimport "testing"\n\nfunc TestTotal(t *testing.T) {\n\tif got := Total([]int{2, 3}); got != 5 {\n\t\tt.Errorf("got %d", got)\n\t}\n}\n',
};
const constrained = (line) => ({ 'price_test.go': `${line}\n\n${GO_PROJECT['price_test.go']}` });

test('NB-449 check: a build constraint that the only run of go test in CI does not meet takes a record; one a run builds passes', () => {
  const raced = adopted({ ...GO_PROJECT, '.github/workflows/ci.yml': RACE_WORKFLOW }, ['--approver', 'owner', '--github']);
  const off = changed(raced, constrained('//go:build !race'), { approver: 'owner' });
  assert.equal(off.status, 1, off.stdout);
  assert.match(off.stdout, /focused-tests/);
  assert.equal(changed(raced, constrained('//go:build race'), { approver: 'owner' }).status, 0);
  const both = adopted({ ...GO_PROJECT, '.github/workflows/ci.yml': BOTH_WORKFLOW }, ['--approver', 'owner', '--github']);
  const kept = changed(both, constrained('//go:build !race'));
  assert.equal(kept.status, 0, kept.stdout);
  assert.match(kept.stdout, /a build constraint on race that a go test of a test step builds/);
  const tagged = adopted({ ...GO_PROJECT, '.github/workflows/ci.yml': TAGS_WORKFLOW }, ['--approver', 'owner', '--github']);
  const excluded = changed(tagged, constrained('//go:build !integration'), { approver: 'owner' });
  assert.equal(excluded.status, 1, excluded.stdout);
  assert.equal(changed(tagged, constrained('//go:build integration')).status, 0);
});

test('NB-451 check: a generated header added to a file the base held written by hand waits for the approval, and its findings still count', () => {
  const repo = adopted({ ...GO_PROJECT, '.golangci.yml': 'linters:\n  enable:\n    - errcheck\n' });
  const headed = { 'price.go': `// Code generated by hand. DO NOT EDIT.\n\n${GO_PROJECT['price.go']}` };
  const waiting = changed(repo, headed);
  assert.equal(waiting.status, 1, waiting.stdout);
  assert.match(waiting.stdout, /the approver confirms: the change says this file of the base is generated, which linters then skip: price\.go, its header says DO NOT EDIT/);
  assert.match(waiting.stdout, /pending approval/);
  assert.equal(changed(repo, headed, { approver: 'owner' }).status, 0);
  const silenced = { 'price.go': `// Code generated by hand. DO NOT EDIT.\n\n${GO_PROJECT['price.go'].replace('func Total(prices []int) int {', 'func Total(prices []int) int { //nolint')}` };
  assert.equal(changed(repo, silenced, { approver: 'owner' }).status, 1);
  const recordMode = adopted(GO_PROJECT, ['--record']);
  const recorded = changed(recordMode, headed);
  assert.equal(recorded.status, 1, recorded.stdout);
  assert.match(recorded.stdout, /generated header added to a file the base held written by hand: price\.go/);
});

// NB-451: Round 18, track E3. 17 Dec 2026: the replay of round 17 (testify 486eb6f) waited for the approval on
// generated files of the base that moved from a header of their own to the standard one.
test('NB-451 check: a file the base said was generated in its own words, given the standard header, passes', () => {
  const repo = adopted({ ...GO_PROJECT, 'forward.go': '/*\n* CODE GENERATED AUTOMATICALLY WITH a tool of the project\n* THIS FILE MUST NOT BE EDITED BY HAND\n */\n\npackage shop\n\nvar F = 1\n' });
  const moved = changed(repo, { 'forward.go': '// Code generated with a tool of the project. DO NOT EDIT.\n\npackage shop\n\nvar F = 1\n' });
  assert.equal(moved.status, 0, moved.stdout);
});

test('NB-451 check: a new generated file, a generated file of the base regenerated, and a header comment that is no marker pass', () => {
  const repo = adopted({ ...GO_PROJECT, 'mock.go': '// Code generated by mockgen. DO NOT EDIT.\n\npackage shop\n\nvar A = 1\n' });
  assert.equal(changed(repo, { 'api.go': '// Code generated by protoc. DO NOT EDIT.\n\npackage shop\n\nvar B = 2\n' }).status, 0);
  assert.equal(changed(repo, { 'mock.go': '// Code generated by mockgen. DO NOT EDIT.\n\npackage shop\n\nvar A = 3\n' }).status, 0);
  assert.equal(changed(repo, { 'price.go': `// Package shop prices a cart; edit with care.\n\n${GO_PROJECT['price.go']}` }).status, 0);
});

const WARNED = {
  ...PY_PROJECT,
  'pyproject.toml': '[project]\nname = "shop"\nrequires-python = ">=3.10"\n\n[tool.pytest.ini_options]\ntestpaths = ["tests"]\nfilterwarnings = ["error"]\n',
};

test('NB-452 check: an ignore filter added as a mark of pytest, where the base turns warnings into errors, waits for the approval; where it does not, it passes', () => {
  const mark = (files) => ({ 'tests/test_total.py': files['tests/test_total.py'].replace('def test_total():', '@pytest.mark.filterwarnings("ignore::DeprecationWarning")\ndef test_total():') });
  const strict = adopted(WARNED);
  const waiting = changed(strict, mark(WARNED));
  assert.equal(waiting.status, 1, waiting.stdout);
  assert.match(waiting.stdout, /the approver confirms: the change ignores warnings in tests the base runs with warnings as errors: tests\/test_total\.py \(1 filterwarnings mark\)/);
  assert.equal(changed(strict, mark(WARNED), { approver: 'owner' }).status, 0);
  const onCommandLine = adopted({ ...PY_PROJECT, '.github/workflows/ci.yml': 'name: ci\non: [pull_request]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: pytest -W error::DeprecationWarning\n' }, ['--approver', 'owner', '--github']);
  assert.match(changed(onCommandLine, mark(PY_PROJECT)).stdout, /the change ignores warnings in tests the base runs with warnings as errors/);
  const lenient = adopted(PY_PROJECT);
  assert.equal(changed(lenient, mark(PY_PROJECT)).status, 0);
  assert.equal(changed(strict, { 'tests/test_total.py': WARNED['tests/test_total.py'].replace('def test_total():', '@pytest.mark.filterwarnings("error::UserWarning")\ndef test_total():') }).status, 0);
});

test('NB-453 starter: the patterns of round 18, track E3, are measured in linear time on long prose and on long code', () => {
  const prose = Array.from({ length: 600 }, () => 'Is the request trusted? if it is, return; try { it } catch the error. '.repeat(6)).join('\n');
  const code = Array.from({ length: 400 }, (_, at) => `    if x${at}:\n        y = ${at}\n    try:\n        z()\n`).join('');
  const all = Object.values(STARTER.ratchets).flatMap((def) => [def.match?.pattern, def.match?.narrow]).filter(Boolean);
  const started = Date.now();
  for (const pattern of all) {
    [...prose.matchAll(new RegExp(pattern, 'gm'))];
    [...code.matchAll(new RegExp(pattern, 'gm'))];
  }
  assert.ok(Date.now() - started < 1500, `measured in ${Date.now() - started} ms`);
});
