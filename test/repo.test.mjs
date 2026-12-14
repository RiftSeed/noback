import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, numberRepo, ratchet, tmp, write } from './helpers.mjs';

const DIR = '.noback/deviations';
const REASON = 'accepted for the migration';
const records = (repo) => readdirSync(join(repo, DIR))
  .filter((name) => name.endsWith('.json'))
  .map((name) => ({ name, record: JSON.parse(readFileSync(join(repo, DIR, name), 'utf8')) }));
const rootCommits = (repo) => git(repo, 'rev-list', '--max-parents=0', 'HEAD').split('\n').sort();
const againstMain = (repo) => cli(repo, ['check', '--base', 'main']);

// A repository with a second, unrelated root commit merged in.
function twoRootsRepo() {
  const repo = numberRepo({ value: 3, lock: 3 });
  git(repo, 'checkout', '-q', '--orphan', 'other');
  git(repo, 'rm', '-rfq', '.');
  write(repo, 'other.txt', 'x\n');
  commitAll(repo, 'a second root');
  git(repo, 'checkout', '-q', 'main');
  git(repo, 'merge', '-q', '--allow-unrelated-histories', '--no-edit', 'other');
  return repo;
}

test('NB-35 repo: deviate writes the SHA of the first commit', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON]).status, 0);
  const [{ record }] = records(repo);
  assert.equal(record.repo, git(repo, 'rev-list', '--max-parents=0', 'HEAD'));
  assert.match(record.repo, /^[0-9a-f]{40}$/);
});

test('NB-35 repo: with several root commits the lowest SHA is the identifier', () => {
  const repo = twoRootsRepo();
  assert.equal(rootCommits(repo).length, 2);
  write(repo, 'value.txt', '5\n');
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON]).status, 0);
  assert.equal(records(repo)[0].record.repo, rootCommits(repo)[0]);
});

test('NB-35 repo: deviate --judge writes it too', () => {
  const repo = numberRepo({ value: 3, lock: 3, extra: { judge: ['scripts/**'] } });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'scripts/x.mjs', 'x\n');
  commitAll(repo, 'judge file');
  assert.equal(cli(repo, ['deviate', '--judge', '--base', 'main', '--why', REASON]).status, 0);
  assert.equal(records(repo)[0].record.repo, git(repo, 'rev-list', '--max-parents=0', 'HEAD'));
});

test('NB-35 repo: a record of another repository covers nothing and is named invalid', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON]).status, 0);
  assert.equal(againstMain(repo).status, 0);
  const [{ name, record }] = records(repo);
  write(repo, `${DIR}/${name}`, { ...record, repo: 'f'.repeat(40) });
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /loosening not covered: lock:n/);
  assert.match(stdout, /deviation record .*\.json is invalid and covers nothing: .*repository/);
});

test('NB-35 repo: a record without repo is not a valid record', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON]).status, 0);
  const [{ name, record }] = records(repo);
  const { repo: _removed, ...without } = record;
  write(repo, `${DIR}/${name}`, without);
  assert.equal(againstMain(repo).status, 2);
});

// A shallow clone of a three-commit history, with the base one commit back.
function shallowClone() {
  const source = numberRepo({ value: 3, lock: 3 });
  write(source, 'a.txt', '1\n');
  commitAll(source, 'second');
  write(source, 'a.txt', '2\n');
  commitAll(source, 'third');
  const clone = join(tmp(), 'clone');
  git(source, 'clone', '-q', '--depth', '2', `file://${source}`, clone);
  git(clone, 'config', 'user.name', 'Test Dev');
  git(clone, 'config', 'user.email', 'dev@example.com');
  assert.equal(git(clone, 'rev-parse', '--is-shallow-repository'), 'true');
  return clone;
}

test('NB-35 shallow: deviate in a shallow clone is an error and writes nothing', () => {
  const clone = shallowClone();
  write(clone, 'value.txt', '5\n');
  const { status, stderr } = cli(clone, ['deviate', 'n', '--why', REASON]);
  assert.equal(status, 2, stderr);
  assert.match(stderr, /shallow/);
  assert.equal(readdirSync(clone).includes('.noback'), false);
});

test('NB-35 shallow: a new record has to be validated, which is an error in a shallow clone', () => {
  const clone = shallowClone();
  write(clone, `${DIR}/x.json`, {
    id: 'x', repo: 'a'.repeat(40), covers: [{ item: 'lock:n', was: 'w', digest: 'd' }], ratchet: 'n', from: 3, to: 5,
    why: REASON, refs: [], by: 'Test Dev <dev@example.com>', at: '2026-01-01T00:00:00.000Z', until: null,
  });
  const { status, stderr } = cli(clone, ['check', '--base', 'HEAD~1']);
  assert.equal(status, 2, stderr);
  assert.match(stderr, /shallow/);
});

test('NB-35 shallow: without a record to validate a shallow clone is checked as usual', () => {
  const clone = shallowClone();
  const { status, stdout } = cli(clone, ['check', '--base', 'HEAD~1']);
  assert.equal(status, 0, stdout);
});

// Another repository whose first commit sorts below the one of `target`.
// A repository and a foreign one whose first commit sorts lower. Both first commits are random, so
// one pair in two fits: the search ends, where a fixed target with a low first commit would not.
function repoAndForeign() {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const [target, other] = [0, 1].map(() => makeRepo({
      'value.txt': '3\n', 'seed.txt': `${attempt} ${Math.random()}\n`,
      'noback.json': config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) }),
      'noback.lock.json': lockOf({ n: 3 }),
    }));
    const rootOf = (dir) => git(dir, 'rev-list', '--max-parents=0', 'HEAD');
    if (rootOf(other) < rootOf(target)) return { repo: target, foreign: other };
  }
  throw new Error('no foreign repository with a lower root was found');
}

test('NB-35 repo: merging the history of another repository does not make its records valid', () => {
  const { repo, foreign } = repoAndForeign();
  write(foreign, 'value.txt', '5\n');
  assert.equal(cli(foreign, ['deviate', 'n', '--why', REASON]).status, 0);
  const [{ name, record }] = records(foreign);
  assert.ok(record.repo < git(repo, 'rev-list', '--max-parents=0', 'HEAD'), 'the foreign root sorts lower');
  git(repo, 'checkout', '-q', '-b', 'attack');
  git(repo, 'fetch', '-q', foreign, 'HEAD');
  git(repo, 'merge', '-q', '--allow-unrelated-histories', '-s', 'ours', '--no-edit', 'FETCH_HEAD');
  assert.equal(git(repo, 'rev-list', '--max-parents=0', 'HEAD').split('\n').sort()[0], record.repo, 'the merge lowers the lowest root');
  write(repo, 'value.txt', '5\n');
  write(repo, 'noback.lock.json', JSON.stringify({ version: 1, ratchets: { n: 5 } }));
  write(repo, `${DIR}/${name}`, record);
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /loosening not covered: lock:n/);
  assert.match(stdout, /is invalid and covers nothing: .*repository/);
});

test('NB-35 repo: a record written for any first commit of the base is accepted', () => {
  const repo = twoRootsRepo();
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'value.txt', '5\n');
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON]).status, 0);
  const [{ name, record }] = records(repo);
  const [lowest, highest] = rootCommits(repo);
  assert.equal(record.repo, lowest);
  write(repo, `${DIR}/${name}`, { ...record, repo: highest });
  assert.equal(againstMain(repo).status, 0);
});
