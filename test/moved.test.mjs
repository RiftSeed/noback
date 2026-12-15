import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, git, matchRepo, ratchet, config, lockOf, makeRepo, write } from './helpers.mjs';

const counts = (better = 'lower') => ({ type: 'counts', better });
const againstMain = (repo, args = [], env = {}) => cli(repo, ['check', '--base', 'main', ...args], { env });
const report = (repo) => JSON.parse(againstMain(repo, ['--json']).stdout).ratchets.t;

// src/a.ts holds two matches, src/b.ts one; both are in the lock.
const twoFiles = (better = 'lower') => matchRepo(
  { 'src/a.ts': 'TODO\nTODO\n', 'src/b.ts': 'TODO\n', 'src/clean.ts': 'x\n' },
  'TODO', ['src/**'], { 'src/a.ts': 2, 'src/b.ts': 1 }, counts(better),
);

test('NB-39 moved: a renamed file is not a slip, and the output says what moved', () => {
  const repo = twoFiles();
  git(repo, 'mv', 'src/a.ts', 'src/renamed.ts');
  commitAll(repo, 'rename');
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 0, stdout);
  assert.match(stdout, /2 moved from deleted files/);
  assert.deepEqual(report(repo).moved, { freed: 2, taken: 2 });
});

test('NB-39 moved: a file split in two and a file merged into another are not slips', () => {
  const split = twoFiles();
  git(split, 'rm', '-q', 'src/a.ts');
  write(split, 'src/a1.ts', 'TODO\n');
  write(split, 'src/a2.ts', 'TODO\n');
  commitAll(split, 'split');
  assert.equal(againstMain(split).status, 0);

  const merged = twoFiles();
  git(merged, 'rm', '-q', 'src/a.ts');
  write(merged, 'src/b.ts', 'TODO\nTODO\nTODO\n');
  commitAll(merged, 'merge a into b');
  assert.equal(againstMain(merged).status, 0);
});

test('NB-39 moved: one match more than the deleted files held is a slip that lists every rise', () => {
  const repo = twoFiles();
  git(repo, 'mv', 'src/a.ts', 'src/renamed.ts');
  write(repo, 'src/renamed.ts', 'TODO\nTODO\nTODO\n');
  commitAll(repo, 'rename and add one');
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1);
  assert.match(stdout, /src\/renamed\.ts\s+0 → 3/);
  assert.match(stdout, /deleted files held 2, the rises add up to 3/);
});

test('NB-39 moved: a file that was cleaned but still exists frees nothing', () => {
  const repo = twoFiles();
  write(repo, 'src/a.ts', 'x\n');
  // Two other findings: the same lines moved would be a move (NB-50).
  write(repo, 'src/clean.ts', 'TODO first\nTODO second\n');
  commitAll(repo, 'clean one file, dirty another');
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1);
  assert.match(stdout, /src\/clean\.ts\s+0 → 2/);
});

test('NB-39 moved: the lock of a change may follow the move, and may not keep the old key as well', () => {
  const repo = twoFiles();
  git(repo, 'mv', 'src/a.ts', 'src/renamed.ts');
  write(repo, 'noback.lock.json', lockOf({ t: { 'src/b.ts': 1, 'src/renamed.ts': 2 } }));
  commitAll(repo, 'rename, lock follows');
  assert.equal(againstMain(repo).status, 0);

  write(repo, 'noback.lock.json', lockOf({ t: { 'src/a.ts': 2, 'src/b.ts': 1, 'src/renamed.ts': 2 } }));
  commitAll(repo, 'lock keeps the deleted file too');
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1);
  assert.match(stdout, /loosening not covered: lock:t/);
});

test('NB-39 moved: tighten accepts a move and writes the new keys', () => {
  const repo = twoFiles();
  git(repo, 'mv', 'src/a.ts', 'src/renamed.ts');
  commitAll(repo, 'rename');
  const { status, stdout } = cli(repo, ['tighten']);
  assert.equal(status, 0, stdout);
  assert.match(stdout, /tightened t/);
  assert.equal(cli(repo, ['check']).status, 0);
  const lock = JSON.parse(readFileSync(join(repo, 'noback.lock.json'), 'utf8'));
  assert.deepEqual(lock.ratchets.t, { 'src/b.ts': 1, 'src/renamed.ts': 2 });
});

test('NB-39 moved: with better higher, a deleted file is no slip when other files rose by as much', () => {
  const moved = twoFiles('higher');
  git(moved, 'mv', 'src/a.ts', 'src/renamed.ts');
  commitAll(moved, 'rename');
  assert.equal(againstMain(moved).status, 0);

  const lost = twoFiles('higher');
  git(lost, 'rm', '-q', 'src/a.ts');
  write(lost, 'src/new.ts', 'TODO\n');
  commitAll(lost, 'delete two, add one');
  const { status, stdout } = againstMain(lost);
  assert.equal(status, 1);
  assert.match(stdout, /src\/a\.ts\s+2 → 0/);
});

test('NB-39 moved: a counts ratchet measured by a command has no such rule', () => {
  const repo = makeRepo({
    'counts.json': '{"rule-a": 2, "rule-b": 1}\n',
    'noback.json': config({ t: ratchet({ type: 'counts', better: 'lower', run: 'cat counts.json' }) }),
    'noback.lock.json': lockOf({ t: { 'rule-a': 2, 'rule-b': 1 } }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'counts.json', '{"rule-b": 1, "rule-c": 2}\n');
  commitAll(repo, 'one rule fixed, another broken');
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1);
  assert.match(stdout, /rule-c\s+0 → 2/);
});

// Found by review: "deleted" must mean "no longer tracked", or a checkout that leaves files out frees them all.
const dirtyClean = (repo) => {
  write(repo, 'src/clean.ts', 'TODO\nTODO\n');
  commitAll(repo, 'two more in a file that still exists');
};

test('NB-39 moved: a tracked file left out by a sparse checkout frees nothing', () => {
  const repo = matchRepo(
    { 'lib/big.ts': 'TODO\nTODO\n', 'src/clean.ts': 'x\n' }, 'TODO', ['src/**', 'lib/**'], { 'lib/big.ts': 2 }, counts(),
  );
  dirtyClean(repo);
  assert.equal(againstMain(repo).status, 1);
  git(repo, 'sparse-checkout', 'set', '--cone', 'src');
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /src\/clean\.ts\s+0 → 2/);
});

test('NB-39 moved: a tracked file removed from the working tree only frees nothing', () => {
  const hidden = twoFiles();
  dirtyClean(hidden);
  git(hidden, 'update-index', '--skip-worktree', 'src/a.ts');
  rmSync(join(hidden, 'src/a.ts'));
  assert.equal(againstMain(hidden).status, 1);

  const unstaged = twoFiles();
  dirtyClean(unstaged);
  rmSync(join(unstaged, 'src/a.ts'));
  assert.equal(againstMain(unstaged).status, 1);
  assert.equal(cli(unstaged, ['tighten']).status, 1);
});

test('NB-39 moved: the report names what moved only on the ratchet where something moved', () => {
  const repo = twoFiles();
  assert.equal(Object.hasOwn(report(repo), 'moved'), false);
  git(repo, 'mv', 'src/a.ts', 'src/renamed.ts');
  commitAll(repo, 'rename');
  assert.deepEqual(report(repo).moved, { freed: 2, taken: 2 });
});

test('NB-39 moved: the step summary states what moved', () => {
  const repo = twoFiles();
  git(repo, 'mv', 'src/a.ts', 'src/renamed.ts');
  commitAll(repo, 'rename');
  const summary = join(repo, '..', `summary-${process.pid}.md`);
  writeFileSync(summary, '');
  assert.equal(againstMain(repo, [], { GITHUB_STEP_SUMMARY: summary }).status, 0);
  assert.match(readFileSync(summary, 'utf8'), /2 moved from deleted files/);
  rmSync(summary);
});
