import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { digestLockEntry } from '../src/digest.mjs';
import { cli, commitAll, config, git, lockOf, makeRepo, numberRepo, ratchet, tmp, write } from './helpers.mjs';

const DIR = '.noback/deviations';
const REASON = 'accepted for the migration';
const ids = (repo) => (existsSync(join(repo, DIR)) ? readdirSync(join(repo, DIR)).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5)).sort() : []);
const recordOf = (repo, id) => JSON.parse(readFileSync(join(repo, DIR, `${id}.json`), 'utf8'));
const on = (date) => ({ env: { NOBACK_TODAY: date } });
const newest = (repo, known) => ids(repo).find((id) => !known.includes(id));

// A deviation until 1 March is in the base: 3 became 5.
function datedRepo() {
  const repo = numberRepo({ value: 5, lock: 3 });
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON, '--until', '2026-03-01'], on('2026-01-10')).status, 0);
  commitAll(repo, 'accept until March');
  return repo;
}

test('NB-22 renews: a later decision on the same ratchet, taken for another reason, does not move the deadline', () => {
  const repo = datedRepo();
  const [dated] = ids(repo);
  // Before the deadline, something else gets worse and is accepted with no end date.
  write(repo, 'value.txt', '8\n');
  const other = cli(repo, ['deviate', 'n', '--why', 'three more, for an unrelated reason'], on('2026-02-01'));
  assert.equal(other.status, 0, other.stderr);
  assert.ok(!other.stdout.includes('takes the place'), other.stdout);
  assert.equal(recordOf(repo, newest(repo, [dated])).renews, null);
  commitAll(repo, 'accept three more');
  const late = cli(repo, ['check', '--base', 'main'], on('2026-03-02'));
  assert.equal(late.status, 1, late.stdout);
  assert.ok(late.stdout.includes(`deviation ${dated} expired on 2026-03-01: bring the value back to 3`), late.stdout);
});

test('NB-22 renews: a renewal names the record it takes the place of, and the check shows it', () => {
  const repo = datedRepo();
  const [dated] = ids(repo);
  const made = cli(repo, ['deviate', 'n', '--why', 'the migration needs one more quarter', '--until', '2026-06-01'], on('2026-03-02'));
  assert.equal(made.status, 0, made.stderr);
  const renewal = newest(repo, [dated]);
  assert.equal(recordOf(repo, renewal).renews, dated);
  const held = cli(repo, ['check', '--base', 'main'], on('2026-03-02'));
  assert.equal(held.status, 0, held.stdout);
  assert.ok(held.stdout.includes(`decision in this change: ${renewal} on n, by Test Dev <dev@example.com> (name not verified), in place of ${dated}, until 2026-06-01: the migration needs one more quarter`), held.stdout);
  const report = JSON.parse(cli(repo, ['check', '--base', 'main', '--json'], on('2026-03-02')).stdout);
  assert.equal(report.decisions[0].renews, dated);
});

test('NB-22 renews: a renewal of a renewal frees the first record too', () => {
  const repo = datedRepo();
  cli(repo, ['deviate', 'n', '--why', 'the migration needs one more quarter', '--until', '2026-06-01'], on('2026-03-02'));
  commitAll(repo, 'renew once');
  assert.equal(cli(repo, ['check', '--base', 'main'], on('2026-06-02')).status, 1);
  const again = cli(repo, ['deviate', 'n', '--why', 'and it stays: the migration was dropped'], on('2026-06-02'));
  assert.equal(again.status, 0, again.stderr);
  const held = cli(repo, ['check', '--base', 'main'], on('2026-06-02'));
  assert.equal(held.status, 0, held.stdout);
});

test('NB-22 renews: something new gets worse while a deviation has lapsed, and one decision accepts both', () => {
  const repo = datedRepo();
  const [dated] = ids(repo);
  write(repo, 'value.txt', '8\n');
  const made = cli(repo, ['deviate', 'n', '--why', 'three more, and the old ones stay'], on('2026-03-02'));
  assert.equal(made.status, 0, made.stderr);
  assert.ok(made.stdout.includes(`it takes the place of the lapsed ${dated}`), made.stdout);
  const held = cli(repo, ['check', '--base', 'main'], on('2026-03-02'));
  assert.equal(held.status, 0, held.stdout);
});

// A record written by hand, as an agent would: a copy of a real one with fields changed.
function forge(repo, from, changes) {
  const record = { ...recordOf(repo, from), ...changes };
  write(repo, `${DIR}/${record.id}.json`, record);
  return record.id;
}

test('NB-22 renews: a record written by hand that names no lapsed record renews nothing', () => {
  const repo = datedRepo();
  const [dated] = ids(repo);
  const forged = forge(repo, dated, { id: '20260201-n-00000000', until: null, at: '2026-02-01T10:00:00.000Z' });
  const late = cli(repo, ['check', '--base', 'main'], on('2026-03-02'));
  assert.equal(late.status, 1, late.stdout);
  assert.ok(late.stdout.includes(`deviation ${dated} expired on 2026-03-01`), late.stdout);
  assert.ok(late.stdout.includes(`✖ record ${forged} in this change covers nothing and renews nothing\n  fix   Delete ${DIR}/${forged}.json: once a record is in the base it can never be removed`), late.stdout);
});

test('NB-22 renews: a record written by hand that names the lapsed record is shown as the decision it is', () => {
  const repo = datedRepo();
  const [dated] = ids(repo);
  // Its cover is what this change does to the lock, which is nothing: the lock stays at 5.
  const stays = [{ item: 'lock:n', was: digestLockEntry(5), digest: digestLockEntry(5) }];
  const forged = forge(repo, dated, { id: '20260302-n-00000000', covers: stays, until: null, at: '2026-03-02T10:00:00.000Z', renews: dated, why: 'written by hand to move the deadline' });
  git(repo, 'checkout', '-q', '-b', 'change');
  commitAll(repo, 'a record written by hand');
  const held = cli(repo, ['check', '--base', 'main'], { env: { NOBACK_TODAY: '2026-03-02', GITHUB_STEP_SUMMARY: join(tmp(), 'summary.md') } });
  assert.equal(held.status, 0, held.stdout);
  assert.ok(held.stdout.includes(`decision in this change: ${forged} on n, by Test Dev <dev@example.com> (name not verified), in place of ${dated}, with no end date: written by hand to move the deadline`), held.stdout);
  assert.match(held.stdout, /^::warning file=\.noback\/deviations\/20260302-n-00000000\.json,line=1,title=noback decision to review::this change takes the place of the deviation \S+ on "n", by Test Dev <dev@example\.com> \(name not verified\): written by hand to move the deadline$/m);
});

test('NB-22 renews: a record cannot renew a deviation of another ratchet', () => {
  const repo = datedRepo();
  const [dated] = ids(repo);
  forge(repo, dated, { id: '20260302-m-00000000', covers: [{ item: 'lock:m', was: 'absent', digest: 'absent' }], ratchet: 'm', until: null, at: '2026-03-02T10:00:00.000Z', renews: dated });
  assert.equal(cli(repo, ['check', '--base', 'main'], on('2026-03-02')).status, 1);
});

test('NB-19 record: a date that is no timestamp, or a new record dated in the future, is refused', () => {
  const repo = datedRepo();
  const [dated] = ids(repo);
  const future = forge(repo, dated, { id: '99990101-n-00000000', until: null, at: '9999-01-01T00:00:00.000Z', renews: dated });
  const late = cli(repo, ['check', '--base', 'main'], on('2026-03-02'));
  assert.equal(late.status, 1, late.stdout);
  assert.ok(late.stdout.includes(`✖ deviation record ${DIR}/${future}.json is invalid and covers nothing: its date 9999-01-01 is in the future`), late.stdout);
  git(repo, 'clean', '-qf', '--', DIR);
  forge(repo, dated, { id: '20260302-n-00000000', at: 'yesterday' });
  const bad = cli(repo, ['check', '--base', 'main'], on('2026-03-02'));
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /"at" must be a UTC timestamp like 2026-01-31T12:00:00\.000Z/);
});

test('NB-19 record: a record says whether it keeps whole values or only what changed', () => {
  const names = ['a', 'b', 'c'];
  const repo = (lock) => makeRepo({
    'list.txt': 'a\nb\nc\nd\n',
    'noback.json': config({ s: ratchet({ type: 'set', better: 'lower', run: 'cat list.txt' }) }),
    'noback.lock.json': lockOf({ s: lock }),
  });
  const undated = repo(names);
  assert.equal(cli(undated, ['deviate', 's', '--why', REASON]).status, 0);
  const changed = recordOf(undated, ids(undated)[0]);
  assert.deepEqual([changed.values, changed.from, changed.to], ['changed', [], ['d']]);
  const dated = repo(names);
  assert.equal(cli(dated, ['deviate', 's', '--why', REASON, '--until', '2099-01-01']).status, 0);
  const whole = recordOf(dated, ids(dated)[0]);
  assert.deepEqual([whole.values, whole.from, whole.to], ['whole', names, [...names, 'd']]);
  // By hand: an end date with only the difference would leave nothing to return to.
  write(dated, `${DIR}/${whole.id}.json`, { ...whole, values: 'changed' });
  const bad = cli(dated, ['check', '--base', 'main']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /a record with an end date keeps whole values/);
});
