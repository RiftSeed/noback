import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, lockOf, makeRepo, numberRepo, write, ratchet } from './helpers.mjs';

const DIR = '.noback/deviations';
const records = (repo) => {
  const names = readdirSync(join(repo, DIR)).filter((name) => name.endsWith('.json')).sort();
  return names.map((name) => JSON.parse(readFileSync(join(repo, DIR, name), 'utf8')));
};
const lockOfRepo = (repo) => JSON.parse(readFileSync(join(repo, 'noback.lock.json'), 'utf8')).ratchets;
const REASON = 'accepted for the migration';

test('NB-19 deviate: writes a complete record and sets the lock to the measured value', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  const { status } = cli(repo, ['deviate', 'n', '--why', REASON, '--until', '2099-01-01', '--refs', 'REQ-1,REQ-2']);
  assert.equal(status, 0);
  const [record] = records(repo);
  assert.deepEqual(Object.keys(record).sort(), ['at', 'by', 'covers', 'from', 'id', 'ratchet', 'refs', 'renews', 'repo', 'to', 'until', 'values', 'version', 'why']);
  assert.equal(record.renews, null);
  assert.equal(record.values, 'whole', 'with an end date both values are kept whole');
  assert.equal(record.version, 1);
  assert.equal(record.ratchet, 'n');
  assert.equal(record.from, 3);
  assert.equal(record.to, 5);
  assert.deepEqual(record.covers.map((entry) => entry.item), ['lock:n']);
  assert.deepEqual(record.refs, ['REQ-1', 'REQ-2']);
  assert.equal(record.until, '2099-01-01');
  assert.equal(record.why, REASON);
  assert.equal(record.by, 'Test Dev <dev@example.com>');
  assert.match(record.at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/);
  assert.equal(lockOfRepo(repo).n, 5);
});

test('NB-19 deviate: until and refs are optional', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON]).status, 0);
  const [record] = records(repo);
  assert.equal(record.until, null);
  assert.deepEqual(record.refs, []);
});

test('NB-19 deviate: --why is mandatory and needs at least 10 characters', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  assert.equal(cli(repo, ['deviate', 'n']).status, 2);
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'too short']).status, 2);
  assert.equal(cli(repo, ['deviate', 'n', '--why', '0123456789']).status, 0);
});

test('NB-19 deviate: an unknown ratchet, a bad date or a measure error writes nothing', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  assert.equal(cli(repo, ['deviate', 'nope', '--why', REASON]).status, 2);
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON, '--until', '2026-13-45']).status, 2);
  assert.equal(cli(repo, ['deviate', '--why', REASON]).status, 2);
  assert.equal(lockOfRepo(repo).n, 3);
  assert.throws(() => readdirSync(join(repo, DIR)));
});

const removedRatchetRepo = () => {
  const repo = makeRepo({
    'value.txt': '3\n',
    'scripts/measure/x.mjs': 'one\n',
    'noback.json': config(
      {
        n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }),
        t: ratchet({ type: 'number', better: 'lower', run: 'echo 1' }),
      },
      { judge: ['scripts/measure/**', 'value.txt'] },
    ),
    'noback.lock.json': lockOf({ n: 3, t: 1 }),
  });
  write(repo, 'noback.json', config(
    { n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt', timeout: 9 }) },
    { judge: ['scripts/measure/**'] },
  ));
  write(repo, 'scripts/measure/x.mjs', 'two\n');
  return repo;
};

test('NB-20 deviate --judge: one record covers every loosening that is not a lock entry', () => {
  const repo = removedRatchetRepo();
  write(repo, 'noback.lock.json', lockOf({ n: 9 }));
  const { status } = cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'restructure of the measures']);
  assert.equal(status, 0);
  const all = records(repo);
  assert.equal(all.length, 1);
  assert.deepEqual(
    all[0].covers.map((entry) => entry.item),
    ['judge', 'judge:scripts/measure/x.mjs', 'ratchet-changed:n', 'ratchet-removed:t'],
  );
  assert.equal(all[0].ratchet, null);
  assert.equal(all[0].why, 'restructure of the measures');
});

test('NB-20 deviate --judge: the record makes check --base pass', () => {
  const repo = removedRatchetRepo();
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 1);
  assert.equal(cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'restructure of the measures']).status, 0);
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 0, stdout);
  assert.match(stdout, /covered by/);
});

test('NB-20 deviate --judge: needs a base, a reason and at least one loosening', () => {
  const repo = numberRepo();
  assert.equal(cli(repo, ['deviate', '--judge', '--why', 'restructure of the measures']).status, 2);
  assert.equal(cli(repo, ['deviate', '--judge', '--base', 'main']).status, 2);
  const clean = cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'restructure of the measures']);
  assert.equal(clean.status, 2);
  assert.match(clean.stderr, /no loosening/);
});

test('NB-21 covered: a new record listing the lock entry makes the loosening pass', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  cli(repo, ['deviate', 'n', '--why', REASON]);
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 0, stdout);
  assert.match(stdout, /loosening lock:n covered by/);
});

test('NB-21 covered: a record for another entry does not cover this one', () => {
  const repo = makeRepo({
    'value.txt': '3\n',
    'noback.json': config({
      a: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }),
      b: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }),
    }),
    'noback.lock.json': lockOf({ a: 3, b: 3 }),
  });
  write(repo, 'value.txt', '5\n');
  cli(repo, ['deviate', 'a', '--why', REASON]);
  write(repo, 'noback.lock.json', lockOf({ a: 5, b: 5 }));
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 1);
  assert.match(stdout, /loosening not covered: lock:b/);
  assert.match(stdout, /loosening lock:a covered by/);
});

test('NB-21 covered: a record that already exists in the base covers nothing new', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  cli(repo, ['deviate', 'n', '--why', REASON]);
  commitAll(repo, 'accept the first loosening');
  write(repo, 'value.txt', '8\n');
  write(repo, 'noback.lock.json', lockOf({ n: 8 }));
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 1);
  assert.match(stdout, /loosening not covered: lock:n/);
});

test('NB-22 expiry: a lapsed deviation whose ratchet is still worse breaks it and names the record', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  cli(repo, ['deviate', 'n', '--why', REASON, '--until', '2026-01-01'], { env: { NOBACK_TODAY: '2025-12-01' } });
  const [record] = records(repo);
  const early = cli(repo, ['check'], { env: { NOBACK_TODAY: '2026-01-01' } });
  assert.equal(early.status, 0, 'the last day still counts');
  const late = cli(repo, ['check'], { env: { NOBACK_TODAY: '2026-01-02' } });
  assert.equal(late.status, 1);
  assert.match(late.stdout, new RegExp(`deviation ${record.id} expired on 2026-01-01`));
  assert.match(late.stdout, /bring the value back to 3/);
});

test('NB-22 expiry: a lapsed deviation is harmless once the value is back', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  cli(repo, ['deviate', 'n', '--why', REASON, '--until', '2026-01-01']);
  write(repo, 'value.txt', '3\n');
  assert.equal(cli(repo, ['check'], { env: { NOBACK_TODAY: '2030-01-01' } }).status, 0);
});

test('NB-22 expiry: a deviation without until never lapses and a bad date is an error', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  cli(repo, ['deviate', 'n', '--why', REASON]);
  assert.equal(cli(repo, ['check'], { env: { NOBACK_TODAY: '2999-01-01' } }).status, 0);
  assert.equal(cli(repo, ['check'], { env: { NOBACK_TODAY: 'yesterday' } }).status, 2);
});
