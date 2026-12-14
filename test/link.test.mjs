import test from 'node:test';
import assert from 'node:assert/strict';
import { symlinkSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, matchRepo, matchRatchet, write } from './helpers.mjs';

const againstMain = (repo, args = []) => cli(repo, ['check', '--base', 'main', ...args]);
const measured = (repo) => JSON.parse(againstMain(repo, ['--json']).stdout).ratchets.t.measured;

test('NB-31 symlink: a file moved behind a link is read through and counted under the link path', () => {
  const repo = matchRepo({ 'src/a.ts': 'TODO\n' }, 'TODO', ['src/**'], 1);
  git(repo, 'rm', '-q', 'src/a.ts');
  write(repo, 'other/a.ts', 'TODO\nTODO\nTODO\n');
  mkdirSync(join(repo, 'src'));
  symlinkSync('../other/a.ts', join(repo, 'src/a.ts'));
  commitAll(repo, 'move behind a link');
  assert.equal(againstMain(repo).status, 1);
  assert.equal(measured(repo), 3);
});

test('NB-31 symlink: counts are reported under the link path', () => {
  const repo = matchRepo({ 'other/a.ts': 'TODO\n' }, 'TODO', ['src/**'], 0);
  write(repo, 'noback.json', config({ t: matchRatchet('TODO', ['src/**'], { type: 'counts' }) }));
  write(repo, 'noback.lock.json', lockOf({ t: {} }));
  mkdirSync(join(repo, 'src'));
  symlinkSync('../other/a.ts', join(repo, 'src/a.ts'));
  commitAll(repo, 'link');
  const { stdout } = cli(repo, ['check', '--json']);
  assert.deepEqual(JSON.parse(stdout).ratchets.t.measured, { 'src/a.ts': 1 });
});

test('NB-31 symlink: a link to a directory, a broken link or a link outside the repository is an error', () => {
  const cases = { directory: '../other', slipped: '../nothing-here', outside: '/etc/hostname' };
  for (const [name, target] of Object.entries(cases)) {
    const repo = matchRepo({ 'src/a.ts': 'x\n', 'other/b.ts': 'x\n' }, 'TODO', ['src/**'], 0);
    symlinkSync(target, join(repo, 'src/l.ts'));
    commitAll(repo, name);
    const { status, stderr } = againstMain(repo);
    assert.equal(status, 2, `${name}: ${stderr}`);
  }
});
