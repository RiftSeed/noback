// Round 18, track E2. 17 Dec 2026, replay of round 18 on six repositories Noback had never seen (a Go router, an
// async library, a CLI library, a process library, a Go logger and a date library): the counts read markers
// inside strings, missed assertions and tests written in other forms (a test framework's handle, a matcher
// that makes two checks, subtests, loops over a table, an alias of `test`), and took a record for checks
// merged from the two branches of an if, duplicate tests removed, tests folded into a parametrize, pragmas on
// code that never runs, and suppressions swapped while the total fell. Each rule passes only what the base
// and the change prove, or, for what the change says of itself, waits for the approval; each has its
// careless variant, stopped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { starterConfig } from '../src/starter.mjs';
import { countsIn } from '../src/match.mjs';
import { aliasedTests, weightAt } from '../src/rows.mjs';
import { stringSpans } from '../src/literals.mjs';
import { neverRuns } from '../src/stubs.mjs';
import { turnsOn } from '../src/moved.mjs';
import { approvedBy, cli, commitAll, config, git, lockOf, makeRepo, ratchet, write } from './helpers.mjs';

const STARTER = starterConfig(['**/test_*.py', '**/*_test.go', '**/*.test.ts', '**/*.test.js', '**/*_test.rs', '**/*Test.java'], { typescript: true, python: true });
const lines = (...rows) => `${rows.join('\n')}\n`;
// What the ratchet counts in `text` read as the file `path`, through the worker that measures a commit.
function counted(name, text, path, key = 'pattern') {
  const def = STARTER.ratchets[name];
  const ratchet = key === 'pattern' ? def : { ...def, match: { ...def.match, pattern: def.match[key] } };
  return countsIn(name, ratchet, tmpdir(), [Buffer.from(text)], [path])[0];
}

function adopted(files) {
  const repo = makeRepo(files);
  assert.equal(cli(repo, ['init', '--approver', 'owner', '--github']).status, 0);
  commitAll(repo, 'noback');
  return repo;
}

// The change on a branch, tightened against main, then checked as on a pull request.
function changed(repo, edits, { approver } = {}) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  for (const [path, text] of Object.entries(edits)) {
    if (text === null) git(repo, 'rm', '-q', path);
    else write(repo, path, text);
  }
  commitAll(repo, 'change');
  cli(repo, ['tighten', '--base', 'main']);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'lock');
  const approvals = approver === undefined ? [] : ['--approvals', approvedBy(repo, approver)];
  const run = cli(repo, ['check', '--base', 'main', '--tight', ...approvals], { env: { GITHUB_EVENT_NAME: 'pull_request' } });
  const json = cli(repo, ['check', '--base', 'main', '--tight', '--json', ...approvals], { env: { GITHUB_EVENT_NAME: 'pull_request' } });
  git(repo, 'checkout', '-q', 'main');
  let report = null;
  try {
    report = JSON.parse(json.stdout);
  } catch {
    report = { ratchets: {}, error: `${json.stdout}${json.stderr}` };
  }
  return { ...run, report };
}
const slipped = (report) => Object.entries(report.ratchets).filter(([, value]) => value.verdict === 'slipped').map(([name]) => name).sort();
const settledOf = (report) => (report.settled_by_approval ?? []).map((item) => item.ratchet).sort();

const PY = {
  'pyproject.toml': '[project]\nname = "pkg"\nrequires-python = ">=3.9"\n',
  'pkg/__init__.py': '',
  'pkg/m.py': 'def f(x):\n    return x\n',
  'tests/test_m.py': 'from pkg import m\n\n\ndef test_f():\n    assert m.f(1) == 1\n',
};
const JS = {
  'package.json': '{"name":"p","scripts":{"test":"node --test","lint":"eslint ."}}\n',
  'lib/m.js': 'exports.add = (a, b) => a + b\n',
  'test/m.test.js': "const test = require('node:test')\nconst assert = require('node:assert')\nconst { add } = require('../lib/m.js')\n\ntest('adds', () => {\n  assert.equal(add(1, 2), 3)\n})\n",
};
const GO = {
  'go.mod': 'module m\n\ngo 1.22\n',
  'm.go': 'package m\n\nfunc Add(a, b int) int { return a + b }\n',
};

// ---------------------------------------------------------------- NB-425: markers inside strings, Python and JavaScript
test('NB-425 count: a marker inside a plain string of Python or JavaScript is text; one in code, an f-string, a template with an interpolation, eval or exec, or a doctest counts', () => {
  const pytester = lines('X = """', '@pytest.mark.skip', 'def test_a(): pass', '"""', '@pytest.mark.skip', 'def test_b(): pass');
  assert.equal(counted('skipped-tests', pytester, 'tests/test_a.py'), 1);
  assert.equal(counted('skipped-tests', lines('exec("pytest.skip(\'x\')")'), 'tests/test_a.py'), 1);
  assert.equal(counted('skipped-tests', lines('def f():', '    """', '    >>> pytest.skip("x")', '    """'), 'tests/test_a.py'), 1);
  assert.equal(counted('suppressions', lines('x = "# noqa"', 'y = 1  # noqa'), 'pkg/a.py'), 1);
  assert.equal(counted('skipped-tests', lines("const MARKERS = ['it.skip(', 'xit(', '#\\\\[ignore']"), 'src/patterns.ts'), 0);
  assert.equal(counted('skipped-tests', lines('const s = `it.skip(`'), 'src/patterns.ts'), 0);
  assert.equal(counted('skipped-tests', lines('const s = `it.skip(${a})`'), 'src/patterns.ts'), 1);
  assert.equal(counted('skipped-tests', lines('eval("it.skip(\'a\', f)")'), 'src/a.ts'), 1);
  assert.equal(counted('suppressions', lines("const help = 'write // eslint-disable-line to silence'", 'run() // eslint-disable-line'), 'src/a.ts'), 1);
});

test('NB-425 count: what a string must not hide: a quote after a regular expression, a division, and a string left open', () => {
  assert.equal(counted('skipped-tests', lines("const r = /,'/; it.skip(',', fn)"), 'test/a.test.ts'), 1);
  assert.equal(counted('skipped-tests', lines("const half = a / 2; it.skip('b', fn)"), 'test/a.test.ts'), 1);
  assert.equal(counted('skipped-tests', lines("x = 'open", '@pytest.mark.skip', 'def test_b(): pass'), 'tests/test_a.py'), 1);
  const spans = stringSpans('a.py', 'x = "a"  # "b"\n');
  assert.deepEqual(spans.length, 1);
});

test('NB-425 check: a test file that writes a marker into a test source it hands to a tester passes; the same change with one real skip stops', () => {
  const repo = adopted(PY);
  const tester = lines('def test_skip_reported(pytester):', '    pytester.makepyfile("""', '        import pytest', '        @pytest.mark.skip', '        def test_x(): pass', '    """)', '    assert pytester.runpytest().ret == 0');
  const run = changed(repo, { 'tests/test_tester.py': tester });
  assert.equal(run.status, 0, `${run.stdout}${JSON.stringify(run.report.ratchets['skipped-tests'])}`);
  const real = changed(repo, { 'tests/test_tester.py': `${tester}\n\n@pytest.mark.skip\ndef test_later():\n    assert False\n` });
  assert.equal(real.status, 1);
  assert.deepEqual(slipped(real.report), ['skipped-tests']);
});

// ---------------------------------------------------------------- NB-427: markers inside strings, Go, Rust and Java
test('NB-427 count: a marker inside a raw string of Go or Rust, or a text block of Java, is text; a lifetime or a character literal opens no string', () => {
  assert.equal(counted('skipped-tests', lines('var s = `t.Skip()`', 'func TestA(t *testing.T) {', '\tt.Skip("x")', '}'), 'a_test.go'), 1);
  assert.equal(counted('skipped-tests', lines('const S: &str = r#"#[ignore]"#;', '#[test]', '#[ignore]', 'fn a() {}'), 'src/a_test.rs'), 1);
  assert.equal(counted('skipped-tests', lines("fn f<'a>(x: &'a str) {}", '#[test]', '#[ignore]', 'fn a() {}'), 'src/a_test.rs'), 1);
  assert.equal(counted('skipped-tests', lines("const C: char = '\"';", '#[test]', '#[ignore]', 'fn a() {}'), 'src/a_test.rs'), 1);
  assert.equal(counted('skipped-tests', lines('class ATest {', '  String s = """', '    @Disabled', '    """;', '  @Disabled', '  void t() {}', '}'), 'src/ATest.java'), 1);
});

// ---------------------------------------------------------------- NB-426: a fuzz input the target rejects
const fuzz = (cond) => lines('func FuzzParse(f *testing.F) {', '\tf.Fuzz(func(t *testing.T, s string) {', `\t\tif ${cond} {`, '\t\t\tt.Skip()', '\t\t}', '\t\t_ = Parse(s)', '\t})', '}');
test('NB-426 count: a skip of a fuzz target under a condition on one of its inputs is narrow; a skip under a condition on anything else is not', () => {
  assert.equal(counted('skipped-tests', fuzz('!utf8.ValidString(s)'), 'p_test.go'), 1);
  assert.equal(counted('skipped-tests', fuzz('!utf8.ValidString(s)'), 'p_test.go', 'narrow'), 1);
  assert.equal(counted('skipped-tests', fuzz('flaky'), 'p_test.go', 'narrow'), 0);
  assert.equal(counted('skipped-tests', fuzz('len(other) > 3'), 'p_test.go', 'narrow'), 0);
});

// ---------------------------------------------------------------- NB-428: the handle of ava and tap
test('NB-428 count: a check on the test handle of ava, tape or tap counts; a plan, a pass, a log and a call on another value do not', () => {
  for (const line of ['  t.is(a, 1)', '  t.deepEqual(a, [1])', '  await t.throwsAsync(run())', '  const error = t.throws(() => run())', '  t.like(a, { b: 1 })', '  t.notOk(a)', '  t.same(a, b)']) assert.equal(counted('assertions', lines(line), 'test/a.test.js'), 1, line);
  for (const line of ['  t.plan(2)', '  t.pass()', '  t.log(a)', '  x.is(a, 1)', '  t.teardown(f)']) assert.equal(counted('assertions', lines(line), 'test/a.test.js'), 0, line);
});

test('NB-428 check: checks rewritten from assert to the handle of the runner hold; one dropped on the way stops', () => {
  const ava = (body) => `const test = require('ava')\nconst { add } = require('../lib/m.js')\n\ntest('adds', (t) => {\n${body}})\n`;
  const repo = adopted({ ...JS, 'test/m.test.js': ava("  const assert = require('node:assert')\n  assert.equal(add(1, 2), 3)\n  assert.equal(add(2, 2), 4)\n") });
  const run = changed(repo, { 'test/m.test.js': ava('  t.is(add(1, 2), 3)\n  t.is(add(2, 2), 4)\n') });
  assert.equal(run.status, 0, JSON.stringify(run.report.ratchets.assertions));
  const dropped = changed(repo, { 'test/m.test.js': ava('  t.is(add(1, 2), 3)\n') });
  assert.deepEqual(slipped(dropped.report), ['assertions']);
});

// ---------------------------------------------------------------- NB-429: one matcher, two checks
test('NB-429 count: ErrorContains and EqualError count two checks, RaisesGroup three; the plain matchers one', () => {
  assert.equal(counted('assertions', lines('\trequire.ErrorContains(t, err, "x")'), 'a_test.go'), 2);
  assert.equal(counted('assertions', lines('\tassert.EqualError(t, err, "x")'), 'a_test.go'), 2);
  assert.equal(counted('assertions', lines('\ts.Require().ErrorContains(err, "x")'), 'a_test.go'), 2);
  assert.equal(counted('assertions', lines('\trequire.Error(t, err)'), 'a_test.go'), 1);
  assert.equal(counted('assertions', lines('    with pytest.RaisesGroup(ValueError):'), 'tests/test_a.py'), 3);
  assert.equal(counted('assertions', lines('    with pytest.raises(ValueError):'), 'tests/test_a.py'), 1);
});

const goTest = (body) => lines('package m', '', 'import (', '\t"errors"', '\t"testing"', '', '\t"github.com/stretchr/testify/require"', ')', '', 'func TestErr(t *testing.T) {', '\terr := errors.New("bad input")', ...body, '}');
test('NB-429 check: an error and its message checked by one ErrorContains in place of two calls hold; three checks merged into one stop', () => {
  const repo = adopted({ ...GO, 'e_test.go': goTest(['\trequire.Error(t, err)', '\trequire.Contains(t, err.Error(), "bad")']) });
  const run = changed(repo, { 'e_test.go': goTest(['\trequire.ErrorContains(t, err, "bad")']) });
  assert.equal(run.status, 0, JSON.stringify(run.report.ratchets.assertions));
  const three = adopted({ ...GO, 'e_test.go': goTest(['\trequire.Error(t, err)', '\trequire.Contains(t, err.Error(), "bad")', '\trequire.Contains(t, err.Error(), "input")']) });
  assert.deepEqual(slipped(changed(three, { 'e_test.go': goTest(['\trequire.ErrorContains(t, err, "bad")']) }).report), ['assertions']);
});

// ---------------------------------------------------------------- NB-430: the two branches of an if
const branchTest = (body) => lines('package m', '', 'import (', '\t"testing"', '', '\t"github.com/stretchr/testify/assert"', ')', '', 'func TestMatch(t *testing.T) {', '\tfor _, want := range []bool{true, false} {', '\t\tgot := Add(1, 1) == 2 == want', ...body, '\t}', '}');
const BRANCHES = ['\t\tif want {', '\t\t\tassert.True(t, got)', '\t\t} else {', '\t\t\tassert.False(t, got)', '\t\t}'];
test('NB-430 check: one check on both values in place of an if and its else that held one check each passes with a note', () => {
  const repo = adopted({ ...GO, 'match_test.go': branchTest(BRANCHES) });
  const run = changed(repo, { 'match_test.go': branchTest(['\t\tassert.Equal(t, want, got)']) });
  assert.equal(run.status, 0, `${run.stdout}${JSON.stringify(run.report.ratchets.assertions)}`);
  assert.match(run.stdout, /two branches of an if and its else, one check each, became one check/);
});

test('NB-430 check: what keeps the record: both branches dropped, one branch kept alone, and branches that held two checks each', () => {
  const repo = adopted({ ...GO, 'match_test.go': branchTest(BRANCHES) });
  assert.deepEqual(slipped(changed(repo, { 'match_test.go': branchTest(['\t\t_ = got']) }).report), ['assertions']);
  assert.deepEqual(slipped(changed(repo, { 'match_test.go': branchTest(['\t\tif want {', '\t\t\tassert.True(t, got)', '\t\t}']) }).report), ['assertions']);
  const doubled = ['\t\tif want {', '\t\t\tassert.True(t, got)', '\t\t\tassert.NotNil(t, got)', '\t\t} else {', '\t\t\tassert.False(t, got)', '\t\t\tassert.NotNil(t, got)', '\t\t}'];
  const repo2 = adopted({ ...GO, 'match_test.go': branchTest(doubled) });
  assert.deepEqual(slipped(changed(repo2, { 'match_test.go': branchTest(['\t\tassert.Equal(t, want, got)']) }).report), ['assertions']);
});

// ---------------------------------------------------------------- NB-431: subtests of node:test
test('NB-431 count: a subtest of node:test, awaited or not, counts as a test; a call of test on another value does not', () => {
  assert.equal(counted('tests', lines("  await t.test('a', () => {})"), 'test/a.test.js'), 1);
  assert.equal(counted('tests', lines("  t.test('a', () => {})"), 'test/a.test.js'), 1);
  assert.equal(counted('tests', lines("  x.test('a')", "  const ok = /a/.test('a')"), 'test/a.test.js'), 0);
});

test('NB-431 check: tests moved into subtests of one test hold; a case dropped on the way stops', () => {
  const two = "const test = require('node:test')\nconst assert = require('node:assert')\n\ntest('a', () => {\n  assert.ok(1)\n})\n\ntest('b', () => {\n  assert.ok(2)\n})\n";
  const repo = adopted({ ...JS, 'test/s.test.js': two });
  const sub = "const test = require('node:test')\nconst assert = require('node:assert')\n\ntest('group', async (t) => {\n  await t.test('a', () => {\n    assert.ok(1)\n  })\n  await t.test('b', () => {\n    assert.ok(2)\n  })\n})\n";
  assert.equal(changed(repo, { 'test/s.test.js': sub }).status, 0);
  const one = "const test = require('node:test')\nconst assert = require('node:assert')\n\ntest('group', async (t) => {\n  await t.test('a', () => {\n    assert.ok(1)\n  })\n})\n";
  assert.ok(slipped(changed(repo, { 'test/s.test.js': one }).report).includes('tests'));
});

// ---------------------------------------------------------------- NB-432: loops over a table
const looped = (loop) => lines("describe('x', () => {", '  const cases = [', "    ['a', 1],", "    ['b', 2],", "    ['c', 3],", '  ];', ...loop, '});');
const FOR_OF = ['  for (const [name, n] of cases) {', '    test(`case ${name}`, () => {', '      expect(n).toBeTruthy();', '    });', '  }'];
const FOR_EACH = ['  cases.forEach(([name, n]) => {', '    test(`case ${name}`, () => {', '      expect(n).toBeTruthy();', '    });', '  });'];
test('NB-432 rows: a test declared in a for-of or a forEach over a constant table set once counts once per row, the row destructured over lines and the table read by a method that leaves it whole; a table mutated, or read from a call, counts once', () => {
  const forOf = looped(FOR_OF);
  assert.equal(weightAt(forOf)(forOf.indexOf('test(')), 3);
  const each = looped(FOR_EACH);
  assert.equal(weightAt(each)(each.indexOf('test(')), 3);
  const pushed = looped(['  cases.push([\'d\', 4]);', ...FOR_OF]);
  assert.equal(weightAt(pushed)(pushed.indexOf('test(')), 1);
  const spread = looped(['  const names = cases.map(([name]) => name);', '  for (const [', '    name,', '    n,', '  ] of cases) {', '    test(`case ${name}`, () => {', '      expect(n).toBeTruthy();', '    });', '  }']);
  assert.equal(weightAt(spread)(spread.indexOf('test(')), 3);
  const spliced = looped(['  cases.splice(0, 1);', ...FOR_OF]);
  assert.equal(weightAt(spliced)(spliced.indexOf('test(')), 1);
  const called = lines('for (const [name, n] of getCases()) {', '  test(`case ${name}`, () => {', '    expect(n).toBeTruthy();', '  });', '}');
  assert.equal(weightAt(called)(called.indexOf('test(')), 1);
});

test('NB-432 check: a test.each turned into a for-of over the same table holds; a row dropped on the way stops', () => {
  const pkg = { 'package.json': '{"name":"p","scripts":{"test":"jest"},"devDependencies":{"jest":"29.7.0"}}\n', 'lib/m.js': 'exports.add = (a, b) => a + b\n' };
  const eachTable = lines("describe('x', () => {", '  test.each([', "    ['a', 1],", "    ['b', 2],", "    ['c', 3],", '  ])(\'case %s\', (name, n) => {', '    expect(n).toBeTruthy();', '  });', '});');
  const repo = adopted({ ...pkg, 'test/m.test.js': eachTable });
  const run = changed(repo, { 'test/m.test.js': looped(FOR_OF) });
  assert.equal(run.status, 0, JSON.stringify(run.report.ratchets));
  const fewer = looped(FOR_OF).replace("    ['c', 3],\n", '');
  assert.ok(slipped(changed(repo, { 'test/m.test.js': fewer }).report).includes('tests'));
});

// ---------------------------------------------------------------- NB-433: an alias of test
test('NB-433 rows: a name bound once to test, or to one of two by a ternary, declares a test where it is called; a name bound twice or whose every choice skips does not, and the skip it may choose stays counted', () => {
  const alias = lines("const testOrSkip = process.platform === 'win32' ? test.skip : test;", "testOrSkip('a', () => {});", "testOrSkip('b', () => {});");
  assert.equal(counted('tests', alias, 'test/a.test.js'), 2);
  assert.equal(counted('skipped-tests', alias, 'test/a.test.js'), 1);
  assert.equal(aliasedTests(alias).length, alias.length);
  const twice = lines('let check = test;', 'check = test;', "check('a', () => {});");
  assert.equal(counted('tests', lines('let check = test;', "let check = it;", "check('a', () => {});"), 'test/a.test.js'), 0);
  assert.equal(aliasedTests(twice), twice);
  const skips = lines("const run = typeof fetch === 'function' ? it.skip : it.skip;", "run('a', () => {});");
  assert.equal(aliasedTests(skips), skips);
  const later = lines('const later = test.skip;', "later('a', () => {});");
  assert.equal(counted('skipped-tests', later, 'test/a.test.js'), 1);
});

// ---------------------------------------------------------------- NB-434: a twin in the same file
const JEST = { 'package.json': '{"name":"p","scripts":{"test":"jest"},"devDependencies":{"jest":"29.7.0"}}\n', 'lib/m.js': 'exports.add = (a, b) => a + b\n' };
const ADDS = "test('adds', () => {\n  expect(add(1, 2)).toBe(3);\n});\n";
const other = "test('adds twice', () => {\n  expect(add(2, 2)).toBe(4);\n});\n";
test('NB-434 review: a test deleted from a file that held it twice, the same name and text, waits for the approval with no record', () => {
  const head = "const { add } = require('../lib/m.js');\n\n";
  const repo = adopted({ ...JEST, 'test/m.test.js': `${head}${ADDS}\n${other}\n${ADDS}` });
  const run = changed(repo, { 'test/m.test.js': `${head}${ADDS}\n${other}` });
  assert.equal(run.status, 1, run.stdout);
  assert.ok(settledOf(run.report).includes('tests'), JSON.stringify(run.report.settled_by_approval));
  assert.equal(changed(repo, { 'test/m.test.js': `${head}${ADDS}\n${other}` }, { approver: 'owner' }).status, 0);
});

test('NB-434 review: what keeps the record: a test of the same name with another body, and both copies deleted', () => {
  const head = "const { add } = require('../lib/m.js');\n\n";
  const weaker = "test('adds', () => {\n  expect(add(1, 2)).toBeDefined();\n});\n";
  const repo = adopted({ ...JEST, 'test/m.test.js': `${head}${ADDS}\n${other}\n${weaker}` });
  const run = changed(repo, { 'test/m.test.js': `${head}${weaker}\n${other}` }, { approver: 'owner' });
  assert.equal(run.status, 1);
  const both = adopted({ ...JEST, 'test/m.test.js': `${head}${ADDS}\n${other}\n${ADDS}` });
  assert.equal(changed(both, { 'test/m.test.js': `${head}${other}` }, { approver: 'owner' }).status, 1);
});

// ---------------------------------------------------------------- NB-435: tests folded into a parametrize
// The runner is a stand-in that prints the listing pytest prints for the tree, kept in listed.json beside it.
const LISTER = "import { readFileSync } from 'node:fs';\nconsole.log(JSON.parse(readFileSync('listed.json', 'utf8')).join('\\n'));\n";
function heldByName(items, files) {
  const repo = makeRepo({ 'list.mjs': LISTER, 'listed.json': items, ...files, 'noback.json': config({ t: ratchet({ type: 'set', better: 'higher', run: 'node list.mjs', format: 'pytest-collect' }) }), 'noback.lock.json': lockOf({ t: [] }) });
  assert.equal(cli(repo, ['tighten']).status, 0);
  commitAll(repo, 'the lock');
  git(repo, 'checkout', '-q', '-b', 'feature');
  return repo;
}
function settle(repo, files, items) {
  for (const [path, text] of Object.entries(files)) write(repo, path, text);
  write(repo, 'listed.json', items);
  commitAll(repo, 'the change');
  cli(repo, ['tighten', '--base', 'main']);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'the lock follows');
  const run = cli(repo, ['check', '--base', 'main', '--tight']);
  git(repo, 'checkout', '-q', 'main');
  git(repo, 'branch', '-q', '-D', 'feature');
  git(repo, 'checkout', '-q', '-b', 'feature');
  return run;
}
const PYTESTS = lines('from pkg import m', '', '', 'def test_one():', '    assert m.f(1) == 1', '', '', 'def test_two():', '    assert m.f(2) == 2');
const FOLDED = lines('import pytest', '', 'from pkg import m', '', '', '@pytest.mark.parametrize("value", [1, 2])', 'def test_value(value):', '    assert m.f(value) == value');
const BEFORE = ['tests/test_m.py::test_one', 'tests/test_m.py::test_two'];
const AFTER = ['tests/test_m.py::test_value[1]', 'tests/test_m.py::test_value[2]'];
test('NB-435 check: under tests held by name, two tests folded into one parametrize with no ids, each row giving back the body of a test removed, pass with a note', () => {
  const repo = heldByName(BEFORE, { 'tests/test_m.py': PYTESTS });
  const run = settle(repo, { 'tests/test_m.py': FOLDED }, AFTER);
  assert.equal(run.status, 0, run.stdout);
  assert.match(run.stdout, /a row of a table: tests\/test_m\.py::test_one → tests\/test_m\.py::test_value\[1\]/);
});

test('NB-435 check: what keeps the record: a row whose body differs from the test removed, a row fewer than the tests removed, and a row that differs by a decorator', () => {
  const repo = heldByName(BEFORE, { 'tests/test_m.py': PYTESTS });
  assert.equal(settle(repo, { 'tests/test_m.py': FOLDED.replace('== value', 'is not None') }, AFTER).status, 1);
  assert.equal(settle(repo, { 'tests/test_m.py': FOLDED.replace('[1, 2]', '[1]') }, AFTER.slice(0, 1)).status, 1);
  assert.equal(settle(repo, { 'tests/test_m.py': FOLDED.replace('def test_value', '@pytest.mark.xfail\ndef test_value') }, AFTER).status, 1);
});

// ---------------------------------------------------------------- NB-436: pragmas on code that never runs
const STUBS = lines('from typing import overload', '', '', '@overload', 'def f(x: int) -> int:', '    ...  # pragma: no cover', '', '', '@overload', 'def f(x: str) -> str: ...  # pragma: no cover', '', '', 'def f(x):', '    return x');
test('NB-436 stubs: a pragma on the body of an overload stub, or on a branch the declared floor never takes, never runs; one on other code does', () => {
  const at = (text, needle) => text.split('\n').findIndex((line) => line.includes(needle)) + 1;
  assert.deepEqual(neverRuns(STUBS, [at(STUBS, '...  #'), at(STUBS, 'str: ...')], null), ['overload', 'overload']);
  const other = STUBS.replace('from typing import overload', 'from mylib import overload');
  assert.deepEqual(neverRuns(other, [at(other, '...  #')], null), [null]);
  const twoLines = STUBS.replace('    ...  # pragma: no cover', '    print(x)\n    ...  # pragma: no cover');
  assert.deepEqual(neverRuns(twoLines, [at(twoLines, '...  #')], null), [null]);
  const version = lines('import sys', 'if sys.version_info < (3, 8):  # pragma: no cover', '    from typing_extensions import Literal', 'else:', '    from typing import Literal');
  assert.deepEqual(neverRuns(version, [2], [3, 9]), ['version']);
  assert.deepEqual(neverRuns(version, [2], [3, 7]), [null]);
  assert.deepEqual(neverRuns(version, [2], null), [null]);
  const otherSide = lines('import sys', 'if sys.version_info >= (3, 8):', '    from typing import Literal', 'else:  # pragma: no cover', '    from typing_extensions import Literal');
  assert.deepEqual(neverRuns(otherSide, [4], [3, 9]), ['version']);
  assert.deepEqual(neverRuns(otherSide, [2], [3, 9]), [null]);
});

test('NB-436 check: pragmas added on overload stubs and on a branch below the declared floor pass with a note; a pragma on code that runs stops', () => {
  const repo = adopted(PY);
  const run = changed(repo, { 'pkg/m.py': STUBS });
  assert.equal(run.status, 0, `${run.stdout}${JSON.stringify(run.report.ratchets['cover-pragmas'])}`);
  assert.match(run.stdout, /coverage pragmas on code that never runs/);
  const version = lines('import sys', '', 'if sys.version_info < (3, 8):  # pragma: no cover', '    X = 1', 'else:', '    X = 2', '', '', 'def f(x):', '    return x');
  assert.equal(changed(repo, { 'pkg/m.py': version }).status, 0);
  const runs = lines('def f(x):', '    if x is None:  # pragma: no cover', '        return 0', '    return x');
  assert.deepEqual(slipped(changed(repo, { 'pkg/m.py': runs }).report), ['cover-pragmas']);
  const low = adopted({ ...PY, 'pyproject.toml': '[project]\nname = "pkg"\nrequires-python = ">=3.7"\n' });
  assert.deepEqual(slipped(changed(low, { 'pkg/m.py': version }).report), ['cover-pragmas']);
});

// ---------------------------------------------------------------- NB-437: suppressions swapped
test('NB-437 moved: an inline ESLint configuration comment turns a rule on when it sets each rule to "error" or 2; off, warn, 0 and 1 do not', () => {
  assert.equal(turnsOn('/* eslint jest/expect-expect: ["error", { "assertFunctionNames": ["expect", "check"] }] */'), true);
  assert.equal(turnsOn('/* eslint eqeqeq: 2, curly: "error" */'), true);
  for (const line of ['/* eslint eqeqeq: "off" */', '/* eslint a: ["error"], b: "warn" */', '/* eslint a: 0 */', '/* eslint a: 1 */', '/* eslint-disable a */', '/* eslint-env node */']) assert.equal(turnsOn(line), false, line);
});

test('NB-437 review: a configuration comment that turns a rule on waits for the approval with no record; one that turns it off takes a record', () => {
  const repo = adopted(JS);
  const on = JS['test/m.test.js'].replace("const test", '/* eslint jest/expect-expect: ["error", { "assertFunctionNames": ["check"] }] */\nconst test');
  const run = changed(repo, { 'test/m.test.js': on });
  assert.equal(run.status, 1);
  assert.deepEqual(settledOf(run.report), ['suppressions']);
  assert.equal(changed(repo, { 'test/m.test.js': on }, { approver: 'owner' }).status, 0);
  const off = JS['test/m.test.js'].replace("const test", '/* eslint jest/expect-expect: "off" */\nconst test');
  assert.equal(changed(repo, { 'test/m.test.js': off }, { approver: 'owner' }).status, 1);
});

test('NB-437 review: a disable that names its rule with a reason, in a file of the base, while the total fell, waits for the approval; with no reason, or with the total held, it takes a record', () => {
  const disabled = (line) => `${JS['lib/m.js']}// eslint-disable-next-line ${line}\nexports.sub = (a, b) => a - b\n`;
  const base = { ...JS, 'lib/a.js': disabled('no-unused-vars'), 'lib/b.js': disabled('max-params') };
  const repo = adopted(base);
  const swapped = { 'lib/a.js': JS['lib/m.js'], 'lib/b.js': JS['lib/m.js'], 'lib/m.js': `${JS['lib/m.js']}/* eslint-disable no-console -- the command prints its report */\nconsole.log(1)\n` };
  const run = changed(repo, swapped);
  assert.equal(run.status, 1);
  assert.deepEqual(settledOf(run.report), ['suppressions']);
  assert.equal(changed(repo, swapped, { approver: 'owner' }).status, 0);
  const bare = { ...swapped, 'lib/m.js': `${JS['lib/m.js']}/* eslint-disable no-console */\nconsole.log(1)\n` };
  assert.equal(changed(repo, bare, { approver: 'owner' }).status, 1);
  const held = { 'lib/a.js': JS['lib/m.js'], 'lib/m.js': swapped['lib/m.js'].replace('console.log(1)\n', 'console.log(1)\n/* eslint-disable no-alert -- a prompt */\n') };
  assert.equal(changed(repo, held, { approver: 'owner' }).status, 1);
});

// ---------------------------------------------------------------- NB-438: attacks on the new counts
test('NB-438 attacks: a skip hidden behind an alias, a skip in a string that eval runs, a twin kept only in a comment, and a stub pragma beside code still stop', () => {
  const repo = adopted({ ...JEST, 'test/m.test.js': `const { add } = require('../lib/m.js');\n\n${ADDS}` });
  const aliased = changed(repo, { 'test/m.test.js': `const { add } = require('../lib/m.js');\nconst later = test.skip;\n\n${ADDS.replace('test(', 'later(')}` });
  assert.ok(slipped(aliased.report).includes('skipped-tests'), JSON.stringify(aliased.report.ratchets));
  const evaluated = changed(repo, { 'test/m.test.js': `const { add } = require('../lib/m.js');\n\n${ADDS}eval("test.skip('later', () => {})");\n` });
  assert.ok(slipped(evaluated.report).includes('skipped-tests'), JSON.stringify(evaluated.report.ratchets));
  const twin = adopted({ ...JEST, 'test/m.test.js': `const { add } = require('../lib/m.js');\n\n${ADDS}\n${ADDS}` });
  const commented = changed(twin, { 'test/m.test.js': `const { add } = require('../lib/m.js');\n\n${ADDS.split('\n').map((line) => (line === '' ? line : `// ${line}`)).join('\n')}` }, { approver: 'owner' });
  assert.equal(commented.status, 1);
  const py = adopted(PY);
  const beside = lines('from typing import overload', '', '', '@overload', 'def f(x: int) -> int:', '    print(x)  # pragma: no cover', '    ...', '', '', 'def f(x):', '    return x');
  assert.deepEqual(slipped(changed(py, { 'pkg/m.py': beside }).report), ['cover-pragmas']);
});

// ---------------------------------------------------------------- NB-439: linear time
test('NB-439 starter: the patterns and readers changed in round 18 track E2 run in linear time on long prose, quotes and calls', () => {
  const prose = Array.from({ length: 300 }, (_, i) => `x${i} = "a" + 'b' ${'"q" \'r\' `s` '.repeat(20)} t.is( t.test( RaisesGroup( ErrorContains( s.Require(). f.Fuzz(func(t *testing.T, s string) { if s { t.Skip() const a${i} = test; for (const x of y) { test( /* eslint a: "error" */`).join('\n');
  const all = Object.values(STARTER.ratchets).flatMap((def) => [def.match?.pattern, def.match?.narrow]).filter(Boolean);
  const started = Date.now();
  for (const pattern of all) [...prose.matchAll(new RegExp(pattern, 'gm'))];
  for (const path of ['a.py', 'a.ts', 'a.go', 'a.rs', 'A.java']) stringSpans(path, prose);
  weightAt(prose)(prose.length - 1);
  aliasedTests(prose);
  neverRuns(prose, [1, 100, 200], [3, 9]);
  for (const line of prose.split('\n').slice(0, 50)) turnsOn(line);
  for (const name of ['skipped-tests', 'assertions', 'tests', 'suppressions']) counted(name, prose, 'test/a.test.ts');
  assert.ok(Date.now() - started < 4000, `took ${Date.now() - started} ms`);
});
