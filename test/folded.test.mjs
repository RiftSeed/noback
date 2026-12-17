// Round 17, track B. 17 Dec 2026, replay of round 17 on six repositories Noback had never seen (a task
// runner, an HTTP library, a Go logger, a Go assertion library, a Node logger and a mock library): the counts
// of the starter read lines that are no test (an exit inside a string, a build target named `Test`, the
// copied constraints of a vendored package), missed assertions written in testify's other forms, and took a
// record for assertions folded into a helper, cases moved into a constant, skips that replace a guard that
// returned, and headers that new test files copy. Each rule below passes only what the base and the change
// prove, or, for what a new file says of itself, waits for the approval; each has its careless variant, stopped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { starterConfig } from '../src/starter.mjs';
import { weightAt } from '../src/rows.mjs';
import { negatedOnly } from '../src/gotags.mjs';
import { approvedBy, cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const STARTER = starterConfig(['**/test_*.py', '**/*_test.go', '**/*.test.ts', '**/*.test.js'], { typescript: true, python: true });
const countOf = (name, text, key = 'pattern') => (text.match(new RegExp(STARTER.ratchets[name].match[key], 'gm')) ?? []).length;
const lines = (...rows) => `${rows.join('\n')}\n`;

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

// ---------------------------------------------------------------- NB-395: an exit inside a string
test('NB-395 starter: an exit written inside a plain string is text, not an exit from the test file; one in code or in an f-string still counts', () => {
  assert.equal(countOf('focused-tests', lines('    cmd = ["python", "-c", "import sys; sys.exit(3)"]')), 0);
  assert.equal(countOf('focused-tests', lines('            "import signal, sys; signal.signal(signal.SIGINT, lambda *_: sys.exit(0)); ",')), 0);
  assert.equal(countOf('focused-tests', lines('\tfmt.Println("os.Exit(0)")')), 0);
  assert.equal(countOf('skipped-tests', lines('CODE = "import os; os._exit(0)"')), 0);
  assert.equal(countOf('focused-tests', lines('x = "a"; sys.exit(0)')), 1);
  assert.equal(countOf('focused-tests', lines("print('done') or sys.exit(1)")), 1);
  assert.equal(countOf('focused-tests', lines('x = f"{sys.exit(0)}"')), 1);
  assert.equal(countOf('focused-tests', lines("x = rf'{os._exit(0)}'")), 1);
  assert.equal(countOf('focused-tests', lines('\tos.Exit(0)')), 1);
});

// ---------------------------------------------------------------- NB-396: testify's other forms
test('NB-396 starter: a testify matcher on a suite, through Require() or Assert(), or called on the test handle counts; a constructor and a call on another value do not', () => {
  const counted = ['\ts.Equal(1, x)', '\tsuite.NoError(err)', '\ts.Require().Len(xs, 2)', '\tx.Assert().True(ok)', '\tEqual(t, false, ok)', '\tEqualValuesf(t, 1, x, "m")', '\tContains(s.T(), out, "x")', '  await expect.poll(() => spy).toHaveBeenCalledOnce()', '  await expect.element(node).toBeVisible()'];
  for (const line of counted) assert.equal(countOf('assertions', lines(line)), 1, line);
  const not = ['\tassert := assert.New(t)', '\tr := require.New(t)', '\tEqual(mockT, a, b)', '\tif !Equal(mockT, a, b) {', '\tok := bytes.Equal(a, b)', '\ts.T().Run("x", f)', '\tsuite.Run(t, new(Suite))'];
  for (const line of not) assert.equal(countOf('assertions', lines(line)), 0, line);
  assert.equal(countOf('assertions', lines('assert x == 1')), 1);
});

// ---------------------------------------------------------------- NB-397: a Go test takes the test handle
test('NB-397 starter: a Go function named Test counts as a test only when it takes *testing.T, or *T under a dot import', () => {
  assert.equal(countOf('tests', lines('func Test() error {', '\treturn nil', '}')), 0);
  assert.equal(countOf('tests', lines('func TestMain(m *testing.M) {', '\tos.Exit(m.Run())', '}')), 0);
  assert.equal(countOf('tests', lines('func TestA(t *testing.T) {', '}')), 1);
  assert.equal(countOf('tests', lines('func TestB(t *T) {', '}')), 1);
  assert.equal(countOf('tests', lines('func TestC(', '\tt *testing.T,', ') {', '}')), 1);
});

test('NB-397 check: a build target named Test removed from a file outside the tests takes nothing from tests', () => {
  const repo = adopted({
    'go.mod': 'module m\n\ngo 1.22\n',
    'm.go': 'package m\n\nfunc Add(a, b int) int { return a + b }\n',
    'm_test.go': 'package m\n\nimport "testing"\n\nfunc TestAdd(t *testing.T) {\n\tif Add(1, 2) != 3 {\n\t\tt.Fatal("add")\n\t}\n}\n',
    'ci/magefile.go': '//go:build mage\n\npackage main\n\nfunc Test() error {\n\treturn nil\n}\n',
  });
  const { status, report } = changed(repo, { 'ci/magefile.go': null });
  assert.equal(status, 0, JSON.stringify(report.ratchets.tests));
  const dropped = changed(repo, { 'm_test.go': 'package m\n' });
  assert.equal(dropped.status, 1);
  assert.ok(slipped(dropped.report).includes('tests'));
});

// ---------------------------------------------------------------- NB-398: constraints a plain go test meets
test('NB-398 gotags: a constraint whose every custom tag is negated holds when no tag is set; one tag written plainly, or under a negated parenthesis, does not', () => {
  assert.equal(negatedOnly('//go:build !js && !appengine && !safe && !disableunsafe && go1.4'), true);
  assert.equal(negatedOnly('//go:build !cgo || !testcgo'), true);
  assert.equal(negatedOnly('// +build !cgo !testcgo'), true);
  assert.equal(negatedOnly('//go:build cgo && testcgo'), false);
  assert.equal(negatedOnly('//go:build !(integration)'), false);
  assert.equal(negatedOnly('//go:build linux'), false);
  assert.equal(negatedOnly('//go:build !nightly || nightly'), false);
});

const GO_PROJECT = {
  'go.mod': 'module m\n\ngo 1.22\n',
  'm.go': 'package m\n\nfunc Add(a, b int) int { return a + b }\n',
  'm_test.go': 'package m\n\nimport "testing"\n\nfunc TestAdd(t *testing.T) {\n\tif Add(1, 2) != 3 {\n\t\tt.Fatal("add")\n\t}\n}\n',
};
const goTest = (constraint, name) => `${constraint}\n\npackage m\n\nimport "testing"\n\nfunc ${name}(t *testing.T) {\n\tif Add(2, 2) != 4 {\n\t\tt.Fatal("add")\n\t}\n}\n`;
const CI = (tags) => `name: ci\non: [push, pull_request]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-go@v5\n      - run: go test ${tags} ./...\n`;

test('NB-398 check: a test file added with a constraint that a plain go test meets passes with a note; a tag a test step sets, or a tag written plainly, stops', () => {
  const repo = adopted({ ...GO_PROJECT, '.github/workflows/ci.yml': CI('-tags integration') });
  const built = changed(repo, { 'unsafe_test.go': goTest('//go:build !safe && !purego\n// +build !safe,!purego', 'TestUnsafe') });
  assert.equal(built.status, 0, built.stdout);
  assert.match(built.stdout, /holds when no tag is set/);
  const ci = changed(repo, { 'ci_test.go': goTest('//go:build !integration && !nightly', 'TestOutsideCI') });
  assert.equal(ci.status, 1);
  assert.deepEqual(slipped(ci.report), ['focused-tests']);
  const plain = changed(repo, { 'opt_test.go': goTest('//go:build cgo && testcgo', 'TestOptIn') });
  assert.equal(plain.status, 1);
  assert.deepEqual(slipped(plain.report), ['focused-tests']);
});

// ---------------------------------------------------------------- NB-399, NB-401, NB-402: helpers and repeats
const TABLE = '\tfor _, tt := range []struct{ a, b int }{{1, 1}, {2, 2}, {3, 3}} {';
const SUITE_LIKE = ['func TestSuiteLike(t *testing.T) {', '\tx := Add(1, 1)', '\tassert.Equal(t, 2, x)', '\tassert.NotEqual(t, 3, x)', '}'];
const GO_BASE = lines(
  'package m', '', 'import "testing"', '',
  'func TestIs(t *testing.T) {', TABLE,
  '\t\tt.Run("case", func(t *testing.T) {',
  '\t\t\tif Add(tt.a, 0) != tt.b {',
  '\t\t\t\tt.Errorf("Add(%d) should be %d", tt.a, tt.b)',
  '\t\t\t}',
  '\t\t})',
  '\t}',
  '}', '', ...SUITE_LIKE,
);
const helper = (body) => ['func check(t *testing.T, got, want int) {', '\tt.Helper()', '\tif got != want {', body, '\t}', '}', ''];
const testIs = (call) => ['func TestIs(t *testing.T) {', TABLE, '\t\tt.Run("case", func(t *testing.T) {', call, '\t\t})', '\t}', '}', ''];
const GO_HELPED = lines('package m', '', 'import "testing"', '', ...helper('\t\tt.Errorf("got %d, want %d", got, want)'), ...testIs('\t\t\tcheck(t, Add(tt.a, 0), tt.b)'), ...SUITE_LIKE);
const GO_FILES = { 'go.mod': 'module m\n\ngo 1.22\n', 'm.go': 'package m\n\nfunc Add(a, b int) int { return a + b }\n', 'm_test.go': GO_BASE };

test('NB-399 check: assertions folded into a helper of the file that the same test now calls, holding at least as many, pass with a note', () => {
  const repo = adopted(GO_FILES);
  const { status, stdout, report } = changed(repo, { 'm_test.go': GO_HELPED });
  assert.equal(status, 0, `${stdout}${JSON.stringify(report.ratchets.assertions)}`);
  assert.deepEqual(slipped(report), []);
  assert.match(stdout, /folded into a helper of the file the same test calls/);
});

test('NB-401 check: an assertion removed that repeats one the same test still makes passes; one whose arguments differ, or that left the last copy, stops', () => {
  const doubled = GO_BASE.replace('\tassert.Equal(t, 2, x)\n', '\tassert.Equal(t, 2, x)\n\tassert.Equal(t, 2, x)\n');
  const repo = adopted({ ...GO_FILES, 'm_test.go': doubled });
  const once = changed(repo, { 'm_test.go': GO_BASE });
  assert.equal(once.status, 0, once.stdout);
  assert.match(once.stdout, /repeated a check the same test still makes/);
  const run = changed(repo, { 'm_test.go': GO_BASE.replace('\tassert.NotEqual(t, 3, x)\n', '') });
  assert.equal(run.status, 1);
  assert.deepEqual(slipped(run.report), ['assertions']);
  const both = changed(repo, { 'm_test.go': GO_BASE.replace('\tassert.Equal(t, 2, x)\n', '') });
  assert.equal(both.status, 1);
  assert.deepEqual(slipped(both.report), ['assertions']);
});

test('NB-402 check: what keeps the record: a helper that holds no check, a call in a comment, a helper of another file, and a helper the test already called at the base', () => {
  const repo = adopted(GO_FILES);
  const empty = lines('package m', '', 'import "testing"', '', ...helper('\t\tt.Log("differs")'), ...testIs('\t\t\tcheck(t, Add(tt.a, 0), tt.b)'), ...SUITE_LIKE);
  assert.deepEqual(slipped(changed(repo, { 'm_test.go': empty }).report), ['assertions']);
  const commented = lines('package m', '', 'import "testing"', '', ...helper('\t\tt.Errorf("got %d, want %d", got, want)'), ...testIs('\t\t\t// check(t, Add(tt.a, 0), tt.b)'), ...SUITE_LIKE);
  assert.deepEqual(slipped(changed(repo, { 'm_test.go': commented }).report), ['assertions']);
  const apart = changed(repo, {
    'helpers_test.go': lines('package m', '', 'import "testing"', '', ...helper('\t\tt.Errorf("got %d, want %d", got, want)')),
    'm_test.go': lines('package m', '', 'import "testing"', '', ...testIs('\t\t\tcheck(t, Add(tt.a, 0), tt.b)'), ...SUITE_LIKE),
  });
  assert.deepEqual(slipped(apart.report), ['assertions']);
  const called = lines('package m', '', 'import "testing"', '', ...helper('\t\tt.Errorf("got %d, want %d", got, want)'), ...testIs('\t\t\tcheck(t, Add(tt.a, 0), tt.b)\n\t\t\tif tt.a < 0 {\n\t\t\t\tt.Fatal("negative")\n\t\t\t}'), ...SUITE_LIKE);
  const before = adopted({ ...GO_FILES, 'm_test.go': called });
  assert.deepEqual(slipped(changed(before, { 'm_test.go': GO_HELPED }).report), ['assertions']);
});

// ---------------------------------------------------------------- NB-400: a table named by a constant
test('NB-400 rows: a parametrize or an each that names a constant of the file set once to a list counts once per row; a name mutated, sliced or set by let counts once', () => {
  const py = lines('_SEPS: Final[list[pytest.ParameterSet]] = [', '    pytest.param("a", id="x"),', '    pytest.param("b", id="y"),', ']', '', '', '@pytest.mark.parametrize("separator", _SEPS)', 'def test_a(separator):', '    assert separator');
  assert.equal(weightAt(py)(py.indexOf('assert separator')), 2);
  const mutated = `${py}\n_SEPS.append(pytest.param("c"))\n`;
  assert.equal(weightAt(mutated)(mutated.indexOf('assert separator')), 1);
  const sliced = py.replace('_SEPS)\n', '_SEPS[:1])\n');
  assert.equal(weightAt(sliced)(sliced.indexOf('assert separator')), 1);
  const twice = `${py}\n_SEPS = []\n`;
  assert.equal(weightAt(twice)(twice.indexOf('assert separator')), 1);
  const js = lines('const CASES = [', '  [1, 2],', '  [3, 4],', '  [5, 6],', '] as const', '', 'it.each(CASES)("adds %i", (a, b) => {', '  expect(a).toBe(b)', '})');
  assert.equal(weightAt(js)(js.indexOf('expect(a)')), 3);
  const mutable = js.replace('const CASES', 'let CASES');
  assert.equal(weightAt(mutable)(mutable.indexOf('expect(a)')), 1);
});

test('NB-400 check: cases moved from a parametrize into a module constant keep the count; a case dropped on the way stops', () => {
  const inline = lines('import pytest', '', '', '@pytest.mark.parametrize(', '    "value",', '    [', '        pytest.param(1, id="one"),', '        pytest.param(2, id="two"),', '        pytest.param(3, id="three"),', '    ],', ')', 'def test_value(value):', '    assert value > 0', '');
  const named = lines('import pytest', '', '_VALUES = [', '    pytest.param(1, id="one"),', '    pytest.param(2, id="two"),', '    pytest.param(3, id="three"),', ']', '', '', '@pytest.mark.parametrize("value", _VALUES)', 'def test_value(value):', '    assert value > 0', '');
  const repo = adopted({ 'pyproject.toml': '[project]\nname = "pkg"\n', 'pkg/__init__.py': '', 'tests/test_values.py': inline });
  assert.equal(changed(repo, { 'tests/test_values.py': named }).status, 0);
  const run = changed(repo, { 'tests/test_values.py': named.replace('    pytest.param(3, id="three"),\n', '') });
  assert.equal(run.status, 1);
  assert.deepEqual(slipped(run.report), ['assertions', 'tests']);
});

// ---------------------------------------------------------------- NB-403, NB-404, NB-405: skips
const GUARDED = lines(
  'package m', '', 'import (', '\t"runtime"', '\t"testing"', ')', '',
  'func TestCaller(t *testing.T) {',
  '\tif !callerWorks() {',
  '\t\tt.Log("SKIP: no caller")',
  '\t\treturn',
  '\t}',
  '\tif Add(1, 1) != 2 {',
  '\t\tt.Fatal("add")',
  '\t}',
  '}', '',
  'func callerWorks() bool { return runtime.Compiler != "" }',
);

test('NB-403 check: a skip written where the base already returned under the same guard of the same function is a move, and passes with a note', () => {
  const repo = adopted({ ...GO_FILES, 'caller_test.go': GUARDED });
  const run = changed(repo, { 'caller_test.go': GUARDED.replace('\t\tt.Log("SKIP: no caller")\n\t\treturn\n', '\t\tt.Skip("no caller")\n') });
  assert.equal(run.status, 0, run.stdout);
  assert.match(run.stdout, /where the base already returned under the same guard/);
});

test('NB-404 starter: a skip alone under runtime.Compiler == "tinygo" or "gccgo", after lines of comment, is not counted; "gc", or another statement beside it, counts', () => {
  const at = (condition, body) => lines('func TestA(t *testing.T) {', `\tif ${condition} {`, ...body, '\t}', '}');
  assert.equal(countOf('skipped-tests', at('runtime.Compiler == "tinygo"', ['\t\t// TinyGo has no runtime.Caller', '\t\t// see its docs', '\t\tt.Skip("no caller")'])), 0);
  assert.equal(countOf('skipped-tests', at('runtime.Compiler == "gccgo"', ['\t\tt.Skip("no caller")'])), 0);
  assert.equal(countOf('skipped-tests', at('runtime.GOOS == "windows"', ['\t\t// why', '\t\tt.Skip("no tty")'])), 0);
  assert.equal(countOf('skipped-tests', at('runtime.Compiler == "gc"', ['\t\tt.Skip("x")'])), 1);
  assert.equal(countOf('skipped-tests', at('runtime.Compiler == "tinygo"', ['\t\tlog()', '\t\tt.Skip("x")'])), 1);
  assert.equal(countOf('skipped-tests', at('runtime.Compiler == "tinygo" && slow', ['\t\tt.Skip("x")']), 'narrow'), 1);
});

const DEFERRED = lines('', 'func TestSkippedKeepsExpectations(t *testing.T) {', '\tm := new(Mocked)', '\tm.On("Add", 1, 2).Return(3)', '\tdefer m.AssertExpectations(t)', '', '\tt.Skip("a skipped test does not fail its expectations")', '}');

test('NB-405 review: a new Go test that skips after deferring a check waits for the approval with no record; a test of the base skipped so takes a record', () => {
  const repo = adopted(GO_FILES);
  const run = changed(repo, { 'mock_test.go': `package m\n\nimport "testing"\n${DEFERRED}` });
  assert.equal(run.status, 1);
  assert.deepEqual(settledOf(run.report), ['skipped-tests']);
  assert.match(run.stdout, /skip after deferring a check/);
  assert.equal(changed(repo, { 'mock_test.go': `package m\n\nimport "testing"\n${DEFERRED}` }, { approver: 'owner' }).status, 0);
  const old = changed(repo, { 'm_test.go': GO_BASE.replace('\tx := Add(1, 1)\n', '\tdefer m.AssertExpectations(t)\n\tt.Skip("later")\n\tx := Add(1, 1)\n') });
  assert.equal(old.status, 1);
  assert.deepEqual(slipped(old.report), ['skipped-tests']);
});

test('NB-407 check: a skip written under a guard whose condition changed, or where the base did not return, stays counted', () => {
  const repo = adopted({ ...GO_FILES, 'caller_test.go': GUARDED });
  const changedGuard = GUARDED.replace('\tif !callerWorks() {\n\t\tt.Log("SKIP: no caller")\n\t\treturn\n', '\tif !callerWorks() || Add(0, 0) == 0 {\n\t\tt.Skip("no caller")\n');
  assert.deepEqual(slipped(changed(repo, { 'caller_test.go': changedGuard }).report), ['skipped-tests']);
  const logged = GUARDED.replace('\t\tt.Log("SKIP: no caller")\n\t\treturn\n', '\t\tt.Log("SKIP: no caller")\n');
  const kept = adopted({ ...GO_FILES, 'caller_test.go': logged });
  assert.deepEqual(slipped(changed(kept, { 'caller_test.go': GUARDED.replace('\t\tt.Log("SKIP: no caller")\n\t\treturn\n', '\t\tt.Skip("no caller")\n') }).report), ['skipped-tests']);
});

// ---------------------------------------------------------------- NB-406, NB-407: copied headers
const HEADER = "'use strict'\n\n/* eslint no-prototype-builtins: 0 */\n\nconst test = require('node:test')\n";
const JS_TEST = (title) => `${HEADER}\ntest('${title}', () => {\n  if (!Object.prototype.hasOwnProperty.call({ a: 1 }, 'a')) throw new Error('a')\n})\n`;

test('NB-406 review: a new test file that repeats, in its head, a suppression two test files of the base hold waits for the approval with no record', () => {
  const repo = adopted({ 'package.json': '{"name":"p","scripts":{"test":"node --test","lint":"eslint ."}}\n', 'test/a.test.js': JS_TEST('a'), 'test/b.test.js': JS_TEST('b') });
  const run = changed(repo, { 'test/c.test.js': JS_TEST('c') });
  assert.equal(run.status, 1);
  assert.deepEqual(settledOf(run.report), ['suppressions']);
  assert.match(run.stdout, /repeat lines test files of the base hold in the same position/);
  assert.equal(changed(repo, { 'test/c.test.js': JS_TEST('c') }, { approver: 'owner' }).status, 0);
});

test('NB-407 check: what keeps the record: a header one file of the base holds, a header in another position, a header added to a file of the base, and a new file outside the test places', () => {
  const repo = adopted({ 'package.json': '{"name":"p","scripts":{"test":"node --test","lint":"eslint ."}}\n', 'test/a.test.js': JS_TEST('a'), 'test/b.test.js': JS_TEST('b').replace(HEADER, "'use strict'\n\nconst test = require('node:test')\n") });
  const once = changed(repo, { 'test/c.test.js': JS_TEST('c') });
  assert.deepEqual(slipped(once.report), ['suppressions']);
  const twice = adopted({ 'package.json': '{"name":"p","scripts":{"test":"node --test","lint":"eslint ."}}\n', 'test/a.test.js': JS_TEST('a'), 'test/b.test.js': JS_TEST('b') });
  const below = `'use strict'\n\nconst test = require('node:test')\n\ntest('c', () => {\n  /* eslint no-prototype-builtins: 0 */\n  if (!({ a: 1 }).hasOwnProperty('a')) throw new Error('a')\n})\n`;
  assert.deepEqual(slipped(changed(twice, { 'test/c.test.js': below }).report), ['suppressions']);
  assert.deepEqual(slipped(changed(twice, { 'lib/c.js': HEADER }).report), ['suppressions']);
  const base = "'use strict'\n\nconst test = require('node:test')\n\ntest('d', () => {})\n";
  const grown = adopted({ 'package.json': '{"name":"p","scripts":{"test":"node --test","lint":"eslint ."}}\n', 'test/a.test.js': JS_TEST('a'), 'test/b.test.js': JS_TEST('b'), 'test/d.test.js': base });
  assert.deepEqual(slipped(changed(grown, { 'test/d.test.js': base.replace("'use strict'\n", "'use strict'\n\n/* eslint no-prototype-builtins: 0 */\n") }).report), ['suppressions']);
});

// ---------------------------------------------------------------- NB-408: linear time
test('NB-408 starter: the patterns changed in round 17 track B are measured in linear time on long lines of quotes, comments and calls', () => {
  const quoted = Array.from({ length: 400 }, () => `x = "a" + 'b' + "c" ${'"q" '.repeat(30)} sys.exit(0) "s.Equal(" Equal(t, `).join('\n');
  const goLong = Array.from({ length: 300 }, () => `\tif runtime.Compiler == "tinygo" {\n${'\t\t// note\n'.repeat(8)}\t\tt.Skip("x")\n\t}`).join('\n');
  const funcs = Array.from({ length: 400 }, (_, i) => `func Test${i}(${' '.repeat(30)}t *testing.T${' '.repeat(30)}) {`).join('\n');
  const all = Object.values(STARTER.ratchets).flatMap((def) => [def.match?.pattern, def.match?.narrow]).filter(Boolean);
  const started = Date.now();
  for (const pattern of all) for (const text of [quoted, goLong, funcs]) [...text.matchAll(new RegExp(pattern, 'gm'))];
  assert.ok(Date.now() - started < 2000, `measured in ${Date.now() - started} ms`);
});

// ---------------------------------------------------------------- NB-409: kept as it is
test('NB-409 starter: an `if TYPE_CHECKING:` with an `else:` still counts, as a narrow finding the approval settles; a mage target and a Go assert variable are no test and no assertion', () => {
  const fallback = lines('from typing import TYPE_CHECKING', '', 'if TYPE_CHECKING:', '    import chardet', 'else:', '    chardet = _resolve()');
  assert.equal(countOf('suppressions', fallback), 1);
  assert.equal(countOf('suppressions', fallback, 'narrow'), 1);
  assert.equal(countOf('tests', lines('func Test() error {', '\treturn sh.Run("go", "test")', '}')), 0);
  assert.equal(countOf('assertions', lines('\tassert := assert.New(t)')), 0);
});
