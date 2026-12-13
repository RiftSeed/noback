import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, write, wire } from './helpers.mjs';

const DIR = '.safetywire/deviations';
const REASON = 'accepted for the migration';
const sha = (text) => createHash('sha256').update(text).digest('hex');
const records = (repo) => readdirSync(join(repo, DIR)).filter((n) => n.endsWith('.json')).sort()
  .map((name) => ({ name, record: JSON.parse(readFileSync(join(repo, DIR, name), 'utf8')) }));
const againstMain = (repo, args = []) => cli(repo, ['check', '--base', 'main', ...args]);

const num = (extra = {}) => wire({ type: 'number', better: 'lower', run: 'cat value.txt', ...extra });
const withJudge = () => makeRepo({
  'value.txt': '3\n',
  'scripts/measure/n.mjs': 'one\n',
  'safetywire.json': config({ n: num(), t: num({ run: 'echo 1' }) }, { judge: ['scripts/measure/**'] }),
  'safetywire.lock.json': lockOf({ n: 3, t: 1 }),
});

test('SW-33 digest: deviate writes covers as item and SHA-256 of the canonical lock value', () => {
  const repo = makeRepo({
    'c.txt': '{"b": 2, "a": 1}\n',
    'safetywire.json': config({ c: wire({ type: 'counts', better: 'lower', run: 'cat c.txt' }), n: num() }),
    'safetywire.lock.json': lockOf({ c: { a: 1, b: 1 }, n: 3 }),
    'value.txt': '3\n',
  });
  assert.equal(cli(repo, ['deviate', 'c', '--why', REASON]).status, 0);
  const [{ record }] = records(repo);
  assert.deepEqual(record.covers, [{ item: 'lock:c', digest: sha('{"a":1,"b":2}') }]);
  write(repo, 'value.txt', '5\n');
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON]).status, 0);
  const second = records(repo).find((r) => r.record.wire === 'n').record;
  assert.deepEqual(second.covers, [{ item: 'lock:n', digest: sha('5') }]);
});

test('SW-33 digest: judge files are hashed over raw bytes and removed things are the literal absent', () => {
  const repo = withJudge();
  write(repo, 'scripts/measure/n.mjs', 'two\n');
  write(repo, 'scripts/measure/new.mjs', 'brand new\n');
  write(repo, 'safetywire.json', config({ n: num({ timeout: 9 }) }, { judge: ['scripts/**'], approval: { mode: 'record' } }));
  assert.equal(cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'restructure of the measures']).status, 0);
  const covers = Object.fromEntries(records(repo)[0].record.covers.map((c) => [c.item, c.digest]));
  assert.equal(covers['judge:scripts/measure/n.mjs'], sha('two\n'));
  assert.equal(covers['judge:scripts/measure/new.mjs'], sha('brand new\n'));
  assert.equal(covers['wire-removed:t'], 'absent');
  assert.equal(covers.judge, sha('["scripts/**"]'));
  assert.equal(againstMain(repo).status, 0);
  rmSync(join(repo, 'scripts/measure/new.mjs'));
  assert.equal(againstMain(repo).status, 0, 'a file that was never in the base is not a loosening once removed');
});

test('SW-33 digest: a deleted judge file is covered with absent and only while it stays deleted', () => {
  const repo = withJudge();
  rmSync(join(repo, 'scripts/measure/n.mjs'));
  cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'restructure of the measures']);
  const [{ record }] = records(repo);
  assert.deepEqual(record.covers, [{ item: 'judge:scripts/measure/n.mjs', digest: 'absent' }]);
  assert.equal(againstMain(repo).status, 0);
  write(repo, 'scripts/measure/n.mjs', 'it came back different\n');
  assert.equal(againstMain(repo).status, 1);
});

test('SW-33 covers: the lock is edited after deviate, the measure keeps up, and nothing is covered', () => {
  const repo = makeRepo({
    'value.txt': '3\n',
    'safetywire.json': config({ n: num() }),
    'safetywire.lock.json': lockOf({ n: 3 }),
  });
  write(repo, 'value.txt', '5\n');
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON]).status, 0);
  assert.equal(againstMain(repo).status, 0);
  write(repo, 'safetywire.lock.json', lockOf({ n: 999 }));
  write(repo, 'value.txt', '900\n');
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /lock:n/);
});

test('SW-33 covers: a judge script edited again after deviate --judge is no longer covered', () => {
  const repo = withJudge();
  write(repo, 'scripts/measure/n.mjs', 'accepted\n');
  assert.equal(cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'restructure of the measures']).status, 0);
  assert.equal(againstMain(repo).status, 0);
  write(repo, 'scripts/measure/n.mjs', 'accepted\nprocess.stdout.write("0")\n');
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /judge:scripts\/measure\/n\.mjs/);
});

test('SW-33 covers: a wire changed again after it was accepted is not covered', () => {
  const repo = withJudge();
  write(repo, 'safetywire.json', config({ n: num({ timeout: 9 }), t: num({ run: 'echo 1' }) }, { judge: ['scripts/measure/**'] }));
  cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'restructure of the measures']);
  assert.equal(againstMain(repo).status, 0);
  write(repo, 'safetywire.json', config({ n: num({ timeout: 9, run: 'echo 0' }), t: num({ run: 'echo 1' }) }, { judge: ['scripts/measure/**'] }));
  assert.equal(againstMain(repo).status, 1);
});

test('SW-33 covers: an entry that is a bare string is an invalid record and an error', () => {
  const repo = makeRepo({
    'value.txt': '5\n',
    'safetywire.json': config({ n: num() }),
    'safetywire.lock.json': lockOf({ n: 3 }),
  });
  cli(repo, ['deviate', 'n', '--why', REASON]);
  const [{ name, record }] = records(repo);
  write(repo, `${DIR}/${name}`, { ...record, covers: ['lock:n'] });
  assert.equal(againstMain(repo).status, 2);
});

function recordRepo({ rename = false } = {}) {
  const repo = makeRepo({
    'value.txt': '3\n',
    'safetywire.json': config({ n: num() }),
    'safetywire.lock.json': lockOf({ n: 3 }),
  });
  git(repo, 'checkout', '-q', '-b', 'accept');
  write(repo, 'value.txt', '5\n');
  cli(repo, ['deviate', 'n', '--why', REASON]);
  commitAll(repo, 'accept 5');
  git(repo, 'checkout', '-q', 'main');
  git(repo, 'merge', '-q', '--ff-only', 'accept');
  write(repo, 'value.txt', '3\n');
  write(repo, 'safetywire.lock.json', lockOf({ n: 3 }));
  if (rename) {
    const [{ name }] = records(repo);
    git(repo, 'mv', `${DIR}/${name}`, `${DIR}/renamed.json`);
  }
  commitAll(repo, 'tighten back to 3');
  git(repo, 'checkout', '-q', '-b', 'attack');
  write(repo, 'value.txt', '5\n');
  write(repo, 'safetywire.lock.json', lockOf({ n: 5 }));
  return repo;
}

test('SW-34 reuse: a merged record copied under a new name covers nothing and is named invalid', () => {
  const repo = recordRepo();
  const [{ name }] = records(repo);
  copyFileSync(join(repo, DIR, name), join(repo, DIR, 'copied-record.json'));
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /copied-record\.json/);
  assert.match(stdout, /invalid/);
  assert.match(stdout, /loosening not covered: lock:n/);
});

test('SW-34 reuse: a record whose id already exists in the base covers nothing', () => {
  const repo = recordRepo({ rename: true });
  const base = JSON.parse(git(repo, 'show', `main:${DIR}/renamed.json`));
  write(repo, `${DIR}/${base.id}.json`, base);
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1, stdout);
  assert.match(stdout, new RegExp(`${base.id}\\.json[^\\n]*already exists in the base`));
});

test('SW-34 reuse: a record that is new, named by its id and fresh still covers', () => {
  const repo = recordRepo();
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'a second and different decision']).status, 0);
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 0, stdout);
});

test('SW-34 reuse: the report lists the invalid records', () => {
  const repo = recordRepo();
  const [{ name }] = records(repo);
  copyFileSync(join(repo, DIR, name), join(repo, DIR, 'copied-record.json'));
  const report = JSON.parse(againstMain(repo, ['--json']).stdout);
  assert.deepEqual(report.invalid_records.map((r) => r.path), [`${DIR}/copied-record.json`]);
});
