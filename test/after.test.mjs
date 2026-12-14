import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, numberRepo, ratchet, tmp, write } from './helpers.mjs';

const num = () => ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' });
const SIGNER = 'dev@example.com namespaces="noback" ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIPlaceholderOfAKeyThatSignsNothing0000000000000\n';
const SIGNED = { mode: 'signed', signers: 'allowed_signers' };
const repoWith = (settings, files = {}) => makeRepo({
  'value.txt': '3\n', ...files, 'noback.json': config({ n: num() }, settings), 'noback.lock.json': lockOf({ n: 3 }),
});

// What a change leaves behind is the judge of every change after it.

test('NB-17 next judge: a change that empties a judge glob is refused, even with a record: the next check could not run', () => {
  const repo = repoWith({ judge: ['scripts/**'] }, { 'scripts/a.mjs': 'x\n' });
  git(repo, 'rm', '-q', 'scripts/a.mjs');
  assert.equal(cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'the measure script is no longer needed']).status, 0);
  const { status, stderr } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 2);
  assert.match(stderr, /judge glob "scripts\/\*\*" reaches no tracked file in this change: remove the glob in the same change, or keep a file under it/);
});

test('NB-17 next judge: a change that deletes the list of signers is refused while the mode is signed', () => {
  const repo = repoWith({ approval: SIGNED }, { allowed_signers: SIGNER });
  git(repo, 'rm', '-q', 'allowed_signers');
  const { status, stderr } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 2);
  assert.match(stderr, /approval\.signers "allowed_signers" is not a tracked file in this change/);
});

test('NB-10 judge: a glob that starts with ! is refused, the judge has no exclusions', () => {
  const repo = repoWith({ judge: ['scripts/**', '!scripts/old/**'] }, { 'scripts/a.mjs': 'x\n' });
  const { status, stderr } = cli(repo, ['check']);
  assert.equal(status, 2);
  assert.match(stderr, /judge: "!scripts\/old\/\*\*" starts with !, and a judge glob cannot leave files out/);
});

test('NB-17 stricter: the move to signed records passes, and is shown to whoever reviews the change', () => {
  const repo = repoWith({ judge: ['scripts/**'] }, { 'scripts/a.mjs': 'x\n' });
  write(repo, 'allowed_signers', SIGNER);
  git(repo, 'add', 'allowed_signers');
  write(repo, 'noback.json', config({ n: num() }, { judge: ['scripts/**', 'value.txt'], approval: SIGNED }));
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 0, stdout);
  assert.ok(stdout.includes('note  judge change: records must be signed from now on, by a key listed in allowed_signers: check whose keys that file holds'), stdout);
  assert.ok(stdout.includes('note  judge change: added to the judge globs: value.txt'), stdout);
  const report = JSON.parse(cli(repo, ['check', '--base', 'main', '--json']).stdout);
  assert.deepEqual(report.judge_changes.map((item) => item.key), ['approval', 'judge']);
  commitAll(repo, 'signed from now on');
  assert.deepEqual(JSON.parse(cli(repo, ['check', '--base', 'HEAD', '--json']).stdout).judge_changes, []);
});

test('NB-33 digest: a lock written by hand with a set in another order has the same digest', () => {
  const repo = makeRepo({
    'list.txt': 'a\nb\n',
    'noback.json': config({ s: ratchet({ type: 'set', better: 'lower', run: 'cat list.txt' }) }),
    'noback.lock.json': lockOf({ s: ['a', 'b'] }),
  });
  write(repo, 'list.txt', 'a\nb\nc\nd\n');
  assert.equal(cli(repo, ['deviate', 's', '--why', 'two more entries, accepted']).status, 0);
  write(repo, 'noback.lock.json', lockOf({ s: ['d', 'a', 'c', 'b'] }));
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 0, stdout);
  assert.match(stdout, /loosening lock:s covered by/);
});

test('NB-12 tighten: once the lock states the better value, the check no longer asks to run tighten', () => {
  const repo = numberRepo({ value: 2, lock: 3 });
  assert.match(cli(repo, ['check', '--base', 'main']).stdout, /^✔ n {3}2 ≤ 3 {3}improved: run noback tighten$/m);
  assert.equal(cli(repo, ['tighten']).status, 0);
  assert.match(cli(repo, ['check', '--base', 'main']).stdout, /^✔ n {3}2 ≤ 3 {3}improved$/m);
});

test('NB-40 help: --help names --version', () => {
  assert.match(cli(makeRepo(), ['--help']).stdout, /noback --version/);
});

test('NB-17 next judge: the first judge globs a change sets are tried too, when the base had none', () => {
  const repo = repoWith({});
  write(repo, 'noback.json', config({ n: num() }, { judge: ['value.txt', 'vitest.config.ts'] }));
  const { status, stderr } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 2);
  assert.match(stderr, /judge glob "vitest\.config\.ts", added by this change, reaches no tracked file/);
});

test('NB-19 deviate: an end date needs a value to return to, so it is refused where the lock holds none', () => {
  const repo = makeRepo({ 'value.txt': '5\n', 'noback.json': config({ n: num() }) });
  const { status, stderr } = cli(repo, ['deviate', 'n', '--why', 'accepted for the migration', '--until', '2099-01-01']);
  assert.equal(status, 2);
  assert.match(stderr, /"n" has no lock entry, so --until has no value to return to: run noback tighten first, or leave --until out/);
});

test('NB-12 tighten: a lock entry no ratchet claims is kept, and named', () => {
  const repo = numberRepo({ value: 3, lock: 3 });
  write(repo, 'noback.lock.json', lockOf({ n: 3, gone: 7 }));
  const { status, stdout } = cli(repo, ['tighten']);
  assert.equal(status, 0);
  assert.match(stdout, /^kept gone: the lock holds it and noback\.json has no ratchet of that name$/m);
});

test('NB-10 config: a noback.json left with merge conflict markers says so', () => {
  const repo = numberRepo();
  write(repo, 'noback.json', '<<<<<<< HEAD\n{ "version": 1 }\n=======\n{ "version": 1 }\n>>>>>>> other\n');
  const { status, stderr } = cli(repo, ['check']);
  assert.equal(status, 2);
  assert.match(stderr, /noback\.json holds merge conflict markers: resolve the conflict by hand, the rules of both sides are decisions/);
});

test('NB-24 report: a command that printed nothing where the lock held something is marked in the report and the summary', () => {
  const repo = makeRepo({
    'list.txt': 'a\nb\n',
    'noback.json': config({ s: ratchet({ type: 'set', better: 'lower', run: 'cat list.txt' }) }),
    'noback.lock.json': lockOf({ s: ['a', 'b'] }),
  });
  write(repo, 'list.txt', '');
  const summary = join(tmp(), 'summary.md');
  const report = JSON.parse(cli(repo, ['check', '--json'], { env: { GITHUB_STEP_SUMMARY: summary } }).stdout);
  assert.equal(report.ratchets.s.emptied, true);
  assert.match(readFileSync(summary, 'utf8'), /- s: the command printed nothing, and the lock holds 2 items: check that it still measures/);
});
