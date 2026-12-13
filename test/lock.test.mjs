import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, lockOf, makeRepo, numberRepo, write, wire } from './helpers.mjs';

const lockText = (repo) => readFileSync(join(repo, 'safetywire.lock.json'), 'utf8');

test('SW-12 tighten: a better value becomes the new lock', () => {
  const repo = numberRepo({ value: 2, lock: 3 });
  assert.equal(cli(repo, ['tighten']).status, 0);
  assert.deepEqual(JSON.parse(lockText(repo)), { version: 1, wires: { n: 2 } });
});

test('SW-12 tighten: a worse wire is left untouched and the command exits 1', () => {
  const repo = makeRepo({
    'v.txt': '9\n',
    'safetywire.json': config({
      a: wire({ type: 'number', better: 'lower', run: 'cat v.txt' }),
      b: wire({ type: 'number', better: 'lower', run: 'echo 1' }),
    }),
    'safetywire.lock.json': lockOf({ a: 2, b: 5 }),
  });
  const { status, stdout } = cli(repo, ['tighten']);
  assert.equal(status, 1);
  assert.deepEqual(JSON.parse(lockText(repo)).wires, { a: 2, b: 1 });
  assert.match(stdout, /worse/);
});

test('SW-12 tighten: a wire with no lock entry is locked at its measured value', () => {
  const repo = numberRepo({ value: 7 });
  write(repo, 'safetywire.lock.json', lockOf({}));
  assert.equal(cli(repo, ['tighten']).status, 0);
  assert.deepEqual(JSON.parse(lockText(repo)).wires, { n: 7 });
  assert.equal(existsSync(join(repo, 'safetywire.lock.json')), true);
});

test('SW-12 tighten: a missing lock file is created', () => {
  const repo = makeRepo({
    'value.txt': '7\n',
    'safetywire.json': config({ n: wire({ type: 'number', better: 'lower', run: 'cat value.txt' }) }),
  });
  assert.equal(existsSync(join(repo, 'safetywire.lock.json')), false);
  assert.equal(cli(repo, ['tighten']).status, 0);
  assert.deepEqual(JSON.parse(lockText(repo)).wires, { n: 7 });
});

test('SW-13 lock file: sorted keys, sorted sets, two-space indentation, final newline', () => {
  const repo = makeRepo({
    'c.txt': '{"zeta": 1, "alpha": 2}\n',
    's.txt': 'pear\napple\n',
    'safetywire.json': config({
      s: wire({ type: 'set', better: 'lower', run: 'cat s.txt' }),
      c: wire({ type: 'counts', better: 'lower', run: 'cat c.txt' }),
    }),
  });
  cli(repo, ['tighten']);
  const expected = '{\n  "version": 1,\n  "wires": {\n    "c": {\n      "alpha": 2,\n      "zeta": 1\n    },\n'
    + '    "s": [\n      "apple",\n      "pear"\n    ]\n  }\n}\n';
  assert.equal(lockText(repo), expected);
});

test('SW-13 lock file: tighten twice yields identical bytes with no timestamp', () => {
  const repo = numberRepo({ value: 2, lock: 3 });
  cli(repo, ['tighten']);
  const first = lockText(repo);
  cli(repo, ['tighten']);
  assert.equal(lockText(repo), first);
  assert.doesNotMatch(first, /20\d\d-\d\d-\d\d/);
});

test('SW-14 init: writes a starter config with two match wires and locks them', () => {
  const repo = makeRepo({ 'src/a.js': '// eslint-disable-next-line\nit.skip("x")\n', 'src/test/a.test.js': 'it.skip("y")\n' });
  const { status } = cli(repo, ['init']);
  assert.equal(status, 0);
  const cfg = JSON.parse(readFileSync(join(repo, 'safetywire.json'), 'utf8'));
  const wires = Object.values(cfg.wires);
  assert.equal(wires.length, 2);
  assert.ok(wires.every((w) => w.match && !w.run && w.better === 'lower'));
  assert.deepEqual(Object.keys(cfg.wires).sort(), ['skipped-tests', 'suppressions']);
  const lock = JSON.parse(lockText(repo));
  assert.equal(lock.wires.suppressions['src/a.js'], 1);
  assert.ok(lock.wires['skipped-tests']);
});

test('SW-14 init: the starter files pass check straight away', () => {
  const repo = makeRepo({ 'src/a.js': 'let x = 1;\n' });
  assert.equal(cli(repo, ['init']).status, 0);
  assert.equal(cli(repo, ['check']).status, 0);
});

test('SW-14 init: refuses to overwrite an existing file', () => {
  const repo = numberRepo();
  const before = readFileSync(join(repo, 'safetywire.json'), 'utf8');
  const { status, stderr } = cli(repo, ['init']);
  assert.equal(status, 2);
  assert.match(stderr, /already exists/);
  assert.equal(readFileSync(join(repo, 'safetywire.json'), 'utf8'), before);
});

test('SW-14 init: both starter wires watch every tracked file', () => {
  const repo = makeRepo({ 'a.py': 'x = 1  # noqa\n' });
  cli(repo, ['init']);
  const cfg = JSON.parse(readFileSync(join(repo, 'safetywire.json'), 'utf8'));
  for (const def of Object.values(cfg.wires)) assert.deepEqual(def.match.in, ['**']);
  assert.equal(JSON.parse(lockText(repo)).wires.suppressions['a.py'], 1);
});

test('SW-14 init: keys are written in a human order while the lock stays sorted', () => {
  const repo = makeRepo({ 'a.js': 'x\n' });
  cli(repo, ['init']);
  const cfg = JSON.parse(readFileSync(join(repo, 'safetywire.json'), 'utf8'));
  assert.deepEqual(Object.keys(cfg), ['version', 'approval', 'judge', 'wires']);
  assert.deepEqual(Object.keys(cfg.wires.suppressions), ['type', 'better', 'match', 'why']);
  assert.deepEqual(Object.keys(cfg.wires.suppressions.match), ['pattern', 'in']);
  const lockKeys = Object.keys(JSON.parse(lockText(repo)).wires);
  assert.deepEqual(lockKeys, [...lockKeys].sort());
});

test('SW-14 init: the starter wires do not count their own configuration once it is committed', () => {
  const repo = makeRepo({ 'a.js': 'x\n' });
  assert.equal(cli(repo, ['init']).status, 0);
  commitAll(repo, 'add safetywire');
  const { status, stdout } = cli(repo, ['check']);
  assert.equal(status, 0, stdout);
});
