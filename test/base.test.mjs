import test from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, posixOnly, ratchet, write } from './helpers.mjs';

const num = (extra = {}) => ratchet({ type: 'number', better: 'lower', run: 'cat value.txt', ...extra });

function repoWith(ratchets, lock, files = {}, extra = {}) {
  return makeRepo({
    'value.txt': '3\n',
    ...files,
    'noback.json': config(ratchets, extra),
    'noback.lock.json': lockOf(lock),
  });
}

const againstMain = (repo, args = []) => cli(repo, ['check', '--base', 'main', ...args]);

test('NB-15 base: the judge is the base commit and the working tree is only measured', () => {
  const repo = repoWith({ n: num() }, { n: 3 });
  write(repo, 'value.txt', '5\n');
  write(repo, 'noback.lock.json', lockOf({ n: 99 }));
  assert.equal(cli(repo, ['check']).status, 0, 'without a base the weakened lock is the judge');
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1);
  assert.match(stdout, /3 → 5/);
  assert.match(stdout, /lock:n/);
});

test('NB-15 base: the tip of a base branch that moved on is not a merge base fallback', () => {
  const repo = repoWith({ n: num() }, { n: 3 });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'other.txt', 'x');
  commitAll(repo, 'feature work');
  git(repo, 'checkout', '-q', 'main');
  write(repo, 'noback.lock.json', lockOf({ n: 1 }));
  commitAll(repo, 'main tightens');
  git(repo, 'checkout', '-q', 'feature');
  // The judge is never read from the fork point: a branch behind its base must merge it first.
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 2);
  assert.equal(cli(repo, ['check', '--base', 'main~1']).status, 0);
});

test('NB-15 base: GITHUB_BASE_REF selects origin/<ref> when --base is absent', () => {
  const repo = repoWith({ n: num() }, { n: 3 });
  git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const head = git(repo, 'rev-parse', 'HEAD');
  write(repo, 'noback.lock.json', lockOf({ n: 9 }));
  const viaEnv = cli(repo, ['check', '--json'], { env: { GITHUB_BASE_REF: 'main' } });
  assert.equal(viaEnv.status, 1);
  assert.equal(JSON.parse(viaEnv.stdout).base, head);
  assert.equal(cli(repo, ['check']).status, 0, 'no base without the variable');
  const explicit = cli(repo, ['check', '--base', 'HEAD', '--json'], { env: { GITHUB_BASE_REF: 'nope' } });
  assert.equal(JSON.parse(explicit.stdout).base, head);
});

test('NB-15 base: an unknown base ref is an error', () => {
  const repo = repoWith({ n: num() }, { n: 3 });
  assert.equal(cli(repo, ['check', '--base', 'no-such-ref']).status, 2);
  assert.equal(cli(repo, ['check', '--base', '--json']).status, 2);
});

test('NB-16 new ratchet: a ratchet only in the working tree is judged by the working tree', () => {
  const repo = repoWith({ n: num() }, { n: 3 });
  const ratchets = { n: num(), m: num({ run: 'echo 7' }) };
  write(repo, 'noback.json', config(ratchets));
  write(repo, 'noback.lock.json', lockOf({ n: 3, m: 7 }));
  assert.equal(againstMain(repo).status, 0);
  write(repo, 'noback.lock.json', lockOf({ n: 3, m: 6 }));
  assert.equal(againstMain(repo).status, 1, 'its own lock still binds it');
});

test('NB-17 loosening: a removed ratchet', () => {
  const repo = repoWith({ n: num(), m: num({ run: 'echo 1' }) }, { n: 3, m: 1 });
  write(repo, 'noback.json', config({ n: num() }));
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1);
  assert.match(stdout, /ratchet-removed:m/);
});

test('NB-17 loosening: a changed type, better, run, match or timeout', () => {
  const cases = [
    ['type', { type: 'counts', run: 'echo 1' }],
    ['better', { better: 'higher' }],
    ['run', { run: 'echo 3' }],
    ['timeout', { timeout: 99 }],
  ];
  for (const [field, patch] of cases) {
    const repo = repoWith({ n: num() }, { n: 3 });
    write(repo, 'noback.json', config({ n: num(patch) }));
    const { status, stdout } = againstMain(repo);
    assert.equal(status, 1, field);
    assert.match(stdout, /ratchet-changed:n/, field);
  }
  const matched = repoWith({ n: ratchet({ type: 'number', better: 'lower', match: { pattern: 'a', in: ['x/**'] } }) }, { n: 0 }, { 'x/f.txt': 'z\n' });
  write(matched, 'noback.json', config({ n: ratchet({ type: 'number', better: 'lower', match: { pattern: 'b', in: ['x/**'] } }) }));
  assert.match(againstMain(matched).stdout, /ratchet-changed:n/);
});

test('NB-17 loosening: a changed why or refs is not a loosening', () => {
  const repo = repoWith({ n: num() }, { n: 3 });
  write(repo, 'noback.json', config({ n: num({ why: 'A new reason.', refs: ['REQ-1'] }) }));
  assert.equal(againstMain(repo).status, 0);
});

test('NB-17 loosening: a lock entry weaker than the base is printed, a tighter one is not', posixOnly, () => {
  const counts = ratchet({ type: 'counts', better: 'lower', run: 'echo \'{"a": 1}\'' });
  const sets = ratchet({ type: 'set', better: 'higher', run: 'echo a' });
  const repo = repoWith({ n: num(), c: counts, s: sets }, { n: 3, c: { a: 1 }, s: ['a'] });
  write(repo, 'noback.lock.json', lockOf({ n: 4, c: { a: 2 }, s: [] }));
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1);
  for (const key of ['lock:n', 'lock:c', 'lock:s']) assert.match(stdout, new RegExp(key));
  write(repo, 'noback.lock.json', lockOf({ n: 2, c: {}, s: ['a', 'b'] }));
  assert.equal(againstMain(repo).status, 0);
});

test('NB-17 loosening: a removed lock entry is a weaker lock', () => {
  const repo = repoWith({ n: num() }, { n: 3 });
  write(repo, 'noback.lock.json', lockOf({}));
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1);
  assert.match(stdout, /lock:n/);
});

test('NB-17 loosening: a changed, added or deleted file matched by the base judge globs', () => {
  const files = { 'scripts/measure/a.mjs': 'one\n', 'scripts/measure/b.mjs': 'two\n' };
  const repo = repoWith({ n: num() }, { n: 3 }, files, { judge: ['scripts/measure/**'] });
  write(repo, 'scripts/measure/a.mjs', 'changed\n');
  write(repo, 'scripts/measure/c.mjs', 'added\n');
  rmSync(join(repo, 'scripts/measure/b.mjs'));
  write(repo, 'elsewhere.txt', 'not judged\n');
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1);
  for (const key of ['judge:scripts/measure/a.mjs', 'judge:scripts/measure/b.mjs', 'judge:scripts/measure/c.mjs']) {
    assert.match(stdout, new RegExp(key.replaceAll('.', '\\.')));
  }
  assert.doesNotMatch(stdout, /judge:elsewhere/);
});

const SIGNED = { mode: 'signed', signers: 'allowed_signers' };
const SIGNER = 'dev@example.com namespaces="noback" ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIPlaceholderOfAKeyThatSignsNothing0000000000000\n';

test('NB-17 loosening: a change to approval or judge', () => {
  const files = { 'scripts/a.mjs': 'x\n', allowed_signers: SIGNER, 'other-signers': SIGNER };
  const repo = repoWith({ n: num() }, { n: 3 }, files, { judge: ['scripts/**', 'value.txt'], approval: SIGNED });
  write(repo, 'noback.json', config({ n: num() }, { judge: ['value.txt'], approval: { mode: 'record' } }));
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1);
  assert.match(stdout, /loosening not covered: approval\n {2}the approval setting changed/);
  assert.match(stdout, /loosening not covered: judge\n {2}removed from the judge globs: scripts\/\*\*/);
  write(repo, 'noback.json', config({ n: num() }, { judge: ['scripts/**', 'value.txt'], approval: { mode: 'signed', signers: 'other-signers' } }));
  assert.match(againstMain(repo).stdout, /loosening not covered: approval/, 'another list of signers is another set of people');
});

test('NB-17 loosening: what makes the judge stricter needs no record', () => {
  const repo = repoWith({ n: num() }, { n: 3 }, { 'scripts/a.mjs': 'x\n', allowed_signers: SIGNER }, { judge: ['scripts/**'] });
  write(repo, 'noback.json', config({ n: num() }, { judge: ['value.txt', 'scripts/**'], approval: SIGNED }));
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 0, stdout);
  assert.doesNotMatch(stdout, /loosening/);
});

test('NB-17 loosening: a glob or a list of signers the change adds must reach a tracked file', () => {
  const repo = repoWith({ n: num() }, { n: 3 }, { 'scripts/a.mjs': 'x\n' }, { judge: ['scripts/**'] });
  write(repo, 'noback.json', config({ n: num() }, { judge: ['scripts/**', 'scirpts/measure/**'] }));
  const typo = againstMain(repo);
  assert.equal(typo.status, 2);
  assert.match(typo.stderr, /judge glob "scirpts\/measure\/\*\*", added by this change, reaches no tracked file/);
  write(repo, 'noback.json', config({ n: num() }, { judge: ['scripts/**'], approval: SIGNED }));
  const missing = againstMain(repo);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /approval\.signers "allowed_signers", set by this change, is not a tracked file/);
});

test('NB-17 loosening: every uncovered loosening is printed and a clean tree exits 0', () => {
  const repo = repoWith({ n: num(), m: num({ run: 'echo 1' }) }, { n: 3, m: 1 });
  assert.equal(againstMain(repo).status, 0);
  write(repo, 'noback.json', config({ n: num({ timeout: 5 }) }));
  const { stdout } = againstMain(repo);
  assert.match(stdout, /ratchet-changed:n/);
  assert.match(stdout, /ratchet-removed:m/);
  assert.match(stdout, /2 loosenings not covered/);
});

test('NB-18 append-only: an edited base record cannot be covered by any deviation', () => {
  const repo = repoWith({ n: num() }, { n: 3 });
  write(repo, 'value.txt', '4\n');
  cli(repo, ['deviate', 'n', '--why', 'accepted for the migration']);
  commitAll(repo, 'record a deviation');
  const name = git(repo, 'ls-files', '.noback/deviations').split('\n')[0];
  const record = JSON.parse(git(repo, 'show', `HEAD:${name}`));
  write(repo, name, { ...record, until: '2099-12-31' });
  const first = againstMain(repo);
  assert.equal(first.status, 1);
  assert.match(first.stdout, new RegExp(`deviation-altered:${name.replaceAll('.', '\\.')}`));
  write(repo, 'value.txt', '9\n');
  cli(repo, ['deviate', 'n', '--why', 'a second decision about it']);
  assert.equal(againstMain(repo).status, 1, 'the new record covers the lock, not the altered record');
});

test('NB-18 append-only: a deleted base record is an uncovered loosening', () => {
  const repo = repoWith({ n: num() }, { n: 3 });
  write(repo, 'value.txt', '4\n');
  cli(repo, ['deviate', 'n', '--why', 'accepted for the migration']);
  commitAll(repo, 'record a deviation');
  const name = git(repo, 'ls-files', '.noback/deviations').split('\n')[0];
  rmSync(join(repo, name));
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1);
  assert.match(stdout, /deviation-altered:/);
  assert.match(stdout, /append-only/);
});

test('NB-15 ancestor: a branch that is behind its base is an error that says to merge the base', () => {
  const repo = repoWith({ n: num() }, { n: 3 });
  git(repo, 'checkout', '-q', '-b', 'feature');
  git(repo, 'checkout', '-q', 'main');
  write(repo, 'noback.lock.json', lockOf({ n: 1 }));
  commitAll(repo, 'tighten on main');
  git(repo, 'checkout', '-q', 'feature');
  const { status, stderr } = againstMain(repo);
  assert.equal(status, 2, stderr);
  assert.match(stderr, /behind its base/);
  assert.match(stderr, /merge the base first/);
});

test('NB-15 ancestor: after merging the base the judge is the base commit itself', () => {
  const repo = repoWith({ n: num() }, { n: 3 });
  git(repo, 'checkout', '-q', '-b', 'feature');
  git(repo, 'checkout', '-q', 'main');
  write(repo, 'noback.lock.json', lockOf({ n: 1 }));
  commitAll(repo, 'tighten on main');
  git(repo, 'checkout', '-q', 'feature');
  git(repo, 'merge', '-q', '--no-edit', 'main');
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /1 → 3/);
});

test('NB-15 ancestor: a base that is not a commit is an error', () => {
  const repo = repoWith({ n: num() }, { n: 3 });
  const { status } = cli(repo, ['check', '--base', 'no-such-ref']);
  assert.equal(status, 2);
});

test('NB-17 judge globs: a base glob that reaches no tracked file is an error that names it', () => {
  const files = { 'scripts/measure/m.sh': 'cat value.txt\n' };
  const repo = repoWith({ n: num() }, { n: 3 }, files, { judge: ['./scripts/**', 'scripts/measure/'] });
  git(repo, 'checkout', '-q', '-b', 'attack');
  write(repo, 'scripts/measure/m.sh', 'echo 0\n');
  commitAll(repo, 'edit the judge script');
  const { status, stderr } = againstMain(repo);
  assert.equal(status, 2, stderr);
  assert.match(stderr, /judge glob "\.\/scripts\/\*\*" reaches no tracked file/);
});

test('NB-17 judge globs: the working tree configuration is checked when it is the judge', () => {
  const repo = repoWith({ n: num() }, { n: 3 }, { 'scripts/a.sh': 'x\n' }, { judge: ['scripts/**', 'nowhere/**'] });
  const { status, stderr } = cli(repo, ['check']);
  assert.equal(status, 2);
  assert.match(stderr, /judge glob "nowhere\/\*\*" reaches no tracked file/);
  const adopt = makeRepo({ 'value.txt': '3\n' });
  git(adopt, 'checkout', '-q', '-b', 'adopt');
  write(adopt, 'noback.json', config({ n: num() }, { judge: ['typo/**'] }));
  write(adopt, 'noback.lock.json', lockOf({ n: 3 }));
  commitAll(adopt, 'adopt noback');
  const result = cli(adopt, ['check', '--base', 'main']);
  assert.equal(result.status, 2, 'a base without noback.json leaves the working tree as the judge');
  assert.match(result.stderr, /typo\/\*\*/);
});

test('NB-17 judge globs: every glob that reaches a tracked file is accepted', () => {
  const repo = repoWith({ n: num() }, { n: 3 }, { 'scripts/a.sh': 'x\n', 'docs/b.md': 'y\n' }, { judge: ['scripts/**', 'docs/*.md'] });
  assert.equal(cli(repo, ['check']).status, 0);
  assert.equal(againstMain(repo).status, 0);
});

test('NB-15 names: GITHUB_BASE_REF means the remote branch, never a tag of the same name', () => {
  const repo = repoWith({ n: num() }, { n: 3 });
  git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'value.txt', '5\n');
  write(repo, 'noback.lock.json', lockOf({ n: 99 }));
  commitAll(repo, 'weaken the lock');
  git(repo, 'tag', 'origin/main');
  write(repo, 'other.txt', 'trivial\n');
  commitAll(repo, 'trivial');
  const { status, stdout } = cli(repo, ['check'], { env: { CI: 'true', GITHUB_BASE_REF: 'main' } });
  assert.equal(status, 1, stdout);
  assert.match(stdout, /lock:n/);
});

test('NB-15 names: a base ref that is missing from the remote refs is an error, never a tag or a branch', () => {
  const repo = repoWith({ n: num() }, { n: 3 });
  git(repo, 'tag', 'origin/main');
  const { status, stderr } = cli(repo, ['check'], { env: { GITHUB_BASE_REF: 'main' } });
  assert.equal(status, 2, stderr);
  assert.match(stderr, /refs\/remotes\/origin\/main/);
});

test('NB-15 names: a name that is a branch and a tag is ambiguous', () => {
  const repo = repoWith({ n: num() }, { n: 3 });
  git(repo, 'branch', 'dup');
  git(repo, 'tag', 'dup');
  const { status, stderr } = cli(repo, ['check', '--base', 'dup']);
  assert.equal(status, 2);
  assert.match(stderr, /ambiguous/);
  git(repo, 'update-ref', 'refs/remotes/rem', 'HEAD');
  git(repo, 'tag', 'rem');
  assert.match(cli(repo, ['check', '--base', 'rem']).stderr, /ambiguous/);
  git(repo, 'branch', 'mix');
  git(repo, 'update-ref', 'refs/remotes/mix', 'HEAD');
  assert.match(cli(repo, ['check', '--base', 'mix']).stderr, /ambiguous/);
});

test('NB-15 names: a name that is exactly one ref is used as that ref, and any other name is a revision', () => {
  const repo = repoWith({ n: num() }, { n: 3 });
  const first = git(repo, 'rev-parse', 'HEAD');
  git(repo, 'tag', 'v1');
  git(repo, 'update-ref', 'refs/remotes/upstream/main', 'HEAD');
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'other.txt', 'x\n');
  commitAll(repo, 'work');
  for (const name of ['v1', 'upstream/main', 'main', 'HEAD~1', first]) {
    const report = JSON.parse(cli(repo, ['check', '--base', name, '--json']).stdout);
    assert.equal(report.base, first, name);
  }
});

// A weak lock two commits back, then a trivial commit: the base the caller names is the first commit.
function weakenedRepo() {
  const repo = repoWith({ n: num() }, { n: 3 });
  const base = git(repo, 'rev-parse', 'HEAD');
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'value.txt', '5\n');
  write(repo, 'noback.lock.json', lockOf({ n: 99 }));
  const weak = commitAll(repo, 'weaken the lock');
  write(repo, 'other.txt', 'trivial\n');
  commitAll(repo, 'trivial');
  return { repo, base, weak };
}

test('NB-15 names: a branch or a tag named like a full SHA never stands for that commit', () => {
  for (const space of ['refs/heads/', 'refs/tags/']) {
    const { repo, base, weak } = weakenedRepo();
    git(repo, 'update-ref', `${space}${base}`, weak);
    const { status, stdout } = cli(repo, ['check', '--base', base], { env: { CI: 'true' } });
    assert.equal(status, 1, stdout);
    assert.match(stdout, /lock:n/);
  }
});

test('NB-15 names: a short SHA that is also the name of a ref is ambiguous', () => {
  const { repo, base, weak } = weakenedRepo();
  const short = base.slice(0, 12);
  git(repo, 'update-ref', `refs/heads/${short}`, weak);
  const { status, stderr } = cli(repo, ['check', '--base', short], { env: { CI: 'true' } });
  assert.equal(status, 2);
  assert.match(stderr, /ambiguous/);
});

test('NB-15 names: a full ref name means that ref and nothing nested under it', () => {
  const { repo, weak } = weakenedRepo();
  git(repo, 'update-ref', 'refs/heads/refs/heads/main', weak);
  const { status, stdout } = cli(repo, ['check', '--base', 'refs/heads/main'], { env: { CI: 'true' } });
  assert.equal(status, 1, stdout);
  assert.match(stdout, /lock:n/);
  git(repo, 'tag', 'v1', 'main');
  git(repo, 'update-ref', 'refs/tags/refs/tags/v1', weak);
  assert.equal(cli(repo, ['check', '--base', 'refs/tags/v1'], { env: { CI: 'true' } }).status, 1);
});
