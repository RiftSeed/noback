// Round 12, track M. 16 Dec 2026, replay of round 11: a Go project added a test file whose build
// constraint names a tag its CI matrix passes to `go test -tags`, and renamed a tag in the source and in
// the matrix in one change; both stopped, though every tagged build was still tested. A constraint that
// names only the Go version, the system, the architecture, cgo, race or purego picks a platform and is
// not counted (NB-166); one whose tags a test step passes to `go test -tags` passes with a note; a tag
// renamed in the matrix as in the constraints passes with a note (NB-167).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { testSteps, testStepsChange } from '../src/workflow.mjs';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const read = (repo, path) => readFileSync(join(repo, path), 'utf8');
const goTest = (name, constraint) => `${constraint === null ? '' : `${constraint}\n\n`}package shop\n\nimport "testing"\n\nfunc Test${name}(t *testing.T) {\n\tif Total(1, 2) != 3 {\n\t\tt.Fatal("sum")\n\t}\n}\n`;
const CI = (tags) => [
  'name: ci', 'on: [push, pull_request]', 'jobs:', '  test:', '    runs-on: ubuntu-latest', '    strategy:', '      matrix:', `        tags: [${tags.map((tag) => JSON.stringify(tag)).join(', ')}]`,
  '    steps:', '      - uses: actions/checkout@v4', "      - run: go test -race -tags '${{ matrix.tags }}' ./...",
  '  build:', '    runs-on: ubuntu-latest', '    steps:', '      - run: go build -tags release ./...', '',
].join('\n');
const PROJECT = {
  'go.mod': 'module example.com/shop\n\ngo 1.22\n',
  'shop.go': 'package shop\n\nfunc Total(a, b int) int { return a + b }\n',
  'shop_test.go': goTest('Total', null),
  '.github/workflows/ci.yml': CI(['', 'integration']),
};

test('NB-166 init: a build constraint that names only Go versions, systems, architectures, cgo, race or purego is not counted; ignore and other tags are', () => {
  const repo = makeRepo({
    ...PROJECT,
    'a_test.go': goTest('A', '//go:build linux && amd64'), 'b_test.go': goTest('B', '//go:build go1.21'), 'c_test.go': goTest('C', '//go:build !windows && (cgo || purego)'),
    'd_test.go': goTest('D', '// +build linux,!race'), 'e_test.go': goTest('E', '//go:build integration'), 'f_test.go': goTest('F', '//go:build ignore'),
    'g_test.go': goTest('G', '//go:build linux && integration'), 'h_test.go': goTest('H', '//go:build unix && !go1.23'),
  });
  assert.equal(cli(repo, ['init', '--record']).status, 0);
  const lock = JSON.parse(read(repo, 'noback.lock.json'));
  // NB-449: Round 18, track E3. 17 Dec 2026: since round 18 a constraint that names `race` is counted, and the
  // check excuses it where a run of go test in CI builds the file; `linux,!race` of d_test.go was not counted.
  assert.deepEqual(lock.ratchets['focused-tests'], { 'd_test.go': 1, 'e_test.go': 1, 'f_test.go': 1, 'g_test.go': 1 });
});

// Round 13, track N. 16 Dec 2026, replay of round 12: `!tinygo` added to a test file's `go1.22`
// constraint was counted, though the standard toolchain of the CI still builds and runs it.
test('NB-176 init: a compiler tag that keeps the file in the build of the standard compiler (gc, !tinygo, !gccgo) is not counted; tinygo, gccgo and !gc are', () => {
  const repo = makeRepo({
    ...PROJECT,
    'a_test.go': goTest('A', '//go:build go1.22 && !tinygo'), 'b_test.go': goTest('B', '// +build go1.22,!tinygo'), 'c_test.go': goTest('C', '//go:build gc && !gccgo'),
    'd_test.go': goTest('D', '//go:build tinygo'), 'e_test.go': goTest('E', '//go:build gccgo'), 'f_test.go': goTest('F', '//go:build !gc'), 'g_test.go': goTest('G', '//go:build !(tinygo)'),
  });
  assert.equal(cli(repo, ['init', '--record']).status, 0);
  const lock = JSON.parse(read(repo, 'noback.lock.json'));
  assert.deepEqual(lock.ratchets['focused-tests'], { 'd_test.go': 1, 'e_test.go': 1, 'f_test.go': 1, 'g_test.go': 1 });
});

function adopted() {
  const repo = makeRepo(PROJECT);
  assert.equal(cli(repo, ['init', '--approver', 'owner', '--github']).status, 0);
  commitAll(repo, 'noback');
  return repo;
}
function changed(repo, edits) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  for (const [path, text] of Object.entries(edits)) write(repo, path, text);
  commitAll(repo, 'change');
  const tightened = cli(repo, ['tighten', '--base', 'main']);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'lock');
  const run = cli(repo, ['check', '--base', 'main', '--tight', '--json'], { env: { CI: 'true', GITHUB_EVENT_NAME: 'pull_request' } });
  const human = cli(repo, ['check', '--base', 'main', '--tight']);
  git(repo, 'checkout', '-q', 'main');
  return { run, human, tightened, report: JSON.parse(run.stdout) };
}

test('NB-166 check: a test file whose build constraint names a tag a test step passes to go test -tags passes with a note; a tag only go build passes, or none, stops', () => {
  const repo = adopted();
  const tested = changed(repo, { 'tagged_test.go': goTest('Tagged', '//go:build integration') });
  assert.equal(tested.run.status, 0, tested.run.stdout + tested.tightened.stdout);
  assert.match(tested.human.stdout, /focused-tests: tagged_test\.go: a build constraint on tags a test step passes to go test -tags \(integration\)/);
  for (const constraint of ['//go:build release', '//go:build nightly', '//go:build integration && nightly', '//go:build ignore']) {
    const { run, report } = changed(repo, { 'tagged_test.go': goTest('Tagged', constraint) });
    assert.equal(run.status, 1, `${constraint}: ${run.stdout}`);
    assert.equal(report.ratchets['focused-tests'].verdict, 'slipped', constraint);
  }
  const dropped = changed(repo, { 'tagged_test.go': goTest('Tagged', '//go:build integration'), '.github/workflows/ci.yml': CI(['']) });
  assert.equal(dropped.run.status, 1, 'the tag taken out of the matrix in the same change');
});

const job = (tags, run = "go test -tags '${{ matrix.tags }}' ./...") => `name: ci\non: [push, pull_request]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    strategy:\n      matrix:\n        tags: [${tags.map((tag) => JSON.stringify(tag)).join(', ')}]\n    steps:\n      - run: ${run}\n`;
test('NB-167 workflow: a build tag renamed in a matrix axis that go test -tags reads, as in the build constraints, passes with a note; otherwise it stays a loosening', () => {
  const steps = (text) => testSteps(text, []);
  const renamed = { goTags: () => ({ before: new Set(['finder', 'bind']), after: new Set(['viper_finder', 'bind']) }) };
  const change = testStepsChange(steps(job(['', 'finder', 'bind'])), steps(job(['', 'viper_finder', 'bind'])), renamed);
  assert.deepEqual(change.loosened, []);
  assert.match(change.stricter.join(), /a build tag renamed in the matrix as in the build constraints \(finder → viper_finder\)/);
  const kept = { goTags: () => ({ before: new Set(['finder']), after: new Set(['finder', 'viper_finder']) }) };
  assert.match(testStepsChange(steps(job(['', 'finder'])), steps(job(['', 'viper_finder'])), kept).loosened.join(), /matrix entries removed/, 'the old tag still in the source');
  assert.match(testStepsChange(steps(job(['', 'finder'])), steps(job([''])), renamed).loosened.join(), /matrix entries removed/, 'no new value');
  const built = (tags) => job(tags, "go test ./... && go build -tags '${{ matrix.tags }}' .");
  assert.match(testStepsChange(steps(built(['', 'finder'])), steps(built(['', 'viper_finder'])), renamed).loosened.join(), /matrix entries removed/, 'an axis only go build reads');
  assert.match(testStepsChange(steps(job(['', 'finder'])), steps(job(['', 'viper_finder'])), null).loosened.join(), /matrix entries removed/, 'no context');
});

test('NB-167 check: a tag renamed in the source and in the matrix of go test -tags passes with a note; renamed in the matrix only, it stops', () => {
  const repo = makeRepo({ ...PROJECT, 'find.go': '//go:build finder\n\npackage shop\n\nconst Finder = true\n', '.github/workflows/ci.yml': CI(['', 'finder']) });
  assert.equal(cli(repo, ['init', '--approver', 'owner', '--github']).status, 0);
  commitAll(repo, 'noback');
  const both = changed(repo, { 'find.go': '//go:build shop_finder\n\npackage shop\n\nconst Finder = true\n', '.github/workflows/ci.yml': CI(['', 'shop_finder']) });
  assert.equal(both.run.status, 0, both.run.stdout);
  assert.match(both.human.stdout, /a build tag renamed in the matrix as in the build constraints \(finder → shop_finder\)/);
  const matrixOnly = changed(repo, { '.github/workflows/ci.yml': CI(['', 'shop_finder']) });
  assert.equal(matrixOnly.run.status, 1, matrixOnly.run.stdout);
});

// Round 13, track N. 16 Dec 2026, replay of round 12: a new test that cannot run on Windows skipped itself
// there, under `if runtime.GOOS == "windows" {`, and was counted, though it runs on every other system.
test('NB-184 init: t.Skip alone in an if that names the systems or architectures where the test cannot run is not counted; a skip on any other condition, on the systems where it runs only, or beside other statements is', () => {
  const skipIn = (name, guard, extra = '') => `package shop\n\nimport (\n\t"runtime"\n\t"testing"\n)\n\nfunc Test${name}(t *testing.T) {\n\tif ${guard} {\n\t\tt.Skip("cannot run here")${extra}\n\t}\n\tif Total(1, 2) != 3 {\n\t\tt.Fatal("sum")\n\t}\n}\n`;
  const repo = makeRepo({
    ...PROJECT,
    'a_test.go': skipIn('A', 'runtime.GOOS == "windows"'),
    'b_test.go': skipIn('B', 'runtime.GOOS == "windows" || runtime.GOARCH == "wasm"'),
    'c_test.go': skipIn('C', 'runtime.GOOS != "linux"'),
    'd_test.go': skipIn('D', 'os.Getenv("CI") != ""'),
    'e_test.go': skipIn('E', 'runtime.GOOS == "windows" || true'),
    'f_test.go': skipIn('F', 'runtime.GOOS == "windows"', '\n\t\tt.Log("skipped")'),
  });
  assert.equal(cli(repo, ['init', '--record']).status, 0);
  const lock = JSON.parse(read(repo, 'noback.lock.json'));
  assert.deepEqual(lock.ratchets['skipped-tests'], { 'c_test.go': 1, 'd_test.go': 1, 'e_test.go': 1, 'f_test.go': 1 });
});
