import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { ROOT, cleanEnv, commitAll, makeRepo, write } from './helpers.mjs';

test('NB-14 replay: the script replays a history with the starter and counts each stop once', () => {
  const repo = makeRepo({ 'src/a.test.ts': "it('one', () => {});\n" });
  write(repo, 'src/b.ts', 'export const b = 1;\n');
  commitAll(repo, 'the commit the starter is written at');
  write(repo, 'src/b.ts', '// @ts-ignore\nexport const b = 1;\n');
  commitAll(repo, 'a silenced warning');
  write(repo, 'src/c.ts', 'export const c = 1;\n');
  commitAll(repo, 'nothing a ratchet counts');
  write(repo, 'src/b.ts', 'export const b = 1;\n');
  commitAll(repo, 'the warning is gone');
  write(repo, 'src/a.test.ts', "it.skip('one', () => {});\n");
  commitAll(repo, 'a test switched off');
  const done = spawnSync(process.execPath, [join(ROOT, 'scripts', 'replay.mjs'), repo], { encoding: 'utf8', env: cleanEnv() });
  assert.equal(done.status, 0, done.stderr);
  const rows = done.stdout.trim().split('\n').map((text) => JSON.parse(text));
  assert.deepEqual(rows.at(-1), { done: 4, errors: 0, stopped: 2 });
  assert.deepEqual(rows.filter((row) => row.slipped).map((row) => Object.keys(row.slipped)), [['suppressions'], ['skipped-tests', 'tests']]);
  assert.equal(rows.filter((row) => row.improved).length, 1);
});

test('NB-14 replay: the script stops before it touches a repository that already uses Noback', () => {
  const repo = makeRepo({ 'src/a.ts': 'export const a = 1;\n', 'noback.json': '{ "version": 1, "ratchets": {} }\n' });
  write(repo, 'src/b.ts', 'export const b = 1;\n');
  commitAll(repo, 'second');
  write(repo, 'src/c.ts', 'export const c = 1;\n');
  const head = commitAll(repo, 'third');
  const done = spawnSync(process.execPath, [join(ROOT, 'scripts', 'replay.mjs'), repo], { encoding: 'utf8', env: cleanEnv() });
  assert.equal(done.status, 2);
  assert.match(done.stderr, /this repository already uses Noback \(it tracks noback\.json, its lock or \.noback\)/);
  const git = (...args) => spawnSync('git', args, { cwd: repo, encoding: 'utf8' }).stdout.trim();
  assert.deepEqual([git('status', '--short'), git('rev-parse', 'HEAD')], ['', head.trim()]);
});
