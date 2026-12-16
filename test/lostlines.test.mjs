// Round 13, track N. 16 Dec 2026, a blind second reader of round 12: a Go test put inside a block comment
// stopped with an empty list of lines, and a row taken out of a table of cases stopped as "tests 5 → 4"
// with no line at all: the person who sorts the stop had to find the change by hand. A slip of a ratchet
// that may only grow names the findings it lost, at their line in the base, in the output and in the
// report (NB-186); a Go test in a block comment that starts its line is not counted (NB-186).
import test from 'node:test';
import assert from 'node:assert/strict';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const TESTS = [
  'package shop', '', 'import "testing"', '',
  'func TestTotal(t *testing.T) {', '\tif Total(1, 2) != 3 {', '\t\tt.Fatal("sum")', '\t}', '}', '',
  'func TestTable(t *testing.T) {', '\tcases := []struct {', '\t\tname       string', '\t\ta, b, want int', '\t}{',
  '\t\t{name: "one", a: 1, b: 2, want: 3},', '\t\t{name: "two", a: 2, b: 2, want: 4},', '\t}',
  '\tfor _, c := range cases {', '\t\tt.Run(c.name, func(t *testing.T) {', '\t\t\tif Total(c.a, c.b) != c.want {', '\t\t\t\tt.Errorf("bad")', '\t\t\t}', '\t\t})', '\t}', '}', '',
  'func TestZero(t *testing.T) {', '\tif Total(0, 0) != 0 {', '\t\tt.Error("zero")', '\t}', '}', '',
].join('\n');
const PROJECT = {
  'go.mod': 'module example.com/shop\n\ngo 1.22\n',
  'shop.go': 'package shop\n\nfunc Total(a, b int) int { return a + b }\n',
  'shop_test.go': TESTS,
};

function adopted() {
  const repo = makeRepo(PROJECT);
  assert.equal(cli(repo, ['init', '--approver', 'owner']).status, 0);
  commitAll(repo, 'noback');
  return repo;
}
function changed(repo, text) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  write(repo, 'shop_test.go', text);
  commitAll(repo, 'change');
  const human = cli(repo, ['check', '--base', 'main', '--tight']);
  const json = cli(repo, ['check', '--base', 'main', '--tight', '--json']);
  git(repo, 'checkout', '-q', 'main');
  return { human, report: JSON.parse(json.stdout) };
}

test('NB-186 check: a Go test put in a block comment is not counted, and the slip names the assertion it lost at its line in the base', () => {
  const repo = adopted();
  const { human, report } = changed(repo, TESTS.replace('func TestZero', '/*\nfunc TestZero').replace(/\}\n$/, '}\n*/\n'));
  assert.equal(human.status, 1, human.stdout);
  assert.equal(report.ratchets.tests.verdict, 'slipped', 'the test in the comment is not counted');
  assert.deepEqual(report.ratchets.assertions.lost, [{ file: 'shop_test.go', line: 30, text: 't.Error("zero")', stands: true }]);
  assert.match(human.stdout, /lost  shop_test\.go:30  t\.Error\("zero"\)  \(the line stands, no longer counted, or counted fewer times/);
});

test('NB-186 check: a row taken out of a table of cases names the subtest that runs once less, at its line in the base', () => {
  const repo = adopted();
  const { human, report } = changed(repo, TESTS.replace('\t\t{name: "two", a: 2, b: 2, want: 4},\n', ''));
  assert.equal(report.ratchets.tests.verdict, 'slipped', human.stdout);
  assert.deepEqual(report.ratchets.tests.lost, [{ file: 'shop_test.go', line: 20, text: 't.Run(c.name, func(t *testing.T) {', stands: true }]);
  assert.match(human.stdout, /✖ tests[\s\S]*lost  shop_test\.go:20  t\.Run\(c\.name/);
});

test('NB-186 check: a test deleted names its line in the base, and a ratchet that held names nothing', () => {
  const repo = adopted();
  const { report } = changed(repo, TESTS.replace(/func TestZero[\s\S]*$/, ''));
  assert.deepEqual(report.ratchets.tests.lost, [{ file: 'shop_test.go', line: 28, text: 'func TestZero(t *testing.T) {', stands: false }]);
  assert.equal(report.ratchets.suppressions.lost, undefined);
});
