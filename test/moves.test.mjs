// Round 8 of the plan to ten (15 Dec 2026). Two evaluators, the veteran and the engineering lead,
// committed a move first and tightened second, as agents do: check said "run noback tighten", and
// tighten answered "worse: left untouched". The lead also merged a move without its lock, and every
// later pull request failed on a file it never touched. And a test moved to another test file, or
// cases turned into a table, failed although nothing was lost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, matchRatchet, write } from './helpers.mjs';

const lockFile = (repo) => JSON.parse(readFileSync(join(repo, 'noback.lock.json'), 'utf8'));

// Two suppressions in src/a.ts, each above a line of its own; src/b.ts holds none.
const PAIR_X = '// @ts-ignore\nconst x = f();\n';
const PAIR_Y = '// @ts-ignore\nconst y = g();\n';
function suppressed() {
  const repo = makeRepo({
    'README.md': '# demo\n',
    'src/a.ts': `${PAIR_X}\n${PAIR_Y}`,
    'src/b.ts': 'export const b = 1;\n',
    'noback.json': config({ s: matchRatchet('@ts-ignore', ['src/**'], { type: 'counts' }) }),
    'noback.lock.json': lockOf({ s: { 'src/a.ts': 2 } }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  return repo;
}

function moveX(repo) {
  write(repo, 'src/a.ts', PAIR_Y);
  write(repo, 'src/b.ts', `export const b = 1;\n${PAIR_X}`);
  return commitAll(repo, 'move x into b');
}

test('NB-62 tighten --base: a move committed first is settled by tighten --base, which reads it against the merge-base', () => {
  const repo = suppressed();
  moveX(repo);
  // Against HEAD the move is not seen: the commit already holds it.
  const plain = cli(repo, ['tighten']);
  assert.equal(plain.status, 1, plain.stdout);
  assert.match(plain.stdout, /worse s/);
  const tightened = cli(repo, ['tighten', '--base', 'main']);
  assert.equal(tightened.status, 0, tightened.stdout);
  assert.match(tightened.stdout, /^tightened s: 2 in 1 file → 2 in 2 files$/m);
  assert.deepEqual(lockFile(repo).ratchets.s, { 'src/a.ts': 1, 'src/b.ts': 1 });
  commitAll(repo, 'the lock follows the move');
  const { status, stdout } = cli(repo, ['check', '--base', 'main', '--tight']);
  assert.equal(status, 0, stdout);
  assert.match(stdout, /moved: 1 from src\/a\.ts to src\/b\.ts/);
});

test('NB-62 tighten --base: a step back is still left untouched, and a base that is no commit is an error', () => {
  const repo = suppressed();
  write(repo, 'src/b.ts', `export const b = 1;\n// @ts-ignore\nconst z = h();\n`);
  commitAll(repo, 'a new suppression');
  const worse = cli(repo, ['tighten', '--base', 'main']);
  assert.equal(worse.status, 1, worse.stdout);
  assert.match(worse.stdout, /worse s: left untouched/);
  assert.deepEqual(lockFile(repo).ratchets.s, { 'src/a.ts': 2 });
  const missing = cli(repo, ['tighten', '--base', 'nowhere']);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /nowhere/);
  assert.equal(cli(repo, ['tighten', '--base', '']).status, 2);
});

test('NB-62 tighten --base: check names the exact command, with the ref it was given or the branch of the pull request in CI', () => {
  const repo = suppressed();
  moveX(repo);
  const local = cli(repo, ['check', '--base', 'main', '--tight']);
  assert.equal(local.status, 1, local.stdout);
  assert.match(local.stdout, /^ {2}fix {3}run noback tighten --base main and commit noback\.lock\.json$/m);
  assert.doesNotMatch(local.stdout, /run noback tighten and commit/);
  git(repo, 'update-ref', 'refs/remotes/origin/main', 'main');
  const env = { CI: 'true', GITHUB_BASE_REF: 'main', GITHUB_EVENT_NAME: 'pull_request', GITHUB_STEP_SUMMARY: join(repo, '.git', 'summary.md') };
  const inCi = cli(repo, ['check', '--tight'], { env });
  assert.equal(inCi.status, 1, inCi.stdout);
  assert.match(inCi.stdout, /run noback tighten --base origin\/main and commit noback\.lock\.json/);
  assert.match(inCi.stdout, /^::error file=noback\.lock\.json,line=1,title=noback lock behind a move::[^\n]*noback tighten --base origin\/main/m);
  assert.match(readFileSync(env.GITHUB_STEP_SUMMARY, 'utf8'), /^- s: the lock does not follow a move of this change: run noback tighten --base origin\/main and commit noback\.lock\.json$/m);
});

test('NB-63 moves need their lock: a move whose lock does not follow fails without --tight, and on a push', () => {
  const repo = suppressed();
  moveX(repo);
  for (const args of [[], ['--tight'], ['--tight', '--event', 'push'], ['--event', 'pull_request']]) {
    const { status, stdout } = cli(repo, ['check', '--base', 'main', ...args]);
    assert.equal(status, 1, `${args.join(' ')}\n${stdout}`);
    assert.match(stdout, /^✖ s\n {4}moved: 1 from src\/a\.ts to src\/b\.ts, and the lock does not follow: a later change would fail on these files$/m);
  }
  const report = JSON.parse(cli(repo, ['check', '--base', 'main', '--json']).stdout);
  assert.deepEqual(report.behind_moved, ['s']);
  assert.ok(report.behind.includes('s'));
  assert.equal(report.exit, 1);
  // Before a commit the move is read against HEAD, and plain tighten settles it.
  const local = suppressed();
  write(local, 'src/a.ts', PAIR_Y);
  write(local, 'src/b.ts', `export const b = 1;\n${PAIR_X}`);
  const unsettled = cli(local, ['check']);
  assert.equal(unsettled.status, 1, unsettled.stdout);
  assert.match(unsettled.stdout, /run noback tighten and commit noback\.lock\.json/);
  assert.equal(cli(local, ['tighten']).status, 0);
  assert.equal(cli(local, ['check']).status, 0);
});

test('NB-63 moves need their lock: after a move merged with its lock, a pull request that only edits the README passes', () => {
  const repo = suppressed();
  moveX(repo);
  // The lead's case (15 Dec 2026): before this rule the move passed without its lock, and every
  // later pull request failed with "src/b.ts 1 → 2", a file it never touched.
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 1);
  assert.equal(cli(repo, ['tighten', '--base', 'main']).status, 0);
  commitAll(repo, 'the lock follows the move');
  assert.equal(cli(repo, ['check', '--base', 'main', '--tight', '--event', 'pull_request']).status, 0);
  const before = git(repo, 'rev-parse', 'main');
  git(repo, 'checkout', '-q', 'main');
  git(repo, 'merge', '-q', '--no-ff', '-m', 'merge the move', 'feature');
  const pushed = cli(repo, ['check', '--base', before, '--tight', '--event', 'push']);
  assert.equal(pushed.status, 0, pushed.stdout);
  git(repo, 'checkout', '-q', '-b', 'docs');
  write(repo, 'README.md', '# demo\n\nHow to run it.\n');
  commitAll(repo, 'docs only');
  const docs = cli(repo, ['check', '--base', 'main', '--tight', '--event', 'pull_request']);
  assert.equal(docs.status, 0, docs.stdout);
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 0);
});

// Assertions per test file, better higher: test/a.test.ts holds two tests.
const SUMS = "it('sums', () => {\n  expect(sum(1, 2)).toBe(3);\n});\n";
const EMPTY = "it('empty is zero', () => {\n  expect(sum()).toBe(0);\n});\n";
const ASSERTIONS = '\\bexpect\\(';
function asserted(extra = {}) {
  const repo = makeRepo({
    'test/a.test.ts': `${SUMS}${EMPTY}`,
    'test/c.test.ts': "it('c', () => {\n  expect(c()).toBe(1);\n});\n",
    'noback.json': config({ assertions: matchRatchet(ASSERTIONS, ['test/**'], { type: 'counts', better: 'higher', ...extra }) }),
    'noback.lock.json': lockOf({ assertions: { 'test/a.test.ts': 2, 'test/c.test.ts': 1 } }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  return repo;
}

test('NB-64 moves where higher is better: a test moved to another test file passes once the lock follows, and names both files', () => {
  for (const to of ['test/b.test.ts', 'test/c.test.ts']) {
    const repo = asserted();
    write(repo, 'test/a.test.ts', SUMS);
    write(repo, to, `${to === 'test/c.test.ts' ? "it('c', () => {\n  expect(c()).toBe(1);\n});\n" : ''}${EMPTY}`);
    commitAll(repo, 'move a test');
    const stale = cli(repo, ['check', '--base', 'main']);
    assert.equal(stale.status, 1, stale.stdout);
    assert.match(stale.stdout, new RegExp(`moved: 1 from test/a\\.test\\.ts to ${to.replaceAll('.', '\\.')}, and the lock does not follow`));
    assert.equal(cli(repo, ['tighten', '--base', 'main']).status, 0);
    commitAll(repo, 'the lock follows');
    const { status, stdout } = cli(repo, ['check', '--base', 'main', '--tight']);
    assert.equal(status, 0, `${to}\n${stdout}`);
    assert.match(stdout, new RegExp(`moved: 1 from test/a\\.test\\.ts to ${to.replaceAll('.', '\\.')}`));
  }
});

test('NB-64 moves where higher is better: a test deleted while a different assertion is added elsewhere is a slip', () => {
  const repo = asserted();
  write(repo, 'test/a.test.ts', SUMS);
  write(repo, 'test/b.test.ts', "it('other', () => {\n  expect(other()).toBe(1);\n});\n");
  commitAll(repo, 'drop one test, add another');
  assert.equal(cli(repo, ['tighten', '--base', 'main']).status, 1);
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /test\/a\.test\.ts\s+2 → 1/);
  assert.doesNotMatch(stdout, /moved: /);
});

test('NB-64 moves where higher is better: an assertion copied while a different one is deleted is a slip, and the total must hold', () => {
  const copied = asserted();
  write(copied, 'test/a.test.ts', `${SUMS}it('empty is zero', () => {\n});\n`);
  write(copied, 'test/b.test.ts', SUMS);
  commitAll(copied, 'copy one, empty the other');
  const swap = cli(copied, ['check', '--base', 'main']);
  assert.equal(swap.status, 1, swap.stdout);
  assert.doesNotMatch(swap.stdout, /moved: /);
  const fewer = asserted();
  write(fewer, 'test/a.test.ts', SUMS);
  write(fewer, 'test/c.test.ts', EMPTY);
  commitAll(fewer, 'move one test over the only test of c');
  const lost = cli(fewer, ['check', '--base', 'main']);
  assert.equal(lost.status, 1, lost.stdout);
  assert.doesNotMatch(lost.stdout, /moved: /);
});

// NB-65: a table of cases.
const TABLE = [
  "it.each([",
  '  [[1, 2], 3],',
  '  [[], 0],',
  "])('sum of %j is %d', (items, expected) => {",
  '  expect(sum(...items)).toBe(expected);',
  '});',
  '',
].join('\n');
const TESTS = '^\\s*(?:it|test)(?:\\.(?:concurrent|sequential|each))*\\s*[(`]';

test('NB-65 table rows: two tests turned into one it.each with two rows hold the count of tests and of assertions', () => {
  const repo = makeRepo({
    'test/a.test.ts': `${SUMS}${EMPTY}`,
    'noback.json': config({
      tests: matchRatchet(TESTS, ['test/**'], { better: 'higher', match: { pattern: TESTS, in: ['test/**'], rows: true } }),
      assertions: matchRatchet(ASSERTIONS, ['test/**'], { type: 'counts', better: 'higher', match: { pattern: ASSERTIONS, in: ['test/**'], rows: true } }),
    }),
    'noback.lock.json': lockOf({ tests: 2, assertions: { 'test/a.test.ts': 2 } }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'test/a.test.ts', TABLE);
  commitAll(repo, 'one table');
  const { status, stdout } = cli(repo, ['check', '--base', 'main', '--tight']);
  assert.equal(status, 0, stdout);
  // A row taken out of the table is a case removed.
  write(repo, 'test/a.test.ts', TABLE.replace('  [[], 0],\n', ''));
  commitAll(repo, 'one row less');
  const fewer = cli(repo, ['check', '--base', 'main']);
  assert.equal(fewer.status, 1, fewer.stdout);
  assert.match(fewer.stdout, /tests\s+1 < 2|2 → 1/);
});

test('NB-65 table rows: rows is true or false, and a change to it is a change of the ratchet', () => {
  const repo = makeRepo({
    'test/a.test.ts': SUMS,
    'noback.json': config({ tests: matchRatchet(TESTS, ['test/**'], { better: 'higher', match: { pattern: TESTS, in: ['test/**'], rows: 'yes' } }) }),
    'noback.lock.json': lockOf({ tests: 1 }),
  });
  const wrong = cli(repo, ['check']);
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /"rows" must be true or false/);
  write(repo, 'noback.json', config({ tests: matchRatchet(TESTS, ['test/**'], { better: 'higher' }) }));
  commitAll(repo, 'without rows');
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'noback.json', config({ tests: matchRatchet(TESTS, ['test/**'], { better: 'higher', match: { pattern: TESTS, in: ['test/**'], rows: true } }) }));
  commitAll(repo, 'rows on');
  const changed = cli(repo, ['check', '--base', 'main']);
  assert.equal(changed.status, 1, changed.stdout);
  assert.match(changed.stdout, /ratchet "tests" changed: match/);
});

test('NB-65 table rows: without rows a table is one match, as before', () => {
  const repo = makeRepo({
    'test/a.test.ts': `${SUMS}${EMPTY}`,
    'noback.json': config({ tests: matchRatchet(TESTS, ['test/**'], { better: 'higher' }) }),
    'noback.lock.json': lockOf({ tests: 2 }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'test/a.test.ts', TABLE);
  commitAll(repo, 'one table');
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 1);
});

test('NB-65 table rows: rows are read from the text of the table, and a table that cannot be read counts once', async () => {
  const { weightAt } = await import('../src/rows.mjs');
  const weigh = (text, needle) => weightAt(text)(text.indexOf(needle));
  assert.equal(weigh(TABLE, 'expect('), 2);
  assert.equal(weigh(TABLE, 'it.each'), 2);
  // A tagged template: the first line names the columns, each line after it is a row.
  const template = 'test.each`\n  a    | b\n  ${1} | ${2}\n  ${3} | ${4}\n  ${5} | ${6}\n`(\'$a\', ({ a, b }) => {\n  expect(a).toBeLessThan(b);\n});\n';
  assert.equal(weigh(template, 'expect('), 3);
  // A table held in a variable is not read: the runner would have to run code to know its rows.
  const named = "it.each(CASES)('case %s', (c) => {\n  expect(c).toBeTruthy();\n});\n";
  assert.equal(weigh(named, 'expect('), 1);
  // Strings and comments do not end a row early, and an empty table runs no case.
  const tricky = "test.each([\n  ['a, b', ']'], // a comment, with ]\n  [`x${[1, 2]}`, '('],\n])('%s', (a) => {\n  expect(a).toBeDefined();\n});\nit('after', () => {\n  expect(1).toBe(1);\n});\n";
  assert.equal(weigh(tricky, 'expect(a)'), 2);
  assert.equal(weigh(tricky, 'expect(1)'), 1);
  assert.equal(weigh("it.each([])('none', () => {\n  expect(1).toBe(1);\n});\n", 'expect('), 0);
  // A table that is not closed counts once.
  assert.equal(weigh("it.each([\n  [1],\n  [2],\n('x', () => {\n  expect(1).toBe(1);\n", 'expect('), 1);
  // describe.each multiplies the tests inside it, and an inner table multiplies again.
  const nested = "describe.each([[1], [2]])('group %i', (n) => {\n  it.each([[3], [4], [5]])('case %i', (m) => {\n    expect(n + m).toBeGreaterThan(0);\n  });\n  it('one', () => {\n    expect(n).toBeGreaterThan(0);\n  });\n});\n";
  assert.equal(weigh(nested, 'expect(n + m)'), 6);
  assert.equal(weigh(nested, 'expect(n).'), 2);
  // pytest: each parametrize multiplies the test under it; the body ends where the indentation does.
  const py = [
    'import pytest',
    '',
    '@pytest.mark.parametrize("a,b", [(1, 2), (3, 4), pytest.param(5, 6, id="five")])',
    '@pytest.mark.parametrize("c", ["x", "y"])',
    'def test_pair(a, b, c):',
    '    assert a < b',
    '',
    '    assert c',
    '',
    'def test_plain():',
    '    assert True',
    '',
    '@pytest.mark.parametrize(argnames="n", argvalues=[1, 2])',
    'def test_kw(n):',
    '    assert n',
    '',
  ].join('\n');
  assert.equal(weigh(py, 'def test_pair'), 6);
  assert.equal(weigh(py, 'assert a < b'), 6);
  assert.equal(weigh(py, 'assert c'), 6);
  assert.equal(weigh(py, 'assert True'), 1);
  assert.equal(weigh(py, 'assert n'), 2);
  assert.equal(weigh('@pytest.mark.parametrize("n", CASES)\ndef test_n(n):\n    assert n\n', 'assert n'), 1);
});
