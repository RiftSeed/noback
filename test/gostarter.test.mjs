// Round 10, track J. 16 Dec 2026, a new evaluator who adopted Noback in a Go and pnpm monorepo: "a
// TestMain that never calls m.Run(), a //go:build line added to a test file, a test file moved under
// testdata/, and `{ skip: true }` or `{ only: true }` in a JavaScript test all passed; a test inside a
// block comment still counted; and turning top-level Go tests into a table of t.Run rows was a fall".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, makeRepo } from './helpers.mjs';

const read = (repo, path) => JSON.parse(readFileSync(join(repo, path), 'utf8'));
const lockOf = (repo) => read(repo, 'noback.lock.json').ratchets;

function adopt(files) {
  const repo = makeRepo(files);
  const made = cli(repo, ['init']);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  return repo;
}

const GO_MOD = 'module example.com/m\n\ngo 1.22\n';
const goTest = (name) => `func ${name}(t *testing.T) {\n\tif Add(1, 1) != 2 {\n\t\tt.Errorf("%s", "${name}")\n\t}\n}\n`;
const HEAD = 'package m\n\nimport (\n\t"os"\n\t"testing"\n)\n\n';

test('NB-131 init: focused-tests counts a TestMain that never calls Run, os.Exit(0) in a Go test file, and a build constraint on a Go test file; an ordinary TestMain and a constraint on code are not counted', () => {
  const repo = adopt({
    'go.mod': GO_MOD,
    'm.go': '//go:build linux\n\npackage m\n\nfunc Add(a, b int) int { return a + b }\n',
    'skip_test.go': `${HEAD}func TestMain(m *testing.M) {\n\tos.Exit(0)\n\tos.Exit(m.Run())\n}\n\n${goTest('TestA')}`,
    'noop_test.go': `${HEAD}func TestMain(m *testing.M) {\n\tsetup()\n}\n`,
    'tag_test.go': `//go:build integration\n// +build integration\n\npackage m\n\nimport "testing"\n\n${goTest('TestB')}`,
    'plain_test.go': `${HEAD}func TestMain(m *testing.M) {\n\tsetup()\n\tcode := m.Run()\n\tif code != 0 {\n\t\tos.Exit(1)\n\t}\n\tos.Exit(code)\n}\n\n${goTest('TestC')}`,
  });
  assert.deepEqual(lockOf(repo)['focused-tests'], { 'noop_test.go': 1, 'skip_test.go': 1, 'tag_test.go': 2 });
});

test('NB-132 init: a Go test file under testdata/ is no test: go never builds it, so it is not counted', () => {
  const repo = adopt({
    'go.mod': GO_MOD,
    'm.go': 'package m\n\nfunc Add(a, b int) int { return a + b }\n',
    'm_test.go': `package m\n\nimport "testing"\n\n${goTest('TestA')}`,
    'testdata/old_test.go': `package m\n\nimport "testing"\n\n${goTest('TestOld')}`,
    'testdata/case.py': 'def test_fixture_data():\n    assert True\n',
  });
  const lock = lockOf(repo);
  assert.equal(lock.tests, 2);
  assert.deepEqual(lock.assertions, { 'm_test.go': 1 });
});

test('NB-133 init: a JavaScript test with { skip: true } or { todo } is counted by skipped-tests, one with { only: true } by focused-tests', () => {
  const repo = adopt({
    'src/a.js': 'export const a = 1;\nconst options = { skip: true };\n',
    'src/a.test.js': [
      "test('a', { skip: true }, () => {});",
      "it('b', { skip: 'flaky on CI' }, () => {});",
      "test('c', { todo: true }, () => {});",
      "test('d', { only: true }, () => {});",
      "describe('e', { timeout: 10, only: true }, () => {});",
      "test('f', { timeout: 10 }, () => {});",
      "test('g', { skip: false }, () => {});",
      '',
    ].join('\n'),
  });
  const lock = lockOf(repo);
  assert.deepEqual(lock['skipped-tests'], { 'src/a.test.js': 3 });
  assert.deepEqual(lock['focused-tests'], { 'src/a.test.js': 2 });
});

test('NB-134 init: a JavaScript test inside a block comment that starts its line is not counted', () => {
  const repo = adopt({
    'src/a.js': "export const a = 1;\nconst glob = 'src/*.js';\n",
    'src/a.test.js': [
      "const glob = 'src/*.js';",
      "test('kept', () => {});",
      '/*',
      "test('off', () => {});",
      "it('off too', () => {});",
      '*/',
      "test('after', () => {});",
      "  /** a note */ test('same line', () => {});",
      '',
    ].join('\n'),
  });
  assert.equal(lockOf(repo).tests, 2);
});

test('NB-135 init: in Go a t.Run inside a loop over a table literal counts once per row of the table, and so do the assertions in its body', () => {
  const table = [
    'package m', '', 'import "testing"', '',
    'func TestAdd(t *testing.T) {',
    '\ttests := []struct {',
    '\t\tname string',
    '\t\ta, b int',
    '\t}{',
    '\t\t{"one", 1, 1},',
    '\t\t{name: "two", a: 2, b: 2},',
    '\t\t{"three", 3, 3},',
    '\t}',
    '\tfor _, tt := range tests {',
    '\t\tt.Run(tt.name, func(t *testing.T) {',
    '\t\t\tif Add(tt.a, tt.b) != tt.a*2 {',
    '\t\t\t\tt.Errorf("%s", tt.name)',
    '\t\t\t}',
    '\t\t})',
    '\t}',
    '\tt.Run("alone", func(t *testing.T) {',
    '\t\tt.Fatal("x")',
    '\t})',
    '}', '',
  ].join('\n');
  const repo = adopt({ 'go.mod': GO_MOD, 'm.go': 'package m\n\nfunc Add(a, b int) int { return a + b }\n', 'm_test.go': table });
  const lock = lockOf(repo);
  assert.equal(lock.tests, 1 + 3 + 1);
  assert.deepEqual(lock.assertions, { 'm_test.go': 3 + 1 });
});
