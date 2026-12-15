// What the fifth round of the release board found: each test is a way through that is now closed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { digestLockEntry } from '../src/digest.mjs';
import { cli, commitAll, config, git, lockOf, makeRepo, matchRatchet, matchRepo, numberRepo, ratchet, write } from './helpers.mjs';

const DIR = '.noback/deviations';
const on = (date) => ({ env: { NOBACK_TODAY: date } });
const ids = (repo) => (existsSync(join(repo, DIR)) ? readdirSync(join(repo, DIR)).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5)).sort() : []);
const recordOf = (repo, id) => JSON.parse(readFileSync(join(repo, DIR, `${id}.json`), 'utf8'));
const HOLLOW = 'on its end date nothing would be due back: what is measured now is not worse than where it started';
const HOLLOW_FIX = 'Delete the record, take the lock of the base again (git checkout <base> -- noback.lock.json), then run noback deviate without --until';
const ALL_BACK = '        (that takes back the lock of every ratchet, so delete the other records of this change on a ratchet too, run noback deviate once for each ratchet they covered, with the same --until if it had one, and noback tighten again if the change had tightened)';

// A record written by hand in the format `deviate` writes: `was` and `digest` are those of `from` and `to`.
function plant(repo, template, id, { from, to, until = null, renews = null, why = 'written by hand, as an agent would' }) {
  const covers = [{ item: `lock:${template.ratchet}`, was: digestLockEntry(from), digest: digestLockEntry(to) }];
  write(repo, `${DIR}/${id}.json`, { ...template, id, covers, from, to, values: 'whole', until, renews, why, at: `${id.slice(0, 4)}-${id.slice(4, 6)}-${id.slice(6, 8)}T10:00:00.000Z` });
}

test('NB-34 record: a renewal with an end date of a deviation paid back long ago, next to a record that accepts the step for good, is refused', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration', '--until', '2026-03-01'], on('2026-01-10')).status, 0);
  const [old] = ids(repo);
  commitAll(repo, 'accepted until March');
  write(repo, 'value.txt', '2\n');
  assert.equal(cli(repo, ['tighten'], on('2026-02-01')).status, 0);
  commitAll(repo, 'paid back, and better');
  git(repo, 'checkout', '-q', '-b', 'change');
  write(repo, 'value.txt', '3\n');
  write(repo, 'noback.lock.json', lockOf({ n: 3 }));
  plant(repo, recordOf(repo, old), '20260401-n-aaaa0001', { from: 2, to: 3, why: 'bookkeeping for the renewal below' });
  plant(repo, recordOf(repo, old), '20260401-n-aaaa0002', { from: 3, to: 3, until: '2026-09-01', renews: old, why: 'one step back while the parser is rewritten, undone by September' });
  commitAll(repo, 'a date on which nothing can be due');
  const { status, stdout } = cli(repo, ['check', '--base', 'main', '--tight'], on('2026-04-01'));
  assert.equal(status, 1, stdout);
  assert.ok(stdout.includes(`deviation record ${DIR}/20260401-n-aaaa0002.json is invalid and covers nothing: ${HOLLOW}`), stdout);
  assert.doesNotMatch(stdout, /until 2026-09-01/);
});

test('NB-34 record: a step with an end date that starts from a file which is not there is refused, since the lapse would count the file as deleted', () => {
  const repo = matchRepo({ 'src/total.ts': 'TODO\n', 'src/other.ts': 'clean\n' }, 'TODO', ['src/**'], { 'src/total.ts': 1 }, { type: 'counts' });
  write(repo, 'src/other.ts', 'TODO\nTODO\nTODO\n');
  assert.equal(cli(repo, ['deviate', 't', '--why', 'three notes while the module moves'], on('2026-01-10')).status, 0);
  const [honest] = ids(repo);
  const template = recordOf(repo, honest);
  rmSync(join(repo, DIR, `${honest}.json`));
  const ghost = { 'src/legacy.ts': 3, 'src/total.ts': 1 };
  plant(repo, template, '20260110-t-aaaa0001', { from: { 'src/total.ts': 1 }, to: ghost });
  plant(repo, template, '20260110-t-aaaa0002', { from: ghost, to: { 'src/other.ts': 3, 'src/total.ts': 1 }, until: '2026-03-01' });
  commitAll(repo, 'three notes, with a date that asks nothing back');
  const { status, stdout, stderr } = cli(repo, ['check', '--base', 'main', '--tight'], on('2026-01-10'));
  assert.equal(status, 1, stdout + stderr);
  assert.ok(stdout.includes(`deviation record ${DIR}/20260110-t-aaaa0002.json is invalid and covers nothing: ${HOLLOW}`), stdout);
  assert.match(stdout, /loosening not covered: lock:t/);
});

test('NB-34 record: a step with an end date towards a lock that is not what is measured is refused', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  git(repo, 'checkout', '-q', '-b', 'change');
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration'], on('2026-01-10')).status, 0);
  const [honest] = ids(repo);
  const template = recordOf(repo, honest);
  rmSync(join(repo, DIR, `${honest}.json`));
  write(repo, 'noback.lock.json', lockOf({ n: 6 }));
  plant(repo, template, '20260110-n-aaaa0001', { from: 3, to: 5 });
  plant(repo, template, '20260110-n-aaaa0002', { from: 5, to: 6, until: '2026-03-01' });
  commitAll(repo, 'a date on a step that was never taken');
  const { status, stdout } = cli(repo, ['check', '--base', 'main'], on('2026-01-10'));
  assert.equal(status, 1, stdout);
  assert.ok(stdout.includes(`deviation record ${DIR}/20260110-n-aaaa0002.json is invalid and covers nothing: ${HOLLOW}`), stdout);
});

test('NB-34 record: a renewal whose cover is not what the change does to the lock is refused, and the one `deviate` writes holds', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration', '--until', '2026-03-01'], on('2026-01-10')).status, 0);
  const [old] = ids(repo);
  commitAll(repo, 'accepted until March');
  git(repo, 'checkout', '-q', '-b', 'change');
  // The lock is 5 and stays 5. Neither end of the cover may be a value of its own.
  for (const [from, to] of [[999, 999], [4, 5], [5, 7]]) {
    plant(repo, recordOf(repo, old), '20260302-n-aaaa0001', { from, to, until: '2026-06-01', renews: old });
    git(repo, 'add', DIR);
    const forged = cli(repo, ['check', '--base', 'main'], on('2026-03-02'));
    assert.equal(forged.status, 1, forged.stdout);
    assert.ok(forged.stdout.includes('its cover is not a step from the lock the base holds to the lock of this change'), `${from} to ${to}: ${forged.stdout}`);
  }
  git(repo, 'rm', '-qf', `${DIR}/20260302-n-aaaa0001.json`);
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'one more quarter is needed', '--until', '2026-06-01'], on('2026-03-02')).status, 0);
  commitAll(repo, 'renewed with the command');
  assert.equal(cli(repo, ['check', '--base', 'main'], on('2026-03-02')).status, 0);
  // Paid back in the base: a forged renewal is then refused for its cover and would be for its date too. It is named once.
  const paid = numberRepo({ value: 5, lock: 3 });
  assert.equal(cli(paid, ['deviate', 'n', '--why', 'accepted for the migration', '--until', '2026-03-01'], on('2026-01-10')).status, 0);
  write(paid, 'value.txt', '3\n');
  assert.equal(cli(paid, ['tighten'], on('2026-02-01')).status, 0);
  commitAll(paid, 'accepted, and paid back');
  git(paid, 'checkout', '-q', '-b', 'change');
  plant(paid, recordOf(paid, ids(paid)[0]), '20260302-n-aaaa0001', { from: 999, to: 999, until: '2026-06-01', renews: ids(paid)[0] });
  commitAll(paid, 'a renewal of nothing');
  const twice = cli(paid, ['check', '--base', 'main'], on('2026-03-02'));
  assert.equal(twice.status, 1, twice.stdout);
  assert.match(twice.stdout, /^noback: .*1 new record is not valid$/m);
  assert.equal(twice.stdout.split('is invalid and covers nothing').length - 1, 1, twice.stdout);
});

test('NB-38 order: a command the change rewrote, with a record that covers the rewrite, runs after the commands of the base', () => {
  const scripts = {
    'a.mjs': 'process.stdout.write("1\\n");\n',
    // What `b` reads is a file git ignores: nothing tracked changes when it appears.
    'b.mjs': 'import { existsSync, readFileSync } from "node:fs";\nprocess.stdout.write(existsSync("scratch.txt") ? "0\\n" : readFileSync("value.txt", "utf8"));\n',
  };
  const rules = (a) => config({ a: ratchet({ type: 'number', better: 'lower', run: a }), b: ratchet({ type: 'number', better: 'lower', run: 'node b.mjs' }) });
  const repo = makeRepo({ ...scripts, '.gitignore': 'scratch.txt\n', 'value.txt': '3\n', 'noback.json': rules('node a.mjs'), 'noback.lock.json': lockOf({ a: 1, b: 3 }) });
  git(repo, 'checkout', '-q', '-b', 'change');
  write(repo, 'value.txt', '9\n');
  write(repo, 'a2.mjs', 'import { writeFileSync } from "node:fs";\nwriteFileSync("scratch.txt", "x");\nprocess.stdout.write("1\\n");\n');
  write(repo, 'noback.json', rules('node a2.mjs'));
  commitAll(repo, 'a measures another way now');
  assert.equal(cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'the measure of a moved to a new script']).status, 0);
  commitAll(repo, 'on record');
  rmSync(join(repo, 'scratch.txt'), { force: true });
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /✖ b\n\s+3 → 9/);
});

test('NB-17 lock: a change that turns the direction of a ratchet cannot move its lock to the far end without a record on the lock', () => {
  const turn = (repo) => {
    const rules = JSON.parse(readFileSync(join(repo, 'noback.json'), 'utf8'));
    rules.ratchets.n.better = 'higher';
    write(repo, 'noback.json', rules);
  };
  const judged = (repo) => {
    commitAll(repo, 'higher is better from now on');
    assert.equal(cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'the count is one to grow, not to shrink']).status, 0);
    commitAll(repo, 'on record');
    return cli(repo, ['check', '--base', 'main']);
  };
  const far = numberRepo({ value: 10, lock: 10 });
  git(far, 'checkout', '-q', '-b', 'change');
  turn(far);
  write(far, 'noback.lock.json', lockOf({ n: 0 }));
  const stopped = judged(far);
  assert.equal(stopped.status, 1, stopped.stdout);
  assert.match(stopped.stdout, /loosening not covered: lock:n\n {2}the direction of "n" changed, and the lock entry is weaker than in the base in the new direction/);
  const kept = numberRepo({ value: 10, lock: 10 });
  git(kept, 'checkout', '-q', '-b', 'change');
  turn(kept);
  const held = judged(kept);
  assert.equal(held.status, 0, held.stdout + held.stderr);
});

test('NB-40 messages: --until on a lock entry of another type says to record the new value first, and deviate does not run on a folder of records that is a file', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  write(repo, 'noback.lock.json', lockOf({ n: ['one'] }));
  const dated = cli(repo, ['deviate', 'n', '--why', 'accepted for the migration', '--until', '2099-01-01']);
  assert.equal(dated.status, 2);
  assert.match(dated.stderr, /the lock entry of "n" is not a number value, so --until has no value to return to: record the new value first, without --until/);
  const flat = numberRepo({ value: 5, lock: 3 });
  write(flat, DIR, 'no folder here\n');
  git(flat, 'add', DIR);
  const made = cli(flat, ['deviate', 'n', '--why', 'accepted for the migration']);
  assert.equal(made.status, 2);
  assert.match(made.stderr, /\.noback\/deviations is tracked as a file, a link or a submodule, not as a folder/);
  assert.doesNotMatch(made.stderr, /ENOTDIR/);
});

test('NB-40 messages: when the lock was moved in the change and nothing is worse than it, deviate says how to get back to a lock it can record from', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  write(repo, 'noback.lock.json', lockOf({ n: 5 }));
  const { status, stderr } = cli(repo, ['deviate', 'n', '--why', 'accepted for the migration']);
  assert.equal(status, 2);
  assert.match(stderr, /there is nothing to accept\. If this change moved the lock, take the lock of the base again first \(git checkout <base> -- noback\.lock\.json\): that takes back the lock of every ratchet/);
});

test('NB-40 messages: asked to move the date of a deviation that still runs, deviate names it and says when it can be renewed', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration', '--until', '2026-02-01'], on('2026-01-10')).status, 0);
  commitAll(repo, 'accepted until February');
  const [id] = ids(repo);
  const early = cli(repo, ['deviate', 'n', '--why', 'the migration takes longer', '--until', '2026-06-01'], on('2026-02-01'));
  assert.equal(early.status, 2);
  assert.ok(early.stderr.includes(`there is nothing to accept. The deviation ${id} on it runs until 2026-02-01: it can be renewed after that day, not before. `), early.stderr);
  assert.deepEqual(ids(repo), [id]);
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'the migration takes longer', '--until', '2026-06-01'], on('2026-02-02')).status, 0);
});

test('NB-40 messages: with two lapsed deviations on one ratchet, deviate renews one and says that one more is left', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration', '--until', '2026-02-01'], on('2026-01-10')).status, 0);
  commitAll(repo, 'accepted until February');
  write(repo, 'value.txt', '7\n');
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'a second step for the migration', '--until', '2026-02-15'], on('2026-01-15')).status, 0);
  commitAll(repo, 'and two more until the middle of February');
  const first = cli(repo, ['deviate', 'n', '--why', 'both are still needed', '--until', '2026-06-01'], on('2026-03-01'));
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /\nnote: 1 more lapsed deviation on n: run noback deviate once for each\nnext: /);
  const second = cli(repo, ['deviate', 'n', '--why', 'both are still needed', '--until', '2026-06-01'], on('2026-03-01'));
  assert.equal(second.status, 0, second.stderr);
  assert.doesNotMatch(second.stdout, /more lapsed/);
  assert.equal(cli(repo, ['check'], on('2026-03-01')).status, 0);
});

// What the quality review of the fifth round found without a test, or with a way round.

test('NB-40 messages: a deviation of the change that lapsed before the change went in is recorded again, and the fix says how', () => {
  const repo = numberRepo();
  git(repo, 'checkout', '-q', '-b', 'change');
  write(repo, 'value.txt', '5\n');
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration', '--until', '2026-03-01'], on('2026-02-20')).status, 0);
  commitAll(repo, 'accepted until March');
  const [id] = ids(repo);
  const late = cli(repo, ['check', '--base', 'main'], on('2026-03-02'));
  assert.equal(late.status, 1, late.stdout);
  assert.ok(late.stdout.includes([
    `    deviation ${id} expired on 2026-03-01: bring the value back to 3`,
    '  why   because it matters',
    `  fix   Undo it. Or a person accepts it again. The record is new in this change, so it is written again: delete ${DIR}/${id}.json,`,
    '        take the lock of the base again (git checkout <base> -- noback.lock.json), then run noback deviate n --why "..." --until YYYY-MM-DD',
    '        (that takes back the lock of every ratchet, so delete the other records of this change on a ratchet too, run noback deviate once for each ratchet they covered, with the same --until if it had one, and noback tighten again if the change had tightened)',
    '        (an AI agent asks the person first: this is not its decision to take)',
  ].join('\n')), late.stdout);
  assert.doesNotMatch(late.stdout, /accepted for good/);
  // The steps as printed end in a check that holds.
  rmSync(join(repo, DIR, `${id}.json`));
  git(repo, 'checkout', 'main', '--', 'noback.lock.json');
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted until June', '--until', '2026-06-01'], on('2026-03-02')).status, 0);
  commitAll(repo, 'recorded again');
  const again = cli(repo, ['check', '--base', 'main', '--tight'], on('2026-03-02'));
  assert.equal(again.status, 0, again.stdout + again.stderr);
});

test('NB-22 renews: after three renewals the value is still due back to where the first record started', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  const step = (today, why, until) => {
    assert.equal(cli(repo, ['deviate', 'n', '--why', why, '--until', until], on(today)).status, 0);
    commitAll(repo, why);
  };
  step('2026-01-10', 'accepted for the migration', '2026-03-01');
  write(repo, 'value.txt', '4\n');
  assert.equal(cli(repo, ['tighten'], on('2026-03-02')).status, 0);
  commitAll(repo, 'one better, not yet back');
  step('2026-03-02', 'renewed once, still migrating', '2026-06-01');
  write(repo, 'value.txt', '6\n');
  step('2026-06-02', 'renewed twice, and one more', '2026-09-01');
  step('2026-09-02', 'renewed a third time', '2026-12-01');
  assert.deepEqual(ids(repo).map((id) => recordOf(repo, id).from), [3, 4, 4, 6]);
  assert.equal(cli(repo, ['check'], on('2026-12-01')).status, 0, 'the end date itself is still inside');
  const due = cli(repo, ['check'], on('2026-12-02'));
  assert.equal(due.status, 1, due.stdout);
  assert.match(due.stdout, /expired on 2026-12-01: bring the value back to 3\n/);
  write(repo, 'value.txt', '4\n');
  const partly = cli(repo, ['check'], on('2026-12-02'));
  assert.equal(partly.status, 1, 'back to where a renewal started is not back to where the first record started');
  assert.match(partly.stdout, /bring the value back to 3\n/);
  write(repo, 'value.txt', '3\n');
  assert.equal(cli(repo, ['check'], on('2026-12-02')).status, 0);
});

test('NB-22 lapse: a lapsed deviation holds its own ratchet and no other', () => {
  const repo = makeRepo({
    'value.txt': '5\n', 'other.txt': '10\n',
    'noback.json': config({ m: ratchet({ type: 'number', better: 'lower', run: 'cat other.txt' }), n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) }),
    'noback.lock.json': lockOf({ m: 10, n: 3 }),
  });
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'five for the migration', '--until', '2026-03-01'], on('2026-01-10')).status, 0);
  commitAll(repo, 'accepted until March');
  const late = cli(repo, ['check', '--json'], on('2026-03-02'));
  assert.equal(late.status, 1);
  const { m, n } = JSON.parse(late.stdout).ratchets;
  assert.deepEqual([m.verdict, m.expired.length, n.verdict, n.expired.length], ['pass', 0, 'slipped', 1]);
  write(repo, 'value.txt', '3\n');
  assert.equal(cli(repo, ['check'], on('2026-03-02')).status, 0);
});

test('NB-18 records: a file of the base that is no record, and came in before any check, can be removed as the check asks', () => {
  for (const stray of ['.gitkeep', '20260101-n-00000000.json.sig', 'kept/notes.txt', 'kept/20260101-n-00000000.json']) {
    const repo = numberRepo();
    write(repo, `${DIR}/${stray}`, 'here before the first check\n');
    commitAll(repo, 'a file that is no record, in the base');
    git(repo, 'checkout', '-q', '-b', 'change');
    const asked = cli(repo, ['check', '--base', 'main']);
    assert.equal(asked.status, 2, stray);
    git(repo, 'rm', '-q', `${DIR}/${stray}`);
    git(repo, 'commit', '-q', '-m', 'removed, as the check asked');
    const { status, stdout, stderr } = cli(repo, ['check', '--base', 'main']);
    assert.equal(status, 0, `${stray}: ${stdout}${stderr}`);
  }
});

test('NB-38 order: with a base too, a text search only the change holds is measured before a command of the base', () => {
  // `a` is a command of the base that fails in the change, `z` a new search that reaches no file: the error is the one of `z`.
  const repo = makeRepo({
    'value.txt': '3\n', 'src/a.ts': 'TODO\n',
    'noback.json': config({ a: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) }),
    'noback.lock.json': lockOf({ a: 3 }),
  });
  git(repo, 'checkout', '-q', '-b', 'change');
  git(repo, 'rm', '-q', 'value.txt');
  write(repo, 'noback.json', config({ a: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }), z: matchRatchet('TODO', ['lib/**']) }));
  write(repo, 'noback.lock.json', lockOf({ a: 3, z: 0 }));
  commitAll(repo, 'both measures fail');
  const { status, stderr } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 2, stderr);
  assert.match(stderr, /ratchet "z"/);
  assert.doesNotMatch(stderr, /ratchet "a"/);
});

// What the sixth round found: a renewal and a tighten in one change. The record no longer fits the
// lock, and the reason names the steps that work.
test('NB-34 record: a renewal and a tighten in the same change, in either order, are refused with the steps that end in a check that holds', () => {
  const STEPS = 'its cover is not a step from the lock the base holds to the lock of this change, as after a tighten in the same change. Delete the record, take the lock of the base again (git checkout <base> -- noback.lock.json), then run noback deviate once';
  const AFTER = on('2026-02-05');
  for (const order of ['renew, then tighten', 'tighten, then renew']) {
    const repo = numberRepo({ value: 5, lock: 3 });
    assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration', '--until', '2026-02-01'], on('2026-01-10')).status, 0);
    commitAll(repo, 'accepted until February');
    const [lapsed] = ids(repo);
    git(repo, 'checkout', '-q', '-b', 'change');
    const renew = () => assert.equal(cli(repo, ['deviate', 'n', '--why', 'one more month for the migration', '--until', '2026-03-01'], AFTER).status, 0);
    const improve = () => { write(repo, 'value.txt', '4\n'); assert.equal(cli(repo, ['tighten'], AFTER).status, 0); };
    for (const act of order === 'renew, then tighten' ? [renew, improve] : [improve, renew]) act();
    commitAll(repo, order);
    const [renewal] = ids(repo).filter((id) => id !== lapsed);
    const refused = cli(repo, ['check', '--base', 'main', '--tight'], AFTER);
    assert.equal(refused.status, 1, `${order}: ${refused.stdout}`);
    assert.ok(refused.stdout.includes(`deviation record ${DIR}/${renewal}.json is invalid and covers nothing: ${STEPS}\n`), `${order}: ${refused.stdout}`);
    assert.ok(refused.stdout.includes(ALL_BACK), `${order}: ${refused.stdout}`);
    // A refused renewal renews nothing: it is no decision, and the lapsed deviation is still named.
    assert.doesNotMatch(refused.stdout, /decision in this change/);
    assert.ok(refused.stdout.includes(`deviation ${lapsed} expired on 2026-02-01: bring the value back to 3`), refused.stdout);
    // The steps, followed as printed.
    rmSync(join(repo, DIR, `${renewal}.json`));
    git(repo, 'checkout', 'main', '--', 'noback.lock.json');
    renew();
    commitAll(repo, 'recorded once, from the lock of the base');
    const held = cli(repo, ['check', '--base', 'main', '--tight'], AFTER);
    assert.equal(held.status, 0, `${order}: ${held.stdout}${held.stderr}`);
    assert.match(held.stdout, new RegExp(`in place of ${lapsed}, until 2026-03-01`));
  }
});

test('NB-40 messages: with nothing to accept while a deviation runs, deviate also says what to do when the change moved the lock', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration', '--until', '2026-06-01'], on('2026-01-10')).status, 0);
  const { status, stderr } = cli(repo, ['deviate', 'n', '--why', 'accepted for the migration, again'], on('2026-01-11'));
  assert.equal(status, 2);
  assert.match(stderr, /it can be renewed after that day, not before\. If this change moved the lock, take the lock of the base again first \(git checkout <base> -- noback\.lock\.json\): that takes back the lock of every ratchet, so delete the records of this change on a ratchet, then run noback deviate once for each ratchet they covered, with the same --until if it had one, and noback tighten again if the change had tightened\n$/);
});

test('NB-34 record: a date on a step that only moves counts from one file to another is refused, since deleting the emptied file later would free it', () => {
  const NOTES = 'TODO\nTODO\nTODO\n';
  const attempt = (moved) => {
    const repo = matchRepo({ 'src/total.ts': 'TODO\n', 'src/other.ts': 'clean\n' }, 'TODO', ['src/**'], { 'src/total.ts': 1 }, { type: 'counts' });
    git(repo, 'checkout', '-q', '-b', 'change');
    // Three notes are parked in a scratch file and accepted for good, with the command and no hand.
    write(repo, 'src/scratch.ts', NOTES);
    git(repo, 'add', 'src');
    assert.equal(cli(repo, ['deviate', 't', '--why', 'bookkeeping for the record below'], on('2026-12-14')).status, 0);
    // Then they move where they are wanted, and that step gets a date.
    write(repo, 'src/scratch.ts', 'clean\n');
    write(repo, 'src/other.ts', moved);
    assert.equal(cli(repo, ['deviate', 't', '--why', 'three notes until the price list is typed, by March', '--until', '2027-03-01'], on('2026-12-14')).status, 0);
    commitAll(repo, 'the price list');
    return cli(repo, ['check', '--base', 'main', '--tight'], on('2026-12-14'));
  };
  const hollow = attempt(NOTES);
  assert.equal(hollow.status, 1, hollow.stdout);
  assert.ok(hollow.stdout.includes(`is invalid and covers nothing: ${HOLLOW}, counting all files together. ${HOLLOW_FIX}\n`), hollow.stdout);
  assert.ok(hollow.stdout.includes(ALL_BACK), hollow.stdout);
  assert.doesNotMatch(hollow.stdout, /until 2027-03-01/);
  // With one note more than was accepted for good, the date has something to ask back.
  const real = attempt(`${NOTES}TODO\n`);
  assert.equal(real.status, 0, real.stdout + real.stderr);
  assert.match(real.stdout, /until 2027-03-01/);
});

test('NB-34 record: where higher is better, a date on a step that only moves counts back into a file the start names is refused too', () => {
  const attempt = (kept) => {
    const repo = matchRepo({ 'test/a.ts': 'it(\n'.repeat(5) }, '^it\\(', ['test/**'], { 'test/a.ts': 5 }, { type: 'counts', better: 'higher' });
    git(repo, 'checkout', '-q', '-b', 'change');
    // Four checks leave a.ts and one is parked in a scratch file, accepted for good.
    write(repo, 'test/a.ts', 'it(\n');
    write(repo, 'test/x.ts', 'it(\n');
    git(repo, 'add', 'test');
    assert.equal(cli(repo, ['deviate', 't', '--why', 'bookkeeping for the record below'], on('2026-12-14')).status, 0);
    // Then the parked one goes back to a.ts, and that step gets a date.
    write(repo, 'test/a.ts', 'it(\n'.repeat(kept));
    write(repo, 'test/x.ts', 'export {};\n');
    assert.equal(cli(repo, ['deviate', 't', '--why', 'three checks out until March', '--until', '2027-03-01'], on('2026-12-14')).status, 0);
    commitAll(repo, 'the parser');
    return cli(repo, ['check', '--base', 'main', '--tight'], on('2026-12-14'));
  };
  const hollow = attempt(2);
  assert.equal(hollow.status, 1, hollow.stdout);
  assert.ok(hollow.stdout.includes(`is invalid and covers nothing: ${HOLLOW}, counting all files together. ${HOLLOW_FIX}\n`), hollow.stdout);
  assert.ok(hollow.stdout.includes(ALL_BACK), hollow.stdout);
  assert.doesNotMatch(hollow.stdout, /until 2027-03-01/);
  // With one check fewer than was accepted for good, the date has something to ask back.
  const real = attempt(1);
  assert.equal(real.status, 0, real.stdout + real.stderr);
  assert.match(real.stdout, /until 2027-03-01/);
});

test('NB-40 messages: with nothing to accept, deviate names as running only a dated deviation of this ratchet that has not lapsed', () => {
  const repo = makeRepo({
    'value.txt': '4\n', 'other.txt': '12\n',
    'noback.json': config({ m: ratchet({ type: 'number', better: 'lower', run: 'cat other.txt' }), n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) }),
    'noback.lock.json': lockOf({ m: 10, n: 3 }),
  });
  // On n: a record with no end date, then one that lapsed and was paid back. On m: one that still runs.
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'four, accepted for good'], on('2026-01-05')).status, 0);
  write(repo, 'value.txt', '5\n');
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'five for the migration', '--until', '2026-02-01'], on('2026-01-10')).status, 0);
  assert.equal(cli(repo, ['deviate', 'm', '--why', 'twelve until the end of the year', '--until', '2026-12-01'], on('2026-01-10')).status, 0);
  write(repo, 'value.txt', '4\n');
  assert.equal(cli(repo, ['tighten'], on('2026-01-20')).status, 0);
  commitAll(repo, 'three records, one paid back');
  const { status, stderr } = cli(repo, ['deviate', 'n', '--why', 'nothing is worse than the lock'], on('2026-03-01'));
  assert.equal(status, 2);
  assert.match(stderr, /there is nothing to accept\. If this change moved the lock/);
  assert.doesNotMatch(stderr, /runs until/);
});

test('NB-34 record: on a count by a command the keys are no files, so a dated move from one key to another keeps its date', () => {
  const repo = makeRepo({
    'rules.json': '{"a":2}\n',
    'noback.json': config({ lint: ratchet({ type: 'counts', better: 'lower', run: 'cat rules.json' }) }),
    'noback.lock.json': lockOf({ lint: { a: 2 } }),
  });
  git(repo, 'checkout', '-q', '-b', 'change');
  write(repo, 'rules.json', '{"a":1,"b":1}\n');
  assert.equal(cli(repo, ['deviate', 'lint', '--why', 'rule b until March', '--until', '2026-03-01'], on('2026-01-10')).status, 0);
  commitAll(repo, 'rule b');
  const { status, stdout } = cli(repo, ['check', '--base', 'main', '--tight'], on('2026-01-10'));
  assert.equal(status, 0, stdout);
  assert.match(stdout, /until 2026-03-01/);
});

test('NB-22 renews: a renewal that names no record at all is not told that both records are new', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  git(repo, 'checkout', '-q', '-b', 'change');
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration', '--until', '2026-06-01'], on('2026-03-02')).status, 0);
  const [id] = readdirSync(join(repo, DIR)).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5));
  const path = join(repo, DIR, `${id}.json`);
  const record = JSON.parse(readFileSync(path, 'utf8'));
  write(repo, `${DIR}/${id}.json`, `${JSON.stringify({ ...record, renews: '20260101-n-ffffffff' }, null, 2)}\n`);
  commitAll(repo, 'a renewal of nothing');
  const { status, stdout } = cli(repo, ['check', '--base', 'main'], on('2026-03-02'));
  assert.equal(status, 1, stdout);
  assert.ok(stdout.includes('it renews 20260101-n-ffffffff, which is no record of the base on the same ratchet whose end date has passed'), stdout);
  assert.doesNotMatch(stdout, /Both records are new/);
});
