import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, matchRepo, matchRatchet, write } from './helpers.mjs';

const againstMain = (repo, args = []) => cli(repo, ['check', '--base', 'main', ...args]);
const measured = (repo) => JSON.parse(againstMain(repo, ['--json']).stdout).ratchets.t.measured;

test('NB-07 NUL: a NUL byte in the first bytes cannot hide extra matches', () => {
  const repo = matchRepo({ 'src/a.ts': 'TODO\n' }, 'TODO', ['src/**'], 1);
  write(repo, 'src/a.ts', '\u0000TODO\nTODO\nTODO\n');
  commitAll(repo, 'head');
  assert.equal(againstMain(repo).status, 1);
  assert.equal(measured(repo), 3);
});

test('NB-07 NUL: a file with NUL bytes in the middle and at the end is searched too', () => {
  const repo = matchRepo({ 'src/a.ts': 'TODO\n' }, 'TODO', ['src/**'], 1);
  write(repo, 'src/a.ts', `${'x'.repeat(20000)}\u0000TODO\nTODO\n\u0000`);
  commitAll(repo, 'head');
  assert.equal(againstMain(repo).status, 1);
});

test('NB-07 timeout: a catastrophic pattern is a measure error under the ratchet timeout', () => {
  const repo = matchRepo({ 'src/a.ts': `${'a'.repeat(40)}!\n` }, '(a+)+$', ['src/**'], 0, { timeout: 1 });
  const started = Date.now();
  const { status, stderr } = cli(repo, ['check']);
  assert.equal(status, 2, stderr);
  assert.match(stderr, /timed out/);
  assert.ok(Date.now() - started < 20000, 'the child process must be killed at the timeout');
});

test('NB-07 timeout: timeout is valid on a match ratchet and changing it is a loosening', () => {
  const repo = matchRepo({ 'src/a.ts': 'x\n' }, 'TODO', ['src/**'], 0, { timeout: 5 });
  assert.equal(againstMain(repo).status, 0);
  write(repo, 'noback.json', config({ t: matchRatchet('TODO', ['src/**'], { timeout: 50 }) }));
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1);
  assert.match(stdout, /ratchet-changed:t/);
});


const utf16le = (text, bom) => Buffer.from(`${bom ? '﻿' : ''}${text}`, 'utf16le');
const utf16be = (text, bom) => utf16le(text, bom).swap16();

// The files are written as bytes: helpers.write only takes text.
function encodedRepo(name, bytes, pattern = '@ts-ignore') {
  const repo = matchRepo({ 'src/ok.ts': 'x\n' }, pattern, ['src/**'], 0);
  writeFileSync(join(repo, name), bytes);
  commitAll(repo, 'encoded');
  return repo;
}

test('NB-07 encoding: a UTF-16LE file with a BOM is searched', () => {
  const repo = encodedRepo('src/a.ts', utf16le('// @ts-ignore\n// @ts-ignore\n', true));
  assert.equal(againstMain(repo).status, 1);
  assert.equal(measured(repo), 2);
});

test('NB-07 encoding: a UTF-16BE file with a BOM is searched', () => {
  const repo = encodedRepo('src/a.ts', utf16be('// @ts-ignore\n', true));
  assert.equal(againstMain(repo).status, 1);
  assert.equal(measured(repo), 1);
});

test('NB-07 encoding: a UTF-16LE file without a BOM is searched', () => {
  const repo = encodedRepo('src/a.ts', utf16le('// @ts-ignore\n', false));
  assert.equal(measured(repo), 1);
});

test('NB-07 encoding: a UTF-16BE file without a BOM is searched', () => {
  const repo = encodedRepo('src/a.ts', utf16be('// @ts-ignore\n', false));
  assert.equal(measured(repo), 1);
});

test('NB-07 encoding: a non-ASCII pattern matches UTF-8 text', () => {
  const repo = encodedRepo('src/a.ts', 'café über café\n', 'café');
  assert.equal(measured(repo), 2);
});

test('NB-07 encoding: invalid UTF-8 is searched without an error', () => {
  const repo = encodedRepo('src/a.ts', Buffer.concat([Buffer.from([0xff, 0xfe, 0x80]), Buffer.from('@ts-ignore\n')]));
  assert.equal(measured(repo), 1);
});

const GITLINK_SHA = '1234567890123456789012345678901234567890';
const addGitlink = (repo, path) => {
  git(repo, 'update-index', '--add', '--cacheinfo', `160000,${GITLINK_SHA},${path}`);
  git(repo, 'commit', '-q', '-m', 'add a submodule');
};

test('NB-07 files: a match whose globs reach no file is a measure error', () => {
  const repo = matchRepo({ 'src/a.ts': 'x\n' }, 'TODO', ['nothing/**'], 0);
  const { status, stderr } = cli(repo, ['check']);
  assert.equal(status, 2, stderr);
  assert.match(stderr, /ratchet "t": .*no file/);
});

test('NB-07 files: a submodule is not searched, and the output and the report name it', () => {
  const repo = matchRepo({ 'src/a.ts': 'TODO\n' }, 'TODO', ['src/**'], 1);
  addGitlink(repo, 'src/vendor');
  const human = againstMain(repo);
  assert.equal(human.status, 0, human.stdout);
  assert.match(human.stdout, /\nnote {2}t: submodule not searched: src\/vendor\n$/);
  const report = JSON.parse(againstMain(repo, ['--json']).stdout);
  assert.deepEqual(report.ratchets.t.not_searched, ['src/vendor']);
  assert.equal(report.ratchets.t.measured, 1);
});

test('NB-07 files: zero files is judged after the submodules are left out', () => {
  const repo = matchRepo({ 'other/a.ts': 'x\n' }, 'TODO', ['src/**'], 0);
  addGitlink(repo, 'src/vendor');
  const { status, stderr } = cli(repo, ['check']);
  assert.equal(status, 2, stderr);
  assert.match(stderr, /no file/);
});

test('NB-07 files: a ratchet without a submodule has an empty not_searched in the report', () => {
  const repo = matchRepo({ 'src/a.ts': 'x\n' }, 'TODO', ['src/**'], 0);
  const report = JSON.parse(againstMain(repo, ['--json']).stdout);
  assert.deepEqual(report.ratchets.t.not_searched, []);
  assert.doesNotMatch(againstMain(repo).stdout, /note/);
});
