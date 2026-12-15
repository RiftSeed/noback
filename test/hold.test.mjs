// What the fourth round of the release board found: each test is a way through that is now closed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, matchRatchet, numberRepo, ratchet, tmp, write } from './helpers.mjs';

const DIR = '.noback/deviations';
const on = (date) => ({ env: { NOBACK_TODAY: date } });
const ids = (repo) => (existsSync(join(repo, DIR)) ? readdirSync(join(repo, DIR)).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5)).sort() : []);
const recordOf = (repo, id) => JSON.parse(readFileSync(join(repo, DIR, `${id}.json`), 'utf8'));

const SHA_ONE = '1234567890123456789012345678901234567890';
const SHA_TWO = 'abcdefabcdefabcdefabcdefabcdefabcdefabcd';
const setGitlink = (repo, path, sha) => git(repo, 'update-index', '--add', '--cacheinfo', `160000,${sha},${path}`);

function submoduleRepo(judge) {
  const repo = makeRepo({
    'value.txt': '3\n', 'tools/count.mjs': 'process.stdout.write("3\\n");\n',
    'noback.json': config({ n: ratchet({ type: 'number', better: 'lower', run: 'node tools/count.mjs' }) }, { judge }),
    'noback.lock.json': lockOf({ n: 3 }),
  });
  setGitlink(repo, 'tools/vendor', SHA_ONE);
  // As in a clone made without its submodules: the folder is there, and empty.
  mkdirSync(join(repo, 'tools/vendor'));
  git(repo, 'commit', '-q', '-m', 'a submodule under the judge');
  git(repo, 'checkout', '-q', '-b', 'change');
  return repo;
}

test('NB-17 submodule: a change cannot tell git to ignore the submodule it moves', () => {
  const repo = submoduleRepo(['tools/**']);
  setGitlink(repo, 'tools/vendor', SHA_TWO);
  write(repo, '.gitmodules', '[submodule "tools/vendor"]\n\tpath = tools/vendor\n\turl = ./vendor\n\tignore = all\n');
  git(repo, 'add', '.gitmodules');
  git(repo, 'commit', '-q', '-m', 'the submodule moves, and git is told not to look');
  const { status, stdout, stderr } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 1, stdout + stderr);
  assert.ok(stdout.includes('judge file changed: tools/vendor'), stdout);
});

test('NB-17 submodule: a judge glob that reaches only a submodule is accepted with a base as without one', () => {
  const repo = submoduleRepo(['tools/vendor']);
  // Not `git add -A`: with no checkout of the submodule it would read the missing folder as a deletion.
  write(repo, 'notes.txt', 'a change that touches nothing\n');
  git(repo, 'add', 'notes.txt');
  git(repo, 'commit', '-q', '-m', 'a note');
  const withBase = cli(repo, ['check', '--base', 'main']);
  assert.equal(withBase.status, 0, withBase.stdout + withBase.stderr);
  assert.equal(cli(repo, ['check']).status, 0);
});

test('NB-17 own files: a folder, a link or a file that is no record under the deviations, and a link in the place of the lock or of the rules, are errors in the change that brings them', () => {
  const blob = (repo) => git(repo, 'rev-parse', 'HEAD:value.txt').trim();
  const asLink = (repo, path) => git(repo, 'update-index', '--add', '--cacheinfo', `120000,${blob(repo)},${path}`);
  for (const [plant, message] of [
    [(repo) => { write(repo, `${DIR}/kept/20260101-n-00000000.json`, '{}\n'); git(repo, 'add', DIR); }, /a record stands directly in \.noback\/deviations, not in a folder under it/],
    [(repo) => asLink(repo, `${DIR}/20260101-n-00000000.json`), /\.noback\/deviations\/20260101-n-00000000\.json is tracked as a link, not as a file/],
    [(repo) => { write(repo, `${DIR}/notes.txt`, 'kept here\n'); git(repo, 'add', DIR); }, /notes\.txt is neither a record \(\.json\) nor its signature \(\.json\.sig\)/],
    [(repo) => asLink(repo, 'noback.lock.json'), /noback\.lock\.json is tracked as a link, not as a file: the next check could not read it/],
    [(repo) => asLink(repo, 'noback.json'), /noback\.json is tracked as a link, not as a file/],
    [(repo) => asLink(repo, '.noback'), /\.noback is tracked as a file, a link or a submodule, not as a folder/],
    [(repo) => asLink(repo, DIR), /\.noback\/deviations is tracked as a file, a link or a submodule, not as a folder/],
    [(repo) => { write(repo, DIR, 'no folder here\n'); git(repo, 'add', DIR); }, /\.noback\/deviations is tracked as a file, a link or a submodule, not as a folder/],
    [(repo) => { write(repo, `${DIR}/20260101-n-00000000.json.sig`, 'a signature of nothing\n'); git(repo, 'add', DIR); }, /20260101-n-00000000\.json\.sig is a signature with no record/],
    [(repo) => { write(repo, `${DIR}/notes.sig`, 'no signature of a record\n'); git(repo, 'add', DIR); }, /notes\.sig is neither a record \(\.json\) nor its signature \(\.json\.sig\)/],
  ]) {
    const repo = numberRepo();
    git(repo, 'checkout', '-q', '-b', 'change');
    plant(repo);
    git(repo, 'commit', '-q', '-m', 'something that is no plain file of the judge');
    const { status, stderr } = cli(repo, ['check', '--base', 'main']);
    assert.equal(status, 2, stderr);
    assert.match(stderr, message);
  }
});

test('NB-17 own files: a lock marked as executable and a folder beside the deviations are left alone', () => {
  const repo = numberRepo();
  git(repo, 'checkout', '-q', '-b', 'change');
  git(repo, 'update-index', '--chmod=+x', 'noback.lock.json');
  write(repo, '.noback/deviations-old/notes.txt', 'kept beside the records\n');
  git(repo, 'add', '.noback/deviations-old');
  git(repo, 'commit', '-q', '-m', 'nothing the judge reads');
  const { status, stdout, stderr } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 0, stdout + stderr);
});

test('NB-38 tree: a measure that moves a submodule which git is told to ignore is an error, before a later measure reads it', () => {
  const repo = makeRepo({ 'keep.txt': 'kept\n' });
  const vendor = join(repo, 'vendor');
  mkdirSync(vendor);
  git(vendor, 'init', '-q', '-b', 'main');
  git(vendor, 'config', 'user.name', 'Test Dev');
  git(vendor, 'config', 'user.email', 'dev@example.com');
  git(vendor, 'config', 'commit.gpgsign', 'false');
  write(vendor, 'count', '1\n');
  commitAll(vendor, 'one');
  write(vendor, 'count', '9\n');
  commitAll(vendor, 'nine');
  write(repo, '.gitmodules', '[submodule "vendor"]\n\tpath = vendor\n\turl = ./vendor\n\tignore = all\n');
  write(repo, 'noback.json', config({
    a: ratchet({ type: 'number', better: 'lower', run: 'git -C vendor checkout -q HEAD~1 && echo 0' }),
    b: ratchet({ type: 'number', better: 'lower', run: 'cat vendor/count' }),
  }));
  write(repo, 'noback.lock.json', lockOf({ a: 0, b: 1 }));
  commitAll(repo, 'the lock says b is 1, the vendored code says 9');
  const { status, stderr } = cli(repo, ['check']);
  assert.equal(status, 2, stderr);
  assert.match(stderr, /the measure of ratchet "a" changed tracked files: vendor/);
});

test('NB-38 tree: a measure that tells git not to look at a file, and then rewrites it, is an error', () => {
  const script = [
    "import { execFileSync } from 'node:child_process';",
    "import { writeFileSync } from 'node:fs';",
    "execFileSync('git', ['update-index', '--skip-worktree', 'src/a.ts']);",
    "writeFileSync('src/a.ts', 'clean\\n');",
    "process.stdout.write('1\\n');",
  ].join('\n');
  const repo = makeRepo({
    'src/a.ts': 'TODO\nTODO\n', 'tools/m.mjs': `${script}\n`,
    'noback.json': config({ a: ratchet({ type: 'number', better: 'lower', run: 'node tools/m.mjs' }), z: matchRatchet('TODO', ['src/**']) }),
    'noback.lock.json': lockOf({ a: 1, z: 2 }),
  });
  const { status, stderr } = cli(repo, ['check']);
  assert.equal(status, 2, stderr);
  assert.match(stderr, /the measure of ratchet "a" changed tracked files/);
});

test('NB-38 order: every text search is measured before any command runs, whatever the names', () => {
  // `a` is a command that fails and `z` a search that reaches no file: the error is the one of `z`.
  const repo = makeRepo({
    'src/a.ts': 'TODO\n',
    'noback.json': config({ a: ratchet({ type: 'number', better: 'lower', run: 'node -e "process.exit(3)"' }), z: matchRatchet('TODO', ['lib/**']) }),
    'noback.lock.json': lockOf({ a: 1, z: 0 }),
  });
  const { status, stderr } = cli(repo, ['check']);
  assert.equal(status, 2, stderr);
  assert.match(stderr, /ratchet "z"/);
  assert.doesNotMatch(stderr, /ratchet "a"/);
});

test('NB-22 renews: only a record of the base whose end date has passed can be renewed', () => {
  // A deadline still running, in the base.
  const running = numberRepo({ value: 5, lock: 3 });
  assert.equal(cli(running, ['deviate', 'n', '--why', 'accepted for the migration', '--until', '2026-03-01'], on('2026-01-10')).status, 0);
  commitAll(running, 'accept until March');
  const [dated] = ids(running);
  git(running, 'checkout', '-q', '-b', 'change');
  write(running, `${DIR}/20260201-n-00000000.json`, { ...recordOf(running, dated), id: '20260201-n-00000000', until: null, renews: dated, at: '2026-02-01T10:00:00.000Z' });
  commitAll(running, 'an answer in advance');
  const early = cli(running, ['check', '--base', 'main'], on('2026-02-01'));
  assert.equal(early.status, 1, early.stdout);
  assert.ok(early.stdout.includes(`it renews ${dated}, which is no record of the base on the same ratchet whose end date has passed`), early.stdout);
  assert.doesNotMatch(early.stdout, /Both records are new/, 'the renewed record is in the base');
  // A deadline and its renewal in one change: the date shown would never come due.
  const together = numberRepo({ value: 5, lock: 3 });
  git(together, 'checkout', '-q', '-b', 'change');
  assert.equal(cli(together, ['deviate', 'n', '--why', 'accepted for the migration', '--until', '2026-01-05'], on('2026-01-04')).status, 0);
  const [fresh] = ids(together);
  write(together, `${DIR}/20260110-n-00000000.json`, { ...recordOf(together, fresh), id: '20260110-n-00000000', until: null, renews: fresh, at: '2026-01-10T10:00:00.000Z' });
  commitAll(together, 'a deadline and its own renewal');
  const both = cli(together, ['check', '--base', 'main'], on('2026-01-10'));
  assert.equal(both.status, 1, both.stdout);
  assert.ok(both.stdout.includes(`it renews ${fresh}, which is no record of the base`), both.stdout);
  assert.ok(both.stdout.includes('Both records are new in this change: delete them, take the lock of the base again (git checkout <base> -- noback.lock.json), then run noback deviate'), both.stdout);
});

test('NB-22 renews: a new record cannot renew a lapsed record of another ratchet', () => {
  const repo = makeRepo({
    'value.txt': '5\n', 'other.txt': '1\n',
    'noback.json': config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }), m: ratchet({ type: 'number', better: 'lower', run: 'cat other.txt' }) }),
    'noback.lock.json': lockOf({ n: 3, m: 1 }),
  });
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration', '--until', '2026-03-01'], on('2026-01-10')).status, 0);
  const [lapsed] = ids(repo);
  write(repo, 'value.txt', '3\n');
  assert.equal(cli(repo, ['tighten'], on('2026-02-01')).status, 0);
  commitAll(repo, 'accepted until March, then paid back');
  git(repo, 'checkout', '-q', '-b', 'change');
  write(repo, 'other.txt', '2\n');
  assert.equal(cli(repo, ['deviate', 'm', '--why', 'the other count needs room', '--until', '2026-06-01'], on('2026-03-02')).status, 0);
  const fresh = ids(repo).find((id) => id !== lapsed);
  assert.equal(recordOf(repo, fresh).renews, null);
  write(repo, `${DIR}/${fresh}.json`, { ...recordOf(repo, fresh), renews: lapsed });
  commitAll(repo, 'a renewal across ratchets');
  const { status, stdout } = cli(repo, ['check', '--base', 'main'], on('2026-03-02'));
  assert.equal(status, 1, stdout);
  assert.ok(stdout.includes(`it renews ${lapsed}, which is no record of the base on the same ratchet whose end date has passed`), stdout);
});

test('NB-36 annotation: a record whose name holds a comma or a percent sign is named in the text of the error, never as its file', () => {
  // A record that does nothing.
  const idle = numberRepo({ value: 5, lock: 3 });
  git(idle, 'checkout', '-q', '-b', 'change');
  assert.equal(cli(idle, ['deviate', 'n', '--why', 'accepted for the migration']).status, 0);
  const [made] = ids(idle);
  const odd = 'a,title=x%0A';
  write(idle, `${DIR}/${odd}.json`, { ...recordOf(idle, made), id: odd });
  rmSync(join(idle, DIR, `${made}.json`));
  write(idle, 'value.txt', '3\n');
  write(idle, 'noback.lock.json', lockOf({ n: 3 }));
  commitAll(idle, 'a record of nothing with a name of its own');
  const summary = join(tmp(), 'summary.md');
  const nothing = cli(idle, ['check', '--base', 'main'], { env: { GITHUB_STEP_SUMMARY: summary } });
  assert.equal(nothing.status, 1, nothing.stdout);
  assert.ok(nothing.stdout.includes('::error title=noback::record a,title=x%250A covers nothing and renews nothing: delete it\n'), nothing.stdout);
  assert.doesNotMatch(nothing.stdout, /::error file=[^\n]*title=x/);
  assert.ok(readFileSync(summary, 'utf8').includes('- record a&#44;title&#61;x&#37;0A covers nothing and renews nothing: delete it'));
  // A record that is not valid.
  const wrong = numberRepo({ value: 5, lock: 3 });
  git(wrong, 'checkout', '-q', '-b', 'change');
  assert.equal(cli(wrong, ['deviate', 'n', '--why', 'accepted for the migration']).status, 0);
  const [written] = ids(wrong);
  write(wrong, `${DIR}/b,title=y%0A.json`, recordOf(wrong, written));
  commitAll(wrong, 'a copy under another name');
  const second = join(tmp(), 'summary.md');
  const refused = cli(wrong, ['check', '--base', 'main'], { env: { GITHUB_STEP_SUMMARY: second } });
  assert.equal(refused.status, 1, refused.stdout);
  assert.ok(refused.stdout.includes(`::error title=noback::deviation record ${DIR}/b,title=y%250A.json is not valid: its id differs from its file name "b,title=y%0A"`.replace('"b,title=y%0A"', '"b,title=y%250A"')), refused.stdout);
  assert.doesNotMatch(refused.stdout, /::error file=[^\n]*title=y/);
  assert.ok(readFileSync(second, 'utf8').includes('- NOT valid: record .noback/deviations/b&#44;title&#61;y&#37;0A.json'));
});

test('NB-24 report: before the first commit the head is null, and the schema says so', () => {
  const repo = makeRepo();
  write(repo, 'value.txt', '3\n');
  write(repo, 'noback.json', config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) }));
  write(repo, 'noback.lock.json', lockOf({ n: 3 }));
  git(repo, 'add', '-A');
  const { status, stdout, stderr } = cli(repo, ['check', '--json']);
  assert.equal(status, 0, stderr);
  assert.equal(JSON.parse(stdout).head, null);
  const schema = JSON.parse(readFileSync(new URL('../schema/noback.report.1.json', import.meta.url), 'utf8'));
  assert.deepEqual(schema.properties.head.type, ['string', 'null']);
});

test('NB-40 messages: a lock entry that is not a value of its ratchet names the way on, in check and in tighten', () => {
  const repo = numberRepo();
  const def = JSON.parse(readFileSync(join(repo, 'noback.json'), 'utf8'));
  def.ratchets.n = { ...def.ratchets.n, type: 'set', run: 'echo one' };
  write(repo, 'noback.json', def);
  for (const command of ['check', 'tighten']) {
    const { status, stderr } = cli(repo, [command]);
    assert.equal(status, 2, stderr);
    assert.ok(stderr.includes('ratchet "n": its lock entry is not a set value. If the ratchet changed type, record the new value: noback deviate n --why "..."'), stderr);
  }
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'the ratchet holds names now']).status, 0);
  assert.equal(cli(repo, ['check']).status, 0);
});

test('NB-40 messages: init where git tracks only files the starter leaves out says to add a source file', () => {
  const repo = makeRepo({ 'README.md': '# a try-out\n' });
  const { status, stderr } = cli(repo, ['init']);
  assert.equal(status, 2);
  assert.ok(stderr.includes('git tracks only files the starter leaves out here (prose, vendored code, generated files): add a source file (git add), then run noback init'), stderr);
  assert.ok(!existsSync(join(repo, 'noback.json')), 'nothing is written');
});

test('NB-40 messages: deviate names the files to commit, and the lock only when it moved', () => {
  const first = numberRepo({ value: 5, lock: 3 });
  const made = cli(first, ['deviate', 'n', '--why', 'accepted for the migration', '--until', '2026-03-01'], on('2026-01-10'));
  assert.ok(made.stdout.endsWith('next: commit the record and noback.lock.json together with the change\n'), made.stdout);
  commitAll(first, 'accept until March');
  const renewed = cli(first, ['deviate', 'n', '--why', 'one more quarter is needed'], on('2026-03-02'));
  assert.equal(renewed.status, 0, renewed.stderr);
  assert.ok(renewed.stdout.endsWith('next: commit the record together with the change\n'), renewed.stdout);
});
