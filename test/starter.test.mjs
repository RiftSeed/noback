import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const read = (repo, path) => JSON.parse(readFileSync(join(repo, path), 'utf8'));
const lockOf = (repo) => read(repo, 'noback.lock.json').ratchets;

const JS_TEST = [
  "import { assert, expect } from 'vitest';",
  'import {',
  '  assert as check,',
  "} from 'node:assert';",
  'describe.only("group", () => {',
  '  it("a", () => {',
  '    expect(sum(1, 2)).toBe(3);',
  '    expect.soft(sum(1, 1)).toBe(2);',
  '    assert.equal(sum(0, 0), 0);',
  '    // expect(sum(2, 2)).toBe(4);',
  '  });',
  '  fit("b", () => {});',
  '  test.only.each([1])("c %i", () => {});',
  '});',
  '',
].join('\n');
const PY_TEST = [
  'import pytest',
  'def test_add():',
  '    assert add(1, 2) == 3',
  '    # assert add(0, 0) == 0',
  'class TestCalc(unittest.TestCase):',
  '    def test_x(self):',
  '        self.assertEqual(add(1, 1), 2)',
  '        with pytest.raises(ValueError):',
  '            add(None)',
  '',
].join('\n');
const GO_TEST = 'func TestAdd(t *testing.T) {\n\tif add(1, 2) != 3 {\n\t\tt.Errorf("want 3")\n\t}\n\tassert.Equal(t, 1, 1)\n\trequire.NoError(t, err)\n}\n';
const RS_TEST = '#[test]\nfn adds() {\n    assert_eq!(add(1, 2), 3);\n    debug_assert!(true);\n    assert!(ok());\n}\n';

test('NB-54 init: on test files only, focused-tests counts a test marked only and assertions counts what a test checks', () => {
  const repo = makeRepo({
    'src/app.test.ts': JS_TEST,
    'tests/test_calc.py': PY_TEST,
    'calc/calc_test.go': GO_TEST,
    'tests/adds.rs': RS_TEST,
    'src/app.ts': 'it.only("not a test file", () => {});\nexpect(x);\nassertEqual(a, b);\n',
  });
  const { status, stdout } = cli(repo, ['init']);
  assert.equal(status, 0, stdout);
  const ratchets = read(repo, 'noback.json').ratchets;
  // NB-61: with test files, @ts-expect-error has a ratchet of its own that leaves them out; NB-164: so do
  // the coverage pragmas, beside a Python file (round 12, track M).
  assert.deepEqual(Object.keys(ratchets), ['suppressions', 'expect-error', 'cover-pragmas', 'skipped-tests', 'focused-tests', 'tests', 'assertions']);
  assert.deepEqual([ratchets['focused-tests'].type, ratchets['focused-tests'].better, ratchets.assertions.type, ratchets.assertions.better], ['counts', 'lower', 'counts', 'higher']);
  const globs = ratchets.assertions.match.in.filter((glob) => !glob.startsWith('!'));
  // NB-156: with a test file, each extension of JavaScript or TypeScript present has every default place.
  // NB-234: Round 14, track R: beside test_*.py, the other name pytest collects by default, *_test.py.
  assert.deepEqual(globs, ['**/*.test.ts', '**/*.spec.ts', '**/test/**/*.ts', '**/tests/**/*.ts', '**/__tests__/**', '**/test_*.py', '**/*_test.py', '**/*_test.go', 'tests/**/*.rs'], 'the globs that reach a tracked file, and the default places of the extensions present');
  assert.deepEqual(ratchets['focused-tests'].match.in, ratchets.assertions.match.in);
  const lock = lockOf(repo);
  assert.deepEqual(lock['focused-tests'], { 'src/app.test.ts': 3 });
  assert.deepEqual(lock.assertions, { 'calc/calc_test.go': 3, 'src/app.test.ts': 3, 'tests/adds.rs': 3, 'tests/test_calc.py': 3 });
  assert.match(stdout, /^ {2}focused-tests {3}3 in 1 file$/m);
  assert.match(stdout, /^ {2}assertions {6}12 in 4 files$/m);
});

test('NB-54 init: the focused-tests and assertions patterns leave ordinary code alone', () => {
  const repo = makeRepo({
    'src/term.test.js': [
      'fitAddon.fit();',
      'query.only(1);',
      'const text = "it.only(";',
      "const label = 'describe.only';",
      '  fit(model, data);',
      '// it.only("x", () => {});',
      'test("plain", () => {});',
      '',
    ].join('\n'),
    'src/helpers.test.js': "import {\n  assert,\n  expect,\n} from 'vitest';\nconst asserted = 1;\n/**\n * expect(x).toBe(1)\n */\n",
    'src/plain.js': 'it.only("x");\nassertEqual(a, b);\nexpect(x);\nassert(x);\n',
    'lib/model.py': 'def fit(x):\n    assert x\n',
  });
  assert.equal(cli(repo, ['init']).status, 0);
  const lock = lockOf(repo);
  assert.deepEqual(lock['focused-tests'], {});
  assert.deepEqual(lock.assertions, {});
});

function adopted() {
  const repo = makeRepo({
    'src/a.ts': 'export const sum = (a, b) => a + b;\n',
    'src/a.test.ts': 'test("sum", () => {\n  expect(sum(1, 2)).toBe(3);\n  expect(sum(0, 0)).toBe(0);\n});\n',
    'src/b.test.ts': 'test("b", () => {\n  expect(1).toBe(1);\n});\n',
  });
  assert.equal(cli(repo, ['init']).status, 0);
  commitAll(repo, 'hold quality with noback');
  git(repo, 'checkout', '-q', '-b', 'feature');
  return repo;
}

test('NB-54 check: a test marked only, an assertion deleted or a test file emptied exits 1', () => {
  const repo = adopted();
  const changes = {
    'a test marked only': ['src/b.test.ts', 'test.only("b", () => {\n  expect(1).toBe(1);\n});\n', /✖ focused-tests\n {4}src\/b\.test\.ts {3}0 → 1/],
    'an assertion deleted': ['src/a.test.ts', 'test("sum", () => {\n  expect(sum(1, 2)).toBe(3);\n});\n', /✖ assertions\n {4}src\/a\.test\.ts {3}2 → 1/],
    'a test file emptied': ['src/b.test.ts', '', /✖ assertions\n {4}src\/b\.test\.ts {3}1 → 0/],
    'a test body emptied': ['src/a.test.ts', 'test("sum", () => {\n});\n', /✖ assertions\n {4}src\/a\.test\.ts {3}2 → 0/],
  };
  for (const [what, [file, content, expected]] of Object.entries(changes)) {
    const before = readFileSync(join(repo, file), 'utf8');
    write(repo, file, content);
    const { status, stdout } = cli(repo, ['check', '--base', 'main']);
    assert.equal(status, 1, what);
    assert.match(stdout, expected, what);
    write(repo, file, before);
  }
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 0);
});

test('NB-54 check: a test file renamed so that the runner skips it exits 1, a rename between two test files passes', () => {
  for (const target of ['src/a.ts.orig', 'src/a.test.ts.bak', 'src/a_spec.ts']) {
    const repo = adopted();
    git(repo, 'mv', 'src/a.test.ts', target);
    commitAll(repo, `renamed to ${target}`);
    const { status, stdout } = cli(repo, ['check', '--base', 'main']);
    assert.equal(status, 1, target);
    assert.match(stdout, /✖ assertions\n {4}src\/a\.test\.ts {3}2 → 0/, target);
  }
  const repo = adopted();
  git(repo, 'mv', 'src/a.test.ts', 'src/sum.test.ts');
  commitAll(repo, 'a better name');
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 0, stdout);
});

test('NB-54 init: with no test file the two are not written, and the output says so', () => {
  const repo = makeRepo({ 'src/a.js': 'export const a = 1;\n' });
  const { status, stdout } = cli(repo, ['init']);
  assert.equal(status, 0, stdout);
  assert.deepEqual(Object.keys(read(repo, 'noback.json').ratchets), ['suppressions', 'skipped-tests', 'tests']);
  assert.match(stdout, /^no test file found \(\*\.test\.\*, \*\.spec\.\*, __tests__, test_\*\.py, \*_test\.py, \*_test\.go, tests\/\*\*\/\*\.rs\): focused-tests and assertions are not written$/m);
});

test('NB-14 init: a suppression marker counts in a comment, not in a plain string', () => {
  const repo = makeRepo({
    'src/a.js': [
      "const advice = 'do not use eslint-disable here';",
      'const rule = "@ts-ignore is not allowed";',
      "log('biome-ignore and deno-lint-ignore are off limits');",
      'const sonar = "NOSONAR";',
      'const java = "@SuppressWarnings is rare";',
      'const rust = "#[allow(dead_code)]";',
      "const ruby = 'rubocop:disable';",
      '// a line that names eslint-disable in prose',
      '',
    ].join('\n'),
  });
  assert.equal(cli(repo, ['init']).status, 0);
  assert.deepEqual(lockOf(repo).suppressions, {});
});

test('NB-14 init: every marker the starter knows still counts in its comment', () => {
  const repo = makeRepo({
    'src/a.ts': [
      '// eslint-disable-next-line no-console',
      '/* eslint-disable */',
      '/*eslint-disable no-alert*/',
      '// @ts-ignore',
      '/* @ts-expect-error */',
      '/**',
      ' * @ts-ignore',
      ' */',
      'const el = <div>{/* @ts-ignore */}</div>;',
      '// @ts-nocheck',
      '// biome-ignore lint/style: kept',
      'const x = 1; // NOSONAR',
      '// deno-lint-ignore no-explicit-any',
      '',
    ].join('\n'),
    'src/b.vue': '<!-- eslint-disable-next-line vue/no-v-html -->\n<div v-html="x"></div>\n',
    'src/c.java': '@SuppressWarnings("unchecked")\nclass A {\n  @Override @SuppressWarnings("rawtypes")\n  void f(@SuppressWarnings("unused") int a) {}\n}\n',
    'src/d.rs': '#![allow(dead_code)]\n#[allow(unused)]\nfn f() {}\n',
    'src/e.rb': '# rubocop:disable Metrics/AbcSize\n',
    'src/f.go': '//nolint:errcheck\nx() // #nosec G104\n',
  });
  assert.equal(cli(repo, ['init']).status, 0);
  assert.deepEqual(lockOf(repo).suppressions, { 'src/a.ts': 11, 'src/b.vue': 1, 'src/c.java': 3, 'src/d.rs': 2, 'src/e.rb': 1, 'src/f.go': 2 });
});

// 16 Dec 2026, second reader of the replay: three asserts rewritten as `with pytest.warns(...)` were
// read as lost, since only `pytest.raises` was counted.
test('NB-54 init: pytest.warns counts as an assertion, as pytest.raises does', () => {
  const repo = makeRepo({ 'src/w.py': 'def f():\n    pass\n', 'tests/test_w.py': 'import pytest\n\ndef test_w():\n    with pytest.warns(UserWarning):\n        f()\n    with pytest.raises(ValueError):\n        g()\n' });
  assert.equal(cli(repo, ['init']).status, 0);
  assert.deepEqual(lockOf(repo).assertions, { 'tests/test_w.py': 2 });
});
