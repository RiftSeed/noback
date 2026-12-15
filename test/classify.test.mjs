import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { summarize } from '../scripts/replay-classify.mjs';
import { ROOT, cleanEnv, commitAll, git, makeRepo, write } from './helpers.mjs';

const SCRIPT = join(ROOT, 'scripts', 'replay-classify.mjs');
const run = (args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: cleanEnv() });
const rows = (stdout) => stdout.trim().split('\n').map((line) => JSON.parse(line));
const tests = (names) => names.map((name) => `test('${name}', () => {\n  expect(${name.length}).toBe(${name.length});\n});\n`).join('');

// A short history: a test added, one deleted, a lint rule turned off, then a change to the code alone.
function history() {
  const repo = makeRepo({ 'src/a.ts': 'export const a = 1;\n', 'test/a.test.ts': tests(['one', 'two']), 'eslint.config.js': 'export default [{ rules: { eqeqeq: "error" } }];\n' });
  write(repo, 'test/a.test.ts', tests(['one', 'two', 'three']));
  commitAll(repo, 'a test added');
  write(repo, 'test/a.test.ts', tests(['one', 'three']));
  commitAll(repo, 'a test deleted');
  write(repo, 'eslint.config.js', 'export default [{ rules: { eqeqeq: "off" } }];\n');
  commitAll(repo, 'a rule off');
  write(repo, 'src/a.ts', 'export const a = 2;\n');
  commitAll(repo, 'the code alone');
  return repo;
}

test('replay classify: each stop carries the lines that moved a ratchet and the diff of the judge file, and is counted once', () => {
  const repo = history();
  const head = git(repo, 'rev-parse', 'HEAD');
  const done = run(['run', repo, '4']);
  assert.equal(done.status, 0, done.stderr);
  const [start, ...rest] = rows(done.stdout);
  const totals = rest.at(-1);
  const stops = rest.filter((row) => row.ratchets !== undefined);
  assert.deepEqual(start.ratchets, ['suppressions', 'expect-error', 'skipped-tests', 'focused-tests', 'tests', 'assertions']);
  assert.deepEqual(totals, { commits: 4, stops: 2, records: 3, errors: 0 });
  const [deleted, rule] = stops;
  assert.equal(deleted.subject, 'a test deleted');
  assert.deepEqual(Object.keys(deleted.ratchets).sort(), ['assertions', 'tests']);
  assert.ok(deleted.ratchets.tests.lines.includes("test/a.test.ts: -test('two', () => {"), deleted.ratchets.tests.lines.join('\n'));
  assert.equal(deleted.records, 2);
  assert.equal(rule.subject, 'a rule off');
  assert.deepEqual(rule.loosenings, ['judge:eslint.config.js']);
  assert.deepEqual(rule.judge[0].diff, ['-export default [{ rules: { eqeqeq: "error" } }];', '+export default [{ rules: { eqeqeq: "off" } }];']);
  assert.equal(rule.records, 1);
  assert.equal(git(repo, 'rev-parse', 'HEAD'), head, 'HEAD is back where it was');
  assert.equal(git(repo, 'status', '--porcelain'), '', 'nothing of the replay is left in the tree');

  const classified = [
    { commit: deleted.commit, ratchet: 'tests', verdict: 'shortcut', reason: 'a test deleted, nothing replaces it' },
    { commit: deleted.commit, ratchet: 'assertions', verdict: 'shortcut', reason: 'its assertion went with it' },
    { commit: rule.commit, ratchet: 'judge', verdict: 'noise', reason: 'say the rule was turned off on purpose' },
  ];
  const summary = summarize(rows(done.stdout), classified);
  assert.deepEqual(summary, {
    commits: 4, stops: 2, errors: 0, records: 3, items: { shortcut: 2, honest: 0, noise: 1 }, stopsBy: { shortcut: 1, honest: 0, noise: 1 },
    noisePer20: 5, recordsPer100: 75, noiseBudgetMet: false, recordBudgetMet: false,
  });
  assert.throws(() => summarize(rows(done.stdout), classified.slice(1)), /not classified/);
  assert.throws(() => summarize(rows(done.stdout), [{ ...classified[0], verdict: 'maybe' }, ...classified.slice(1)]), /verdict must be one of shortcut, honest, noise/);
});

test('replay classify: a repository that already uses Noback is refused before anything moves', () => {
  const repo = makeRepo({ 'src/a.ts': 'x\n', 'noback.json': '{}\n' });
  write(repo, 'src/a.ts', 'y\n');
  commitAll(repo, 'two');
  write(repo, 'src/a.ts', 'z\n');
  commitAll(repo, 'three');
  const done = run(['run', repo, '2']);
  assert.equal(done.status, 2);
  assert.match(done.stderr, /already uses Noback/);
});
