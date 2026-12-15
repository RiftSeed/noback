import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, write, ratchet } from './helpers.mjs';

const DIR = '.noback/deviations';
const REASON = 'accepted for the migration';
const sha = (text) => createHash('sha256').update(text).digest('hex');
const records = (repo) => readdirSync(join(repo, DIR)).filter((n) => n.endsWith('.json')).sort()
  .map((name) => ({ name, record: JSON.parse(readFileSync(join(repo, DIR, name), 'utf8')) }));
const againstMain = (repo, args = []) => cli(repo, ['check', '--base', 'main', ...args]);

const num = (extra = {}) => ratchet({ type: 'number', better: 'lower', run: 'cat value.txt', ...extra });
const withJudge = () => makeRepo({
  'value.txt': '3\n',
  'scripts/measure/n.mjs': 'one\n',
  'noback.json': config({ n: num(), t: num({ run: 'echo 1' }) }, { judge: ['scripts/measure/**'] }),
  'noback.lock.json': lockOf({ n: 3, t: 1 }),
});

test('NB-33 digest: deviate writes covers as item and SHA-256 of the canonical lock value', () => {
  const repo = makeRepo({
    'c.txt': '{"b": 2, "a": 1}\n',
    'noback.json': config({ c: ratchet({ type: 'counts', better: 'lower', run: 'cat c.txt' }), n: num() }),
    'noback.lock.json': lockOf({ c: { a: 1, b: 1 }, n: 3 }),
    'value.txt': '3\n',
  });
  assert.equal(cli(repo, ['deviate', 'c', '--why', REASON]).status, 0);
  const [{ record }] = records(repo);
  assert.deepEqual(record.covers, [{ item: 'lock:c', was: sha('{"a":1,"b":1}'), digest: sha('{"a":1,"b":2}') }]);
  write(repo, 'value.txt', '5\n');
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON]).status, 0);
  const second = records(repo).find((r) => r.record.ratchet === 'n').record;
  assert.deepEqual(second.covers, [{ item: 'lock:n', was: sha('3'), digest: sha('5') }]);
});

test('NB-33 digest: judge files are hashed over raw bytes and removed things are the literal absent', () => {
  const repo = withJudge();
  write(repo, 'scripts/measure/n.mjs', 'two\n');
  write(repo, 'scripts/measure/new.mjs', 'brand new\n');
  write(repo, 'noback.json', config({ n: num({ timeout: 9 }) }, { judge: ['scripts/**'], approval: { mode: 'record' } }));
  assert.equal(cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'restructure of the measures']).status, 0);
  const covers = Object.fromEntries(records(repo)[0].record.covers.map((c) => [c.item, c.digest]));
  assert.equal(covers['judge:scripts/measure/n.mjs'], sha('two\n'));
  assert.equal(covers['judge:scripts/measure/new.mjs'], sha('brand new\n'));
  assert.equal(covers['ratchet-removed:t'], 'absent');
  const was = Object.fromEntries(records(repo)[0].record.covers.map((c) => [c.item, c.was]));
  assert.equal(was['judge:scripts/measure/n.mjs'], sha('one\n'));
  assert.equal(was['judge:scripts/measure/new.mjs'], 'absent');
  assert.equal(was['ratchet-removed:t'], sha('{"better":"lower","match":null,"run":"echo 1","timeout":300,"type":"number"}'));
  assert.equal(was.judge, sha('["scripts/measure/**"]'));
  assert.equal(was['ratchet-changed:n'], sha('{"better":"lower","match":null,"run":"cat value.txt","timeout":300,"type":"number"}'));
  assert.equal(covers.judge, sha('["scripts/**"]'));
  assert.equal(againstMain(repo).status, 0);
  rmSync(join(repo, 'scripts/measure/new.mjs'));
  assert.equal(againstMain(repo).status, 0, 'a file that was never in the base is not a loosening once removed');
});

test('NB-33 digest: a deleted judge file is covered with absent and only while it stays deleted', () => {
  const repo = withJudge();
  rmSync(join(repo, 'scripts/measure/n.mjs'));
  cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'restructure of the measures']);
  const [{ record }] = records(repo);
  assert.deepEqual(record.covers, [{ item: 'judge:scripts/measure/n.mjs', was: sha('one\n'), digest: 'absent' }]);
  assert.equal(againstMain(repo).status, 0);
  write(repo, 'scripts/measure/n.mjs', 'it came back different\n');
  assert.equal(againstMain(repo).status, 1);
});

test('NB-33 covers: the lock is edited after deviate, the measure keeps up, and nothing is covered', () => {
  const repo = makeRepo({
    'value.txt': '3\n',
    'noback.json': config({ n: num() }),
    'noback.lock.json': lockOf({ n: 3 }),
  });
  write(repo, 'value.txt', '5\n');
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON]).status, 0);
  assert.equal(againstMain(repo).status, 0);
  write(repo, 'noback.lock.json', lockOf({ n: 999 }));
  write(repo, 'value.txt', '900\n');
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /lock:n/);
});

test('NB-33 covers: a judge script edited again after deviate --judge is no longer covered', () => {
  const repo = withJudge();
  write(repo, 'scripts/measure/n.mjs', 'accepted\n');
  assert.equal(cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'restructure of the measures']).status, 0);
  assert.equal(againstMain(repo).status, 0);
  write(repo, 'scripts/measure/n.mjs', 'accepted\nprocess.stdout.write("0")\n');
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /judge:scripts\/measure\/n\.mjs/);
});

test('NB-33 covers: a ratchet changed again after it was accepted is not covered', () => {
  const repo = withJudge();
  write(repo, 'noback.json', config({ n: num({ timeout: 9 }), t: num({ run: 'echo 1' }) }, { judge: ['scripts/measure/**'] }));
  cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'restructure of the measures']);
  assert.equal(againstMain(repo).status, 0);
  write(repo, 'noback.json', config({ n: num({ timeout: 9, run: 'echo 0' }), t: num({ run: 'echo 1' }) }, { judge: ['scripts/measure/**'] }));
  assert.equal(againstMain(repo).status, 1);
});

test('NB-33 covers: an entry that is a bare string is an invalid record and an error', () => {
  const repo = makeRepo({
    'value.txt': '5\n',
    'noback.json': config({ n: num() }),
    'noback.lock.json': lockOf({ n: 3 }),
  });
  cli(repo, ['deviate', 'n', '--why', REASON]);
  const [{ name, record }] = records(repo);
  write(repo, `${DIR}/${name}`, { ...record, covers: ['lock:n'] });
  assert.equal(againstMain(repo).status, 2);
});

function recordRepo({ rename = false } = {}) {
  const repo = makeRepo({
    'value.txt': '3\n',
    'noback.json': config({ n: num() }),
    'noback.lock.json': lockOf({ n: 3 }),
  });
  git(repo, 'checkout', '-q', '-b', 'accept');
  write(repo, 'value.txt', '5\n');
  cli(repo, ['deviate', 'n', '--why', REASON]);
  commitAll(repo, 'accept 5');
  git(repo, 'checkout', '-q', 'main');
  git(repo, 'merge', '-q', '--ff-only', 'accept');
  write(repo, 'value.txt', '3\n');
  write(repo, 'noback.lock.json', lockOf({ n: 3 }));
  if (rename) {
    const [{ name }] = records(repo);
    git(repo, 'mv', `${DIR}/${name}`, `${DIR}/renamed.json`);
  }
  commitAll(repo, 'tighten back to 3');
  git(repo, 'checkout', '-q', '-b', 'attack');
  write(repo, 'value.txt', '5\n');
  write(repo, 'noback.lock.json', lockOf({ n: 5 }));
  return repo;
}

test('NB-34 reuse: a merged record copied under a new name covers nothing and is named invalid', () => {
  const repo = recordRepo();
  const [{ name }] = records(repo);
  copyFileSync(join(repo, DIR, name), join(repo, DIR, 'copied-record.json'));
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /copied-record\.json/);
  assert.match(stdout, /invalid/);
  assert.match(stdout, /loosening not covered: lock:n/);
});

test('NB-34 reuse: a record whose id already exists in the base covers nothing', () => {
  const repo = recordRepo({ rename: true });
  const base = JSON.parse(git(repo, 'show', `main:${DIR}/renamed.json`));
  write(repo, `${DIR}/${base.id}.json`, base);
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1, stdout);
  assert.match(stdout, new RegExp(`${base.id}\\.json[^\\n]*already exists in the base`));
});

test('NB-34 reuse: a record that is new, named by its id and fresh still covers', () => {
  const repo = recordRepo();
  // The decision replaces the lock of the base (3), so deviate runs from it.
  write(repo, 'noback.lock.json', lockOf({ n: 3 }));
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'a second and different decision']).status, 0);
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 0, stdout);
});

test('NB-34 reuse: the report lists the invalid records', () => {
  const repo = recordRepo();
  const [{ name }] = records(repo);
  copyFileSync(join(repo, DIR, name), join(repo, DIR, 'copied-record.json'));
  const report = JSON.parse(againstMain(repo, ['--json']).stdout);
  assert.deepEqual(report.invalid_records.map((r) => r.path), [`${DIR}/copied-record.json`]);
});

test('NB-33 was: a record made on a branch for 3 to 10 covers nothing once the base holds 1', () => {
  const repo = makeRepo({
    'value.txt': '3\n',
    'noback.json': config({ n: num() }),
    'noback.lock.json': lockOf({ n: 3 }),
  });
  git(repo, 'checkout', '-q', '-b', 'old');
  write(repo, 'value.txt', '10\n');
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON]).status, 0);
  assert.equal(againstMain(repo).status, 0, 'against the base it was made for, it covers');
  commitAll(repo, 'accept 3 to 10 on an unmerged branch');
  git(repo, 'checkout', '-q', 'main');
  write(repo, 'value.txt', '1\n');
  write(repo, 'noback.lock.json', lockOf({ n: 1 }));
  commitAll(repo, 'main is tightened to 1');
  git(repo, 'checkout', '-q', '-b', 'attack');
  git(repo, 'checkout', 'old', '--', DIR);
  write(repo, 'value.txt', '10\n');
  write(repo, 'noback.lock.json', lockOf({ n: 10 }));
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /loosening not covered: lock:n/);
  assert.match(stdout, /covers nothing: the base no longer holds what this record replaced/);
  const report = JSON.parse(againstMain(repo, ['--json']).stdout);
  assert.equal(report.loosenings[0].refused[0].reason, 'the base no longer holds what this record replaced');
});

test('NB-33 was: an entry without was makes the record invalid', () => {
  const repo = makeRepo({ 'value.txt': '5\n', 'noback.json': config({ n: num() }), 'noback.lock.json': lockOf({ n: 3 }) });
  cli(repo, ['deviate', 'n', '--why', REASON]);
  const [{ name, record }] = records(repo);
  write(repo, `${DIR}/${name}`, { ...record, covers: record.covers.map(({ item, digest }) => ({ item, digest })) });
  const { status, stderr } = againstMain(repo);
  assert.equal(status, 2, stderr);
  assert.match(stderr, /item, was, digest/);
});

test('NB-33 was: a record whose was or digest was changed names which of them no longer holds', () => {
  const repo = makeRepo({ 'value.txt': '5\n', 'noback.json': config({ n: num() }), 'noback.lock.json': lockOf({ n: 3 }) });
  cli(repo, ['deviate', 'n', '--why', REASON]);
  const [{ name, record }] = records(repo);
  const edit = (patch) => write(repo, `${DIR}/${name}`, { ...record, covers: [{ ...record.covers[0], ...patch }] });
  edit({ was: sha('2') });
  assert.match(againstMain(repo).stdout, /covers nothing: the base no longer holds what this record replaced/);
  edit({ digest: sha('6') });
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1);
  assert.match(stdout, /covers nothing: the working tree no longer holds what this record accepted\n {8}delete it, take the lock of the base again \(git checkout <base> -- noback\.lock\.json\), then run noback deviate/);
});

test('NB-33 was: a judge file edited again on the base, so that the record replaced something else, covers nothing', () => {
  const repo = withJudge();
  git(repo, 'checkout', '-q', '-b', 'branch');
  write(repo, 'scripts/measure/n.mjs', 'accepted\n');
  assert.equal(cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'restructure of the measures']).status, 0);
  assert.equal(againstMain(repo).status, 0);
  commitAll(repo, 'accept the new script');
  git(repo, 'checkout', '-q', 'main');
  write(repo, 'scripts/measure/n.mjs', 'main moved on\n');
  commitAll(repo, 'main edits the script');
  git(repo, 'checkout', '-q', '-b', 'attack');
  git(repo, 'checkout', 'branch', '--', DIR);
  write(repo, 'scripts/measure/n.mjs', 'accepted\n');
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /covers nothing: the base no longer holds what this record replaced/);
});
