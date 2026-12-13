import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, numberRepo, tmp, write, wire } from './helpers.mjs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const sorted = (keys) => [...keys].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

test('SW-24 report: schema, tool version, timestamp, head, base and dirty flag', () => {
  const repo = numberRepo({ value: 3, lock: 3 });
  const head = git(repo, 'rev-parse', 'HEAD');
  write(repo, 'untracked.txt', 'a change that is not committed\n');
  const clean = cli(repo, ['check', '--report', 'out.json']);
  assert.equal(clean.status, 0);
  const report = readJson(join(repo, 'out.json'));
  assert.equal(report.schema, 'safetywire.report/1');
  assert.equal(report.tool.version, pkg.version);
  assert.match(report.timestamp, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/);
  assert.equal(report.head, head);
  assert.equal(report.base, null);
  assert.equal(report.dirty, true);
  assert.equal(report.exit, 0);
  commitAll(repo, 'commit everything');
  cli(repo, ['check', '--report', 'second.json', '--base', 'main']);
  const second = readJson(join(repo, 'second.json'));
  assert.equal(second.base, git(repo, 'rev-parse', 'HEAD'));
});

test('SW-24 report: dirty is false on a clean tree', () => {
  const repo = numberRepo({ value: 3, lock: 3 });
  const outside = join(tmp(), 'out.json');
  cli(repo, ['check', '--report', outside]);
  assert.equal(readJson(outside).dirty, false);
});

test('SW-24 report: every wire carries type, direction, reason, references, verdict, lock, value and difference', () => {
  const repo = makeRepo({
    'v.txt': '5\n',
    'safetywire.json': config({
      a: wire({ type: 'number', better: 'lower', run: 'cat v.txt', why: 'Keep it small.', refs: ['REQ-1'] }),
      b: wire({ type: 'set', better: 'higher', run: 'printf "x\\ny\\n"' }),
    }),
    'safetywire.lock.json': lockOf({ a: 3, b: ['x', 'y', 'z'] }),
  });
  const outside = join(tmp(), 'out.json');
  assert.equal(cli(repo, ['check', '--report', outside]).status, 1);
  const { wires, exit } = readJson(outside);
  assert.equal(exit, 1);
  assert.deepEqual(
    { ...wires.a, expired: undefined },
    {
      type: 'number', better: 'lower', why: 'Keep it small.', refs: ['REQ-1'], verdict: 'broken',
      lock: 3, measured: 5, difference: 2, expired: undefined,
    },
  );
  assert.equal(wires.b.verdict, 'broken');
  assert.deepEqual(wires.b.difference, { added: [], removed: ['z'] });
});

test('SW-24 report: loosenings and deviations in force are listed', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  cli(repo, ['deviate', 'n', '--why', 'accepted for the migration']);
  write(repo, 'safetywire.json', config({ n: wire({ type: 'number', better: 'lower', run: 'cat value.txt', timeout: 7 }) }));
  const { stdout } = cli(repo, ['check', '--json', '--base', 'main']);
  const report = JSON.parse(stdout);
  assert.deepEqual(report.loosenings.map((l) => [l.key, l.covered]), [['lock:n', true], ['wire-changed:n', false]]);
  assert.equal(report.deviations.length, 1);
  assert.equal(report.deviations[0].wire, 'n');
  assert.equal(report.loosenings[0].covered_by, report.deviations[0].id);
});

test('SW-24 report: key order is stable and sorted', () => {
  const repo = numberRepo({ value: 3, lock: 3 });
  const first = JSON.parse(cli(repo, ['check', '--json']).stdout);
  const second = JSON.parse(cli(repo, ['check', '--json']).stdout);
  assert.deepEqual(Object.keys(first), Object.keys(second));
  assert.deepEqual(Object.keys(first), sorted(Object.keys(first)));
  assert.deepEqual(Object.keys(first.wires.n), sorted(Object.keys(first.wires.n)));
});

const twoBroken = () => makeRepo({
  'safetywire.json': config({
    a: wire({ type: 'number', better: 'lower', run: 'echo 9' }),
    b: wire({ type: 'number', better: 'lower', run: 'echo 9' }),
    c: wire({ type: 'number', better: 'lower', run: 'echo 1' }),
  }),
  'safetywire.lock.json': lockOf({ a: 1, b: 1, c: 1 }),
});

test('SW-25 summary: appends a Markdown table of the wires to GITHUB_STEP_SUMMARY', () => {
  const repo = twoBroken();
  const summary = join(tmp(), 'summary.md');
  writeFileSync(summary, 'earlier step\n');
  cli(repo, ['check'], { env: { GITHUB_STEP_SUMMARY: summary } });
  const text = readFileSync(summary, 'utf8');
  assert.ok(text.startsWith('earlier step\n'));
  assert.match(text, /\| Wire \| Verdict \| Lock \| Measured \|/);
  assert.match(text, /\| a \| broken \| 1 \| 9 \|/);
  assert.match(text, /\| c \| pass \| 1 \| 1 \|/);
});

test('SW-25 annotations: one ::error line per broken wire', () => {
  const repo = twoBroken();
  const summary = join(tmp(), 'summary.md');
  const { stdout } = cli(repo, ['check'], { env: { GITHUB_STEP_SUMMARY: summary } });
  const errors = stdout.split('\n').filter((line) => line.startsWith('::error'));
  assert.equal(errors.length, 2);
  assert.match(errors[0], /wire "a"/);
  assert.match(errors[1], /wire "b"/);
  const passing = cli(numberRepo(), ['check'], { env: { GITHUB_STEP_SUMMARY: summary } });
  assert.doesNotMatch(passing.stdout, /::error/);
});

test('SW-25 annotations: nothing is written without GITHUB_STEP_SUMMARY', () => {
  assert.doesNotMatch(cli(twoBroken(), ['check']).stdout, /::error/);
});

test('SW-26 json: prints the report to stdout and nothing else', () => {
  const repo = twoBroken();
  const summary = join(tmp(), 'summary.md');
  const { status, stdout } = cli(repo, ['check', '--json'], { env: { GITHUB_STEP_SUMMARY: summary } });
  assert.equal(status, 1);
  const report = JSON.parse(stdout);
  assert.equal(report.schema, 'safetywire.report/1');
  assert.ok(stdout.endsWith('}\n'));
  assert.doesNotMatch(stdout, /::error|✖|✔/);
});

test('SW-26 json: an error prints nothing on stdout and exits 2', () => {
  const repo = numberRepo();
  write(repo, 'safetywire.json', '{ not json');
  const { status, stdout, stderr } = cli(repo, ['check', '--json']);
  assert.equal(status, 2);
  assert.equal(stdout, '');
  assert.ok(stderr.length > 0);
});
