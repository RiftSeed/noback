import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { validateConfig } from '../src/config.mjs';
import { showAt } from '../src/git.mjs';
import { cli, commitAll, config, git, lockOf, makeRepo, numberRepo, write, ratchet } from './helpers.mjs';

const num = (extra = {}) => ratchet({ type: 'number', better: 'lower', run: 'cat value.txt', ...extra });
const againstMain = (repo) => cli(repo, ['check', '--base', 'main']);

test('NB-10 strict: a configuration with no ratchets is an error', () => {
  assert.throws(() => validateConfig({ version: 1, ratchets: {} }), /no ratchets|at least one ratchet/);
  const repo = numberRepo();
  write(repo, 'noback.json', { version: 1, ratchets: {} });
  assert.equal(cli(repo, ['check']).status, 2);
});

test('NB-15 base: a path that does not exist at a valid commit is absent, not an error', () => {
  const repo = numberRepo();
  const commit = git(repo, 'rev-parse', 'HEAD');
  assert.equal(showAt(repo, commit, 'no/such/file'), null);
  assert.equal(showAt(repo, commit, 'value.txt').toString(), '3\n');
});

test('NB-15 base: a commit that cannot be read is an error, never an absent file', () => {
  const repo = numberRepo();
  assert.throws(() => showAt(repo, '1'.repeat(40), 'noback.json'), /git/);
  assert.equal(cli(repo, ['check', '--base', '1'.repeat(40)]).status, 2);
});

test('NB-15 base: a base whose tree object is unreadable is an error, not a base without a judge', () => {
  const repo = numberRepo({ value: 3, lock: 3 });
  git(repo, 'checkout', '-q', '-b', 'feature');
  const tree = git(repo, 'rev-parse', 'main^{tree}');
  write(repo, 'other.txt', 'a change that gives the head its own tree\n');
  commitAll(repo, 'head');
  rmSync(join(repo, '.git/objects', tree.slice(0, 2), tree.slice(2)));
  const { status, stderr } = againstMain(repo);
  assert.equal(status, 2, stderr);
});

test('NB-17 loosening: a ratchet in the base configuration with no base lock entry is an error', () => {
  const repo = makeRepo({
    'value.txt': '3\n',
    'noback.json': config({ n: num() }),
    'noback.lock.json': lockOf({}),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'noback.lock.json', lockOf({ n: 9 }));
  write(repo, 'value.txt', '9\n');
  commitAll(repo, 'lock it in the head');
  const { status, stderr } = againstMain(repo);
  assert.equal(status, 2, stderr);
  assert.match(stderr, /no lock entry/);
});

test('NB-20 deviate --judge: --until is not accepted', () => {
  const repo = numberRepo();
  write(repo, 'noback.json', config({ n: num({ timeout: 9 }) }));
  const refused = cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'restructure of the measures', '--until', '2099-01-01']);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /until/);
  assert.throws(() => readdirSync(join(repo, '.noback/deviations')));
});
