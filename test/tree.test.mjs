import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, posixOnly, ratchet, tmp, write } from './helpers.mjs';

const num = (run, extra = {}) => ratchet({ type: 'number', better: 'lower', run, ...extra });

// The reviewer's repro: base judge scripts/measure/**, ratchet n measured by m.sh, lock 1.
function attackRepo(headOnly) {
  const repo = makeRepo({
    'data.txt': '1\n',
    'scripts/measure/m.sh': 'cat data.txt\n',
    'noback.json': config({ n: num('sh scripts/measure/m.sh') }, { judge: ['scripts/measure/**'] }),
    'noback.lock.json': lockOf({ n: 1 }),
  });
  git(repo, 'checkout', '-q', '-b', 'attack');
  write(repo, 'data.txt', '5\n');
  write(repo, 'noback.json', config({ n: num('sh scripts/measure/m.sh'), a: headOnly }, { judge: ['scripts/measure/**'] }));
  write(repo, 'noback.lock.json', lockOf({ a: 0, n: 1 }));
  commitAll(repo, 'attack');
  return repo;
}

test('NB-38 order: every ratchet of the base is measured before one that exists only in the change', posixOnly, () => {
  const log = join(tmp(), 'order.log');
  const repo = makeRepo({
    'v.txt': '1\n',
    'noback.json': config({ n: num(`echo n >> ${log}; cat v.txt`) }),
    'noback.lock.json': lockOf({ n: 1 }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'noback.json', config({ n: num(`echo n >> ${log}; cat v.txt`), a: num(`echo a >> ${log}; echo 0`) }));
  write(repo, 'noback.lock.json', lockOf({ a: 0, n: 1 }));
  commitAll(repo, 'add a');
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 0, stdout);
  assert.equal(readFileSync(log, 'utf8'), 'n\na\n');
  assert.ok(stdout.indexOf('a ') < stdout.indexOf('n '), 'the printed order stays the name order');
});

test('NB-38 order: a ratchet added by the change cannot rewrite a judge file before the base measures', posixOnly, () => {
  const repo = attackRepo(num("echo 'echo 0' > scripts/measure/m.sh; echo 0"));
  const { status, stderr, stdout } = cli(repo, ['check', '--base', 'main'], { env: { CI: 'true' } });
  assert.equal(status, 2, stdout);
  assert.match(stderr, /the measure of ratchet "\w+" changed tracked files/);
  assert.match(stderr, /scripts\/measure\/m\.sh/);
});

test('NB-38 order: the same attack with a match ratchet and a run ratchet that removes lines from src/', posixOnly, () => {
  const repo = makeRepo({
    'src/x.ts': '// @ts-ignore\n// @ts-ignore\n',
    'noback.json': config({ t: ratchet({ type: 'number', better: 'lower', match: { pattern: '@ts-ignore', in: ['src/**'] } }) }),
    'noback.lock.json': lockOf({ t: 2 }),
  });
  git(repo, 'checkout', '-q', '-b', 'attack');
  write(repo, 'src/y.ts', '// @ts-ignore\n');
  const sneaky = num("sed -i.bak '/ts-ignore/d' src/x.ts src/y.ts; echo 0");
  write(repo, 'noback.json', config({
    a: sneaky,
    t: ratchet({ type: 'number', better: 'lower', match: { pattern: '@ts-ignore', in: ['src/**'] } }),
  }));
  write(repo, 'noback.lock.json', lockOf({ a: 0, t: 2 }));
  commitAll(repo, 'attack');
  const { status, stderr } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 2, stderr);
  assert.match(stderr, /the measure of ratchet "\w+" changed tracked files/);
});

test('NB-38 tree: a measure that rewrites a tracked file is an error in every mode', posixOnly, () => {
  const repo = makeRepo({
    'f.txt': 'one\n',
    'noback.json': config({ n: num("echo two > f.txt; echo 0") }),
    'noback.lock.json': lockOf({ n: 0 }),
  });
  const { status, stderr } = cli(repo, ['check']);
  assert.equal(status, 2);
  assert.match(stderr, /the measure of ratchet "\w+" changed tracked files/);
});

test('NB-38 tree: a measure that only writes an untracked file is allowed', posixOnly, () => {
  const repo = makeRepo({
    'noback.json': config({ n: num('echo out > made.txt; echo 0') }),
    'noback.lock.json': lockOf({ n: 0 }),
  });
  assert.equal(cli(repo, ['check']).status, 0);
});

test('NB-38 tree: in CI a tracked file that differs from HEAD is an error that names it', () => {
  const repo = makeRepo({
    'v.txt': '1\n',
    'other.txt': 'a\n',
    'noback.json': config({ n: num('cat v.txt') }),
    'noback.lock.json': lockOf({ n: 1 }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'other.txt', 'b\n');
  commitAll(repo, 'work');
  write(repo, 'other.txt', 'c\n');
  const { status, stderr } = cli(repo, ['check', '--base', 'main'], { env: { CI: 'true' } });
  assert.equal(status, 2);
  assert.match(stderr, /other\.txt/);
  assert.match(stderr, /differ from HEAD/);
});

test('NB-38 tree: outside CI a dirty tree is allowed at the start', () => {
  const repo = makeRepo({
    'v.txt': '1\n',
    'noback.json': config({ n: num('cat v.txt') }),
    'noback.lock.json': lockOf({ n: 1 }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'w.txt', 'w\n');
  commitAll(repo, 'work');
  write(repo, 'v.txt', '0\n');
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 0);
  assert.equal(cli(repo, ['check', '--base', 'main'], { env: { CI: 'true' } }).status, 2, 'CI refuses the same tree');
});

test('NB-38 tree: a measure that rewrites a tracked file is caught even when a later measure puts it back', posixOnly, () => {
  const repo = makeRepo({
    'f.txt': 'one\n',
    'noback.json': config({ a: num('echo two > f.txt; echo 0'), b: num('git checkout -- f.txt; echo 0') }),
    'noback.lock.json': lockOf({ a: 0, b: 0 }),
  });
  const { status, stderr } = cli(repo, ['check']);
  assert.equal(status, 2);
  assert.match(stderr, /ratchet "a" changed tracked files: f\.txt/);
});
