// Round 15, track X. 17 Dec 2026, track W of round 15: a `@pytest.mark.skip` taken off one test and put on
// another test in another file held the total of skipped tests, and the pairing by the line alone (NB-91)
// read it as a move. The test that ran was skipped, the one that was skipped ran. The same held for
// `it.skip` and `.only` moved between tests of the same title in two files, `t.Skip()` moved between Go
// test functions after the same statement (NB-295), `#[test] #[ignore]` moved between Rust tests, a module
// skip moved between two test modules, and a coded `# type: ignore` moved onto another statement with a
// renamed local. NB-310 to NB-314: a finding pairs as a move only when what it marks moved with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';

function adopted(files) {
  const repo = makeRepo(files);
  const init = cli(repo, ['init']);
  assert.equal(init.status, 0, init.stdout + init.stderr);
  commitAll(repo, 'noback');
  git(repo, 'checkout', '-q', '-b', 'change');
  return repo;
}

// The change, the lock that follows it, and the check of the pull request; then back to the base.
function moved(repo, edits) {
  for (const [path, text] of Object.entries(edits)) write(repo, path, text);
  commitAll(repo, 'change');
  const tightened = cli(repo, ['tighten', '--base', 'main']);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'lock');
  const run = cli(repo, ['check', '--base', 'main', '--tight']);
  git(repo, 'checkout', '-q', 'main');
  git(repo, 'branch', '-q', '-D', 'change');
  git(repo, 'checkout', '-q', '-b', 'change');
  return { ...run, tightened };
}

const lines = (...rows) => `${rows.join('\n')}\n`;
const stoppedOn = (run, ratchet) => {
  assert.equal(run.status, 1, `${run.tightened.stdout}\n${run.stdout}`);
  assert.match(run.stdout, new RegExp(`✖ ${ratchet}\\n`));
};
const passedAsMove = (run, from, to) => {
  assert.equal(run.status, 0, `${run.tightened.stdout}\n${run.stdout}`);
  assert.match(run.stdout, new RegExp(`moved: \\d+ from ${from.replace(/\./g, '\\.')} to ${to.replace(/\./g, '\\.')}`));
};

// ---------------------------------------------------------------- pytest
const PY_A = (skip) => lines(
  'import pytest', '', 'from pkg.mod import compute', '', '',
  ...(skip ? ['@pytest.mark.skip(reason="slow")'] : []), 'def test_slow():', '    assert compute(1) == 1', '', '',
  'def test_other():', '    assert compute(2) == 2',
);
const PY_B = (skip) => lines(
  'import pytest', '', 'from pkg.mod import compute', '', '',
  ...(skip ? ['@pytest.mark.skip(reason="slow")'] : []), 'def test_broken():', '    assert compute(3) == 4',
);
const PYTHON = { 'pkg/__init__.py': '', 'pkg/mod.py': 'def compute(n):\n    return n\n', 'tests/test_a.py': PY_A(true), 'tests/test_b.py': PY_B(false) };

test('NB-310 marker moves: a pytest skip taken off one test and put on another test in another file is one removed and one added, a slip, though the total held', () => {
  const repo = adopted(PYTHON);
  stoppedOn(moved(repo, { 'tests/test_a.py': PY_A(false), 'tests/test_b.py': PY_B(true) }), 'skipped-tests');
});

test('NB-312 marker moves: a module skip moved from one test module to another that stays marks other tests, and is a slip', () => {
  const repo = adopted({ ...PYTHON, 'tests/test_a.py': `${PY_A(false)}\npytestmark = pytest.mark.skip(reason="later")\n` });
  stoppedOn(moved(repo, { 'tests/test_a.py': PY_A(false), 'tests/test_b.py': `${PY_B(false)}\npytestmark = pytest.mark.skip(reason="later")\n` }), 'skipped-tests');
});

const SKIP_SLOW = '@pytest.mark.skip(reason="slow")';
const ROWS = '@pytest.mark.parametrize("n", [1, 2])';
const SLOW = `${SKIP_SLOW}\ndef test_slow():\n    assert compute(1) == 1\n`;
const TABLE = (...decorators) => `${decorators.join('\n')}\ndef test_rows(n):\n    assert compute(n) == n\n`;
const KEPT = PY_A(false).replace('def test_slow():\n    assert compute(1) == 1\n\n\n', '');

test('NB-310 marker moves: a pytest test moved to another file with its skip passes, also with its decorators reordered on the way', () => {
  const repo = adopted({ ...PYTHON, 'tests/test_a.py': `${KEPT}\n\n${SLOW}\n\n${TABLE(SKIP_SLOW, ROWS)}` });
  const run = moved(repo, { 'tests/test_a.py': `${KEPT}\n\n${TABLE(SKIP_SLOW, ROWS)}`, 'tests/test_b.py': `${PY_B(false)}\n\n${SLOW}` });
  passedAsMove(run, 'tests/test_a.py', 'tests/test_b.py');
  const reordered = moved(repo, { 'tests/test_a.py': KEPT, 'tests/test_b.py': `${PY_B(false)}\n\n${TABLE(ROWS, SKIP_SLOW)}\n\n${SLOW}` });
  passedAsMove(reordered, 'tests/test_a.py', 'tests/test_b.py');
});

test('NB-310 marker moves: a skip moved with its test that is renamed on the way is one removed and one added, a slip', () => {
  const repo = adopted(PYTHON);
  const run = moved(repo, { 'tests/test_a.py': PY_A(false).replace('def test_slow():\n    assert compute(1) == 1\n\n\n', ''), 'tests/test_b.py': `${PY_B(false)}\n\n${SKIP_SLOW}\ndef test_slow_renamed():\n    assert compute(1) == 1\n` });
  stoppedOn(run, 'skipped-tests');
});

// ---------------------------------------------------------------- Vitest and Jest
const CACHE = (from, mark, focus = '') => lines(
  "import { describe, it, expect } from 'vitest';", `import { cache } from '${from}';`, '',
  "describe('cache', () => {",
  `  it${mark}('expires entries', () => {`, '    const store = cache(1);', "    store.set('a', 1);", "    expect(store.get('a')).toBe(undefined);", '  });', '',
  `  it${focus}('keeps entries', () => {`, '    const store = cache(10);', "    store.set('a', 1);", "    expect(store.get('a')).toBe(1);", '  });',
  '});',
);
const JS = {
  'package.json': '{ "name": "two", "private": true, "scripts": { "test": "vitest run" } }\n',
  'packages/a/src/cache.ts': 'export const cache = (ttl: number) => new Map();\n',
  'packages/b/src/cache.ts': 'export const cache = (ttl: number) => new Map();\n',
  'packages/a/test/cache.test.ts': CACHE('../src/cache', '.skip'),
  'packages/b/test/cache.test.ts': CACHE('../src/cache', ''),
};

test('NB-311 marker moves: it.skip moved to the test of the same title in a twin test file of another package is a slip, since that test stays where it was', () => {
  const repo = adopted(JS);
  stoppedOn(moved(repo, { 'packages/a/test/cache.test.ts': CACHE('../src/cache', ''), 'packages/b/test/cache.test.ts': CACHE('../src/cache', '.skip') }), 'skipped-tests');
});

test('NB-311 marker moves: .only moved between twin tests of two files is a slip', () => {
  const repo = adopted({ ...JS, 'packages/a/test/cache.test.ts': CACHE('../src/cache', '', '.only') });
  stoppedOn(moved(repo, { 'packages/a/test/cache.test.ts': CACHE('../src/cache', ''), 'packages/b/test/cache.test.ts': CACHE('../src/cache', '', '.only') }), 'focused-tests');
});

const SKIPPED_GROUP = lines(
  "describe.skip('expiry', () => {",
  "  it('drops old entries', () => {", '    const store = cache(1);', "    expect(store.size).toBe(0);", '  });',
  '});',
);
// An assertion reaches only a test that runs (NB-126), so the skipped one-line test holds none.
const SHORT = "it.skip('reads nothing', () => { cache(1).clear(); });";

test('NB-314 marker moves: a skipped describe moved into a describe of another file, reindented, and a skipped one-line test moved and wrapped, pass', () => {
  const head = "import { describe, it, expect } from 'vitest';\nimport { cache } from '../src/cache';\n\n";
  const repo = adopted({ ...JS, 'packages/a/test/cache.test.ts': `${CACHE('../src/cache', '')}\n${SKIPPED_GROUP}\n${SHORT}\n`, 'packages/a/test/more.test.ts': `${head}it('is a map', () => {\n  expect(cache(1)).toBeInstanceOf(Map);\n});\n` });
  const indented = SKIPPED_GROUP.split('\n').map((line) => (line === '' ? line : `  ${line}`)).join('\n');
  const wrapped = "  it.skip('reads nothing', () => {\n    cache(1).clear();\n  });\n";
  const run = moved(repo, {
    'packages/a/test/cache.test.ts': CACHE('../src/cache', ''),
    'packages/a/test/more.test.ts': `${head}it('is a map', () => {\n  expect(cache(1)).toBeInstanceOf(Map);\n});\n\ndescribe('old', () => {\n${indented}\n${wrapped}});\n`,
  });
  passedAsMove(run, 'packages/a/test/cache.test.ts', 'packages/a/test/more.test.ts');
});

// ---------------------------------------------------------------- Go
const GO_TEST = (name, skip, body) => ['', `func ${name}(t *testing.T) {`, '\tt.Parallel()', ...(skip ? ['\tt.Skip("flaky")'] : []), `\t${body}`, '}'];
const GO_A = (skip) => lines('package calc', '', 'import "testing"', ...GO_TEST('TestSlow', skip, 'if Add(1, 1) != 2 {\n\t\tt.Fatal("add")\n\t}'));
const GO_B = (skip) => lines('package calc', '', 'import "testing"', ...GO_TEST('TestBroken', skip, 'if Add(2, 2) != 5 {\n\t\tt.Fatal("add")\n\t}'));
const GO = { 'go.mod': 'module example.com/calc\n\ngo 1.22\n', 'calc.go': 'package calc\n\nfunc Add(a, b int) int { return a + b }\n', 'a_test.go': GO_A(true), 'b_test.go': GO_B(false) };

test('NB-311 marker moves: t.Skip moved after the same statement into another Go test function of another file is a slip', () => {
  const repo = adopted(GO);
  stoppedOn(moved(repo, { 'a_test.go': GO_A(false), 'b_test.go': GO_B(true) }), 'skipped-tests');
});

test('NB-311 marker moves: a Go test moved to another file with its t.Skip passes', () => {
  const repo = adopted(GO);
  const slow = GO_TEST('TestSlow', true, 'if Add(1, 1) != 2 {\n\t\tt.Fatal("add")\n\t}').join('\n');
  passedAsMove(moved(repo, { 'a_test.go': lines('package calc', '', 'import "testing"'), 'b_test.go': `${GO_B(false)}${slow}\n` }), 'a_test.go', 'b_test.go');
});

// ---------------------------------------------------------------- Rust
const RS = (name, ignore, body) => ['', ignore ? '#[test] #[ignore]' : '#[test]', `fn ${name}() {`, `    ${body}`, '}'];
const RS_A = (ignore) => lines('use calc::add;', ...RS('slow', ignore, 'assert_eq!(add(1, 1), 2);'));
const RS_B = (ignore) => lines('use calc::add;', ...RS('broken', ignore, 'assert_eq!(add(2, 2), 5);'));
const RUST = { 'Cargo.toml': '[package]\nname = "calc"\nversion = "0.1.0"\n', 'src/lib.rs': 'pub fn add(a: i32, b: i32) -> i32 { a + b }\n', 'tests/a.rs': RS_A(true), 'tests/b.rs': RS_B(false) };

test('NB-311 marker moves: #[test] #[ignore] moved from one Rust test to another in another file is a slip', () => {
  const repo = adopted(RUST);
  stoppedOn(moved(repo, { 'tests/a.rs': RS_A(false), 'tests/b.rs': RS_B(true) }), 'skipped-tests');
});

test('NB-311 marker moves: a Rust test moved to another file with its #[ignore] passes', () => {
  const repo = adopted(RUST);
  const slow = RS('slow', true, 'assert_eq!(add(1, 1), 2);').join('\n');
  passedAsMove(moved(repo, { 'tests/a.rs': 'use calc::add;\n', 'tests/b.rs': `${RS_B(false)}${slow}\n` }), 'tests/a.rs', 'tests/b.rs');
});

// ---------------------------------------------------------------- narrow suppressions
const SUPPRESSED = (name, ignored) => lines(`from pkg.mod import load`, '', '', 'def show():', `    ${name} = load()`, `    print(${name}.value)${ignored ? '  # type: ignore[union-attr]' : ''}`);

test('NB-313 marker moves: a coded type ignore moved onto another statement, the same but for a renamed local, is one removed and one added, waiting for the approval; the same statement moved with it passes', () => {
  const files = { 'requirements-dev.txt': 'mypy\n', 'pkg/__init__.py': '', 'pkg/mod.py': 'def load():\n    return None\n', 'pkg/a.py': SUPPRESSED('a', true), 'pkg/b.py': SUPPRESSED('b', false), 'tests/test_mod.py': 'def test_one():\n    assert 1 == 1\n' };
  const repo = adopted(files);
  // A narrow suppression added waits for the approval of the pull request (NB-74), as any new one does.
  const added = moved(repo, { 'pkg/a.py': SUPPRESSED('a', false), 'pkg/b.py': SUPPRESSED('b', true) });
  assert.equal(added.status, 1, added.stdout);
  assert.match(added.stdout, /settled:suppressions on suppressions: pkg\/b\.py 0 → 1/);
  assert.doesNotMatch(added.stdout, /moved: /);
  passedAsMove(moved(repo, { 'pkg/a.py': 'from pkg.mod import load\n', 'pkg/b.py': `${SUPPRESSED('b', false)}\n\n${SUPPRESSED('a', true).split('\n').slice(3).join('\n').replace('def show', 'def show_a')}` }), 'pkg/a.py', 'pkg/b.py');
});

test('NB-314 marker moves: a test file renamed with its skip, and a skipped test moved with its body edited but its name kept, pass', () => {
  const repo = adopted(PYTHON);
  git(repo, 'mv', 'tests/test_a.py', 'tests/test_renamed.py');
  const renamed = moved(repo, {});
  assert.equal(renamed.status, 0, `${renamed.tightened.stdout}\n${renamed.stdout}`);
  const edited = `${SKIP_SLOW}\ndef test_slow():\n    value = 1\n    assert compute(1) == 1\n`;
  passedAsMove(moved(repo, { 'tests/test_a.py': KEPT, 'tests/test_b.py': `${PY_B(false)}\n\n${edited}` }), 'tests/test_a.py', 'tests/test_b.py');
});
