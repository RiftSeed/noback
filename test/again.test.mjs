import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, numberRepo, ratchet, write } from './helpers.mjs';

const DIR = '.noback/deviations';
const REASON = 'accepted for the migration';
const ids = (repo) => (existsSync(join(repo, DIR)) ? readdirSync(join(repo, DIR)).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5)).sort() : []);
const recordOf = (repo, id) => JSON.parse(readFileSync(join(repo, DIR, `${id}.json`), 'utf8'));
const on = (date) => ({ env: { NOBACK_TODAY: date } });

test('NB-21 covered: a decision taken twice on one branch covers the loosening, one step after the other', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON]).status, 0);
  write(repo, 'value.txt', '8\n');
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'and three more for the second part']).status, 0);
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 0, stdout);
  const [first, second] = ids(repo).sort((a, b) => recordOf(repo, a).to - recordOf(repo, b).to);
  assert.ok(stdout.includes(`✔ loosening lock:n covered by ${first}, then ${second}`), stdout);
  assert.equal(stdout.split('\n').filter((line) => line.startsWith('decision in this change')).length, 2);
  const report = JSON.parse(cli(repo, ['check', '--base', 'main', '--json']).stdout);
  assert.deepEqual(report.loosenings[0].records, [first, second]);
  assert.equal(report.loosenings[0].covered_by, second);
});

test('NB-33 chain: steps that do not join the base to the working tree cover nothing', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  cli(repo, ['deviate', 'n', '--why', REASON]);
  write(repo, 'value.txt', '8\n');
  cli(repo, ['deviate', 'n', '--why', 'and three more for the second part']);
  // The value moves on without a third decision: the chain ends at 8, the tree holds 9.
  write(repo, 'value.txt', '9\n');
  write(repo, 'noback.lock.json', lockOf({ n: 9 }));
  const gap = cli(repo, ['check', '--base', 'main']);
  assert.equal(gap.status, 1);
  assert.match(gap.stdout, /loosening not covered: lock:n/);
  // The first step removed: the second starts from a value the base does not hold.
  write(repo, 'value.txt', '8\n');
  write(repo, 'noback.lock.json', lockOf({ n: 8 }));
  const first = ids(repo).find((id) => recordOf(repo, id).to === 5);
  git(repo, 'clean', '-qf', '--', `${DIR}/${first}.json`);
  const cut = cli(repo, ['check', '--base', 'main']);
  assert.equal(cut.status, 1);
  assert.match(cut.stdout, /covers nothing: the base no longer holds what this record replaced/);
});

test('NB-19 deviate: with nothing worse than the lock there is nothing to accept, and nothing is written', () => {
  const repo = numberRepo({ value: 3, lock: 3 });
  const { status, stderr } = cli(repo, ['deviate', 'n', '--why', REASON]);
  assert.equal(status, 2);
  assert.match(stderr, /"n" is not worse than its lock, and no lapsed deviation holds it back: there is nothing to accept/);
  assert.deepEqual(ids(repo), []);
  const again = numberRepo({ value: 5, lock: 3 });
  assert.equal(cli(again, ['deviate', 'n', '--why', REASON]).status, 0);
  assert.equal(cli(again, ['deviate', 'n', '--why', REASON]).status, 2, 'the same decision twice');
  assert.equal(ids(again).length, 1);
});

test('NB-19 deviate: an end date in the past is refused, today is the last valid day', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  const past = cli(repo, ['deviate', 'n', '--why', REASON, '--until', '2026-05-31'], on('2026-06-01'));
  assert.equal(past.status, 2);
  assert.match(past.stderr, /--until 2026-05-31 is in the past: the deviation would lapse at once/);
  assert.deepEqual(ids(repo), []);
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON, '--until', '2026-06-01'], on('2026-06-01')).status, 0);
});

// A deviation until 1 March is in the base, and the value never came back.
function lapsedRepo() {
  const repo = numberRepo({ value: 5, lock: 3 });
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON, '--until', '2026-03-01'], on('2026-01-10')).status, 0);
  commitAll(repo, 'accept until March');
  return repo;
}

test('NB-22 renewal: a lapsed deviation is renewed with a new record, which says what it takes the place of', () => {
  const repo = lapsedRepo();
  const [old] = ids(repo);
  const lapsed = cli(repo, ['check', '--base', 'main'], on('2026-03-02'));
  assert.equal(lapsed.status, 1);
  // The command as printed would accept the value for good: the line under it says how to keep a date.
  assert.ok(lapsed.stdout.includes('  fix   Undo it. Or a person accepts it, on record: noback deviate n --why "..."\n        (add --until YYYY-MM-DD to set a new date: without it the value is accepted for good)\n'), lapsed.stdout);
  const made = cli(repo, ['deviate', 'n', '--why', 'the migration needs one more quarter', '--until', '2026-06-01'], on('2026-03-02'));
  assert.equal(made.status, 0, made.stderr);
  assert.ok(made.stdout.includes(`it takes the place of the lapsed ${old}`), made.stdout);
  const renewal = recordOf(repo, ids(repo).find((id) => id !== old));
  assert.equal(renewal.from, 5, 'a renewal starts from the lock, like any record: the first value stays due through `renews`');
  assert.equal(renewal.to, 5);
  const held = cli(repo, ['check', '--base', 'main'], on('2026-03-02'));
  assert.equal(held.status, 0, held.stdout);
  assert.match(held.stdout, /^decision in this change: \S+ on n, by Test Dev <dev@example\.com> \(name not verified\), in place of \S+, until 2026-06-01: the migration needs one more quarter$/m);
});

test('NB-22 renewal: when the renewal lapses too, the old value is due again', () => {
  const repo = lapsedRepo();
  const [first] = ids(repo);
  cli(repo, ['deviate', 'n', '--why', 'the migration needs one more quarter', '--until', '2026-06-01'], on('2026-03-02'));
  commitAll(repo, 'renew');
  const late = cli(repo, ['check', '--base', 'main'], on('2026-06-02'));
  assert.equal(late.status, 1);
  // The renewal answers for the record it took the place of: one line, and the first value.
  const renewal = ids(repo).find((id) => id !== first);
  assert.ok(late.stdout.includes(`deviation ${renewal} expired on 2026-06-01: bring the value back to 3`), late.stdout);
  assert.ok(!late.stdout.includes(`deviation ${first} expired`), late.stdout);
});

test('NB-22 renewal: in mode signed a renewal without a valid signature renews nothing', () => {
  const repo = lapsedRepo();
  write(repo, 'allowed_signers', 'dev@example.com namespaces="noback" ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIPlaceholderOfAKeyThatSignsNothing0000000000000\n');
  write(repo, 'noback.json', config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) }, { approval: { mode: 'signed', signers: 'allowed_signers' } }));
  commitAll(repo, 'signed from now on');
  // Written by hand as an agent would, under mode record, then the mode put back.
  write(repo, 'noback.json', config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) }));
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'the migration needs one more quarter'], on('2026-03-02')).status, 0);
  git(repo, 'checkout', '--', 'noback.json');
  const { status, stdout } = cli(repo, ['check', '--base', 'main'], on('2026-03-02'));
  assert.equal(status, 1, stdout);
  assert.match(stdout, /expired on 2026-03-01: bring the value back to 3/);
  assert.match(stdout, /is invalid and covers nothing: it has no valid signature/);
});

test('NB-23 signed: a change that leaves mode signed cannot approve itself with an unsigned record', () => {
  const repo = makeRepo({
    'value.txt': '3\n',
    allowed_signers: 'dev@example.com namespaces="noback" ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIPlaceholderOfAKeyThatSignsNothing0000000000000\n',
    'noback.json': config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) }, { approval: { mode: 'signed', signers: 'allowed_signers' } }),
    'noback.lock.json': lockOf({ n: 3 }),
  });
  write(repo, 'noback.json', config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) }, { approval: { mode: 'record' } }));
  write(repo, 'value.txt', '5\n');
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON]).status, 0, 'the working tree says record, so deviate writes');
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 1, 'the mode that counts is the one of the base');
  assert.match(stdout, /loosening not covered: approval/);
  assert.match(stdout, /loosening not covered: lock:n/);
});

test('NB-17 loosening: a change of type alone is named as such', () => {
  const repo = makeRepo({
    'noback.json': config({ n: ratchet({ type: 'number', better: 'lower', run: 'echo 1' }) }),
    'noback.lock.json': lockOf({ n: 1 }),
  });
  write(repo, 'noback.json', config({ n: ratchet({ type: 'set', better: 'lower', run: 'echo 1' }) }));
  write(repo, 'noback.lock.json', lockOf({ n: ['1'] }));
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 1);
  assert.match(stdout, /loosening not covered: ratchet-changed:n\n {2}ratchet "n" changed: type\n/);
});

test('NB-06 run: a measure killed by a signal is a measure error, whatever it printed', { skip: process.platform === 'win32' ? 'needs a POSIX shell' : false }, () => {
  const repo = makeRepo({
    'noback.json': config({ n: ratchet({ type: 'number', better: 'lower', run: 'echo 1; kill -9 $$' }) }),
    'noback.lock.json': lockOf({ n: 1 }),
  });
  const { status, stdout, stderr } = cli(repo, ['check']);
  assert.equal(status, 2, stdout);
  assert.match(stderr, /ratchet "n"/);
});

test('NB-14 init: an existing lock is not overwritten either', () => {
  const repo = makeRepo({ 'a.js': 'x\n', 'noback.lock.json': lockOf({ kept: 1 }) });
  const { status, stderr } = cli(repo, ['init']);
  assert.equal(status, 2);
  assert.match(stderr, /noback\.lock\.json already exists, init will not overwrite it/);
  assert.equal(existsSync(join(repo, 'noback.json')), false);
  assert.deepEqual(JSON.parse(readFileSync(join(repo, 'noback.lock.json'), 'utf8')), lockOf({ kept: 1 }));
});

test('NB-10 strict: a byte order mark in front of the configuration is not an error', () => {
  const repo = numberRepo();
  write(repo, 'noback.json', `﻿${readFileSync(join(repo, 'noback.json'), 'utf8')}`);
  assert.equal(cli(repo, ['check']).status, 0);
});

test('NB-40 messages: deviate before the first commit says to commit first', () => {
  const repo = makeRepo();
  write(repo, 'value.txt', '5\n');
  write(repo, 'noback.json', config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) }));
  write(repo, 'noback.lock.json', lockOf({ n: 3 }));
  const { status, stderr } = cli(repo, ['deviate', 'n', '--why', REASON]);
  assert.equal(status, 2);
  assert.match(stderr, /this repository has no commit yet: commit first, then record the decision/);
});
