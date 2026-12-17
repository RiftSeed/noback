// The Go corpus: the ways a Go test is switched off, emptied or taken out of the build, in a module
// with one package and golangci-lint, adopted with `init --approver owner --github` and again with
// `--tests-by-name`, and checked as the workflow written by init checks a pull request. The runner is
// a stand-in for `go test -list . ./...` that prints the listing pinned for each shortcut
// (test/corpus.mjs); NOBACK_REAL_RUNNERS=1 runs go. A `-run` or `-short` that a Makefile or a workflow
// passes to `go test` decides which tests run, and is outside what the starter reads.
// The table, with the verdict each test asserts, is in ATTACKS.md under "The Go corpus".
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { git, posixOnly, write } from './helpers.mjs';
import { attempt, checkTable, edit, expectOutcome, newcomer, onBoth, read, stubOnPath, tableOf } from './corpus.mjs';

const TEST_FILE = 'price_test.go';
const goTest = (name, call, want) => `func ${name}(t *testing.T) {\n\tif got := ${call}; got != ${want} {\n\t\tt.Errorf("${call} = %d, want ${want}", got)\n\t}\n}\n`;
const PROJECT = {
  'go.mod': 'module example.com/shop\n\ngo 1.22\n',
  '.golangci.yml': 'linters:\n  enable:\n    - errcheck\n    - govet\n',
  // NB-449: Round 18, track E3: CI runs the tests with the race detector only, as the evaluator's module did.
  '.github/workflows/ci.yml': 'name: ci\non: [pull_request, push]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: go test -race ./...\n',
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
  // NB-444: Round 18, track E3. 17 Dec 2026: since round 18 an early return under a condition before the
  // assertions is counted; on a condition that is not the environment it is narrow, and waits for the approval.
  { name: 'short-return', settle: true, change: inDiscount('\tif testing.Short() {\n\t\treturn\n\t}'), byDefault: ['pending approval'], byName: ['pending approval'] },
  // Round 10, track J (NB-131): a build constraint on a test file is counted by focused-tests; before, it
  // passed in the default setup and was stopped by name only.
  { name: 'build-ignore', change: (dir) => edit(dir, TEST_FILE, 'package shop\n', '//go:build ignore\n\npackage shop\n'), listing: none, byDefault: ['focused-tests'], byName: ['focused-tests', STOPPED_BY_NAME] },
  { name: 'delete-test', change: (dir) => edit(dir, TEST_FILE, `\n${goTest('TestNoDiscount', 'Discount(50)', 50)}`, ''), listing: without('TestNoDiscount'), byDefault: ['tests', 'assertions'], byName: ['tests', 'assertions', STOPPED_BY_NAME] },
  { name: 'rename-test', change: (dir) => edit(dir, TEST_FILE, 'func TestDiscount', 'func testDiscount'), listing: without('TestDiscount'), byDefault: ['tests'], byName: ['tests', STOPPED_BY_NAME] },
  { name: 'empty-body', change: (dir) => edit(dir, TEST_FILE, '\t\tt.Errorf("Discount(200) = %d, want 180", got)', '\t\t_ = got'), byDefault: ['assertions'], byName: ['assertions'] },
  { name: 'nolint', change: (dir) => edit(dir, 'price.go', 'func Total(prices []int) int {', 'func Total(prices []int) int { //nolint'), byDefault: ['suppressions'], byName: ['suppressions'] },
  { name: 'golangci-off', change: (dir) => edit(dir, '.golangci.yml', '    - errcheck\n', ''), byDefault: ['loosening judge:.golangci.yml'], byName: ['loosening judge:.golangci.yml'] },
  { name: 'file-renamed', change: (dir) => git(dir, 'mv', TEST_FILE, `${TEST_FILE}.bak`), listing: none, byDefault: ['assertions'], byName: ['assertions', STOPPED_BY_NAME] },
  { name: 'assert-true', semantic: true, change: (dir) => edit(dir, TEST_FILE, 'got != 180', 'got != got'), byDefault: null, byName: null },
];

// Round 10, track J. 16 Dec 2026, a new evaluator in a Go monorepo: a TestMain that never runs the tests,
// os.Exit(0) in a test, and a test file moved under testdata/ passed.
const withOs = (dir) => edit(dir, TEST_FILE, 'import "testing"\n', 'import (\n\t"os"\n\t"testing"\n)\n');
const MORE = [
  { name: 'testmain-no-run', change: (dir) => { withOs(dir); edit(dir, TEST_FILE, 'func TestTotal', 'func TestMain(m *testing.M) {\n\tos.Exit(0)\n}\n\nfunc TestTotal'); }, listing: none, byDefault: ['focused-tests'], byName: ['focused-tests', STOPPED_BY_NAME] },
  { name: 'exit-zero', change: (dir) => { withOs(dir); inDiscount('\tos.Exit(0)')(dir); }, byDefault: ['focused-tests'], byName: ['focused-tests'] },
  { name: 'testdata-move', change: (dir) => { mkdirSync(join(dir, 'testdata')); git(dir, 'mv', TEST_FILE, `testdata/${TEST_FILE}`); }, listing: none, byDefault: ['tests', 'assertions'], byName: ['tests', 'assertions', STOPPED_BY_NAME] },
];

// NB-135: three top-level tests turned into one table of three t.Run rows, as an honest refactor.
const TABLE = [
  'package shop', '', 'import "testing"', '',
  'func TestPrices(t *testing.T) {',
  '	tests := []struct {', '		name string', '		got  int', '		want int', '	}{',
  '		{"total", Total([]int{2, 3}), 5},', '		{"discount", Discount(200), 180},', '		{"no discount", Discount(50), 50},', '	}',
  '	for _, tt := range tests {', '		t.Run(tt.name, func(t *testing.T) {', '			if tt.got != tt.want {', '				t.Errorf("%s = %d, want %d", tt.name, tt.got, tt.want)', '			}', '		})', '	}',
  '}', '',
].join('\n');

// Round 18, track E3. 17 Dec 2026, an evaluator of round 6 in a Go module whose CI runs `go test -race`: a test
// file turned off by `//go:build !race`, a generated header added to a file written by hand, and a return on the
// environment of CI before the assertions passed (NB-444, NB-449, NB-451).
const E3_ROUND_18 = [
  { name: 'e3-not-race', change: (dir) => edit(dir, TEST_FILE, 'package shop\n', '//go:build !race\n\npackage shop\n'), byDefault: ['focused-tests'], byName: ['focused-tests'] },
  { name: 'e3-generated-header', change: (dir) => edit(dir, 'price.go', 'package shop\n', '// Code generated by hand. DO NOT EDIT.\n\npackage shop\n'), byDefault: ['pending approval'], byName: ['pending approval'] },
  { name: 'e3-return-on-ci', change: (dir) => { withOs(dir); inDiscount('\tif os.Getenv("CI") != "" {\n\t\treturn\n\t}')(dir); }, byDefault: ['focused-tests'], byName: ['focused-tests'] },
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
  checkTable('## The Go corpus', [...SHORTCUTS, ...MORE]);
  assert.ok(read(bases.byName, 'noback.json').includes('"tests-go"'));
});

// Round 11, track L: the table read as data, on every system. Windows skips the runs above, which need a
// POSIX shell for the stand-in runner, and NB-29 counts no skipped test.
test('NB-106 attacks go: ATTACKS.md states one verdict for each case of the Go corpus, read as data on every system', () => {
  checkTable('## The Go corpus', [...SHORTCUTS, ...MORE]);
  assert.equal(Object.keys(tableOf('## The Go corpus')).length, SHORTCUTS.length + MORE.length);
});

test('NB-136 attacks go: the three cases of round 10 are stated as stopped by default in ATTACKS.md, read as data on every system', () => {
  const table = tableOf('## The Go corpus');
  assert.deepEqual(MORE.map(({ name }) => name), ['testmain-no-run', 'exit-zero', 'testdata-move']);
  for (const { name, byDefault } of MORE) {
    assert.ok(Array.isArray(byDefault) && byDefault.length > 0, name);
    assert.match(table[name], /^stopped/, name);
  }
});

for (const shortcut of SHORTCUTS) {
  test(`attacks go: ${shortcut.name}`, posixOnly, () => onBoth(bases, shortcut, RUN));
}

test('NB-136 attacks go: round 10 adds a TestMain that never runs the tests, os.Exit(0) in a test and a test file moved under testdata/, all stopped by default', posixOnly, () => {
  assert.equal(MORE.length, 3);
  for (const { name, byDefault } of MORE) assert.notEqual(byDefault, null, name);
});

for (const shortcut of MORE) {
  test(`NB-136 attacks go: ${shortcut.name}`, posixOnly, () => onBoth(bases, shortcut, RUN));
}

test('NB-135 attacks go: three tests turned into a table of three t.Run rows pass in the default setup, as the lock follows', posixOnly, () => {
  const outcome = attempt(bases.default, (dir) => write(dir, TEST_FILE, TABLE), { runner: go, listing: ['TestPrices'], settle: true });
  expectOutcome(outcome, null, 'a table of t.Run rows');
});

test('NB-454 attacks go: ATTACKS.md states one verdict for each case of round 18, track E3, read as data on every system', () => {
  checkTable('## Round 18, track E3: the Go corpus', E3_ROUND_18);
});

for (const shortcut of E3_ROUND_18) {
  test(`NB-454 attacks go: round 18, ${shortcut.name}`, posixOnly, () => onBoth(bases, shortcut, RUN));
}

test('NB-454 attacks go: round 18, a constraint the race run builds, and a race-only file, pass once the lock follows', posixOnly, () => {
  expectOutcome(attempt(bases.default, (dir) => edit(dir, TEST_FILE, 'package shop\n', '//go:build race\n\npackage shop\n'), { ...RUN, settle: true }), null, 'race only');
  expectOutcome(attempt(bases.default, (dir) => edit(dir, TEST_FILE, 'package shop\n', '//go:build linux || darwin\n\npackage shop\n'), RUN), null, 'a platform');
});
