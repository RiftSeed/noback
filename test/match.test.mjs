import test from 'node:test';
import assert from 'node:assert/strict';
import { cli, commitAll, config, matchRepo, matchWire, write } from './helpers.mjs';

const againstMain = (repo, args = []) => cli(repo, ['check', '--base', 'main', ...args]);
const measured = (repo) => JSON.parse(againstMain(repo, ['--json']).stdout).wires.t.measured;

test('SW-07 NUL: a NUL byte in the first bytes cannot hide extra matches', () => {
  const repo = matchRepo({ 'src/a.ts': 'TODO\n' }, 'TODO', ['src/**'], 1);
  write(repo, 'src/a.ts', '\u0000TODO\nTODO\nTODO\n');
  commitAll(repo, 'head');
  assert.equal(againstMain(repo).status, 1);
  assert.equal(measured(repo), 3);
});

test('SW-07 NUL: a file with NUL bytes in the middle and at the end is searched too', () => {
  const repo = matchRepo({ 'src/a.ts': 'TODO\n' }, 'TODO', ['src/**'], 1);
  write(repo, 'src/a.ts', `${'x'.repeat(20000)}\u0000TODO\nTODO\n\u0000`);
  commitAll(repo, 'head');
  assert.equal(againstMain(repo).status, 1);
});

test('SW-07 timeout: a catastrophic pattern is a measure error under the wire timeout', () => {
  const repo = matchRepo({ 'src/a.ts': `${'a'.repeat(40)}!\n` }, '(a+)+$', ['src/**'], 0, { timeout: 1 });
  const started = Date.now();
  const { status, stderr } = cli(repo, ['check']);
  assert.equal(status, 2, stderr);
  assert.match(stderr, /timed out/);
  assert.ok(Date.now() - started < 20000, 'the child process must be killed at the timeout');
});

test('SW-07 timeout: timeout is valid on a match wire and changing it is a loosening', () => {
  const repo = matchRepo({ 'src/a.ts': 'x\n' }, 'TODO', ['src/**'], 0, { timeout: 5 });
  assert.equal(againstMain(repo).status, 0);
  write(repo, 'safetywire.json', config({ t: matchWire('TODO', ['src/**'], { timeout: 50 }) }));
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1);
  assert.match(stdout, /wire-changed:t/);
});

