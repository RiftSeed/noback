import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, numberRepo, tmp, write, ratchet } from './helpers.mjs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const sorted = (keys) => [...keys].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

test('NB-24 report: schema, tool version, timestamp, head, base and dirty flag', () => {
  const repo = numberRepo({ value: 3, lock: 3 });
  const head = git(repo, 'rev-parse', 'HEAD');
  write(repo, 'untracked.txt', 'a change that is not committed\n');
  const clean = cli(repo, ['check', '--report', 'out.json']);
  assert.equal(clean.status, 0);
  const report = readJson(join(repo, 'out.json'));
  assert.equal(report.schema, 'noback.report/1');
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

test('NB-24 report: dirty is false on a clean tree', () => {
  const repo = numberRepo({ value: 3, lock: 3 });
  const outside = join(tmp(), 'out.json');
  cli(repo, ['check', '--report', outside]);
  assert.equal(readJson(outside).dirty, false);
});

test('NB-24 report: every ratchet carries type, direction, reason, references, verdict, lock, value and difference', () => {
  const repo = makeRepo({
    'v.txt': '5\n',
    'noback.json': config({
      a: ratchet({ type: 'number', better: 'lower', run: 'cat v.txt', why: 'Keep it small.', refs: ['REQ-1'] }),
      b: ratchet({ type: 'set', better: 'higher', run: 'printf "x\\ny\\n"' }),
    }),
    'noback.lock.json': lockOf({ a: 3, b: ['x', 'y', 'z'] }),
  });
  const outside = join(tmp(), 'out.json');
  assert.equal(cli(repo, ['check', '--report', outside]).status, 1);
  const { ratchets, exit } = readJson(outside);
  assert.equal(exit, 1);
  assert.deepEqual(
    { ...ratchets.a, expired: undefined, not_searched: undefined, idle_globs: undefined, emptied: undefined },
    {
      type: 'number', better: 'lower', why: 'Keep it small.', refs: ['REQ-1'], verdict: 'slipped',
      lock: 3, measured: 5, difference: 2, expired: undefined, not_searched: undefined, idle_globs: undefined, emptied: undefined,
    },
  );
  assert.equal(ratchets.b.verdict, 'slipped');
  assert.deepEqual(ratchets.b.difference, { added: [], removed: ['z'] });
});

test('NB-24 report: loosenings and deviations in force are listed', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  cli(repo, ['deviate', 'n', '--why', 'accepted for the migration']);
  write(repo, 'noback.json', config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt', timeout: 7 }) }));
  const { stdout } = cli(repo, ['check', '--json', '--base', 'main']);
  const report = JSON.parse(stdout);
  assert.deepEqual(report.loosenings.map((l) => [l.key, l.covered]), [['lock:n', true], ['ratchet-changed:n', false]]);
  assert.equal(report.deviations.length, 1);
  assert.equal(report.deviations[0].ratchet, 'n');
  assert.equal(report.loosenings[0].covered_by, report.deviations[0].id);
});

test('NB-24 report: key order is stable and sorted', () => {
  const repo = numberRepo({ value: 3, lock: 3 });
  const first = JSON.parse(cli(repo, ['check', '--json']).stdout);
  const second = JSON.parse(cli(repo, ['check', '--json']).stdout);
  assert.deepEqual(Object.keys(first), Object.keys(second));
  assert.deepEqual(Object.keys(first), sorted(Object.keys(first)));
  assert.deepEqual(Object.keys(first.ratchets.n), sorted(Object.keys(first.ratchets.n)));
});

const twoSlipped = () => makeRepo({
  'noback.json': config({
    a: ratchet({ type: 'number', better: 'lower', run: 'echo 9' }),
    b: ratchet({ type: 'number', better: 'lower', run: 'echo 9' }),
    c: ratchet({ type: 'number', better: 'lower', run: 'echo 1' }),
  }),
  'noback.lock.json': lockOf({ a: 1, b: 1, c: 1 }),
});

test('NB-25 summary: appends a Markdown table of the ratchets to GITHUB_STEP_SUMMARY', () => {
  const repo = twoSlipped();
  const summary = join(tmp(), 'summary.md');
  writeFileSync(summary, 'earlier step\n');
  cli(repo, ['check'], { env: { GITHUB_STEP_SUMMARY: summary } });
  const text = readFileSync(summary, 'utf8');
  assert.ok(text.startsWith('earlier step\n'));
  assert.match(text, /\| Ratchet \| Verdict \| Lock \| Measured \|/);
  assert.match(text, /\| a \| slipped \| 1 \| 9 \|/);
  assert.match(text, /\| c \| pass \| 1 \| 1 \|/);
});

test('NB-25 annotations: one ::error line per slipped ratchet', () => {
  const repo = twoSlipped();
  const summary = join(tmp(), 'summary.md');
  const { stdout } = cli(repo, ['check'], { env: { GITHUB_STEP_SUMMARY: summary } });
  const errors = stdout.split('\n').filter((line) => line.startsWith('::error'));
  assert.equal(errors.length, 2);
  assert.match(errors[0], /ratchet "a"/);
  assert.match(errors[1], /ratchet "b"/);
  const passing = cli(numberRepo(), ['check'], { env: { GITHUB_STEP_SUMMARY: summary } });
  assert.doesNotMatch(passing.stdout, /::error/);
});

test('NB-25 annotations: nothing is written without GITHUB_STEP_SUMMARY', () => {
  assert.doesNotMatch(cli(twoSlipped(), ['check']).stdout, /::error/);
});

test('NB-26 json: prints the report to stdout and nothing else', () => {
  const repo = twoSlipped();
  const summary = join(tmp(), 'summary.md');
  const { status, stdout } = cli(repo, ['check', '--json'], { env: { GITHUB_STEP_SUMMARY: summary } });
  assert.equal(status, 1);
  const report = JSON.parse(stdout);
  assert.equal(report.schema, 'noback.report/1');
  assert.ok(stdout.endsWith('}\n'));
  assert.doesNotMatch(stdout, /::error|✖|✔/);
});

test('NB-26 json: an error prints nothing on stdout and exits 2', () => {
  const repo = numberRepo();
  write(repo, 'noback.json', '{ not json');
  const { status, stdout, stderr } = cli(repo, ['check', '--json']);
  assert.equal(status, 2);
  assert.equal(stdout, '');
  assert.ok(stderr.length > 0);
});

test('NB-24 today: the report names the date used for expiries and where it came from', () => {
  const repo = numberRepo({ value: 3, lock: 3 });
  const clock = JSON.parse(cli(repo, ['check', '--json']).stdout);
  assert.deepEqual(Object.keys(clock.today), ['date', 'source']);
  assert.match(clock.today.date, /^\d{4}-\d\d-\d\d$/);
  assert.equal(clock.today.source, 'clock');
  const forced = JSON.parse(cli(repo, ['check', '--json'], { env: { NOBACK_TODAY: '2031-02-03' } }).stdout);
  assert.deepEqual(forced.today, { date: '2031-02-03', source: 'NOBACK_TODAY' });
  const empty = JSON.parse(cli(repo, ['check', '--json'], { env: { NOBACK_TODAY: '' } }).stdout);
  assert.equal(empty.today.source, 'clock');
});

test('NB-24 today: a forced date is printed on one line after the judge line, a clock date is not printed', () => {
  const repo = numberRepo({ value: 3, lock: 3 });
  const lines = cli(repo, ['check'], { env: { NOBACK_TODAY: '2031-02-03' } }).stdout.split('\n');
  assert.match(lines[0], /^judge: working tree/);
  assert.equal(lines[1], 'today: 2031-02-03 (NOBACK_TODAY)');
  assert.equal(lines.filter((line) => line.startsWith('today:')).length, 1);
  assert.doesNotMatch(cli(repo, ['check']).stdout, /^today:/m);
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'other.txt', 'x\n');
  commitAll(repo, 'work');
  const withBase = cli(repo, ['check', '--base', 'main'], { env: { NOBACK_TODAY: '2031-02-03' } }).stdout.split('\n');
  assert.equal(withBase[0], 'today: 2031-02-03 (NOBACK_TODAY)');
  assert.equal(cli(repo, ['check', '--base', 'main', '--json'], { env: { NOBACK_TODAY: '2031-02-03' } }).stdout[0], '{');
});
