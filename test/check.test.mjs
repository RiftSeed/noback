import test from 'node:test';
import assert from 'node:assert/strict';
import { main } from '../src/cli.mjs';
import { cli, config, lockOf, makeRepo, numberRepo, tmp, write, wire } from './helpers.mjs';

test('SW-05 report: a worse number prints the two numbers', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  const { status, stdout } = cli(repo, ['check']);
  assert.equal(status, 1);
  assert.match(stdout, /^ {4}3 → 5$/m);
});

test('SW-05 report: worse counts print each key with its two counts', () => {
  const repo = makeRepo({
    'c.txt': '{"a": 4, "b": 1}\n',
    'safetywire.json': config({ c: wire({ type: 'counts', better: 'lower', run: 'cat c.txt' }) }),
    'safetywire.lock.json': lockOf({ c: { a: 1, b: 1 } }),
  });
  const { status, stdout } = cli(repo, ['check']);
  assert.equal(status, 1);
  assert.match(stdout, /^ {4}a {3}1 → 4$/m);
  assert.doesNotMatch(stdout, /^\s+b\b/m);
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
  assert.match(stdout, /^ {4}\+ c {3}not in the lock$/m);
  assert.match(stdout, /^ {4}- b {3}in the lock, missing now$/m);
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
  assert.match(stdout, /^✔ n {3}2 ≤ 3 {3}improved: run safetywire tighten$/m);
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
  assert.match(stdout, /^ {2}why {3}Keep it small\.$/m);
  assert.match(stdout, /^ {2}refs {2}REQ-7, REQ-8$/m);
  assert.match(stdout, /^ {2}fix {3}Bring it back, or record a decision: safetywire deviate z --why "\.\.\."$/m);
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

const EXACT = `safetywire: 1 of 3 wires broken, 1 loosening not covered

✖ suppressions
    src/cart/total.ts   0 → 1
  why   A suppression hides a problem instead of fixing it.
  refs  REQ-7
  fix   Bring it back, or record a decision: safetywire deviate suppressions --why "..."

✖ loosening not covered: lock:suppressions
  the lock entry is weaker than in the base
  fix   Restore it, or record a decision: safetywire deviate suppressions --why "..."

✔ page-weight-kb   487 ≤ 500   improved: run safetywire tighten
✔ tests            5 items, 3 added
`;

test('SW-11 output: the report has the summary, broken wires, loosenings and passing wires in that shape', () => {
  const repo = makeRepo({
    'sup.json': '{"src/cart/total.ts": 1}\n',
    'tests.txt': 'a\nb\nc\nd\ne\n',
    'safetywire.json': config({
      suppressions: wire({
        type: 'counts', better: 'lower', run: 'cat sup.json', why: 'A suppression hides a problem instead of fixing it.', refs: ['REQ-7'],
      }),
      tests: wire({ type: 'set', better: 'higher', run: 'cat tests.txt' }),
      'page-weight-kb': wire({ type: 'number', better: 'lower', run: 'echo 487' }),
    }),
    'safetywire.lock.json': lockOf({ suppressions: {}, tests: ['a', 'b'], 'page-weight-kb': 500 }),
  });
  write(repo, 'safetywire.lock.json', lockOf({ suppressions: { 'src/cart/total.ts': 1 }, tests: ['a', 'b'], 'page-weight-kb': 500 }));
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 1);
  assert.equal(stdout, EXACT);
});

test('SW-11 output: all wires hold, and counts are pluralised', () => {
  const repo = makeRepo({
    'safetywire.json': config({
      a: wire({ type: 'number', better: 'lower', run: 'echo 1' }),
      b: wire({ type: 'counts', better: 'lower', run: 'echo \'{"x": 2}\'' }),
      c: wire({ type: 'number', better: 'higher', run: 'echo 9' }),
    }),
    'safetywire.lock.json': lockOf({ a: 1, b: { x: 2 }, c: 9 }),
  });
  assert.equal(
    cli(repo, ['check']).stdout,
    'judge: working tree (a change can edit its own judge here; use --base in CI)\n'
    + 'safetywire: all 3 wires hold\n\n✔ a   1 ≤ 1\n✔ b   2 in 1 file\n✔ c   9 ≥ 9\n',
  );
  const one = makeRepo({
    'safetywire.json': config({ a: wire({ type: 'number', better: 'lower', run: 'echo 2' }) }),
    'safetywire.lock.json': lockOf({ a: 1 }),
  });
  assert.match(cli(one, ['check']).stdout, /^safetywire: 1 of 1 wire broken$/m);
});
