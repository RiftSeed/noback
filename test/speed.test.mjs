import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BIN, ROOT, cleanEnv, cli, commitAll, config, git, lockOf, makeRepo, matchRatchet, ratchet, tmp, write } from './helpers.mjs';

// Round 14, track S. 16 Dec 2026, the team lead evaluator, on an agent-written TypeScript monorepo of
// about 11k tracked files: "init took 91 s and one check took 93 s; a tool run on every pull request
// must be fast". The work is shared, never the verdict: each test here counts the processes a run
// starts (git, and node for a search) through a hook loaded before the CLI, on every system.

const HOOK = pathToFileURL(join(ROOT, 'test', 'fixtures', 'count-calls.mjs')).href;
const WORKER = join(ROOT, 'src', 'match-worker.mjs');

function counted(repo, args) {
  const file = join(tmp(), 'calls.json');
  const result = spawnSync(process.execPath, ['--import', HOOK, BIN, ...args], { cwd: repo, encoding: 'utf8', env: cleanEnv({ NB_CALLS: file }) });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, calls: JSON.parse(readFileSync(file, 'utf8')) };
}

const gitCalls = (calls, ...head) => calls.filter((call) => call.program === 'git' && head.every((arg, index) => call.args[index] === arg));
const searches = (calls) => calls.filter((call) => call.program === 'node' && call.shape !== null);
const utf16 = (text) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);

const CASES = '^\\s*(?:it|test)(?:\\.(?:concurrent|sequential|each))*\\s*[(`]';

// Three match ratchets over the same files: a binary file, a UTF-16 file, and a table of cases.
const RATCHETS = {
  todo: matchRatchet('TODO', ['src/**'], { type: 'counts' }),
  fixme: matchRatchet('FIXME', ['src/**', 'lib/**']),
  cases: ratchet({ type: 'number', better: 'higher', match: { pattern: CASES, in: ['src/**', '!src/*.dat'], rows: true } }),
};
const FILES = {
  'src/a.ts': 'TODO one\nTODO two\nFIXME\n',
  'src/b.ts': "it('x', () => {});\nit.each([[1], [2], [3]])('y %s', () => {});\nTODO\n",
  'src/c.ts': 'clean\n',
  'lib/d.js': 'FIXME FIXME\n',
};

// main holds the rules with an exact lock; on the branch `feature` one TODO leaves src/a.ts.
function speedRepo() {
  const repo = makeRepo({ ...FILES, 'noback.json': config(RATCHETS), 'noback.lock.json': lockOf({}) });
  writeFileSync(join(repo, 'src', 'bin.dat'), Buffer.from('TODO\u0000TODO\u0000FIXME\n', 'latin1'));
  writeFileSync(join(repo, 'src', 'wide.ts'), utf16('TODO wide\nFIXME wide\n'));
  commitAll(repo, 'binary and wide');
  assert.equal(cli(repo, ['tighten']).status, 0);
  commitAll(repo, 'lock');
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'src/a.ts', 'TODO one\nFIXME\n');
  return repo;
}

const PULL = ['--tight', '--event', 'pull_request', '--json'];

test('NB-245 speed: a run lists the tracked files once, and the tree of each commit once', () => {
  const repo = speedRepo();
  cli(repo, ['tighten']);
  commitAll(repo, 'one TODO less');
  const { status, calls } = counted(repo, ['check', '--base', 'main', ...PULL]);
  assert.equal(status, 0);
  assert.equal(gitCalls(calls, 'ls-files', '-s', '-z').length, 1);
  const trees = gitCalls(calls, 'ls-tree', '-r', '-z').filter((call) => !call.args.includes('--')).map((call) => call.args[3]);
  assert.deepEqual(trees, [...new Set(trees)], 'each commit listed once');
  assert.deepEqual(gitCalls(calls, 'ls-tree').filter((call) => !call.args.includes('-r')), [], 'no file read by a listing of its own');
  const verified = gitCalls(calls, 'cat-file', '-e').map((call) => call.args[2]);
  assert.deepEqual(verified, [...new Set(verified)], 'each commit verified once');
});

test('NB-246 speed: one search reads every file for all the match ratchets of a run, and counts what each would count alone', () => {
  const repo = speedRepo();
  const { status, stdout, calls } = counted(repo, ['check', '--json']);
  assert.equal(status, 0);
  const shared = searches(calls).filter((call) => call.shape.batch !== undefined);
  assert.equal(shared.length, 1);
  assert.equal(shared[0].shape.patterns, 3);
  assert.equal(shared[0].shape.batch, 6);
  assert.deepEqual(searches(calls).filter((call) => call.shape.files > 0), [], 'no ratchet reads the files again');
  const { ratchets } = JSON.parse(stdout);
  assert.deepEqual(ratchets.todo.measured, { 'src/a.ts': 1, 'src/b.ts': 1, 'src/bin.dat': 2, 'src/wide.ts': 1 });
  assert.equal(ratchets.fixme.measured, 5);
  assert.equal(ratchets.cases.measured, 4);
});

test('NB-247 speed: on a pull request the base reads from git only the blobs no file of the change holds', () => {
  const repo = speedRepo();
  cli(repo, ['tighten']);
  commitAll(repo, 'one TODO less');
  const { status, stdout, calls } = counted(repo, ['check', '--base', 'main', ...PULL]);
  assert.equal(status, 0, stdout);
  const asked = gitCalls(calls, 'cat-file', '--batch').reduce((sum, call) => sum + call.lines, 0);
  // Only src/a.ts differs, and the three ratchets reach it: one blob each. Before, every file of the base, each time.
  assert.ok(asked <= 3, `${asked} blobs read from the base`);
  assert.equal(searches(calls).filter((call) => call.shape.blobs > 0).reduce((sum, call) => sum + call.shape.blobs, 0), asked);
});

test('NB-248 speed: a shared search that fails is left aside, and each ratchet searches alone with the error it gives alone', () => {
  const repo = makeRepo({
    'src/a.ts': 'TODO\n',
    'noback.json': config({ a: matchRatchet('TODO', ['src/**']), b: matchRatchet('(?=TODO)', ['src/**']) }),
    'noback.lock.json': lockOf({ a: 1, b: 0 }),
  });
  const { status, stderr, calls } = counted(repo, ['check']);
  assert.equal(status, 2);
  assert.match(stderr, /ratchet "b": the search failed: the pattern matched a text of no length, so it would count positions, not findings/);
  assert.equal(searches(calls).filter((call) => call.shape.batch !== undefined).length, 1);
  assert.equal(searches(calls).filter((call) => call.shape.files > 0).length, 2);
});

test('NB-248 speed: a file that a measure rewrote after the shared search is read again', () => {
  const touch = 'node -e "require(\'node:fs\').appendFileSync(\'src/x.ts\', \'TODO\\n\'); console.log(0)"';
  const repo = makeRepo({
    'src/x.ts': 'TODO\n',
    'src/y.ts': 'TODO\n',
    'noback.json': config({ a: ratchet({ type: 'number', better: 'lower', run: touch }), b: matchRatchet('TODO', ['src/**'], { type: 'counts' }) }),
    'noback.lock.json': lockOf({ a: 0, b: { 'src/x.ts': 1, 'src/y.ts': 1 } }),
  });
  const { status, calls } = counted(repo, ['tighten']);
  assert.equal(status, 1);
  assert.deepEqual(searches(calls).filter((call) => call.shape.files > 0).map((call) => call.shape.files), [1], 'only the rewritten file is read again');
  assert.deepEqual(JSON.parse(readFileSync(join(repo, 'noback.lock.json'), 'utf8')).ratchets.b, { 'src/x.ts': 1, 'src/y.ts': 1 });
});

test('NB-249 speed: the shared search gives the same counts in the same order on one thread or several', () => {
  const dir = tmp();
  const files = {
    'a.ts': Buffer.from('TODO\nit(1)\nTODO\n'),
    'b.dat': Buffer.from('TODO\u0000TODO\u0000', 'latin1'),
    'c.ts': utf16('TODO\nit(2)\n'),
    'd.ts': Buffer.from("it.each([[1], [2]])('x', () => {});\n"),
    'e.ts': Buffer.from('nothing\n'),
  };
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(dir, name), bytes);
  const patterns = [['TODO', false], [CASES, true]];
  const list = Object.keys(files).map((name, index) => [Buffer.from(join(dir, name)).toString('base64'), index % 2 === 0 ? [0, 1] : [1], files[name].length]);
  const run = (threads) => {
    const result = spawnSync(process.execPath, [WORKER], { input: JSON.stringify({ batch: { patterns, files: list, hash: 'sha1', threads } }), encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout).map((entry) => [entry[1], entry[2]]);
  };
  const one = run(1);
  assert.deepEqual(run(3), one);
  // Each count is the count of the search of one ratchet alone, and each id is the one git gives the bytes.
  const alone = (pattern, rows, names) => JSON.parse(spawnSync(process.execPath, [WORKER], { input: JSON.stringify({ pattern, rows, files: names.map((name) => Buffer.from(join(dir, name)).toString('base64')) }), encoding: 'utf8' }).stdout);
  const names = Object.keys(files);
  assert.deepEqual(one.map(([, counts], index) => counts.at(-1)), alone(CASES, true, names));
  assert.deepEqual(one.filter((_, index) => index % 2 === 0).map(([, counts]) => counts[0]), alone('TODO', false, names.filter((_, index) => index % 2 === 0)));
  const repo = makeRepo({ 'keep.txt': 'x\n' });
  assert.deepEqual(one.map(([id]) => id), names.map((name) => git(repo, 'hash-object', '--no-filters', join(dir, name))));
});
