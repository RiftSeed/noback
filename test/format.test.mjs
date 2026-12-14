import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, git, lockOf, numberRepo, write } from './helpers.mjs';

const DIR = '.noback/deviations';
const REASON = 'accepted for the migration';
const recordPath = (repo) => `${DIR}/${readdirSync(join(repo, DIR)).find((name) => name.endsWith('.json'))}`;
const readRecord = (repo) => JSON.parse(readFileSync(join(repo, recordPath(repo)), 'utf8'));

function accepted() {
  const repo = numberRepo({ value: 5, lock: 3 });
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON]).status, 0);
  return repo;
}

test('NB-19 format: a record states its format, and one without the field is read as format 1', () => {
  const repo = accepted();
  const { version, ...older } = readRecord(repo);
  assert.equal(version, 1);
  write(repo, recordPath(repo), older);
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 0, stdout);
  assert.match(stdout, /loosening lock:n covered by/);
});

test('NB-19 format: a record of a format this version does not know is an error, never a pass', () => {
  const repo = accepted();
  write(repo, recordPath(repo), { ...readRecord(repo), version: 2 });
  const { status, stderr } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 2);
  assert.match(stderr, /"version" is 2, and this noback reads version 1: use a newer noback/);
});

test('NB-13 lock: a lock left with a merge conflict says which file to take and what to run', () => {
  const repo = numberRepo({ value: 3, lock: 5 });
  git(repo, 'checkout', '-q', '-b', 'one');
  write(repo, 'noback.lock.json', lockOf({ n: 4 }));
  commitAll(repo, 'tighten to 4');
  git(repo, 'checkout', '-q', 'main');
  write(repo, 'noback.lock.json', lockOf({ n: 3 }));
  commitAll(repo, 'tighten to 3');
  git(repo, 'checkout', '-q', 'one');
  assert.throws(() => git(repo, 'merge', '-q', 'main'), 'the two locks conflict');
  for (const command of ['check', 'tighten']) {
    const { status, stderr } = cli(repo, [command]);
    assert.equal(status, 2, command);
    assert.match(stderr, /noback\.lock\.json holds a merge conflict: take the file of the base branch, the one this change is judged by \(git checkout <base branch> -- noback\.lock\.json\), then run noback tighten/);
  }
  // The way out the message names, followed to the end.
  git(repo, 'checkout', 'main', '--', 'noback.lock.json');
  assert.equal(cli(repo, ['tighten']).status, 0);
  commitAll(repo, 'merge main');
  const { status, stdout } = cli(repo, ['check', '--base', 'main', '--tight']);
  assert.equal(status, 0, stdout);
});

test('NB-15 base: a branch named like a short commit id is refused with the two ways to say it', () => {
  const repo = numberRepo();
  git(repo, 'branch', 'cafe1234');
  const { status, stderr } = cli(repo, ['check', '--base', 'cafe1234']);
  assert.equal(status, 2);
  assert.match(stderr, /the base "cafe1234" is ambiguous: it is refs\/heads\/cafe1234, and a name of hexadecimal characters could also be a short commit id; pass refs\/heads\/cafe1234 or the full SHA/);
  assert.equal(cli(repo, ['check', '--base', 'refs/heads/cafe1234']).status, 0);
});

test('NB-15 ancestor: the error names both causes, a branch behind its base and a rewritten history', () => {
  const repo = numberRepo();
  git(repo, 'checkout', '-q', '-b', 'feature');
  git(repo, 'checkout', '-q', 'main');
  write(repo, 'other.txt', 'x\n');
  commitAll(repo, 'main moves on');
  git(repo, 'checkout', '-q', 'feature');
  const { status, stderr } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 2);
  assert.match(stderr, /is not an ancestor of HEAD: the branch is behind its base \(merge the base first\), or its history was rewritten \(pass the commit the branch now starts from\)/);
});
