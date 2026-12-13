import test from 'node:test';
import assert from 'node:assert/strict';
import { cli, commitAll, git, numberRepo, write } from './helpers.mjs';

const JUDGE_LINE = 'judge: working tree (a change can edit its own judge here; use --base in CI)';

function featureRepo() {
  const repo = numberRepo({ value: 3, lock: 3 });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'other.txt', 'work\n');
  commitAll(repo, 'work');
  return repo;
}

test('SW-32 ci: CI=true with no base is an error', () => {
  const { status, stderr } = cli(featureRepo(), ['check'], { env: { CI: 'true' } });
  assert.equal(status, 2);
  assert.match(stderr, /CI/);
});

test('SW-32 ci: CI=true with a base that resolves to HEAD is an error', () => {
  const repo = featureRepo();
  assert.equal(cli(repo, ['check', '--base', 'HEAD'], { env: { CI: 'true' } }).status, 2);
  assert.equal(cli(repo, ['check', '--base', 'feature'], { env: { CI: '1' } }).status, 2);
});

test('SW-32 ci: a real base under CI=true is accepted', () => {
  const repo = featureRepo();
  assert.equal(cli(repo, ['check', '--base', 'main'], { env: { CI: 'true' } }).status, 0);
  git(repo, 'update-ref', 'refs/remotes/origin/main', 'main');
  assert.equal(cli(repo, ['check'], { env: { CI: 'true', GITHUB_BASE_REF: 'main' } }).status, 0);
});

test('SW-32 ci: --no-base allows it, and only for check without --base', () => {
  const repo = featureRepo();
  const { status, stdout } = cli(repo, ['check', '--no-base'], { env: { CI: 'true' } });
  assert.equal(status, 0);
  assert.equal(stdout.split('\n')[0], JUDGE_LINE);
  assert.equal(cli(repo, ['check', '--no-base', '--base', 'main']).status, 2);
  assert.equal(cli(repo, ['tighten', '--no-base']).status, 2);
});

test('SW-32 ci: an empty or false CI does not count, and a missing CI allows local use without a base', () => {
  const repo = featureRepo();
  assert.equal(cli(repo, ['check'], { env: { CI: '' } }).status, 0);
  assert.equal(cli(repo, ['check'], { env: { CI: 'false' } }).status, 0);
  assert.equal(cli(repo, ['check']).status, 0);
});

test('SW-32 judge: a working tree judge is said so on the first line and in the report', () => {
  const repo = featureRepo();
  const human = cli(repo, ['check']);
  assert.equal(human.stdout.split('\n')[0], JUDGE_LINE);
  const report = JSON.parse(cli(repo, ['check', '--json']).stdout);
  assert.equal(report.judge, 'working-tree');
});

test('SW-32 judge: with a base the report names the full base commit and no judge line is printed', () => {
  const repo = featureRepo();
  const sha = git(repo, 'rev-parse', 'main');
  const report = JSON.parse(cli(repo, ['check', '--json', '--base', 'main']).stdout);
  assert.equal(report.judge, sha);
  assert.equal(sha.length, 40);
  assert.doesNotMatch(cli(repo, ['check', '--base', 'main']).stdout, /^judge:/m);
});
