// Round 10, track J. 16 Dec 2026, the engineering lead of round 9: "a test moved and re-wrapped by
// prettier or black, line breaks inside the call, a trailing comma, ' turned into ", no longer counts as
// moved". The identity of a finding (NB-50, NB-91) reads its whole statement while a bracket is open,
// without line breaks, trailing commas or the kind of quote.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';

function adopted(files) {
  const repo = makeRepo(files);
  const made = cli(repo, ['init']);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  commitAll(repo, 'noback');
  return repo;
}

function changed(repo, files) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  for (const [path, text] of Object.entries(files)) write(repo, path, text);
  commitAll(repo, 'change');
  return cli(repo, ['check', '--base', 'main', '--json']);
}
const verdict = (run, name) => JSON.parse(run.stdout).ratchets[name].verdict;

const JS = {
  'src/add.js': 'export const add = (a, b) => ({ a, b });\n',
  'test/a.test.js': "import { it, expect } from 'vitest';\n\nit('adds', () => {\n  expect(add(1, 2)).toEqual({ a: 1, b: 'two' });\n  expect(add(0, 0)).toEqual({ a: 0, b: 0 });\n});\n",
  'test/b.test.js': "import { it, expect } from 'vitest';\n\nit('other', () => {\n  expect(1).toBe(1);\n});\n",
};
const A_LESS = "import { it, expect } from 'vitest';\n\nit('adds', () => {\n  expect(add(0, 0)).toEqual({ a: 0, b: 0 });\n});\n";

test('NB-127 moves: an assertion moved to another test file and re-wrapped by a formatter, with line breaks, a trailing comma and double quotes, is a move', () => {
  const repo = adopted(JS);
  const wrapped = "import { it, expect } from \"vitest\";\n\nit(\"other\", () => {\n  expect(1).toBe(1);\n});\n\nit(\"adds\", () => {\n  expect(add(1, 2)).toEqual({\n    a: 1,\n    b: \"two\",\n  });\n});\n";
  const run = changed(repo, { 'test/a.test.js': A_LESS, 'test/b.test.js': wrapped });
  assert.notEqual(verdict(run, 'assertions'), 'slipped', run.stdout);
  const other = changed(repo, { 'test/a.test.js': A_LESS, 'test/b.test.js': wrapped.replace('a: 1,', 'a: 9,') });
  assert.equal(verdict(other, 'assertions'), 'slipped', other.stdout);
});

const PY = {
  'src/total.py': 'def total(items, discount=None):\n    return len(items)\n',
  'tests/test_a.py': "from total import total\n\n\ndef test_a():\n    assert total([1, 2], discount='none') == 2\n    assert total([]) == 0\n",
  'tests/test_b.py': 'from total import total\n\n\ndef test_b():\n    assert total([1]) == 1\n',
};

test('NB-127 moves: in Python an assertion moved and wrapped by black, in parentheses with a trailing comma and double quotes, is a move', () => {
  const repo = adopted(PY);
  const less = 'from total import total\n\n\ndef test_a():\n    assert total([]) == 0\n';
  const black = `${PY['tests/test_b.py']}\n\ndef test_moved():\n    assert (\n        total(\n            [1, 2],\n            discount="none",\n        )\n        == 2\n    )\n`;
  const run = changed(repo, { 'tests/test_a.py': less, 'tests/test_b.py': black });
  assert.notEqual(verdict(run, 'assertions'), 'slipped', run.stdout);
  const other = changed(repo, { 'tests/test_a.py': less, 'tests/test_b.py': black.replace('== 2', '== 3') });
  assert.equal(verdict(other, 'assertions'), 'slipped', other.stdout);
});

// Round 14, track Q. 16 Dec 2026, the team lead of round 5, item 4: "a one-line test, wrapped by
// Prettier as it moves, is not a move (`it(...){ expect(...) }` split across lines). The multi-line case
// works." A statement inside a block that opens and closes on its line is read as its own statement,
// with the next one or the closing brackets as its next line, so both forms are the same finding.
const ONE = {
  'src/add.js': 'export const add = (a, b) => a + b;\n',
  'test/a.test.js': "import { it, expect } from 'vitest';\n\nit('adds', () => { expect(add(1, 2)).toBe(3); });\nit('zero', () => { expect(add(0, 0)).toBe(0) });\n",
  'test/b.test.js': "import { it, expect } from 'vitest';\n\nit('other', () => {\n  expect(1).toBe(1);\n});\n",
};
const ONE_LESS = "import { it, expect } from 'vitest';\n\nit('zero', () => { expect(add(0, 0)).toBe(0) });\n";
const WRAPPED = `${ONE['test/b.test.js']}\nit("adds", () => {\n  expect(add(1, 2)).toBe(3);\n});\n`;

test('NB-225 moves: a one-line test moved to another file and wrapped across lines by a formatter is a move, on the count of tests and of assertions', () => {
  const repo = adopted(ONE);
  const run = changed(repo, { 'test/a.test.js': ONE_LESS, 'test/b.test.js': WRAPPED });
  assert.notEqual(verdict(run, 'assertions'), 'slipped', run.stdout);
  assert.notEqual(verdict(run, 'tests'), 'slipped', run.stdout);
  assert.deepEqual(JSON.parse(run.stdout).ratchets.assertions.moves, [{ from: 'test/a.test.js', to: 'test/b.test.js', count: 1 }]);
});

test('NB-225 moves: the same move with the assertion weakened on the way is not a move', () => {
  const repo = adopted(ONE);
  const run = changed(repo, { 'test/a.test.js': ONE_LESS, 'test/b.test.js': WRAPPED.replace('toBe(3)', 'toBeGreaterThan(0)') });
  assert.equal(verdict(run, 'assertions'), 'slipped', run.stdout);
});

test('NB-225 moves: a test wrapped onto one line as it moves is a move too, and two statements on one line are read one by one', () => {
  const repo = adopted({ ...ONE, 'test/a.test.js': "import { it, expect } from 'vitest';\n\nit('adds', () => {\n  expect(add(1, 2)).toBe(3);\n  expect(add(2, 2)).toBe(4);\n});\nit('zero', () => { expect(add(0, 0)).toBe(0) });\n" });
  const one = `${ONE['test/b.test.js']}it('adds', () => { expect(add(1, 2)).toBe(3); expect(add(2, 2)).toBe(4); });\n`;
  const run = changed(repo, { 'test/a.test.js': ONE_LESS, 'test/b.test.js': one });
  assert.notEqual(verdict(run, 'assertions'), 'slipped', run.stdout);
  const weaker = changed(repo, { 'test/a.test.js': ONE_LESS, 'test/b.test.js': one.replace('toBe(4)', 'toBeTruthy()') });
  assert.equal(verdict(weaker, 'assertions'), 'slipped', weaker.stdout);
});
