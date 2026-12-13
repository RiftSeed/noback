import test from 'node:test';
import assert from 'node:assert/strict';
import { main } from '../src/cli.mjs';
import { cli, config, lockOf, makeRepo, numberRepo, tmp, write, wire } from './helpers.mjs';

test('SW-05 report: a worse number prints the two numbers', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  const { status, stdout } = cli(repo, ['check']);
  assert.equal(status, 1);
  assert.match(stdout, /measured 5, lock 3/);
});

test('SW-05 report: worse counts print each key with its two counts', () => {
  const repo = makeRepo({
    'c.txt': '{"a": 4, "b": 1}\n',
    'safetywire.json': config({ c: wire({ type: 'counts', better: 'lower', run: 'cat c.txt' }) }),
    'safetywire.lock.json': lockOf({ c: { a: 1, b: 1 } }),
  });
  const { status, stdout } = cli(repo, ['check']);
  assert.equal(status, 1);
  assert.match(stdout, /a: 4 \(lock 1\)/);
  assert.doesNotMatch(stdout, /b: 1/);
});

test('SW-05 report: worse sets print the items added or removed', () => {
  const repo = makeRepo({
    's.txt': 'a\nc\n',
    'safetywire.json': config({
      low: wire({ type: 'set', better: 'lower', run: 'cat s.txt' }),
      high: wire({ type: 'set', better: 'higher', run: 'cat s.txt' }),
    }),
    'safetywire.lock.json': lockOf({ low: ['a', 'b'], high: ['a', 'b'] }),
  });
  const { stdout } = cli(repo, ['check']);
  assert.match(stdout, /\+ c \(not in the lock\)/);
  assert.match(stdout, /- b \(in the lock, missing now\)/);
});

test('SW-05 report: at most 20 entries are printed and the total is stated', () => {
  const items = Array.from({ length: 25 }, (_, i) => `item-${String(i).padStart(2, '0')}`);
  const repo = makeRepo({
    's.txt': `${items.join('\n')}\n`,
    'safetywire.json': config({ s: wire({ type: 'set', better: 'lower', run: 'cat s.txt' }) }),
    'safetywire.lock.json': lockOf({ s: [] }),
  });
  const { stdout } = cli(repo, ['check']);
  const printed = stdout.split('\n').filter((line) => /^\s+\+ item-/.test(line));
  assert.equal(printed.length, 20);
  assert.match(stdout, /total: 25/);
  assert.match(stdout, /and 5 more/);
});

test('SW-09 exit: 0 when every wire holds', () => {
  assert.equal(cli(numberRepo({ value: 3, lock: 3 }), ['check']).status, 0);
});

test('SW-09 exit: 1 when a wire is broken', () => {
  assert.equal(cli(numberRepo({ value: 4, lock: 3 }), ['check']).status, 1);
});

test('SW-09 exit: 2 for an invalid configuration', () => {
  const repo = numberRepo();
  write(repo, 'safetywire.json', config({ n: { type: 'number', better: 'lower', run: 'cat value.txt' } }));
  const { status, stderr } = cli(repo, ['check']);
  assert.equal(status, 2);
  assert.match(stderr, /why/);
});

test('SW-09 exit: 2 for a measure error, never a pass', () => {
  const repo = numberRepo({ value: 1, lock: 3 });
  write(repo, 'safetywire.json', config({ n: wire({ type: 'number', better: 'lower', run: 'exit 4' }) }));
  assert.equal(cli(repo, ['check']).status, 2);
});

test('SW-09 exit: 2 for a missing lock entry', () => {
  const repo = numberRepo();
  write(repo, 'safetywire.lock.json', lockOf({}));
  const { status, stderr } = cli(repo, ['check']);
  assert.equal(status, 2);
  assert.match(stderr, /no lock entry/);
});

test('SW-09 exit: 2 for a git failure outside a repository', () => {
  const { status, stderr } = cli(tmp(), ['check']);
  assert.equal(status, 2);
  assert.match(stderr, /git/);
});

test('SW-09 exit: 2 for an unknown command or option, with a one-line message', () => {
  const repo = numberRepo();
  for (const args of [['frobnicate'], ['check', '--nope'], []]) {
    const { status, stderr } = cli(repo, args);
    assert.equal(status, 2, args.join(' '));
    assert.equal(stderr.trim().split('\n').length, 1, stderr);
  }
});

test('SW-09 fail closed: an unexpected exception maps to exit 2 with one line', () => {
  const repo = numberRepo();
  const errors = [];
  const io = {
    cwd: repo,
    env: {},
    color: false,
    out() {
      throw new TypeError('boom\nsecond line');
    },
    err: (text) => errors.push(text),
  };
  assert.equal(main(['check'], io), 2);
  assert.equal(errors.join('').trim().split('\n').length, 1);
  assert.match(errors.join(''), /boom/);
});

test('SW-11 check: a value better than the lock passes and is reported as improved', () => {
  const repo = numberRepo({ value: 2, lock: 3 });
  const { status, stdout } = cli(repo, ['check']);
  assert.equal(status, 0);
  assert.match(stdout, /✔ n: 2 \(lock 3\), improved, run safetywire tighten/);
});

test('SW-11 output: broken wires come first with why, refs and a fix line', () => {
  const repo = makeRepo({
    'v.txt': '9\n',
    'safetywire.json': config({
      a: wire({ type: 'number', better: 'lower', run: 'echo 1' }),
      z: wire({ type: 'number', better: 'lower', run: 'cat v.txt', why: 'Keep it small.', refs: ['REQ-7', 'REQ-8'] }),
    }),
    'safetywire.lock.json': lockOf({ a: 1, z: 2 }),
  });
  const { stdout } = cli(repo, ['check']);
  const brokenAt = stdout.indexOf('✖ z');
  const passAt = stdout.indexOf('✔ a');
  assert.ok(brokenAt >= 0 && passAt > brokenAt, stdout);
  assert.match(stdout, /why: Keep it small\./);
  assert.match(stdout, /refs: REQ-7, REQ-8/);
  assert.match(stdout, /fix: bring the value back/);
  assert.match(stdout, /decision for a person/);
  assert.match(stdout, /safetywire deviate z --why/);
});

test('SW-11 output: no colour codes when stdout is not a TTY or NO_COLOR is set', () => {
  const repo = numberRepo({ value: 4, lock: 3 });
  assert.doesNotMatch(cli(repo, ['check']).stdout, /\u001b\[/);
  assert.doesNotMatch(cli(repo, ['check'], { env: { NO_COLOR: '1' } }).stdout, /\u001b\[/);
  const lines = [];
  const io = { cwd: repo, env: {}, color: true, out: (t) => lines.push(t), err() {} };
  main(['check'], io);
  assert.match(lines.join(''), /\u001b\[31m✖/);
});

test('SW-11 check: runs from the repository root even in a subdirectory', () => {
  const repo = numberRepo({ value: 3, lock: 3 });
  write(repo, 'sub/keep.txt', 'x');
  assert.equal(cli(`${repo}/sub`, ['check']).status, 0);
});
