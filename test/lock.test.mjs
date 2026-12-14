import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, numberRepo, write, ratchet } from './helpers.mjs';

const lockText = (repo) => readFileSync(join(repo, 'noback.lock.json'), 'utf8');

test('NB-12 tighten: a better value becomes the new lock', () => {
  const repo = numberRepo({ value: 2, lock: 3 });
  assert.equal(cli(repo, ['tighten']).status, 0);
  assert.deepEqual(JSON.parse(lockText(repo)), { version: 1, ratchets: { n: 2 } });
});

test('NB-12 tighten: a worse ratchet is left untouched and the command exits 1', () => {
  const repo = makeRepo({
    'v.txt': '9\n',
    'noback.json': config({
      a: ratchet({ type: 'number', better: 'lower', run: 'cat v.txt' }),
      b: ratchet({ type: 'number', better: 'lower', run: 'echo 1' }),
    }),
    'noback.lock.json': lockOf({ a: 2, b: 5 }),
  });
  const { status, stdout } = cli(repo, ['tighten']);
  assert.equal(status, 1);
  assert.deepEqual(JSON.parse(lockText(repo)).ratchets, { a: 2, b: 1 });
  assert.match(stdout, /worse/);
});

test('NB-12 tighten: a ratchet with no lock entry is locked at its measured value', () => {
  const repo = numberRepo({ value: 7 });
  write(repo, 'noback.lock.json', lockOf({}));
  assert.equal(cli(repo, ['tighten']).status, 0);
  assert.deepEqual(JSON.parse(lockText(repo)).ratchets, { n: 7 });
  assert.equal(existsSync(join(repo, 'noback.lock.json')), true);
});

test('NB-12 tighten: a missing lock file is created', () => {
  const repo = makeRepo({
    'value.txt': '7\n',
    'noback.json': config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) }),
  });
  assert.equal(existsSync(join(repo, 'noback.lock.json')), false);
  assert.equal(cli(repo, ['tighten']).status, 0);
  assert.deepEqual(JSON.parse(lockText(repo)).ratchets, { n: 7 });
});

test('NB-13 lock file: sorted keys, sorted sets, two-space indentation, final newline', () => {
  const repo = makeRepo({
    'c.txt': '{"zeta": 1, "alpha": 2}\n',
    's.txt': 'pear\napple\n',
    'noback.json': config({
      s: ratchet({ type: 'set', better: 'lower', run: 'cat s.txt' }),
      c: ratchet({ type: 'counts', better: 'lower', run: 'cat c.txt' }),
    }),
  });
  cli(repo, ['tighten']);
  const expected = '{\n  "ratchets": {\n    "c": {\n      "alpha": 2,\n      "zeta": 1\n    },\n'
    + '    "s": [\n      "apple",\n      "pear"\n    ]\n  },\n  "version": 1\n}\n';
  assert.equal(lockText(repo), expected);
});

test('NB-13 lock file: tighten twice yields identical bytes with no timestamp', () => {
  const repo = numberRepo({ value: 2, lock: 3 });
  cli(repo, ['tighten']);
  const first = lockText(repo);
  cli(repo, ['tighten']);
  assert.equal(lockText(repo), first);
  assert.doesNotMatch(first, /20\d\d-\d\d-\d\d/);
});

test('NB-14 init: writes a starter config with two match ratchets and locks them', () => {
  const repo = makeRepo({ 'src/a.js': '// eslint-disable-next-line\nit.skip("x")\n', 'src/test/a.test.js': 'it.skip("y")\n' });
  const { status } = cli(repo, ['init']);
  assert.equal(status, 0);
  const cfg = JSON.parse(readFileSync(join(repo, 'noback.json'), 'utf8'));
  const ratchets = Object.values(cfg.ratchets);
  assert.equal(ratchets.length, 2);
  assert.ok(ratchets.every((w) => w.match && !w.run && w.better === 'lower'));
  assert.deepEqual(Object.keys(cfg.ratchets).sort(), ['skipped-tests', 'suppressions']);
  const lock = JSON.parse(lockText(repo));
  assert.equal(lock.ratchets.suppressions['src/a.js'], 1);
  assert.ok(lock.ratchets['skipped-tests']);
});

test('NB-14 init: the starter files pass check straight away', () => {
  const repo = makeRepo({ 'src/a.js': 'let x = 1;\n' });
  assert.equal(cli(repo, ['init']).status, 0);
  assert.equal(cli(repo, ['check']).status, 0);
});

test('NB-14 init: refuses to overwrite an existing file', () => {
  const repo = numberRepo();
  const before = readFileSync(join(repo, 'noback.json'), 'utf8');
  const { status, stderr } = cli(repo, ['init']);
  assert.equal(status, 2);
  assert.match(stderr, /already exists/);
  assert.equal(readFileSync(join(repo, 'noback.json'), 'utf8'), before);
});

test('NB-14 init: both starter ratchets watch every tracked file', () => {
  const repo = makeRepo({ 'a.py': 'x = 1  # noqa\n' });
  cli(repo, ['init']);
  const cfg = JSON.parse(readFileSync(join(repo, 'noback.json'), 'utf8'));
  for (const def of Object.values(cfg.ratchets)) assert.deepEqual(def.match.in, ['**']);
  assert.equal(JSON.parse(lockText(repo)).ratchets.suppressions['a.py'], 1);
});

test('NB-14 init: keys are written in a human order while the lock stays sorted', () => {
  const repo = makeRepo({ 'a.js': 'x\n' });
  cli(repo, ['init']);
  const cfg = JSON.parse(readFileSync(join(repo, 'noback.json'), 'utf8'));
  assert.deepEqual(Object.keys(cfg), ['version', 'approval', 'judge', 'ratchets']);
  assert.deepEqual(Object.keys(cfg.ratchets.suppressions), ['type', 'better', 'match', 'why']);
  assert.deepEqual(Object.keys(cfg.ratchets.suppressions.match), ['pattern', 'in']);
  const lockKeys = Object.keys(JSON.parse(lockText(repo)).ratchets);
  assert.deepEqual(lockKeys, [...lockKeys].sort());
});

test('NB-14 init: the starter ratchets do not count their own configuration once it is committed', () => {
  const repo = makeRepo({ 'a.js': 'x\n' });
  assert.equal(cli(repo, ['init']).status, 0);
  commitAll(repo, 'add noback');
  const { status, stdout } = cli(repo, ['check']);
  assert.equal(status, 0, stdout);
});

test('NB-14 init: @ts-nocheck is a suppression the starter counts', () => {
  const repo = makeRepo({ 'src/b.ts': '// @ts-nocheck\nexport {};\n' });
  assert.equal(cli(repo, ['init']).status, 0);
  assert.equal(JSON.parse(lockText(repo)).ratchets.suppressions['src/b.ts'], 1);
});

test('NB-14 init: when a measure fails no file is left behind', () => {
  const empty = makeRepo();
  const { status, stderr } = cli(empty, ['init']);
  assert.equal(status, 2, stderr);
  assert.equal(existsSync(join(empty, 'noback.json')), false);
  assert.equal(existsSync(join(empty, 'noback.lock.json')), false);
  const linked = makeRepo({ 'a.js': 'x\n' });
  symlinkSync('/nonexistent-target', join(linked, 'broken.js'));
  git(linked, 'add', 'broken.js');
  assert.equal(cli(linked, ['init']).status, 2);
  assert.equal(existsSync(join(linked, 'noback.json')), false);
  assert.equal(existsSync(join(linked, 'noback.lock.json')), false);
});
