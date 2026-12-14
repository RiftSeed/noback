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

test('NB-31 symlink: a broken link or a link outside the repository is an error that names the way out', () => {
  const cases = { slipped: '../nothing-here', outside: '/etc/hostname', 'outside directory': '/etc' };
  for (const [name, target] of Object.entries(cases)) {
    const repo = matchRepo({ 'src/a.ts': 'x\n', 'other/b.ts': 'x\n' }, 'TODO', ['src/**'], 0);
    symlinkSync(target, join(repo, 'src/l.ts'));
    commitAll(repo, name);
    const { status, stderr } = againstMain(repo);
    assert.equal(status, 2, `${name}: ${stderr}`);
    assert.match(stderr, /src\/l\.ts .*: fix the link, or narrow the "in" globs of this ratchet/, name);
  }
});

test('NB-31 symlink: a link to a directory of the repository is named, not searched, and its files count once', () => {
  const repo = matchRepo({ 'src/a.ts': 'TODO\n', 'other/b.ts': 'TODO\nTODO\n' }, 'TODO', ['src/**', 'other/**'], 3);
  write(repo, 'noback.json', config({ t: matchRatchet('TODO', ['src/**', 'other/**'], { type: 'counts' }) }));
  write(repo, 'noback.lock.json', lockOf({ t: { 'src/a.ts': 1, 'other/b.ts': 2 } }));
  symlinkSync('../other', join(repo, 'src/shared'));
  commitAll(repo, 'a link to a directory');
  const human = cli(repo, ['check']);
  assert.equal(human.status, 0, human.stdout + human.stderr);
  assert.match(human.stdout, /\nnote {2}t: link to a directory not searched: src\/shared \(its files count under their own paths\)\n/);
  const report = JSON.parse(cli(repo, ['check', '--json']).stdout);
  assert.deepEqual(report.ratchets.t.not_searched, ['src/shared']);
  assert.deepEqual(report.ratchets.t.measured, { 'other/b.ts': 2, 'src/a.ts': 1 });
});

test('NB-31 symlink: links to directories alone are not files, so a glob that reaches only them measured nothing', () => {
  const repo = matchRepo({ 'other/b.ts': 'TODO\n' }, 'TODO', ['other/**'], 1);
  write(repo, 'noback.json', config({ t: matchRatchet('TODO', ['src/**']) }));
  mkdirSync(join(repo, 'src'));
  symlinkSync('../other', join(repo, 'src/shared'));
  commitAll(repo, 'only a link');
  const { status, stderr } = cli(repo, ['check']);
  assert.equal(status, 2, stderr);
  assert.match(stderr, /no file/);
});

test('NB-31 symlink: ratchets that left out the same links share one note', () => {
  const repo = matchRepo({ 'src/a.ts': 'TODO\n', 'other/b.ts': 'x\n', 'more/c.ts': 'x\n' }, 'TODO', ['src/**'], 1);
  write(repo, 'noback.json', config({ t: matchRatchet('TODO', ['src/**']), u: matchRatchet('FIXME', ['src/**']) }));
  write(repo, 'noback.lock.json', lockOf({ t: 1, u: 0 }));
  symlinkSync('../other', join(repo, 'src/one'));
  symlinkSync('../more', join(repo, 'src/two'));
  commitAll(repo, 'two links, two ratchets');
  const { status, stdout } = cli(repo, ['check']);
  assert.equal(status, 0, stdout);
  assert.equal(stdout.match(/^note /gm).length, 1, stdout);
  assert.match(stdout, /\nnote {2}t, u: 2 links to directories not searched: src\/one, src\/two \(their files count under their own paths\)\n/);
});
