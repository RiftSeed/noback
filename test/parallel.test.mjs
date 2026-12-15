import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, matchRatchet, ratchet, tmp, write } from './helpers.mjs';

// Round 6 of the plan to ten (15 Dec 2026, the engineering lead: "two PRs that each tighten the same
// lock, merged without updating, never turn main red"). NB-52.

const todo = (count) => 'TODO\n'.repeat(count) || 'clean\n';
const perFile = () => matchRatchet('TODO', ['src/**'], { type: 'counts' });

// main: a holds 2, b holds 3, both locked exactly.
function countsRepo() {
  return makeRepo({
    'src/a.ts': todo(2), 'src/b.ts': todo(3),
    'noback.json': config({ t: perFile() }),
    'noback.lock.json': lockOf({ t: { 'src/a.ts': 2, 'src/b.ts': 3 } }),
  });
}

const PUSH = ['--event', 'push'];
const PULL = ['--event', 'pull_request'];

test('NB-52 parallel: on a push a lock that is behind is a warning, in the output, the annotations, the step summary and the report', () => {
  const repo = countsRepo();
  const before = git(repo, 'rev-parse', 'HEAD');
  write(repo, 'src/a.ts', todo(1));
  commitAll(repo, 'one less in a, the lock left as it was');
  const summary = join(tmp(), 'summary.md');
  const { status, stdout } = cli(repo, ['check', '--base', before, '--tight', ...PUSH], { env: { GITHUB_STEP_SUMMARY: summary } });
  assert.equal(status, 0, stdout);
  assert.match(stdout, /^note {2}t: the lock is behind what is measured; on a push this is a warning: run noback tighten in the next change$/m);
  assert.match(stdout, /^::warning title=noback lock behind::the lock of "t" is behind what is measured: run noback tighten in the next change$/m);
  assert.match(readFileSync(summary, 'utf8'), /^- t: the lock is behind what is measured \(--tight\), a warning on a push$/m);
  const report = JSON.parse(cli(repo, ['check', '--base', before, '--tight', ...PUSH, '--json']).stdout);
  assert.deepEqual(report.behind, []);
  assert.deepEqual(report.behind_warned, ['t']);
  assert.equal(report.exit, 0);
});

test('NB-52 parallel: on a push a slip still fails, and with another event, an unknown one or none a lock that is behind still fails', () => {
  const repo = countsRepo();
  const before = git(repo, 'rev-parse', 'HEAD');
  write(repo, 'src/a.ts', todo(1));
  commitAll(repo, 'one less in a');
  for (const event of [[], ['--event', 'merge_group'], ['--event', 'release'], ['--event', 'workflow_dispatch']]) {
    const { status, stdout } = cli(repo, ['check', '--base', before, '--tight', ...event]);
    assert.equal(status, 1, `${event.join(' ')}: ${stdout}`);
    assert.match(stdout, /the lock is behind on 1 of 1 ratchet/);
  }
  write(repo, 'src/b.ts', todo(5));
  commitAll(repo, 'two more in b');
  const slipped = cli(repo, ['check', '--base', before, '--tight', ...PUSH]);
  assert.equal(slipped.status, 1, slipped.stdout);
  assert.match(slipped.stdout, /1 of 1 ratchet slipped/);
});

test('NB-52 parallel: on a pull request --tight asks only for the files whose count the change moved, measured from the blobs of the base', () => {
  const repo = countsRepo();
  // The base branch ends behind: b was cleaned and its lock not moved, as after two merges.
  write(repo, 'src/b.ts', todo(1));
  commitAll(repo, 'b cleaned, its lock behind');
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'src/a.ts', todo(1));
  write(repo, 'noback.lock.json', lockOf({ t: { 'src/a.ts': 1, 'src/b.ts': 3 } }));
  commitAll(repo, 'one less in a, tightened');
  const pull = cli(repo, ['check', '--base', 'main', '--tight', ...PULL]);
  assert.equal(pull.status, 0, pull.stdout);
  assert.doesNotMatch(pull.stdout, /behind/);
  // The same change on a push, or with no event, still asks for every file.
  assert.equal(cli(repo, ['check', '--base', 'main', '--tight']).status, 1);
  // A file the change moved, left behind in the lock, is asked for.
  write(repo, 'noback.lock.json', lockOf({ t: { 'src/a.ts': 2, 'src/b.ts': 3 } }));
  commitAll(repo, 'the lock of a put back');
  const behind = cli(repo, ['check', '--base', 'main', '--tight', ...PULL]);
  assert.equal(behind.status, 1, behind.stdout);
  assert.match(behind.stdout, /^noback: no ratchet slipped, and the lock is behind on 1 of 1 ratchet$/m);
});

test('NB-52 parallel: on a pull request a number measured with match is asked for only when the change moved it from the base', () => {
  const repo = makeRepo({
    'src/a.ts': todo(2),
    'noback.json': config({ n: matchRatchet('TODO', ['src/**']) }),
    'noback.lock.json': lockOf({ n: 3 }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'src/other.ts', 'clean\n');
  commitAll(repo, 'a change that leaves the count alone');
  assert.equal(cli(repo, ['check', '--base', 'main', '--tight', ...PULL]).status, 0);
  write(repo, 'src/a.ts', todo(1));
  commitAll(repo, 'one less, the lock not moved');
  assert.equal(cli(repo, ['check', '--base', 'main', '--tight', ...PULL]).status, 1);
});

test('NB-52 parallel: on a pull request a run ratchet is compared with the lock of the base, since its command is not run on the base', () => {
  const repo = makeRepo({
    'tests.txt': 'a\nb\n',
    'noback.json': config({ tests: ratchet({ type: 'set', better: 'higher', run: 'cat tests.txt' }) }),
    'noback.lock.json': lockOf({ tests: ['a'] }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'other.txt', 'x\n');
  commitAll(repo, 'unrelated');
  // b is measured and the lock of the base does not hold it: the base cannot tell who added it.
  assert.equal(cli(repo, ['check', '--base', 'main', '--tight', ...PULL]).status, 1);
  write(repo, 'noback.lock.json', lockOf({ tests: ['a', 'b'] }));
  commitAll(repo, 'b locked');
  assert.equal(cli(repo, ['check', '--base', 'main', '--tight', ...PULL]).status, 0);
  git(repo, 'checkout', '-q', 'main');
  git(repo, 'merge', '-q', 'feature');
  git(repo, 'checkout', '-q', '-b', 'next');
  write(repo, 'tests.txt', 'a\nb\nc\n');
  commitAll(repo, 'a test added, not locked');
  assert.equal(cli(repo, ['check', '--base', 'main', '--tight', ...PULL]).status, 1);
  write(repo, 'noback.lock.json', lockOf({ tests: ['a', 'b', 'c'] }));
  commitAll(repo, 'the new test locked');
  assert.equal(cli(repo, ['check', '--base', 'main', '--tight', ...PULL]).status, 0);
});

test('NB-52 parallel: two pull requests that each tighten the same lock, merged on main one after the other without updating, leave main green', () => {
  const repo = makeRepo({
    'src/a.ts': 'TODO one\nkeep\nkeep\nkeep\nTODO two\n', 'src/b.ts': todo(3),
    'noback.json': config({ t: perFile() }),
    'noback.lock.json': lockOf({ t: { 'src/a.ts': 2, 'src/b.ts': 3 } }),
  });
  const branch = (name, text, lock) => {
    git(repo, 'checkout', '-q', '-b', name, 'main');
    write(repo, 'src/a.ts', text);
    write(repo, 'noback.lock.json', lockOf({ t: lock }));
    commitAll(repo, name);
    assert.equal(cli(repo, ['check', '--base', 'main', '--tight', ...PULL]).status, 0, name);
  };
  // Each one removes a different TODO from a, and both write the same tighter lock.
  branch('one', 'done\nkeep\nkeep\nkeep\nTODO two\n', { 'src/a.ts': 1, 'src/b.ts': 3 });
  branch('two', 'TODO one\nkeep\nkeep\nkeep\ndone\n', { 'src/a.ts': 1, 'src/b.ts': 3 });
  git(repo, 'checkout', '-q', 'main');
  for (const name of ['one', 'two']) {
    const before = git(repo, 'rev-parse', 'HEAD');
    git(repo, 'merge', '-q', '--no-ff', '-m', `merge ${name}`, name);
    const push = cli(repo, ['check', '--base', before, '--tight', ...PUSH]);
    assert.equal(push.status, 0, `${name}: ${push.stdout}`);
  }
  assert.equal(readFileSync(join(repo, 'src/a.ts'), 'utf8').includes('TODO'), false, 'both removals landed');
  // The next pull request touches b only: a, behind on main, is not its business.
  git(repo, 'checkout', '-q', '-b', 'three');
  write(repo, 'src/b.ts', todo(2));
  write(repo, 'noback.lock.json', lockOf({ t: { 'src/a.ts': 1, 'src/b.ts': 2 } }));
  commitAll(repo, 'one less in b');
  const next = cli(repo, ['check', '--base', 'main', '--tight', ...PULL]);
  assert.equal(next.status, 0, next.stdout);
});
