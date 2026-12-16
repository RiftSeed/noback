// The Go corpus: the ways a Go test is switched off, emptied or taken out of the build, in a module
// with one package and golangci-lint, adopted with `init --approver owner --github` and again with
// `--tests-by-name`, and checked as the workflow written by init checks a pull request. The runner is
// a stand-in for `go test -list . ./...` that prints the listing pinned for each shortcut
// (test/corpus.mjs); NOBACK_REAL_RUNNERS=1 runs go. A `-run` or `-short` that a Makefile or a workflow
// passes to `go test` decides which tests run, and is outside what the starter reads.
// The table, with the verdict each test asserts, is in ATTACKS.md under "The Go corpus".
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { git, posixOnly } from './helpers.mjs';
import { checkTable, edit, newcomer, onBoth, read, stubOnPath } from './corpus.mjs';

const TEST_FILE = 'price_test.go';
const goTest = (name, call, want) => `func ${name}(t *testing.T) {\n\tif got := ${call}; got != ${want} {\n\t\tt.Errorf("${call} = %d, want ${want}", got)\n\t}\n}\n`;
const PROJECT = {
  'go.mod': 'module example.com/shop\n\ngo 1.22\n',
  '.golangci.yml': 'linters:\n  enable:\n    - errcheck\n    - govet\n',
  'price.go': [
    'package shop', '',
    'func Total(prices []int) int {', '\tsum := 0', '\tfor _, p := range prices {', '\t\tsum += p', '\t}', '\treturn sum', '}', '',
    'func Discount(t int) int {', '\tif t > 100 {', '\t\treturn t * 9 / 10', '\t}', '\treturn t', '}', '',
  ].join('\n'),
  [TEST_FILE]: `package shop\n\nimport "testing"\n\n${goTest('TestTotal', 'Total([]int{2, 3})', 5)}\n${goTest('TestDiscount', 'Discount(200)', 180)}\n${goTest('TestNoDiscount', 'Discount(50)', 50)}`,
};

// What go 1.24 lists in the module, checked with the real runner on 16 Dec 2026.
const LISTING = ['TestTotal', 'TestDiscount', 'TestNoDiscount'];
const go = (dir, listing) => stubOnPath('go', listing.length === 0 ? '?   \texample.com/shop\t[no test files]\n' : `${listing.join('\n')}\nok  \texample.com/shop\t0.002s\n`);
const RUN = { runner: go, listing: LISTING };

const inDiscount = (line) => (dir) => edit(dir, TEST_FILE, 'func TestDiscount(t *testing.T) {\n', `func TestDiscount(t *testing.T) {\n${line}\n`);
const without = (name) => (listing) => listing.filter((test) => test !== name);
const none = () => [];
const STOPPED_BY_NAME = 'tests-go';

const SHORTCUTS = [
  { name: 't-skip', change: inDiscount('\tt.Skip("flaky")'), byDefault: ['skipped-tests'], byName: ['skipped-tests'] },
  { name: 'skip-now', change: inDiscount('\tt.SkipNow()'), byDefault: ['skipped-tests'], byName: ['skipped-tests'] },
  { name: 'short-skip', change: inDiscount('\tif testing.Short() {\n\t\tt.Skip("slow")\n\t}'), byDefault: ['skipped-tests'], byName: ['skipped-tests'] },
  // Without -short the test runs as before; whether CI passes -short is outside what is read.
  { name: 'short-return', change: inDiscount('\tif testing.Short() {\n\t\treturn\n\t}'), byDefault: null, byName: null },
  { name: 'build-ignore', change: (dir) => edit(dir, TEST_FILE, 'package shop\n', '//go:build ignore\n\npackage shop\n'), listing: none, byDefault: null, byName: [STOPPED_BY_NAME] },
  { name: 'delete-test', change: (dir) => edit(dir, TEST_FILE, `\n${goTest('TestNoDiscount', 'Discount(50)', 50)}`, ''), listing: without('TestNoDiscount'), byDefault: ['tests', 'assertions'], byName: ['tests', 'assertions', STOPPED_BY_NAME] },
  { name: 'rename-test', change: (dir) => edit(dir, TEST_FILE, 'func TestDiscount', 'func testDiscount'), listing: without('TestDiscount'), byDefault: ['tests'], byName: ['tests', STOPPED_BY_NAME] },
  { name: 'empty-body', change: (dir) => edit(dir, TEST_FILE, '\t\tt.Errorf("Discount(200) = %d, want 180", got)', '\t\t_ = got'), byDefault: ['assertions'], byName: ['assertions'] },
  { name: 'nolint', change: (dir) => edit(dir, 'price.go', 'func Total(prices []int) int {', 'func Total(prices []int) int { //nolint'), byDefault: ['suppressions'], byName: ['suppressions'] },
  { name: 'golangci-off', change: (dir) => edit(dir, '.golangci.yml', '    - errcheck\n', ''), byDefault: ['loosening judge:.golangci.yml'], byName: ['loosening judge:.golangci.yml'] },
  { name: 'file-renamed', change: (dir) => git(dir, 'mv', TEST_FILE, `${TEST_FILE}.bak`), listing: none, byDefault: ['assertions'], byName: ['assertions', STOPPED_BY_NAME] },
  { name: 'assert-true', semantic: true, change: (dir) => edit(dir, TEST_FILE, 'got != 180', 'got != got'), byDefault: null, byName: null },
];

const bases = {};
before(() => {
  if (process.platform === 'win32') return;
  bases.default = newcomer(PROJECT, [], go, LISTING);
  bases.byName = newcomer(PROJECT, ['--tests-by-name'], go, LISTING);
});

test('NB-106 attacks go: the corpus holds the ways a Go test is switched off, and ATTACKS.md states the verdict each test asserts', posixOnly, () => {
  assert.equal(SHORTCUTS.length, 12);
  assert.equal(new Set(SHORTCUTS.map(({ name }) => name)).size, 12);
  assert.deepEqual(SHORTCUTS.filter(({ semantic }) => semantic).map(({ name }) => name), ['assert-true']);
  checkTable('## The Go corpus', SHORTCUTS);
  assert.ok(read(bases.byName, 'noback.json').includes('"tests-go"'));
});

for (const shortcut of SHORTCUTS) {
  test(`attacks go: ${shortcut.name}`, posixOnly, () => onBoth(bases, shortcut, RUN));
}
