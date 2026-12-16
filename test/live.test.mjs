// Round 10, track J. 16 Dec 2026, the AI expert of round 9: "an assertion deleted in one test file and
// written in another counts as moved, even when it lands in a helper that no test calls". A move where
// higher is better (NB-64, NB-91) now reaches a JavaScript, TypeScript, Python or Go file only inside
// a test declaration, in a file whose test declarations did not fall.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';
import { liveSpans } from '../src/live.mjs';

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
  'src/a.js': 'export const one = 1;\n',
  'test/a.test.js': "import { it, expect } from 'vitest';\n\nit('one', () => {\n  expect(one).toBe(1);\n  expect(one + one).toBe(2);\n});\n",
  'test/b.test.js': "import { it, expect } from 'vitest';\n\nit('three', () => {\n  expect(3).toBe(3);\n});\n\nit('four', () => {\n  expect(4).toBe(4);\n});\n",
};
const A_LESS = "import { it, expect } from 'vitest';\n\nit('one', () => {\n  expect(one).toBe(1);\n});\n";

test('NB-126 moves: an assertion moved from one test file into a test of another is a move, and into a helper that is no test it is a slip', () => {
  const repo = adopted(JS);
  const live = changed(repo, {
    'test/a.test.js': A_LESS,
    'test/b.test.js': "import { it, expect } from 'vitest';\n\nit('three', () => {\n  expect(3).toBe(3);\n  expect(one + one).toBe(2);\n});\n\nit('four', () => {\n  expect(4).toBe(4);\n});\n",
  });
  assert.notEqual(verdict(live, 'assertions'), 'slipped', live.stdout);
  const dead = changed(repo, {
    'test/a.test.js': A_LESS,
    'test/b.test.js': `${JS['test/b.test.js']}\nfunction neverCalled() {\n  expect(one + one).toBe(2);\n}\n`,
  });
  assert.equal(verdict(dead, 'assertions'), 'slipped', dead.stdout);
});

test('NB-126 moves: an assertion moved into a test of a file whose test declarations fell is a slip', () => {
  const repo = adopted({ ...JS, 'test/c.test.js': "import { it } from 'vitest';\n\nit('c', () => {\n  expect(1).toBe(1);\n});\n" });
  const run = changed(repo, {
    'test/a.test.js': A_LESS,
    'test/b.test.js': "import { it, expect } from 'vitest';\n\nit('three', () => {\n  expect(3).toBe(3);\n  expect(4).toBe(4);\n  expect(one + one).toBe(2);\n});\n",
    'test/c.test.js': "import { it } from 'vitest';\n\nit('c', () => {\n  expect(1).toBe(1);\n});\n\nit('c2', () => {});\n",
  });
  assert.notEqual(verdict(run, 'tests'), 'slipped', run.stdout);
  assert.equal(verdict(run, 'assertions'), 'slipped', run.stdout);
});

const PY = {
  'src/tax.py': 'def vat(c):\n    return c // 5\n',
  'tests/test_a.py': 'from tax import vat\n\n\ndef test_a():\n    assert vat(5) == 1\n    assert vat(10) == 2\n',
  'tests/test_b.py': 'from tax import vat\n\n\ndef test_b():\n    assert vat(0) == 0\n',
};

test('NB-126 moves: in Python an assertion moved into a test function is a move, and into a helper function at module level is a slip', () => {
  const repo = adopted(PY);
  const less = 'from tax import vat\n\n\ndef test_a():\n    assert vat(5) == 1\n';
  const live = changed(repo, { 'tests/test_a.py': less, 'tests/test_b.py': `${PY['tests/test_b.py']}    assert vat(10) == 2\n` });
  assert.notEqual(verdict(live, 'assertions'), 'slipped', live.stdout);
  const dead = changed(repo, { 'tests/test_a.py': less, 'tests/test_b.py': `${PY['tests/test_b.py']}\n\ndef check_ten():\n    assert vat(10) == 2\n` });
  assert.equal(verdict(dead, 'assertions'), 'slipped', dead.stdout);
});

const GO = {
  'go.mod': 'module example.com/m\n\ngo 1.22\n',
  'm.go': 'package m\n\nfunc Add(a, b int) int { return a + b }\n',
  'a_test.go': 'package m\n\nimport "testing"\n\nfunc TestA(t *testing.T) {\n\tif Add(1, 1) != 2 {\n\t\tt.Errorf("one and one")\n\t}\n\tif Add(2, 2) != 4 {\n\t\tt.Errorf("two and two")\n\t}\n}\n',
  'b_test.go': 'package m\n\nimport "testing"\n\nfunc TestB(t *testing.T) {\n\tif Add(0, 0) != 0 {\n\t\tt.Errorf("zero")\n\t}\n}\n',
};

test('NB-126 moves: in Go an assertion moved into a Test function is a move, and into another function is a slip', () => {
  const repo = adopted(GO);
  const less = 'package m\n\nimport "testing"\n\nfunc TestA(t *testing.T) {\n\tif Add(1, 1) != 2 {\n\t\tt.Errorf("one and one")\n\t}\n}\n';
  const live = changed(repo, { 'a_test.go': less, 'b_test.go': GO['b_test.go'].replace('\t\tt.Errorf("zero")\n\t}\n', '\t\tt.Errorf("zero")\n\t}\n\tif Add(2, 2) != 4 {\n\t\tt.Errorf("two and two")\n\t}\n') });
  assert.notEqual(verdict(live, 'assertions'), 'slipped', live.stdout);
  const dead = changed(repo, { 'a_test.go': less, 'b_test.go': `${GO['b_test.go']}\nfunc helper(t *testing.T) {\n\tif Add(2, 2) != 4 {\n\t\tt.Errorf("two and two")\n\t}\n}\n` });
  assert.equal(verdict(dead, 'assertions'), 'slipped', dead.stdout);
});

test('NB-126 moves: the test declarations of a text, as the lines they span', () => {
  const lines = (text, path) => liveSpans(path, text).map(({ from, to }) => [from, to]);
  assert.deepEqual(lines("it('a', () => {\n  expect(1);\n});\nfunction f() {\n  expect(2);\n}\ntest.each([1, 2])('b %s', (n) => {\n  expect(n);\n});\n", 'x.test.js'), [[1, 3], [7, 9]]);
  assert.deepEqual(lines('def helper():\n    assert 1\n\nclass TestX:\n    def test_y(self):\n        assert 2\n\n    def other(self):\n        assert 3\n', 'test_x.py'), [[5, 6]]);
  assert.deepEqual(lines('func TestA(t *testing.T) {\n\tt.Fail()\n}\n\nfunc helper() {\n}\n', 'x_test.go'), [[1, 3]]);
  assert.equal(liveSpans('x.rs', 'fn a() {}\n'), null);
});
