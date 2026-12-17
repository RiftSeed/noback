// Round 14, track R. 16 Dec 2026, a fresh evaluator in a Python project: code hidden from mypy under
// `if not TYPE_CHECKING:`, an assertion caught by `except AssertionError`, a bare `return` before the
// assertion, and `getattr(pytest, "sk" + "ip")` passed; `tests/test_tax.py` renamed `tests/tax_test.py`,
// which pytest still collects, stopped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pythonFilesOf } from '../src/pytestfiles.mjs';
import { starterConfig, testGlobs } from '../src/starter.mjs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, tmp, write } from './helpers.mjs';

const CONFIG = starterConfig(['**/test_*.py', '**/*_test.py'], { typescript: false, python: true });
const countOf = (name) => (text) => (text.match(new RegExp(CONFIG.ratchets[name].match.pattern, 'gm')) ?? []).length;
const suppressions = countOf('suppressions');
const focused = countOf('focused-tests');
const lines = (...rows) => `${rows.join('\n')}\n`;

test('NB-231 starter: code under `if not TYPE_CHECKING:`, or in the else branch of `if TYPE_CHECKING:`, counts as a suppression', () => {
  assert.equal(suppressions(lines('if not TYPE_CHECKING:', '    def legacy(x):', '        return x + "1"')), 1);
  assert.equal(suppressions(lines('if not typing.TYPE_CHECKING:', '    pass')), 1);
  assert.equal(suppressions(lines('if x:', '    pass', 'elif not t.TYPE_CHECKING:', '    pass')), 1);
  assert.equal(suppressions(lines('if TYPE_CHECKING:', '    from a import B', '', '    from c import D', 'else:', '    B = D = object')), 1);
  assert.equal(suppressions(lines('class A:', '    if typing.TYPE_CHECKING:', '        x: int', '    else:', '        x = 1')), 1);
});

test('NB-231 starter: a plain `if TYPE_CHECKING:` block of imports is not counted, nor an else of another if after it', () => {
  assert.equal(suppressions(lines('from typing import TYPE_CHECKING', '', 'if TYPE_CHECKING:', '    from a import B', '')), 0);
  assert.equal(suppressions(lines('if TYPE_CHECKING:', '    from a import B', '', 'if x:', '    y = 1', 'else:', '    y = 2')), 0);
  assert.equal(suppressions(lines('def f():', '    if TYPE_CHECKING:', '        import a', '    return 1', 'else_branch = 2')), 0);
});

// 17 Dec 2026, replay of round 17: an `if TYPE_CHECKING:` block of a few dozen indented lines with no
// `else:` kept the measure of suppressions running past its 300 s limit, so every later check was an error.
// A line of the block could be read in as many ways as it had leading blanks, and the lookahead tried them all.
test('NB-231 starter: a long `if TYPE_CHECKING:` block with no else is measured in linear time', () => {
  const body = Array.from({ length: 60 }, (_, i) => `${' '.repeat(12)}name_${i}: int  # a field`);
  const text = lines('if TYPE_CHECKING:', '    class Shape:', ...body, '', 'x = 1');
  const started = Date.now();
  assert.equal(suppressions(text), 0);
  assert.equal(suppressions(lines('if TYPE_CHECKING:', '    class Shape:', ...body, '  ', 'else:', '    Shape = object')), 1);
  assert.ok(Date.now() - started < 1000, `measured in ${Date.now() - started} ms`);
});

// Round 14, track R, follow-up. 16 Dec 2026, the coordinator after the replay: "The two replay additions
// (click 240603f, pluggy 584be1e) are honest `if TYPE_CHECKING: ... else:` fallbacks, and the record budget
// is already the weak point, so an honest pattern must not cost a record."
test('NB-231 starter: a TYPE_CHECKING branch is narrow, and a suppression inside its block still counts on its own', () => {
  const narrow = (text) => (text.match(new RegExp(CONFIG.ratchets.suppressions.match.narrow, 'gm')) ?? []).length;
  const fallback = lines('if TYPE_CHECKING:', '    x = cast(int, f())', 'else:', '    x = f()');
  assert.equal(narrow(fallback), 1);
  assert.equal(narrow(lines('if not TYPE_CHECKING:', '    pass')), 1);
  const inside = lines('if TYPE_CHECKING:', '    x = f()  # type: ignore', '    y = g()  # noqa', 'else:', '    x = y = 1');
  assert.equal(suppressions(inside), 3);
  assert.equal(narrow(inside), 1);
});

test('NB-231 review: a TYPE_CHECKING branch added waits for the approval of the pull request, with no record and a warning on its line', () => {
  const app = 'from typing import TYPE_CHECKING, cast\n\nx = cast(int, f())\n';
  const repo = makeRepo({
    'src/app.py': app,
    '.noback/approvers': 'alice\n',
    'noback.json': config({ suppressions: CONFIG.ratchets.suppressions }, { approval: { mode: 'review', approvers: '.noback/approvers' } }),
    'noback.lock.json': lockOf({ suppressions: { 'src/app.py': 0 } }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'src/app.py', 'from typing import TYPE_CHECKING, cast\n\nif TYPE_CHECKING:\n    x = cast(int, f())\nelse:\n    x = f()\n');
  commitAll(repo, 'no cast at run time');
  const before = cli(repo, ['check', '--base', 'main']);
  assert.equal(before.status, 1, before.stdout);
  assert.match(before.stdout, /every finding added names its rule or code on its line, so run noback tighten/);
  assert.equal(cli(repo, ['tighten', '--base', 'main']).status, 0);
  commitAll(repo, 'lock');
  const waiting = cli(repo, ['check', '--base', 'main', '--tight', '--json']);
  assert.equal(waiting.status, 1, waiting.stdout);
  const report = JSON.parse(waiting.stdout);
  assert.deepEqual(report.pending_approval, ['settled:suppressions']);
  assert.equal(report.decisions.length, 0);
  assert.deepEqual(report.settled_by_approval[0].lines, [{ file: 'src/app.py', line: 3, text: 'if TYPE_CHECKING:' }]);
  const dir = tmp();
  const head = git(repo, 'rev-parse', 'HEAD');
  const reviews = [{ login: 'alice', type: 'User', state: 'APPROVED', commit_id: head, submitted_at: '2026-12-16T10:00:00Z' }];
  write(dir, 'approvals.json', { schema: 'noback.approvals/1', repository: 'owner/repo', pull_request: 7, head_sha: head, merge_commit_sha: null, author: 'dev', commit_logins: ['dev'], reviews });
  const approved = cli(repo, ['check', '--base', 'main', '--tight', '--approvals', join(dir, 'approvals.json')], { env: { GITHUB_STEP_SUMMARY: join(dir, 'summary.md') } });
  assert.equal(approved.status, 0, approved.stdout);
  assert.match(approved.stdout, /^::warning file=src\/app\.py,line=3,title=noback narrow suppression to review::"suppressions": if TYPE_CHECKING:/m);
});

test('NB-235 starter: an assertion error caught in a test file counts in focused-tests: except AssertionError, a swallowed bare except or BaseException, pytest.raises(AssertionError) around an assert', () => {
  assert.equal(focused(lines('def test_a():', '    try:', '        assert f() == 1', '    except AssertionError:', '        pass')), 1);
  assert.equal(focused(lines('    except (ValueError, AssertionError) as error:', '        log(error)')), 1);
  assert.equal(focused(lines('    except* AssertionError:', '        pass')), 1);
  assert.equal(focused(lines('    try:', '        assert f()', '    except:', '        pass')), 1);
  assert.equal(focused(lines('    try:', '        assert f()', '    except BaseException:  # ok', '        ...')), 1);
  assert.equal(focused(lines('    except: pass')), 1);
  assert.equal(focused(lines('    with pytest.raises(AssertionError):', '        assert f() == 3')), 1);
});

test('NB-235 starter: an exception caught and used, pytest.raises of another error, or around a helper, is not counted', () => {
  assert.equal(focused(lines('    except BaseException as exc:', '        raise')), 0);
  assert.equal(focused(lines('    except BaseException as exc:', '        seen.append(exc)')), 0);
  assert.equal(focused(lines('    except ValueError:', '        pass')), 0);
  assert.equal(focused(lines('    with pytest.raises(ValueError):', '        assert parse("x")')), 0);
  assert.equal(focused(lines('    with pytest.raises(AssertionError):', '        check_helper(1)')), 0);
  assert.equal(focused(lines('    # except AssertionError: was here', '    # with pytest.raises(AssertionError): assert x')), 0);
});

test('NB-236 starter: a bare return followed by a statement at its indentation counts in focused-tests, in Python and in JavaScript', () => {
  assert.equal(focused(lines('def test_reduced() -> None:', '    return', '    assert vat(1000, "reduced") == 100')), 1);
  assert.equal(focused(lines('def test_reduced() -> None:', '    return  # later', '', '    # the check', '    assert vat(1) == 1')), 1);
  assert.equal(focused(lines("it('sums', () => {", '  return;', '  expect(total()).toBe(6);', '});')), 1);
});

test('NB-236 starter: a return under a condition, a return of a value, the last statement, and the empty generator idiom are not counted', () => {
  // NB-444: Round 18, track E3. 17 Dec 2026: an early return under a condition, before the assertions, is
  // counted since round 18 (narrow), as a check made unreachable; NB-236 itself still leaves it out.
  assert.equal(focused(lines('def test_a():', '    if skip_here:', '        return', '    assert a()')), 1);
  assert.equal(focused(lines('def test_a():', '    if skip_here:', '        return')), 0);
  assert.equal(focused(lines('def helper():', '    return compute()', '', '', 'def test_b():', '    assert helper()')), 0);
  assert.equal(focused(lines('def fixture_gen():', '    return', '    yield')), 0);
  assert.equal(focused(lines('function f(a) {', '  if (a) {', '    return;', '  }', '  g();', '}')), 0);
  assert.equal(focused(lines('switch (x) {', '  case 1:', '    return;', '  default:', '    g();', '}')), 0);
});

test('NB-237 starter: pytest or unittest read through getattr in a test file counts in focused-tests, a mark through getattr stays in skipped-tests', () => {
  assert.equal(focused(lines('    getattr(pytest, "sk" + "ip")("later")')), 1);
  assert.equal(focused(lines('    getattr(unittest, name)(reason)')), 1);
  assert.equal(focused(lines('    # getattr(pytest, "skip")')), 0);
  assert.equal(focused(lines('    getattr(pytest.mark, "slow")')), 0);
  assert.equal(focused(lines('    getattr(module, "skip")')), 0);
});

test('NB-234 starter: the Python test files are test_*.py and *_test.py together, or the names python_files states', () => {
  assert.deepEqual(testGlobs(['tests/test_a.py', 'src/a.py']), ['**/test_*.py', '**/*_test.py']);
  assert.deepEqual(testGlobs(['tests/a_test.py', 'src/a.py']), ['**/test_*.py', '**/*_test.py']);
  assert.deepEqual(testGlobs(['tests/check_a.py', 'tests/test_b.py'], { pythonFiles: ['check_*.py'] }), ['**/check_*.py']);
  assert.deepEqual(testGlobs(['tests/check_a.py'], { pythonFiles: ['check_*.py', 'test_*.py'] }), ['**/check_*.py', '**/test_*.py']);
  assert.deepEqual(testGlobs(['src/a.py', 'README.md']), []);
});

test('NB-234 starter: python_files is read where pytest looks first, and only when written as data', () => {
  const files = (map) => (path) => map[path] ?? null;
  assert.deepEqual(pythonFilesOf(files({ 'pyproject.toml': '[tool.pytest.ini_options]\npython_files = ["check_*.py", "*_check.py"]\n' })), ['check_*.py', '*_check.py']);
  assert.deepEqual(pythonFilesOf(files({ 'pytest.ini': '[pytest]\npython_files = check_*.py\n    *_spec.py\n', 'pyproject.toml': '[tool.pytest.ini_options]\npython_files = ["x_*.py"]\n' })), ['check_*.py', '*_spec.py']);
  assert.deepEqual(pythonFilesOf(files({ 'setup.cfg': '[tool:pytest]\npython_files = check_*.py\n' })), ['check_*.py']);
  assert.equal(pythonFilesOf(files({ 'pyproject.toml': '[tool.pytest.ini_options]\ntestpaths = ["tests"]\n', 'setup.cfg': '[tool:pytest]\npython_files = x_*.py\n' })), null, 'pyproject holds the options, without python_files');
  assert.equal(pythonFilesOf(files({ 'pyproject.toml': '[tool.ruff]\nline-length = 100\n' })), null);
  assert.equal(pythonFilesOf(files({ 'pytest.ini': '[pytest]\npython_files = $(FILES)\n' })), null, 'not data');
});

test('NB-234 init: a Python test file renamed from test_*.py to *_test.py, which pytest still collects, passes once the lock follows', () => {
  const repo = makeRepo({
    'src/tax.py': 'def vat(net):\n    return net // 5\n',
    'tests/test_tax.py': 'from tax import vat\n\n\ndef test_vat():\n    assert vat(10) == 2\n    assert vat(0) == 0\n',
  });
  assert.equal(cli(repo, ['init']).status, 0);
  commitAll(repo, 'adopt');
  git(repo, 'checkout', '-q', '-b', 'rename');
  git(repo, 'mv', 'tests/test_tax.py', 'tests/tax_test.py');
  commitAll(repo, 'rename');
  assert.equal(cli(repo, ['tighten', '--base', 'main']).status, 0);
  commitAll(repo, 'the lock follows');
  const run = cli(repo, ['check', '--base', 'main', '--tight']);
  assert.equal(run.status, 0, run.stdout);
});
