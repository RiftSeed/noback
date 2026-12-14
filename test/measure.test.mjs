import test from 'node:test';
import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import { DEFAULT_TIMEOUT_S, measureRatchet } from '../src/measure.mjs';
import { compileGlob } from '../src/glob.mjs';
import { makeRepo, posixOnly, ratchet } from './helpers.mjs';

test('NB-06 run: executes from the repository root and parses stdout', posixOnly, () => {
  const root = makeRepo({ 'a.txt': 'x\n' });
  const def = ratchet({ type: 'set', better: 'lower', run: 'pwd -P' });
  assert.deepEqual(measureRatchet('w', def, root), [realpathSync(root)]);
});

test('NB-06 run: a non-zero exit status is a measure error', posixOnly, () => {
  const root = makeRepo({ 'a.txt': 'x\n' });
  const def = ratchet({ type: 'number', better: 'lower', run: 'echo 1; exit 3' });
  assert.throws(() => measureRatchet('w', def, root), /status 3/);
});

test('NB-06 run: a timeout is a measure error and the default is 300 seconds', posixOnly, () => {
  const root = makeRepo({ 'a.txt': 'x\n' });
  const def = ratchet({ type: 'number', better: 'lower', run: 'exec sleep 5', timeout: 0.3 });
  const started = Date.now();
  assert.throws(() => measureRatchet('w', def, root), /timed out/);
  assert.ok(Date.now() - started < 4000, 'must stop at the timeout, not at the end of the command');
  assert.equal(DEFAULT_TIMEOUT_S, 300);
});

test('NB-06 run: output that does not parse is a measure error', () => {
  const root = makeRepo({ 'a.txt': 'x\n' });
  const def = ratchet({ type: 'number', better: 'lower', run: 'echo not-a-number' });
  assert.throws(() => measureRatchet('w', def, root), /ratchet "w"/);
});

const matchRepo = () => makeRepo({
  'src/a.js': 'TODO one TODO two\n',
  'src/deep/b.js': 'TODO\n',
  'src/c.txt': 'TODO\n',
  'lib/d.js': 'TODO\n',
  'src/bin.js': 'TODO\u0000TODO\n',
});

test('NB-07 match: globs support ** any depth, * in a segment and ? one char', () => {
  assert.ok(compileGlob('src/**').test('src/a/b/c.js'));
  assert.ok(compileGlob('**/*.js').test('top.js'));
  assert.ok(compileGlob('src/*.js').test('src/a.js'));
  assert.ok(!compileGlob('src/*.js').test('src/deep/a.js'));
  assert.ok(compileGlob('a?c').test('abc'));
  assert.ok(!compileGlob('a?c').test('a/c'));
  assert.ok(!compileGlob('a.c').test('abc'));
});

// src/bin.js holds a NUL byte: it is read as UTF-8 and again with the NUL removed, and the highest reading counts.
test('NB-07 match: counts ratchet yields one count per matching file', () => {
  const root = matchRepo();
  const def = ratchet({ type: 'counts', better: 'lower', match: { pattern: 'TODO', in: ['src/**/*.js'] } });
  assert.deepEqual(measureRatchet('w', def, root), { 'src/a.js': 2, 'src/bin.js': 2, 'src/deep/b.js': 1 });
});

test('NB-07 match: number ratchet yields the total', () => {
  const root = matchRepo();
  const def = ratchet({ type: 'number', better: 'lower', match: { pattern: 'TODO', in: ['src/**', 'lib/*'] } });
  assert.equal(measureRatchet('w', def, root), 7);
});

test('NB-07 match: untracked files are not searched and a NUL file is', async () => {
  const root = matchRepo();
  const { write } = await import('./helpers.mjs');
  write(root, 'src/untracked.js', 'TODO\n');
  const def = ratchet({ type: 'counts', better: 'lower', match: { pattern: 'TODO', in: ['src/**'] } });
  const counts = measureRatchet('w', def, root);
  assert.equal(counts['src/untracked.js'], undefined);
  assert.equal(counts['src/bin.js'], 2);
  assert.equal(counts['src/a.js'], 2);
});
