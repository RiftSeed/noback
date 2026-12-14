import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, lockOf, makeRepo, numberRepo, ratchet, tmp, write } from './helpers.mjs';

const testsRepo = () => makeRepo({
  'tests.txt': 'a\nb\n',
  'noback.json': config({ tests: ratchet({ type: 'set', better: 'higher', run: 'cat tests.txt' }) }),
  'noback.lock.json': lockOf({ tests: ['a', 'b'] }),
});

test('NB-41 tight: a value better than the lock passes without --tight and exits 1 with it', () => {
  const repo = numberRepo({ value: 2, lock: 3 });
  assert.equal(cli(repo, ['check']).status, 0);
  const { status, stdout } = cli(repo, ['check', '--tight']);
  assert.equal(status, 1);
  assert.match(stdout, /^noback: no ratchet slipped, and the lock is behind on 1 of 1 ratchet$/m);
  assert.match(stdout, /^✖ n\n {4}the lock does not state what is measured now\n {2}fix {3}run noback tighten and commit noback\.lock\.json \(asked by --tight\)$/m);
});

test('NB-41 tight: after tighten the same check passes', () => {
  const repo = numberRepo({ value: 2, lock: 3 });
  assert.equal(cli(repo, ['tighten']).status, 0);
  const { status, stdout } = cli(repo, ['check', '--tight']);
  assert.equal(status, 0, stdout);
});

test('NB-41 tight: a test added without the lock is caught, so a test added and removed later cannot go unseen', () => {
  const repo = testsRepo();
  write(repo, 'tests.txt', 'a\nb\nc\n');
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 0, 'without --tight a new test is not held yet');
  const behind = cli(repo, ['check', '--base', 'main', '--tight']);
  assert.equal(behind.status, 1);
  assert.match(behind.stdout, /lock is behind on 1 of 1 ratchet/);
  assert.equal(cli(repo, ['tighten']).status, 0);
  assert.equal(cli(repo, ['check', '--base', 'main', '--tight']).status, 0);
  commitAll(repo, 'a third test, locked');
  write(repo, 'tests.txt', 'a\nb\n');
  const removed = cli(repo, ['check', '--base', 'HEAD']);
  assert.equal(removed.status, 1);
  assert.match(removed.stdout, /- c {3}in the lock, missing now/);
});

test('NB-41 tight: the lock that must be exact is the one of the change, not the one of the base', () => {
  const repo = numberRepo({ value: 3, lock: 3 });
  write(repo, 'value.txt', '2\n');
  write(repo, 'noback.lock.json', lockOf({ n: 2 }));
  const { status, stdout } = cli(repo, ['check', '--base', 'main', '--tight']);
  assert.equal(status, 0, stdout);
});

test('NB-41 tight: a slipped ratchet is reported as slipped, not as a lock that is behind', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  const { status, stdout } = cli(repo, ['check', '--tight']);
  assert.equal(status, 1);
  assert.match(stdout, /1 of 1 ratchet slipped/);
  assert.doesNotMatch(stdout, /the lock does not state/);
});

test('NB-41 tight: the report and the step summary name the ratchets whose lock is behind', () => {
  const repo = numberRepo({ value: 2, lock: 3 });
  const summary = join(tmp(), 'summary.md');
  const { status, stdout } = cli(repo, ['check', '--tight', '--json'], { env: { GITHUB_STEP_SUMMARY: summary } });
  assert.equal(status, 1);
  const report = JSON.parse(stdout);
  assert.deepEqual(report.behind, ['n']);
  assert.equal(report.exit, 1);
  assert.match(readFileSync(summary, 'utf8'), /- n: the lock is behind what is measured \(--tight\)/);
  assert.deepEqual(JSON.parse(cli(repo, ['check', '--json']).stdout).behind, []);
});

test('NB-41 tight: the option belongs to check only', () => {
  const repo = numberRepo();
  const { status, stderr } = cli(repo, ['tighten', '--tight']);
  assert.equal(status, 2);
  assert.match(stderr, /--tight/);
});
