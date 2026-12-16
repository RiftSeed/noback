// Round 11, track L. 16 Dec 2026, the replay of round 10: `init` wrote the assertions glob from the
// test files present at the first commit (`*.test.ts`, `*.spec.tsx`), and a suite rewritten later into
// `*.spec.ts` files was counted by `tests` but not by `assertions`: an assertion removed there would not
// have been seen. `init` now writes every place a runner looks by default for each extension present,
// and `check` tells a change that adds test files a ratchet of the tests does not read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, ratchet, tmp, write } from './helpers.mjs';

const read = (repo, path) => JSON.parse(readFileSync(join(repo, path), 'utf8'));
const TEST = "it('adds', () => {\n  expect(add(1, 2)).toBe(3);\n  expect(add(0, 0)).toBe(0);\n});\n";

test('NB-156 init: with one test file, the assertions and focused-tests globs cover *.test.*, *.spec.*, __tests__, test/ and tests/ for each extension present, and no glob that reaches nothing is an error', () => {
  const repo = makeRepo({ 'packages/a/src/sum.test.ts': TEST, 'packages/b/src/view.tsx': 'export const v = 1;\n', 'packages/b/src/b.ts': 'export const b = 1;\n' });
  const { status, stdout, stderr } = cli(repo, ['init']);
  assert.equal(status, 0, stdout + stderr);
  const { ratchets } = read(repo, 'noback.json');
  const globs = ratchets.assertions.match.in.filter((glob) => !glob.startsWith('!'));
  for (const glob of ['**/*.test.ts', '**/*.spec.ts', '**/test/**/*.ts', '**/tests/**/*.ts', '**/*.test.tsx', '**/*.spec.tsx', '**/test/**/*.tsx', '**/tests/**/*.tsx', '**/__tests__/**']) {
    assert.ok(globs.includes(glob), `${glob} in ${globs.join(', ')}`);
  }
  assert.ok(!globs.some((glob) => glob.endsWith('.js') || glob.endsWith('.mjs')), globs.join(', '));
  assert.deepEqual(ratchets['focused-tests'].match.in, ratchets.assertions.match.in);
  const check = cli(repo, ['check']);
  assert.equal(check.status, 0, check.stdout + check.stderr);
  assert.ok(!check.stdout.includes('reaches no tracked file'), check.stdout);
});

test('NB-156 init: with no test file, focused-tests and assertions are still not written', () => {
  const repo = makeRepo({ 'src/a.ts': 'export const a = 1;\n' });
  const { status, stdout } = cli(repo, ['init']);
  assert.equal(status, 0, stdout);
  assert.deepEqual(Object.keys(read(repo, 'noback.json').ratchets), ['suppressions', 'skipped-tests', 'tests']);
});

test('NB-156 check: an assertion taken out of a spec file added after init stops, and a test file renamed to .bak still drops its assertions', () => {
  const repo = makeRepo({ 'packages/a/src/sum.test.ts': TEST, 'packages/b/src/b.ts': 'export const b = 1;\n' });
  assert.equal(cli(repo, ['init']).status, 0);
  commitAll(repo, 'adopt noback');
  write(repo, 'packages/b/src/b.spec.ts', TEST);
  commitAll(repo, 'a spec file');
  assert.equal(cli(repo, ['tighten']).status, 0);
  commitAll(repo, 'counted');
  assert.equal(read(repo, 'noback.lock.json').ratchets.assertions['packages/b/src/b.spec.ts'], 2);
  git(repo, 'checkout', '-q', '-b', 'change');
  write(repo, 'packages/b/src/b.spec.ts', TEST.replace('  expect(add(0, 0)).toBe(0);\n', ''));
  commitAll(repo, 'one assertion less');
  const emptied = cli(repo, ['check', '--base', 'main']);
  assert.equal(emptied.status, 1, emptied.stdout);
  assert.match(emptied.stdout, /^✖ assertions$/m);
  git(repo, 'checkout', '-q', '-f', 'main');
  git(repo, 'checkout', '-q', '-b', 'renamed');
  git(repo, 'mv', 'packages/a/src/sum.test.ts', 'packages/a/src/sum.test.ts.bak');
  commitAll(repo, 'the runner no longer loads it');
  const renamed = cli(repo, ['check', '--base', 'main']);
  assert.equal(renamed.status, 1, renamed.stdout);
  assert.match(renamed.stdout, /^✖ assertions$/m);
});

test('NB-156 check: a change that adds test files a ratchet of the tests does not read passes with a note and a warning that names them', () => {
  const assertions = ratchet({ type: 'counts', better: 'higher', match: { pattern: 'expect\\(', in: ['**/*.test.ts'] } });
  const tests = ratchet({ type: 'number', better: 'higher', match: { pattern: '^\\s*it\\(', in: ['**'] } });
  const repo = makeRepo({ 'src/a.test.ts': TEST, 'noback.json': config({ assertions, tests }), 'noback.lock.json': lockOf({ assertions: { 'src/a.test.ts': 2 }, tests: 1 }) });
  git(repo, 'checkout', '-q', '-b', 'change');
  write(repo, 'src/b.spec.ts', TEST);
  write(repo, 'test/c.ts', TEST);
  write(repo, 'src/d.test.ts', TEST);
  write(repo, 'src/e.spec.ts.bak', TEST);
  write(repo, 'test/fixture.json', '{}\n');
  commitAll(repo, 'more tests');
  const run = cli(repo, ['check', '--base', 'main'], { env: { GITHUB_STEP_SUMMARY: join(tmp(), 'summary.md') } });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const text = 'added test files that "assertions" does not read: src/b.spec.ts, test/c.ts';
  assert.ok(run.stdout.includes(`note  tests not counted: ${text}`), run.stdout);
  assert.ok(run.stdout.includes('::warning title=noback tests not counted::'), run.stdout);
  assert.ok(!run.stdout.includes('"tests" does not read'), run.stdout);
  assert.ok(!run.stdout.includes('e.spec.ts.bak') && !run.stdout.includes('fixture.json'), run.stdout);
  const report = JSON.parse(cli(repo, ['check', '--base', 'main', '--json']).stdout);
  assert.ok(report.judge_changes.some((item) => item.key === 'uncounted' && item.message === text), JSON.stringify(report.judge_changes));
});

// 16 Dec 2026, the self-check of round 14: a ratchet of product code (`network-imports`, on `src/**`
// and `bin/**`) was told, at every change that added a test, that it "does not read" the test files.
// A ratchet is one of the tests only when, at the base, its globs reach a test file.
test('NB-156 check: a ratchet whose globs reach no test file at the base is no ratchet of the tests, and is not told of added test files', () => {
  const imports = ratchet({ type: 'counts', better: 'lower', match: { pattern: 'fetch\\(', in: ['src/**'] } });
  const assertions = ratchet({ type: 'counts', better: 'higher', match: { pattern: 'expect\\(', in: ['test/**/*.test.ts'] } });
  const repo = makeRepo({ 'src/a.ts': 'export const a = 1;\n', 'test/a.test.ts': TEST, 'noback.json': config({ imports, assertions }), 'noback.lock.json': lockOf({ imports: {}, assertions: { 'test/a.test.ts': 2 } }) });
  git(repo, 'checkout', '-q', '-b', 'change');
  write(repo, 'test/b.test.ts', TEST);
  commitAll(repo, 'one more test');
  const run = cli(repo, ['check', '--base', 'main']);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.ok(!run.stdout.includes('tests not counted'), run.stdout);
});
