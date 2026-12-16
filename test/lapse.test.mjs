import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, matchRatchet, tmp, write } from './helpers.mjs';

// What an independent review found on 14 Dec 2026, before the first release.

const AFTER = { env: { NOBACK_TODAY: '2030-01-02' } };
const todo = (count) => 'TODO\n'.repeat(count) || 'clean\n';

// a holds 3, b holds 1, c holds 7. A deviation lets b rise to 4 until 1 Jan 2030.
function repoWithDeviation(extra = {}) {
  const repo = makeRepo({
    'src/a.ts': todo(3), 'src/b.ts': todo(1), 'src/c.ts': todo(7), ...extra,
    'noback.json': config({ t: matchRatchet('TODO', ['src/**'], { type: 'counts' }) }),
    'noback.lock.json': lockOf({ t: { 'src/a.ts': 3, 'src/b.ts': 1, 'src/c.ts': 7 } }),
  });
  write(repo, 'src/b.ts', todo(4));
  commitAll(repo, 'three more in b');
  assert.equal(cli(repo, ['deviate', 't', '--why', 'for one release only', '--until', '2030-01-01']).status, 0);
  commitAll(repo, 'the record');
  return repo;
}

test('NB-22 lapse: the value is due back by the rule of any change: a file deleted since frees what it held, a file that was only cleaned does not', () => {
  const deleted = repoWithDeviation();
  git(deleted, 'rm', '-q', 'src/c.ts');
  commitAll(deleted, 'c is gone, with its seven');
  assert.equal(cli(deleted, ['tighten']).status, 0);
  commitAll(deleted, 'tightened');
  assert.equal(cli(deleted, ['check'], AFTER).status, 0, 'the total is below where the deviation started');
  const cleaned = repoWithDeviation();
  write(cleaned, 'src/c.ts', todo(0));
  commitAll(cleaned, 'c is clean, and still there');
  const { status, stdout } = cli(cleaned, ['check'], AFTER);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /expired on 2030-01-01: bring these back to where they were\n\s+src\/b\.ts\s+1 → 4\n/);
});

test('NB-22 lapse: once the accepted file is back where it was, a later move of another file is no slip', () => {
  const repo = repoWithDeviation();
  write(repo, 'src/b.ts', todo(1));
  git(repo, 'mv', 'src/a.ts', 'src/renamed.ts');
  commitAll(repo, 'b is back, a is renamed');
  const { status, stdout } = cli(repo, ['check'], AFTER);
  assert.equal(status, 0, stdout);
});

test('NB-22 lapse: when the accepted file itself was renamed, its new name still owes what the old one took', () => {
  const repo = repoWithDeviation();
  git(repo, 'mv', 'src/b.ts', 'src/b2.ts');
  commitAll(repo, 'b is renamed');
  assert.equal(cli(repo, ['tighten']).status, 0);
  const { status, stdout } = cli(repo, ['check'], AFTER);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /src\/b2\.ts\s+0 → 4/);
});

test('NB-22 lapse: the annotation and the lines say what the value was before the deviation, not "the lock"', () => {
  const repo = repoWithDeviation();
  const { stdout } = cli(repo, ['check'], { env: { ...AFTER.env, GITHUB_STEP_SUMMARY: join(tmp(), 'summary.md') } });
  assert.match(stdout, /::error .*src\/b\.ts: 4 \(it was 1 before the deviation\)/);
  assert.doesNotMatch(stdout, /\(lock 1\)/);
});

test('NB-39 report: a file that is only deleted moved nothing, so the report carries no `moved`', () => {
  const repo = repoWithDeviation();
  git(repo, 'rm', '-q', 'src/c.ts');
  commitAll(repo, 'c is gone');
  const report = JSON.parse(cli(repo, ['check', '--json']).stdout);
  assert.equal(Object.hasOwn(report.ratchets.t, 'moved'), false);
});

test('NB-31 symlink: every link to a directory is named, in the output and in the step summary, however many there are', () => {
  const repo = repoWithDeviation({ 'lib/x.ts': 'clean\n' });
  const names = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'zlib'];
  for (const name of names) symlinkSync('../lib', join(repo, 'src', name));
  commitAll(repo, 'seven links');
  const summary = join(tmp(), 'summary.md');
  const { stdout } = cli(repo, ['check'], { env: { GITHUB_STEP_SUMMARY: summary } });
  assert.match(stdout, /note {2}t: 7 links to directories not searched: src\/a1, src\/a2, src\/a3, src\/a4, src\/a5, src\/a6, src\/zlib \(/);
  assert.match(readFileSync(summary, 'utf8'), /- t: not searched \(a submodule, or a link to a directory\): src\/a1, .*src\/zlib\n/);
});

test('NB-40 messages: deviate --judge names the next step', () => {
  const repo = makeRepo({
    'src/a.ts': todo(1), 'tools/count.mjs': 'process.stdout.write("1\\n");\n',
    'noback.json': config({ t: { type: 'number', better: 'lower', run: 'node tools/count.mjs', why: 'because it matters' } }, { judge: ['tools/**'] }),
    'noback.lock.json': lockOf({ t: 1 }),
  });
  // Round 8, track E: a comment alone is no loosening any more (NB-80), so the edit changes the code.
  write(repo, 'tools/count.mjs', 'process.stdout.write(String(1) + "\\n"); // edited\n');
  commitAll(repo, 'edit the judge');
  const { status, stdout } = cli(repo, ['deviate', '--judge', '--base', 'HEAD~1', '--why', 'the same output, written another way']);
  assert.equal(status, 0, stdout);
  assert.match(stdout, /\nnext: commit the record together with the change\n$/);
});

test('NB-40 messages: in a shallow clone a base that cannot be placed says the history is missing', () => {
  const origin = makeRepo({ 'src/a.ts': todo(1), 'noback.json': config({ t: matchRatchet('TODO', ['src/**']) }), 'noback.lock.json': lockOf({ t: 1 }) });
  git(origin, 'checkout', '-q', '-b', 'feature');
  write(origin, 'src/b.ts', 'clean\n');
  commitAll(origin, 'one');
  write(origin, 'src/c.ts', 'clean\n');
  commitAll(origin, 'two');
  const clone = join(tmp(), 'clone');
  git(origin, 'clone', '-q', '--depth', '1', '--branch', 'feature', `file://${origin}`, clone);
  git(clone, 'fetch', '-q', '--depth', '1', 'origin', 'main:refs/remotes/origin/main');
  const { status, stderr } = cli(clone, ['check', '--base', 'origin/main']);
  assert.equal(status, 2, stderr);
  assert.match(stderr, /this clone is shallow, so the history that would tell is missing: clone the full history/);
});
