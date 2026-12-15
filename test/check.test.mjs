import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, openSync } from 'node:fs';
import { main } from '../src/cli.mjs';
import { BIN, cleanEnv, cli, config, lockOf, makeRepo, numberRepo, posixOnly, ratchet, tmp, write } from './helpers.mjs';

test('NB-05 report: a worse number prints the two numbers', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  const { status, stdout } = cli(repo, ['check']);
  assert.equal(status, 1);
  assert.match(stdout, /^ {4}3 → 5$/m);
});

test('NB-05 report: worse counts print each key with its two counts', () => {
  const repo = makeRepo({
    'c.txt': '{"a": 4, "b": 1}\n',
    'noback.json': config({ c: ratchet({ type: 'counts', better: 'lower', run: 'cat c.txt' }) }),
    'noback.lock.json': lockOf({ c: { a: 1, b: 1 } }),
  });
  const { status, stdout } = cli(repo, ['check']);
  assert.equal(status, 1);
  assert.match(stdout, /^ {4}a {3}1 → 4$/m);
  assert.doesNotMatch(stdout, /^\s+b\b/m);
});

test('NB-05 report: worse sets print the items added or removed', () => {
  const repo = makeRepo({
    's.txt': 'a\nc\n',
    'noback.json': config({
      low: ratchet({ type: 'set', better: 'lower', run: 'cat s.txt' }),
      high: ratchet({ type: 'set', better: 'higher', run: 'cat s.txt' }),
    }),
    'noback.lock.json': lockOf({ low: ['a', 'b'], high: ['a', 'b'] }),
  });
  const { stdout } = cli(repo, ['check']);
  assert.match(stdout, /^ {4}\+ c {3}not in the lock$/m);
  assert.match(stdout, /^ {4}- b {3}in the lock, missing now$/m);
});

test('NB-05 report: at most 20 entries are printed and the total is stated when more than one is worse', () => {
  const items = Array.from({ length: 25 }, (_, i) => `item-${String(i).padStart(2, '0')}`);
  const repo = makeRepo({
    's.txt': `${items.join('\n')}\n`,
    'noback.json': config({ s: ratchet({ type: 'set', better: 'lower', run: 'cat s.txt' }) }),
    'noback.lock.json': lockOf({ s: [] }),
  });
  const { stdout } = cli(repo, ['check']);
  const printed = stdout.split('\n').filter((line) => /^\s+\+ item-/.test(line));
  assert.equal(printed.length, 20);
  assert.match(stdout, /total: 25/);
  assert.match(stdout, /and 5 more/);
});

test('NB-05 report: a single worse entry has no total, two have one', () => {
  const run = (lock) => cli(makeRepo({
    's.txt': 'a\nb\nc\n',
    'noback.json': config({ s: ratchet({ type: 'set', better: 'lower', run: 'cat s.txt' }) }),
    'noback.lock.json': lockOf({ s: lock }),
  }), ['check']).stdout;
  assert.doesNotMatch(run(['a', 'b']), /total:/);
  assert.match(run(['a']), /^ {4}total: 2$/m);
  assert.doesNotMatch(cli(numberRepo({ value: 5, lock: 3 }), ['check']).stdout, /total:/);
});

test('NB-09 exit: 0 when every ratchet holds', () => {
  assert.equal(cli(numberRepo({ value: 3, lock: 3 }), ['check']).status, 0);
});

test('NB-09 exit: 1 when a ratchet is slipped', () => {
  assert.equal(cli(numberRepo({ value: 4, lock: 3 }), ['check']).status, 1);
});

// A reader that goes away, as in `noback check | head -1`, is not an error of the check.
const exitWithClosedOutput = (dir) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [BIN, 'check'], { cwd: dir, env: cleanEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  child.stdout.destroy();
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  child.on('error', reject);
  child.on('close', (status) => resolve({ status, stderr }));
});

test('NB-09 exit: a reader that closes the output early does not change the status', async () => {
  assert.deepEqual(await exitWithClosedOutput(numberRepo({ value: 3, lock: 3 })), { status: 0, stderr: '' });
  assert.deepEqual(await exitWithClosedOutput(numberRepo({ value: 4, lock: 3 })), { status: 1, stderr: '' });
});

test('NB-09 exit: an output that cannot be written is an error, never a pass', { skip: existsSync('/dev/full') ? false : 'needs /dev/full' }, () => {
  const full = openSync('/dev/full', 'w');
  const done = spawnSync(process.execPath, [BIN, 'check'], { cwd: numberRepo({ value: 3, lock: 3 }), env: cleanEnv(), stdio: ['ignore', full, 'pipe'], encoding: 'utf8' });
  closeSync(full);
  assert.equal(done.status, 2);
  assert.match(done.stderr, /noback: error: .*ENOSPC/);
});

test('NB-09 exit: 2 for an invalid configuration', () => {
  const repo = numberRepo();
  write(repo, 'noback.json', config({ n: { type: 'number', better: 'lower', run: 'cat value.txt' } }));
  const { status, stderr } = cli(repo, ['check']);
  assert.equal(status, 2);
  assert.match(stderr, /why/);
});

test('NB-09 exit: 2 for a measure error, never a pass', () => {
  const repo = numberRepo({ value: 1, lock: 3 });
  write(repo, 'noback.json', config({ n: ratchet({ type: 'number', better: 'lower', run: 'exit 4' }) }));
  assert.equal(cli(repo, ['check']).status, 2);
});

test('NB-09 exit: 2 for a missing lock entry', () => {
  const repo = numberRepo();
  write(repo, 'noback.lock.json', lockOf({}));
  const { status, stderr } = cli(repo, ['check']);
  assert.equal(status, 2);
  assert.match(stderr, /no lock entry/);
});

test('NB-09 exit: 2 for a git failure outside a repository', () => {
  const { status, stderr } = cli(tmp(), ['check']);
  assert.equal(status, 2);
  assert.match(stderr, /git/);
});

test('NB-09 exit: 2 for an unknown command or option, with a one-line message', () => {
  const repo = numberRepo();
  for (const args of [['frobnicate'], ['check', '--nope'], []]) {
    const { status, stderr } = cli(repo, args);
    assert.equal(status, 2, args.join(' '));
    assert.equal(stderr.trim().split('\n').length, 1, stderr);
  }
});

test('NB-09 fail closed: an unexpected exception maps to exit 2 with one line', () => {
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

test('NB-11 check: a value better than the lock passes and is reported as improved', () => {
  const repo = numberRepo({ value: 2, lock: 3 });
  const { status, stdout } = cli(repo, ['check']);
  assert.equal(status, 0);
  assert.match(stdout, /^✔ n {3}2 ≤ 3 {3}improved: run noback tighten$/m);
});

test('NB-11 output: slipped ratchets come first with why, refs and a fix line', () => {
  const repo = makeRepo({
    'v.txt': '9\n',
    'noback.json': config({
      a: ratchet({ type: 'number', better: 'lower', run: 'echo 1' }),
      z: ratchet({ type: 'number', better: 'lower', run: 'cat v.txt', why: 'Keep it small.', refs: ['REQ-7', 'REQ-8'] }),
    }),
    'noback.lock.json': lockOf({ a: 1, z: 2 }),
  });
  const { stdout } = cli(repo, ['check']);
  const slippedAt = stdout.indexOf('✖ z');
  const passAt = stdout.indexOf('✔ a');
  assert.ok(slippedAt >= 0 && passAt > slippedAt, stdout);
  assert.match(stdout, /^ {2}why {3}Keep it small\.$/m);
  assert.match(stdout, /^ {2}refs {2}REQ-7, REQ-8$/m);
  assert.match(stdout, /^ {2}fix {3}Undo it\. Or a person accepts it, on record: noback deviate z --why "\.\.\."\n {8}\(an AI agent asks the person first: this is not its decision to take\)$/m);
});

test('NB-11 output: no colour codes when stdout is not a TTY or NO_COLOR is set', () => {
  const repo = numberRepo({ value: 4, lock: 3 });
  assert.doesNotMatch(cli(repo, ['check']).stdout, /\u001b\[/);
  assert.doesNotMatch(cli(repo, ['check'], { env: { NO_COLOR: '1' } }).stdout, /\u001b\[/);
  const lines = [];
  const io = { cwd: repo, env: {}, color: true, out: (t) => lines.push(t), err() {} };
  main(['check'], io);
  assert.match(lines.join(''), /\u001b\[31m✖/);
});

test('NB-11 check: runs from the repository root even in a subdirectory', () => {
  const repo = numberRepo({ value: 3, lock: 3 });
  write(repo, 'sub/keep.txt', 'x');
  assert.equal(cli(`${repo}/sub`, ['check']).status, 0);
});

const EXACT = `noback: 1 of 3 ratchets slipped, 1 loosening not covered

✖ suppressions
    src/cart/total.ts   0 → 1
  why   A suppression hides a problem instead of fixing it.
  refs  REQ-7
  fix   Undo it. Or a person accepts it, on record: noback deviate suppressions --why "..."
        (an AI agent asks the person first: this is not its decision to take)

✖ loosening not covered: lock:suppressions
  the lock entry is weaker than in the base
  fix   Restore it. Or a person accepts it, on record: noback deviate suppressions --why "..."
        (an AI agent asks the person first: this is not its decision to take)

✔ page-weight-kb   487 ≤ 500   improved: run noback tighten
✔ tests            5 items, 3 added
`;

test('NB-11 output: the report has the summary, slipped ratchets, loosenings and passing ratchets in that shape', () => {
  const repo = makeRepo({
    'sup.json': '{"src/cart/total.ts": 1}\n',
    'tests.txt': 'a\nb\nc\nd\ne\n',
    'noback.json': config({
      suppressions: ratchet({
        type: 'counts', better: 'lower', run: 'cat sup.json', why: 'A suppression hides a problem instead of fixing it.', refs: ['REQ-7'],
      }),
      tests: ratchet({ type: 'set', better: 'higher', run: 'cat tests.txt' }),
      'page-weight-kb': ratchet({ type: 'number', better: 'lower', run: 'echo 487' }),
    }),
    'noback.lock.json': lockOf({ suppressions: {}, tests: ['a', 'b'], 'page-weight-kb': 500 }),
  });
  write(repo, 'noback.lock.json', lockOf({ suppressions: { 'src/cart/total.ts': 1 }, tests: ['a', 'b'], 'page-weight-kb': 500 }));
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 1);
  assert.equal(stdout, EXACT);
});

test('NB-11 output: all ratchets hold, and counts are pluralised', posixOnly, () => {
  const repo = makeRepo({
    'noback.json': config({
      a: ratchet({ type: 'number', better: 'lower', run: 'echo 1' }),
      b: ratchet({ type: 'counts', better: 'lower', run: 'echo \'{"x": 2}\'' }),
      c: ratchet({ type: 'number', better: 'higher', run: 'echo 9' }),
    }),
    'noback.lock.json': lockOf({ a: 1, b: { x: 2 }, c: 9 }),
  });
  assert.equal(
    cli(repo, ['check']).stdout,
    'judge: working tree (a change can edit its own judge here: in CI every change is checked with --base)\n'
    + 'noback: all 3 ratchets hold\n\n✔ a   1 ≤ 1\n✔ b   2 in 1 key\n✔ c   9 ≥ 9\n',
  );
  const one = makeRepo({
    'noback.json': config({ a: ratchet({ type: 'number', better: 'lower', run: 'echo 2' }) }),
    'noback.lock.json': lockOf({ a: 1 }),
  });
  assert.match(cli(one, ['check']).stdout, /^noback: 1 of 1 ratchet slipped$/m);
});
