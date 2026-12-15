import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, matchRatchet, numberRepo, posixOnly, ratchet, tmp, write } from './helpers.mjs';

// What the third round of the release board found on 14 Dec 2026: three more ways to let a
// deadline die without a line in the output, and a judge that could lock itself out.

const DIR = '.noback/deviations';
const AFTER = { env: { NOBACK_TODAY: '2030-01-02' } };
const on = (date) => ({ env: { NOBACK_TODAY: date } });
const todo = (count) => 'TODO\n'.repeat(count) || 'clean\n';
const ids = (repo) => (existsSync(join(repo, DIR)) ? readdirSync(join(repo, DIR)).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5)).sort() : []);
const recordOf = (repo, id) => JSON.parse(readFileSync(join(repo, DIR, `${id}.json`), 'utf8'));
const rewrite = (repo, id, changes) => write(repo, `${DIR}/${id}.json`, { ...recordOf(repo, id), ...changes });

// a holds 3 and b holds none. A deviation lets b take 2 until 1 Jan 2030, and it is in the base.
function cleanFileRepo() {
  const repo = makeRepo({
    'src/a.ts': todo(3), 'src/b.ts': todo(0),
    'noback.json': config({ t: matchRatchet('TODO', ['src/**'], { type: 'counts' }) }),
    'noback.lock.json': lockOf({ t: { 'src/a.ts': 3 } }),
  });
  write(repo, 'src/b.ts', todo(2));
  assert.equal(cli(repo, ['deviate', 't', '--why', 'for one release only', '--until', '2030-01-01']).status, 0);
  commitAll(repo, 'two in b, accepted until 2030');
  return repo;
}

test('NB-22 lapse: an accepted file that held nothing before, renamed after the date, still owes what it took', () => {
  const repo = cleanFileRepo();
  git(repo, 'checkout', '-q', '-b', 'after');
  // Staged and not committed: no history tells it yet, the list of tracked files does.
  git(repo, 'mv', 'src/b.ts', 'src/b2.ts');
  const { status, stdout } = cli(repo, ['check', '--base', 'main'], AFTER);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /expired on 2030-01-01: bring these back to where they were\n\s+src\/b2\.ts\s+0 → 2\n/);
});

test('NB-22 lapse: an accepted file renamed before the date, with an empty file put back under its name, still owes what it took', () => {
  const repo = cleanFileRepo();
  git(repo, 'mv', 'src/b.ts', 'src/moved.ts');
  commitAll(repo, 'b is renamed while the deviation holds');
  assert.equal(cli(repo, ['check', '--base', 'HEAD~1']).status, 0, 'a rename is no slip');
  assert.equal(cli(repo, ['tighten']).status, 0);
  write(repo, 'src/b.ts', todo(0));
  commitAll(repo, 'a new b, clean');
  const { status, stdout } = cli(repo, ['check'], AFTER);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /src\/moved\.ts\s+0 → 2/);
});

test('NB-22 lapse: a record that names a file which is not there, and a file of that name added later, still owe the value', () => {
  const repo = makeRepo({
    'src/a.ts': todo(3),
    'noback.json': config({ t: matchRatchet('TODO', ['src/**'], { type: 'counts' }) }),
    'noback.lock.json': lockOf({ t: { 'src/a.ts': 3 } }),
  });
  git(repo, 'checkout', '-q', '-b', 'change');
  write(repo, 'src/ghost.ts', todo(2));
  git(repo, 'add', 'src/ghost.ts');
  assert.equal(cli(repo, ['deviate', 't', '--why', 'for one release only', '--until', '2030-01-01']).status, 0);
  // The lock and the record name ghost.ts; the two findings sit in real.ts.
  git(repo, 'mv', 'src/ghost.ts', 'src/real.ts');
  commitAll(repo, 'accepted under a name that is not there');
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 0, 'a move is no slip, and the record covers the lock');
  assert.equal(cli(repo, ['tighten']).status, 0);
  write(repo, 'src/ghost.ts', todo(0));
  commitAll(repo, 'the lock follows, and a clean file takes the name');
  const { status, stdout } = cli(repo, ['check'], AFTER);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /expired on 2030-01-01: bring these back to where they were\n\s+src\/real\.ts\s+0 → 2\n/);
});

test('NB-22 lapse: what another decision accepted later on the same ratchet is asked about again on the day, and a renewal answers', () => {
  const repo = cleanFileRepo();
  write(repo, 'src/c.ts', todo(1));
  git(repo, 'add', 'src/c.ts');
  assert.equal(cli(repo, ['deviate', 't', '--why', 'one more, for another reason']).status, 0);
  commitAll(repo, 'one in c, accepted for good');
  write(repo, 'src/b.ts', todo(0));
  commitAll(repo, 'b is clean again');
  const { status, stdout } = cli(repo, ['check'], AFTER);
  assert.equal(status, 1, stdout);
  // 4.5 of the plan to ten: still due, and shown apart with the record that accepted it.
  assert.match(stdout, /expired on 2030-01-01: what it accepted is back, and the whole value is still due\n\s+still covered by \S+, and due with it on this day \(a deadline asks the whole value back\):\n\s+src\/c\.ts\s+0 → 1\n/);
  assert.equal(cli(repo, ['deviate', 't', '--why', 'c keeps its one, as decided before'], AFTER).status, 0);
  assert.equal(cli(repo, ['check'], AFTER).status, 0);
});

test('NB-22 lapse: no history is read, so a shallow clone asks back the same value', () => {
  const origin = cleanFileRepo();
  const clone = join(tmp(), 'clone');
  git(origin, 'clone', '-q', '--depth', '1', `file://${origin}`, clone);
  const { status, stdout } = cli(clone, ['check'], AFTER);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /src\/b\.ts\s+0 → 2/);
});

test('NB-22 lapse: a ratchet that changed type does not drop a deadline: the lapsed record is named and holds it', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration', '--until', '2026-03-01'], on('2026-01-10')).status, 0);
  const def = JSON.parse(readFileSync(join(repo, 'noback.json'), 'utf8'));
  def.ratchets.n = { ...def.ratchets.n, type: 'set', run: 'echo one' };
  write(repo, 'noback.json', def);
  write(repo, 'noback.lock.json', lockOf({ n: ['one'] }));
  commitAll(repo, 'n is a set now');
  assert.equal(cli(repo, ['check'], on('2026-02-01')).status, 0, 'before the date nothing is due');
  const late = cli(repo, ['check', '--json'], on('2026-03-02'));
  assert.equal(late.status, 1, late.stdout);
  const [lapsed] = JSON.parse(late.stdout).ratchets.n.expired;
  assert.deepEqual([lapsed.from, lapsed.worse], [null, []]);
  assert.match(lapsed.note, /is not a value of this ratchet now/);
  const shown = cli(repo, ['check'], on('2026-03-02'));
  assert.match(shown.stdout, /expired on 2026-03-01: a value due back for this deviation is not a value of this ratchet now/);
  // In CI the same note stands in the annotation.
  const annotated = cli(repo, ['check'], { env: { NOBACK_TODAY: '2026-03-02', GITHUB_STEP_SUMMARY: join(tmp(), 'summary.md') } });
  assert.match(annotated.stdout, /::error title=noback::ratchet "n" got worse: deviation \S+ expired on 2026-03-01: a value due back for this deviation is not a value of this ratchet now/);
  // A person answers with a renewal, which is a decision the next check shows. With a new date
  // it is due in its turn, and the old value still cannot be compared.
  git(repo, 'checkout', '-q', '-b', 'renewal');
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'the set stays until the old count is back', '--until', '2026-06-01'], on('2026-03-02')).status, 0);
  commitAll(repo, 'renewed until June');
  const renewed = cli(repo, ['check', '--base', 'main'], on('2026-03-02'));
  assert.equal(renewed.status, 0, renewed.stdout + renewed.stderr);
  assert.deepEqual(recordOf(repo, ids(repo).at(-1)).from, ['one']);
  const again = cli(repo, ['check', '--base', 'main'], on('2026-06-02'));
  assert.equal(again.status, 1);
  assert.match(again.stdout, /expired on 2026-06-01: a value due back for this deviation is not a value of this ratchet now/);
});

// A deviation until 1 March takes n from 3 to 5, written on a branch of its own.
function datedChange() {
  const repo = numberRepo({ value: 5, lock: 3 });
  git(repo, 'checkout', '-q', '-b', 'change');
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration', '--until', '2026-03-01'], on('2026-01-10')).status, 0);
  return repo;
}

test('NB-34 record: a new record with an end date whose `from` is not the value it replaced is refused', () => {
  const repo = datedChange();
  const [id] = ids(repo);
  rewrite(repo, id, { from: 5 });
  commitAll(repo, 'the value to return to, edited by hand');
  const { status, stdout } = cli(repo, ['check', '--base', 'main'], on('2026-01-10'));
  assert.equal(status, 1, stdout);
  assert.ok(stdout.includes(`deviation record ${DIR}/${id}.json is invalid and covers nothing: its "from" is not the value it replaced`), stdout);
  assert.ok(!stdout.includes('decision in this change'), stdout);
});

test('NB-34 record: a new record with an end date whose `to` is not the value it accepted is refused', () => {
  const repo = datedChange();
  const [id] = ids(repo);
  rewrite(repo, id, { to: 3 });
  commitAll(repo, 'the accepted value, edited by hand');
  const { status, stdout } = cli(repo, ['check', '--base', 'main'], on('2026-01-10'));
  assert.equal(status, 1, stdout);
  assert.ok(stdout.includes('its "to" is not the value it accepted'), stdout);
});

test('NB-34 record: a record on a ratchet covers its lock entry and nothing else, once; a record on the judge has no lock entry and no end date', () => {
  const judgeItem = { item: 'judge:tools/m.mjs', was: 'absent', digest: 'absent' };
  for (const [changes, message] of [
    [() => ({ covers: [] }), /a record on the ratchet "n" covers its lock entry \(lock:n\) and nothing else/],
    [(record) => ({ covers: [...record.covers, judgeItem] }), /a record on the ratchet "n" covers its lock entry \(lock:n\) and nothing else/],
    [(record) => ({ covers: [{ ...record.covers[0], item: 'lock:m' }] }), /a record on the ratchet "n" covers its lock entry \(lock:n\) and nothing else/],
    [(record) => ({ covers: [{ ...record.covers[0], was: 'other' }, record.covers[0]] }), /"covers" names an item more than once/],
    [() => ({ ratchet: null, from: null, to: null, covers: [judgeItem] }), /a record on the judge has no end date/],
    [(record) => ({ ratchet: null, from: null, to: null, until: null, covers: record.covers }), /a record on the judge covers no lock entry/],
  ]) {
    const repo = datedChange();
    const [id] = ids(repo);
    rewrite(repo, id, changes(recordOf(repo, id)));
    commitAll(repo, 'a record edited by hand');
    const { status, stderr } = cli(repo, ['check', '--base', 'main'], on('2026-01-10'));
    assert.equal(status, 2, stderr);
    assert.match(stderr, message);
  }
});

test('NB-34 record: a new record with an end date whose `to` is not worse than its `from` is refused: nothing would be due back', () => {
  const repo = datedChange();
  const [id] = ids(repo);
  const [cover] = recordOf(repo, id).covers;
  // A step that gives nothing up, under a date: here from 5 to 5.
  rewrite(repo, id, { from: 5, covers: [{ ...cover, was: cover.digest }] });
  commitAll(repo, 'a deadline on nothing');
  const { status, stdout } = cli(repo, ['check', '--base', 'main'], on('2026-01-10'));
  assert.equal(status, 1, stdout);
  assert.ok(stdout.includes('its "to" is not worse than its "from", so nothing would be due back'), stdout);
});

test('NB-34 record: a renewal with an end date states the lock it replaced, and the value the renewed record asked back stays due', () => {
  const repo = datedChange();
  const [dated] = ids(repo);
  commitAll(repo, 'accept until March');
  git(repo, 'checkout', '-q', 'main');
  git(repo, 'merge', '-q', '--ff-only', 'change');
  git(repo, 'checkout', '-q', '-b', 'renewal');
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'one more quarter is needed', '--until', '2026-06-01'], on('2026-03-02')).status, 0);
  const renewal = ids(repo).find((id) => id !== dated);
  assert.deepEqual([recordOf(repo, renewal).from, recordOf(repo, renewal).to], [5, 5]);
  assert.equal(cli(repo, ['check', '--base', 'main'], on('2026-03-02')).status, 0, 'as written by the tool it holds');
  // Written by hand, the first value in its place: the record no longer says what it replaced.
  const written = recordOf(repo, renewal);
  rewrite(repo, renewal, { from: 3 });
  const { status, stdout } = cli(repo, ['check', '--base', 'main'], on('2026-03-02'));
  assert.equal(status, 1, stdout);
  assert.ok(stdout.includes('its "from" is not the value it replaced'), stdout);
  // What is due on the new date is not what the renewal says: it is where the first record started.
  write(repo, `${DIR}/${renewal}.json`, written);
  commitAll(repo, 'renewed until June');
  const late = cli(repo, ['check', '--base', 'main'], on('2026-06-02'));
  assert.equal(late.status, 1, late.stdout);
  assert.ok(late.stdout.includes(`deviation ${renewal} expired on 2026-06-01: bring the value back to 3`), late.stdout);
});

// n went from 5 to 7 until March, came back and was tightened to 3: the old deviation lapsed, with nothing due.
function paidBack() {
  const repo = numberRepo({ value: 7, lock: 5 });
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration', '--until', '2026-03-01'], on('2026-01-10')).status, 0);
  commitAll(repo, 'accept until March');
  write(repo, 'value.txt', '3\n');
  assert.equal(cli(repo, ['tighten'], on('2026-02-01')).status, 0);
  commitAll(repo, 'paid back, and better than before');
  assert.equal(cli(repo, ['check'], on('2026-04-01')).status, 0, 'after the date nothing is due');
  git(repo, 'checkout', '-q', '-b', 'again');
  write(repo, 'value.txt', '6\n');
  return repo;
}

test('NB-22 renewal: after a deviation was paid back and the lock tightened, the next one is due back to the lock, not to the old value', () => {
  const repo = paidBack();
  const [old] = ids(repo);
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'a second migration needs room', '--until', '2026-09-01'], on('2026-04-01')).status, 0);
  const next = ids(repo).find((id) => id !== old);
  assert.deepEqual([recordOf(repo, next).from, recordOf(repo, next).to, recordOf(repo, next).renews], [3, 6, old]);
  commitAll(repo, 'accept until September');
  assert.equal(cli(repo, ['check', '--base', 'main'], on('2026-04-01')).status, 0);
  // Back to the old value is not enough: the gain made in between is kept.
  write(repo, 'value.txt', '5\n');
  commitAll(repo, 'back to five');
  const late = cli(repo, ['check', '--base', 'main'], on('2026-09-02'));
  assert.equal(late.status, 1, late.stdout);
  assert.ok(late.stdout.includes(`deviation ${next} expired on 2026-09-01: bring the value back to 3`), late.stdout);
});

test('NB-34 record: a new record written by hand cannot start from the weaker value of the record it renews', () => {
  const repo = paidBack();
  const [old] = ids(repo);
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'a second migration needs room', '--until', '2026-09-01'], on('2026-04-01')).status, 0);
  const next = ids(repo).find((id) => id !== old);
  rewrite(repo, next, { from: 5 });
  commitAll(repo, 'a record that owes less');
  const { status, stdout } = cli(repo, ['check', '--base', 'main'], on('2026-04-01'));
  assert.equal(status, 1, stdout);
  assert.ok(stdout.includes('its "from" is not the value it replaced'), stdout);
});

test('NB-34 record: a new record with an end date and no `from` is refused, renewal or not', () => {
  const first = datedChange();
  rewrite(first, ids(first)[0], { from: null });
  commitAll(first, 'nothing to go back to');
  const plain = cli(first, ['check', '--base', 'main'], on('2026-01-10'));
  assert.equal(plain.status, 1, plain.stdout);
  assert.ok(plain.stdout.includes('its "from" is not the value it replaced'), plain.stdout);
  const repo = paidBack();
  const [old] = ids(repo);
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'a second migration needs room', '--until', '2026-09-01'], on('2026-04-01')).status, 0);
  rewrite(repo, ids(repo).find((id) => id !== old), { from: null });
  commitAll(repo, 'a renewal with nothing to go back to');
  const renewal = cli(repo, ['check', '--base', 'main'], on('2026-04-01'));
  assert.equal(renewal.status, 1, renewal.stdout);
  assert.ok(renewal.stdout.includes('its "from" is not the value it replaced'), renewal.stdout);
});

test('NB-22 renews: a new record that names a record which does not exist is refused, so no later record can take that name', () => {
  const repo = numberRepo({ value: 3, lock: 3 });
  const made = datedChange();
  const [id] = ids(made);
  const planted = { ...recordOf(made, id), id: '20260105-n-00000000', until: null, renews: '20260110-n-deadline', repo: git(repo, 'rev-list', '--max-parents=0', 'HEAD'), at: '2026-01-05T10:00:00.000Z' };
  git(repo, 'checkout', '-q', '-b', 'change');
  write(repo, `${DIR}/${planted.id}.json`, planted);
  commitAll(repo, 'a record that waits for another');
  const { status, stdout } = cli(repo, ['check', '--base', 'main'], on('2026-01-05'));
  assert.equal(status, 1, stdout);
  assert.ok(stdout.includes('it renews 20260110-n-deadline, which is no record of the base on the same ratchet whose end date has passed'), stdout);
});

test('NB-22 renews: a new record cannot renew a record that has no end date', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration'], on('2026-01-10')).status, 0);
  commitAll(repo, 'accepted for good');
  const [undated] = ids(repo);
  git(repo, 'checkout', '-q', '-b', 'change');
  write(repo, `${DIR}/20260201-n-00000000.json`, { ...recordOf(repo, undated), id: '20260201-n-00000000', renews: undated, at: '2026-02-01T10:00:00.000Z' });
  commitAll(repo, 'a renewal of nothing that lapses');
  const { status, stdout } = cli(repo, ['check', '--base', 'main'], on('2026-02-01'));
  assert.equal(status, 1, stdout);
  assert.ok(stdout.includes(`it renews ${undated}, which is no record of the base on the same ratchet whose end date has passed`), stdout);
});

test('NB-25 annotations: a new record that is not valid gets an error on its file and a line in the step summary', () => {
  const repo = datedChange();
  const [id] = ids(repo);
  rewrite(repo, id, { from: 5 });
  commitAll(repo, 'the value to return to, edited by hand');
  const summary = join(tmp(), 'summary.md');
  const { status, stdout } = cli(repo, ['check', '--base', 'main'], { env: { NOBACK_TODAY: '2026-01-10', GITHUB_STEP_SUMMARY: summary } });
  assert.equal(status, 1, stdout);
  assert.ok(stdout.includes(`::error file=${DIR}/${id}.json,line=1,title=noback::deviation record ${DIR}/${id}.json is not valid: its "from" is not the value it replaced\n`), stdout);
  assert.ok(readFileSync(summary, 'utf8').includes(`- NOT valid: record ${DIR}/${id}.json: its `), readFileSync(summary, 'utf8'));
});

test('NB-34 record: a new record that is not valid fails the check, even when nothing needs it', () => {
  const repo = numberRepo({ value: 3, lock: 3 });
  const made = datedChange();
  const [id] = ids(made);
  const foreign = { ...recordOf(made, id), until: null };
  git(repo, 'checkout', '-q', '-b', 'change');
  write(repo, `${DIR}/${id}.json`, foreign);
  commitAll(repo, 'a record of another repository');
  const { status, stdout } = cli(repo, ['check', '--base', 'main'], on('2026-01-10'));
  assert.equal(status, 1, stdout);
  assert.match(stdout, /^noback: no ratchet slipped, and 1 new record is not valid$/m);
  assert.ok(stdout.includes('it was written for another repository'), stdout);
  assert.match(stdout, /\n {2}fix {3}Delete the file\. A decision is recorded with noback deviate, by a person\n/);
  const report = JSON.parse(cli(repo, ['check', '--base', 'main', '--json'], on('2026-01-10')).stdout);
  assert.equal(report.exit, 1);
});

test('NB-33 digest: a lock entry written by hand with a count of zero has the digest of the same entry without it', () => {
  const repo = makeRepo({
    'src/a.ts': todo(3), 'src/b.ts': todo(0),
    'noback.json': config({ t: matchRatchet('TODO', ['src/**'], { type: 'counts' }) }),
    'noback.lock.json': lockOf({ t: { 'src/a.ts': 3, 'src/b.ts': 0 } }),
  });
  git(repo, 'checkout', '-q', '-b', 'change');
  write(repo, 'src/b.ts', todo(1));
  assert.equal(cli(repo, ['deviate', 't', '--why', 'for one release only', '--until', '2030-01-01']).status, 0);
  commitAll(repo, 'one in b');
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 0, stdout);
  assert.ok(stdout.includes('decision in this change'), stdout);
});

const signedConfig = (signers) => config(
  { n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) },
  { approval: { mode: 'signed', signers } },
);

test('NB-17 next judge: a repository that starts in mode signed without its list of signers is an error at once', () => {
  const repo = makeRepo({ 'value.txt': '3\n' });
  git(repo, 'checkout', '-q', '-b', 'adopt');
  write(repo, 'noback.json', signedConfig('.noback/allowed_signers'));
  write(repo, 'noback.lock.json', lockOf({ n: 3 }));
  commitAll(repo, 'adopt, with no list of signers');
  for (const args of [['check', '--base', 'main'], ['check', '--no-base']]) {
    const { status, stderr } = cli(repo, args);
    assert.equal(status, 2, stderr);
    assert.ok(stderr.includes('approval.signers ".noback/allowed_signers" is not a tracked file'), stderr);
  }
});

test('NB-18 stored: a repository in a directory with a colon in its name reads its records', posixOnly, () => {
  const parent = join(tmp(), 'a:b');
  const repo = numberRepo({ value: 5, lock: 3 });
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration']).status, 0);
  commitAll(repo, 'accept');
  git(repo, 'clone', '-q', `file://${repo}`, parent);
  const { status, stdout, stderr } = cli(parent, ['check']);
  assert.equal(status, 0, stdout + stderr);
});

test('NB-18 stored: with a split index a check leaves no file behind in the repository', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  git(repo, 'config', 'core.splitIndex', 'true');
  git(repo, 'update-index', '--split-index');
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration']).status, 0);
  commitAll(repo, 'accept');
  const shared = () => readdirSync(join(repo, '.git')).filter((name) => name.startsWith('sharedindex.')).sort();
  const before = shared();
  assert.equal(cli(repo, ['check']).status, 0);
  assert.equal(cli(repo, ['check']).status, 0);
  assert.deepEqual(shared(), before);
});

test('NB-07 globs: tighten names a glob that reaches no tracked file now', () => {
  const repo = makeRepo({
    'src/a.ts': todo(1), 'lib/b.ts': todo(1),
    'noback.json': config({ t: matchRatchet('TODO', ['src/**', 'lib/**'], { type: 'counts' }) }),
    'noback.lock.json': lockOf({ t: { 'src/a.ts': 1, 'lib/b.ts': 1 } }),
  });
  git(repo, 'rm', '-q', 'lib/b.ts');
  commitAll(repo, 'lib is gone');
  const { status, stdout } = cli(repo, ['tighten']);
  assert.equal(status, 0, stdout);
  assert.ok(stdout.includes('note  t: the glob "lib/**" reaches no tracked file now'), stdout);
});

test('NB-22 renews: two lapsed records that name each other renew nothing, and the check still ends', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration', '--until', '2026-03-01'], on('2026-01-10')).status, 0);
  const [real] = ids(repo);
  write(repo, `${DIR}/20260110-n-aaaaaaaa.json`, { ...recordOf(repo, real), id: '20260110-n-aaaaaaaa', renews: '20260110-n-bbbbbbbb' });
  write(repo, `${DIR}/20260110-n-bbbbbbbb.json`, { ...recordOf(repo, real), id: '20260110-n-bbbbbbbb', renews: '20260110-n-aaaaaaaa' });
  commitAll(repo, 'three records, two in a ring');
  const { status, stdout, stderr } = cli(repo, ['check'], on('2026-03-02'));
  assert.equal(status, 1, stdout + stderr);
  for (const id of ['20260110-n-aaaaaaaa', '20260110-n-bbbbbbbb', real]) assert.ok(stdout.includes(`deviation ${id} expired on 2026-03-01`), stdout);
});

test('NB-18 stored: a check leaves nothing behind in the temporary directory', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration']).status, 0);
  commitAll(repo, 'accept');
  const scratch = tmp();
  const { status, stdout } = cli(repo, ['check'], { env: { TMPDIR: scratch, TMP: scratch, TEMP: scratch } });
  assert.equal(status, 0, stdout);
  assert.deepEqual(readdirSync(scratch), []);
});

test('NB-21 idle: a promotion between two long-lived branches carries records it cannot delete, and is checked with --no-base', () => {
  for (const [until, stop] of [[[], /covers nothing and renews nothing/], [['--until', '2026-03-01'], /on its end date nothing would be due back/]]) {
    const repo = numberRepo({ value: 3, lock: 3 });
    git(repo, 'branch', 'develop');
    git(repo, 'checkout', '-q', '-b', 'first', 'develop');
    write(repo, 'value.txt', '5\n');
    assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration', ...until], on('2026-01-10')).status, 0);
    commitAll(repo, 'accepted');
    assert.equal(cli(repo, ['check', '--base', 'develop'], on('2026-01-10')).status, 0);
    git(repo, 'checkout', '-q', 'develop');
    git(repo, 'merge', '-q', '--ff-only', 'first');
    git(repo, 'checkout', '-q', '-b', 'second', 'develop');
    write(repo, 'value.txt', '3\n');
    assert.equal(cli(repo, ['tighten'], on('2026-02-10')).status, 0);
    commitAll(repo, 'paid back');
    assert.equal(cli(repo, ['check', '--base', 'develop', '--tight'], on('2026-02-10')).status, 0);
    git(repo, 'checkout', '-q', 'develop');
    git(repo, 'merge', '-q', '--ff-only', 'second');
    // Read as one change against main, the record does nothing, and develop cannot delete it any more.
    const asOne = cli(repo, ['check', '--base', 'main'], on('2026-02-15'));
    assert.equal(asOne.status, 1, asOne.stdout);
    assert.match(asOne.stdout, stop);
    assert.ok(asOne.stdout.includes('note  If the record came from another long-lived branch it cannot be deleted: see "One branch is the base" in the README'), asOne.stdout);
    const promoted = cli(repo, ['check', '--no-base', '--tight'], { env: { NOBACK_TODAY: '2026-02-15', CI: 'true' } });
    assert.equal(promoted.status, 0, promoted.stdout + promoted.stderr);
  }
});

test('NB-21 idle: a new record that covers nothing and renews nothing fails the check, and the fix is to delete it', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  git(repo, 'checkout', '-q', '-b', 'change');
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration']).status, 0);
  const [id] = ids(repo);
  // The change is undone, and the record is left behind.
  write(repo, 'value.txt', '3\n');
  write(repo, 'noback.lock.json', lockOf({ n: 3 }));
  commitAll(repo, 'back to three, with a record of nothing');
  const summary = join(tmp(), 'summary.md');
  const { status, stdout } = cli(repo, ['check', '--base', 'main'], { env: { GITHUB_STEP_SUMMARY: summary } });
  assert.equal(status, 1, stdout);
  assert.match(stdout, /^noback: no ratchet slipped, and 1 new record does nothing$/m);
  assert.ok(stdout.includes(`✖ record ${id} in this change covers nothing and renews nothing\n  fix   Delete ${DIR}/${id}.json: once a record is in the base it can never be removed`), stdout);
  assert.ok(stdout.includes(`::error file=${DIR}/${id}.json,line=1,title=noback::record ${id} covers nothing and renews nothing: delete it\n`), stdout);
  assert.ok(readFileSync(summary, 'utf8').includes(`- record ${id} covers nothing and renews nothing: delete it`));
  assert.ok(stdout.includes('note  If the record came from another long-lived branch it cannot be deleted: see "One branch is the base" in the README'), stdout);
  assert.deepEqual(JSON.parse(cli(repo, ['check', '--base', 'main', '--json']).stdout).idle_records, [id]);
  git(repo, 'rm', '-q', `${DIR}/${id}.json`);
  commitAll(repo, 'the record is deleted');
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 0);
});

test('NB-19 record: a new record dated the day after the check is accepted, one dated two days after is not', () => {
  const stamp = (date) => `${date}T10:00:00.000Z`;
  for (const [date, valid] of [['2026-01-11', true], ['2026-01-12', false]]) {
    const repo = numberRepo({ value: 5, lock: 3 });
    git(repo, 'checkout', '-q', '-b', 'change');
    assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration'], on('2026-01-10')).status, 0);
    const [id] = ids(repo);
    rewrite(repo, id, { at: stamp(date) });
    commitAll(repo, 'a clock that runs ahead');
    const { status, stdout } = cli(repo, ['check', '--base', 'main'], on('2026-01-10'));
    assert.equal(status, valid ? 0 : 1, stdout);
    assert.equal(stdout.includes(`its date ${date} is in the future`), !valid, stdout);
  }
});

test('NB-19 record: `renews` on a record of the judge, and a `values` word that is not known, are errors', () => {
  for (const [changes, message] of [
    [{ ratchet: null, from: null, to: null, covers: [{ item: 'judge:tools/m.mjs', was: 'absent', digest: 'absent' }], renews: '20260101-n-00000000' }, /"renews" must be the id of a record on the same ratchet, or null/],
    [{ values: 'some' }, /"values" must be "whole", "changed" or null/],
  ]) {
    const repo = numberRepo({ value: 5, lock: 3 });
    assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration']).status, 0);
    const [id] = ids(repo);
    rewrite(repo, id, changes);
    const { status, stderr } = cli(repo, ['check']);
    assert.equal(status, 2, stderr);
    assert.match(stderr, message);
  }
});

const SHA_ONE = '1234567890123456789012345678901234567890';
const SHA_TWO = 'abcdefabcdefabcdefabcdefabcdefabcdefabcd';
const setGitlink = (repo, path, sha) => git(repo, 'update-index', '--add', '--cacheinfo', `160000,${sha},${path}`);

test('NB-17 submodule: a submodule under a judge glob that moves to another commit is a loosening a record can cover', () => {
  const repo = makeRepo({
    'value.txt': '3\n', 'tools/count.mjs': 'process.stdout.write("3\\n");\n',
    'noback.json': config({ n: ratchet({ type: 'number', better: 'lower', run: 'node tools/count.mjs' }) }, { judge: ['tools/**'] }),
    'noback.lock.json': lockOf({ n: 3 }),
  });
  setGitlink(repo, 'tools/vendor', SHA_ONE);
  git(repo, 'commit', '-q', '-m', 'a submodule under the judge');
  git(repo, 'checkout', '-q', '-b', 'change');
  setGitlink(repo, 'tools/vendor', SHA_TWO);
  git(repo, 'commit', '-q', '-m', 'the submodule moves');
  const first = cli(repo, ['check', '--base', 'main']);
  assert.equal(first.status, 1, first.stdout + first.stderr);
  assert.ok(first.stdout.includes('judge file changed: tools/vendor'), first.stdout);
  const made = cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'the vendored library moved forward']);
  assert.equal(made.status, 0, made.stderr);
  // The record states the two commits, whether or not the submodule is checked out.
  const sha256 = (text) => createHash('sha256').update(text).digest('hex');
  assert.deepEqual(recordOf(repo, ids(repo)[0]).covers, [{ item: 'judge:tools/vendor', was: sha256(`gitlink ${SHA_ONE}\n`), digest: sha256(`gitlink ${SHA_TWO}\n`) }]);
  const held = cli(repo, ['check', '--base', 'main']);
  assert.equal(held.status, 0, held.stdout + held.stderr);
  assert.ok(held.stdout.includes('loosening judge:tools/vendor covered by'), held.stdout);
});

test('NB-39 moved: once the lock of the change names the new file, the check no longer asks for tighten', () => {
  const repo = makeRepo({
    'src/a.ts': todo(2),
    'noback.json': config({ t: matchRatchet('TODO', ['src/**'], { type: 'counts' }) }),
    'noback.lock.json': lockOf({ t: { 'src/a.ts': 2 } }),
  });
  git(repo, 'checkout', '-q', '-b', 'change');
  git(repo, 'mv', 'src/a.ts', 'src/b.ts');
  commitAll(repo, 'a is renamed');
  assert.match(cli(repo, ['check', '--base', 'main']).stdout, /same total, elsewhere: run noback tighten/);
  assert.equal(cli(repo, ['tighten']).status, 0);
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 0, stdout);
  assert.match(stdout, /^✔ t {3}2 in 1 file, 2 moved from deleted files$/m);
});

