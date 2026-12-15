import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, numberRepo, ratchet, tmp, write } from './helpers.mjs';

const JUDGE_LINE = 'judge: working tree (a change can edit its own judge here: in CI every change is checked with --base)';

function featureRepo() {
  const repo = numberRepo({ value: 3, lock: 3 });
  // NB-45: in CI a base in mode record names a code owner of the records.
  write(repo, '.github/CODEOWNERS', '/.noback/ @owner\n');
  commitAll(repo, 'owners');
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'other.txt', 'work\n');
  commitAll(repo, 'work');
  return repo;
}

test('NB-32 ci: CI=true with no base is an error', () => {
  const { status, stderr } = cli(featureRepo(), ['check'], { env: { CI: 'true' } });
  assert.equal(status, 2);
  assert.match(stderr, /CI/);
});

test('NB-32 ci: CI=true with a base that resolves to HEAD is an error', () => {
  const repo = featureRepo();
  assert.equal(cli(repo, ['check', '--base', 'HEAD'], { env: { CI: 'true' } }).status, 2);
  assert.equal(cli(repo, ['check', '--base', 'feature'], { env: { CI: '1' } }).status, 2);
});

test('NB-32 ci: a real base under CI=true is accepted', () => {
  const repo = featureRepo();
  assert.equal(cli(repo, ['check', '--base', 'main'], { env: { CI: 'true' } }).status, 0);
  git(repo, 'update-ref', 'refs/remotes/origin/main', 'main');
  assert.equal(cli(repo, ['check'], { env: { CI: 'true', GITHUB_BASE_REF: 'main' } }).status, 0);
});

test('NB-32 ci: --no-base allows it, and only for check without --base', () => {
  const repo = featureRepo();
  const { status, stdout } = cli(repo, ['check', '--no-base'], { env: { CI: 'true' } });
  assert.equal(status, 0);
  assert.equal(stdout.split('\n')[0], JUDGE_LINE);
  assert.equal(cli(repo, ['check', '--no-base', '--base', 'main']).status, 2);
  assert.equal(cli(repo, ['tighten', '--no-base']).status, 2);
});

test('NB-32 ci: an empty or false CI does not count, and a missing CI allows local use without a base', () => {
  const repo = featureRepo();
  assert.equal(cli(repo, ['check'], { env: { CI: '' } }).status, 0);
  assert.equal(cli(repo, ['check'], { env: { CI: 'false' } }).status, 0);
  assert.equal(cli(repo, ['check']).status, 0);
});

test('NB-32 judge: a working tree judge is said so on the first line and in the report', () => {
  const repo = featureRepo();
  const human = cli(repo, ['check']);
  assert.equal(human.stdout.split('\n')[0], JUDGE_LINE);
  const report = JSON.parse(cli(repo, ['check', '--json']).stdout);
  assert.equal(report.judge, 'working-tree');
});

test('NB-32 judge: the step summary of a check without a base says that the working tree judged', () => {
  const repo = featureRepo();
  const summary = join(tmp(), 'summary.md');
  assert.equal(cli(repo, ['check', '--no-base'], { env: { CI: 'true', GITHUB_STEP_SUMMARY: summary } }).status, 0);
  assert.match(readFileSync(summary, 'utf8'), /\n- judged by the working tree, with no base: a change to the rules, the lock or the records is not checked in this run\n/);
  const based = join(tmp(), 'summary.md');
  assert.equal(cli(repo, ['check', '--base', 'main'], { env: { CI: 'true', GITHUB_STEP_SUMMARY: based } }).status, 0);
  assert.doesNotMatch(readFileSync(based, 'utf8'), /judged by the working tree/);
});

test('NB-32 judge: with a base the report names the full base commit and no judge line is printed', () => {
  const repo = featureRepo();
  const sha = git(repo, 'rev-parse', 'main');
  const report = JSON.parse(cli(repo, ['check', '--json', '--base', 'main']).stdout);
  assert.equal(report.judge, sha);
  assert.equal(sha.length, 40);
  assert.doesNotMatch(cli(repo, ['check', '--base', 'main']).stdout, /^judge:/m);
});

// First adoption: the base commit has no noback.json, so only the working tree can judge.
function adoptionRepo() {
  const repo = makeRepo({ 'value.txt': '3\n' });
  git(repo, 'checkout', '-q', '-b', 'adopt');
  write(repo, 'noback.json', config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) }));
  write(repo, 'noback.lock.json', lockOf({ n: 3 }));
  commitAll(repo, 'adopt noback');
  return repo;
}

test('NB-32 adoption: a base without noback.json makes the working tree the judge, said on the first line', () => {
  const repo = adoptionRepo();
  const human = cli(repo, ['check', '--base', 'main']);
  assert.equal(human.status, 0, human.stdout);
  assert.equal(human.stdout.split('\n')[0], 'judge: working tree (the base has no noback.json)');
});

test('NB-32 adoption: the report field judge says the working tree, not the base commit', () => {
  const repo = adoptionRepo();
  const report = JSON.parse(cli(repo, ['check', '--base', 'main', '--json']).stdout);
  assert.equal(report.judge, 'working-tree');
  assert.equal(report.base, git(repo, 'rev-parse', 'main'));
});

test('NB-32 adoption: in CI a base without noback.json is allowed and still says so', () => {
  const repo = adoptionRepo();
  const { status, stdout } = cli(repo, ['check', '--base', 'main'], { env: { CI: 'true' } });
  assert.equal(status, 0, stdout);
  assert.match(stdout.split('\n')[0], /^judge: working tree \(the base has no noback\.json\)/);
});

test('NB-32 judge: the step summary says that the working tree judged when the base has no noback.json, and says nothing of it when the base judged', () => {
  const repo = makeRepo({ 'notes.txt': 'before noback\n' });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'value.txt', '3\n');
  write(repo, 'noback.json', config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) }));
  write(repo, 'noback.lock.json', lockOf({ n: 3 }));
  write(repo, '.github/CODEOWNERS', '/.noback/ @owner\n');
  commitAll(repo, 'noback arrives');
  const LINE = '- judged by the working tree, with no base';
  const first = join(tmp(), 'summary.md');
  assert.equal(cli(repo, ['check', '--base', 'main'], { env: { CI: 'true', GITHUB_STEP_SUMMARY: first } }).status, 0);
  assert.ok(readFileSync(first, 'utf8').includes(LINE));
  git(repo, 'branch', '-q', '-f', 'main', 'feature');
  write(repo, 'notes.txt', 'after noback\n');
  commitAll(repo, 'a change judged by the base');
  const second = join(tmp(), 'summary.md');
  assert.equal(cli(repo, ['check', '--base', 'main'], { env: { CI: 'true', GITHUB_STEP_SUMMARY: second } }).status, 0);
  assert.ok(!readFileSync(second, 'utf8').includes(LINE));
});
