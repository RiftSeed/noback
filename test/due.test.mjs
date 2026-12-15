// What the fifth round of the release board found: each test is a way through that is now closed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { digestLockEntry } from '../src/digest.mjs';
import { cli, commitAll, config, git, lockOf, makeRepo, matchRepo, numberRepo, ratchet, write } from './helpers.mjs';

const DIR = '.noback/deviations';
const on = (date) => ({ env: { NOBACK_TODAY: date } });
const ids = (repo) => (existsSync(join(repo, DIR)) ? readdirSync(join(repo, DIR)).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5)).sort() : []);
const recordOf = (repo, id) => JSON.parse(readFileSync(join(repo, DIR, `${id}.json`), 'utf8'));
const HOLLOW = 'on its end date nothing would be due back: what is measured now is not worse than where it started';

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
  assert.match(stderr, /there is nothing to accept\. If this change moved the lock, take the lock of the base again first \(git checkout <base> -- noback\.lock\.json\)/);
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
