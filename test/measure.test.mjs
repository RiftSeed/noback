import test from 'node:test';
import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import { DEFAULT_TIMEOUT_S, measureWire } from '../src/measure.mjs';
import { globToRegex } from '../src/glob.mjs';
import { makeRepo, wire } from './helpers.mjs';

test('SW-06 run: executes from the repository root and parses stdout', () => {
  const root = makeRepo({ 'a.txt': 'x\n' });
  const def = wire({ type: 'set', better: 'lower', run: 'pwd -P' });
  assert.deepEqual(measureWire('w', def, root), [realpathSync(root)]);
});

test('SW-06 run: a non-zero exit status is a measure error', () => {
  const root = makeRepo({ 'a.txt': 'x\n' });
  const def = wire({ type: 'number', better: 'lower', run: 'echo 1; exit 3' });
  assert.throws(() => measureWire('w', def, root), /status 3/);
});

test('SW-06 run: a timeout is a measure error and the default is 300 seconds', () => {
  const root = makeRepo({ 'a.txt': 'x\n' });
  const def = wire({ type: 'number', better: 'lower', run: 'exec sleep 5', timeout: 0.3 });
  const started = Date.now();
  assert.throws(() => measureWire('w', def, root), /timed out/);
  assert.ok(Date.now() - started < 4000, 'must stop at the timeout, not at the end of the command');
  assert.equal(DEFAULT_TIMEOUT_S, 300);
});

test('SW-06 run: output that does not parse is a measure error', () => {
  const root = makeRepo({ 'a.txt': 'x\n' });
  const def = wire({ type: 'number', better: 'lower', run: 'echo not-a-number' });
  assert.throws(() => measureWire('w', def, root), /wire "w"/);
});

const matchRepo = () => makeRepo({
  'src/a.js': 'TODO one TODO two\n',
  'src/deep/b.js': 'TODO\n',
  'src/c.txt': 'TODO\n',
  'lib/d.js': 'TODO\n',
  'src/bin.js': 'TODO\u0000TODO\n',
});

test('SW-07 match: globs support ** any depth, * in a segment and ? one char', () => {
  assert.ok(globToRegex('src/**').test('src/a/b/c.js'));
  assert.ok(globToRegex('**/*.js').test('top.js'));
  assert.ok(globToRegex('src/*.js').test('src/a.js'));
  assert.ok(!globToRegex('src/*.js').test('src/deep/a.js'));
  assert.ok(globToRegex('a?c').test('abc'));
  assert.ok(!globToRegex('a?c').test('a/c'));
  assert.ok(!globToRegex('a.c').test('abc'));
});

test('SW-07 match: counts wire yields one count per matching file', () => {
  const root = matchRepo();
  const def = wire({ type: 'counts', better: 'lower', match: { pattern: 'TODO', in: ['src/**/*.js'] } });
  assert.deepEqual(measureWire('w', def, root), { 'src/a.js': 2, 'src/bin.js': 2, 'src/deep/b.js': 1 });
});

test('SW-07 match: number wire yields the total', () => {
  const root = matchRepo();
  const def = wire({ type: 'number', better: 'lower', match: { pattern: 'TODO', in: ['src/**', 'lib/*'] } });
  assert.equal(measureWire('w', def, root), 7);
});

test('SW-07 match: untracked files are not searched and a NUL file is', async () => {
  const root = matchRepo();
  const { write } = await import('./helpers.mjs');
  write(root, 'src/untracked.js', 'TODO\n');
  const def = wire({ type: 'counts', better: 'lower', match: { pattern: 'TODO', in: ['src/**'] } });
  const counts = measureWire('w', def, root);
  assert.equal(counts['src/untracked.js'], undefined);
  assert.equal(counts['src/bin.js'], 2);
  assert.equal(counts['src/a.js'], 2);
});
