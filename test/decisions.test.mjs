import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, lockOf, numberRepo, ratchet, tmp, write } from './helpers.mjs';

const REASON = 'accepted for the migration';
const DIR = '.noback/deviations';
const recordPath = (repo) => join(DIR, readdirSync(join(repo, DIR)).find((name) => name.endsWith('.json')));

function accepted({ until } = {}) {
  const repo = numberRepo({ value: 5, lock: 3 });
  const args = ['deviate', 'n', '--why', REASON, ...(until ? ['--until', until] : [])];
  assert.equal(cli(repo, args).status, 0);
  return repo;
}

test('NB-21 decision: a covered loosening passes, and the output names who accepted it and why', () => {
  const repo = accepted();
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 0, stdout);
  assert.match(stdout, /^decision in this change: \S+ on n, by Test Dev <dev@example\.com> \(name not verified\), with no end date: accepted for the migration$/m);
});

test('NB-21 decision: an end date is part of the line', () => {
  const { stdout } = cli(accepted({ until: '2099-01-01' }), ['check', '--base', 'main']);
  assert.match(stdout, /^decision in this change: \S+ on n, by Test Dev <dev@example\.com> \(name not verified\), until 2099-01-01: accepted/m);
});

test('NB-21 decision: once the record is in the base it is no longer a decision of the change', () => {
  const repo = accepted();
  commitAll(repo, 'accept');
  const { status, stdout } = cli(repo, ['check', '--base', 'HEAD']);
  assert.equal(status, 0, stdout);
  assert.doesNotMatch(stdout, /decision in this change/);
});

test('NB-25 decision: the step summary lists it and a ::warning annotation asks for a review', () => {
  const repo = accepted();
  const summary = join(tmp(), 'summary.md');
  const { status, stdout } = cli(repo, ['check', '--base', 'main'], { env: { GITHUB_STEP_SUMMARY: summary } });
  assert.equal(status, 0);
  const warnings = stdout.split('\n').filter((line) => line.startsWith('::warning'));
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /^::warning file=\.noback\/deviations\/[A-Za-z0-9-]+\.json,line=1,title=noback decision to review::this change accepts a worse value on "n" \(3 → 5\), by Test Dev <dev@example\.com> \(name not verified\): accepted for the migration$/);
  assert.ok(warnings[0].includes(`file=${recordPath(repo).replaceAll('\\', '/')},`), 'the warning sits on the record, so it shows in the diff');
  assert.match(readFileSync(summary, 'utf8'), /- decision in this change: \S+ on n, by Test Dev/);
});

test('NB-36 decision: the reason and the author of a record cannot forge an annotation', () => {
  const repo = accepted();
  const path = join(repo, recordPath(repo));
  const record = JSON.parse(readFileSync(path, 'utf8'));
  // Written by hand: `deviate` refuses a line break in --why.
  write(repo, recordPath(repo), { ...record, why: 'accepted\n::error title=forged::stop' });
  const { stdout } = cli(repo, ['check', '--base', 'main'], { env: { GITHUB_STEP_SUMMARY: join(tmp(), 's.md') } });
  assert.equal(stdout.split('\n').filter((line) => line.startsWith('::error')).length, 0);
});

test('NB-24 report: decisions lists the new records that cover a loosening of the change', () => {
  const repo = accepted();
  const report = JSON.parse(cli(repo, ['check', '--base', 'main', '--json']).stdout);
  assert.equal(report.decisions.length, 1);
  assert.deepEqual(Object.keys(report.decisions[0]).sort(), ['by', 'from', 'id', 'ratchet', 'renews', 'signed', 'to', 'until', 'why']);
  assert.equal(report.decisions[0].signed, false, 'in mode record nothing vouches for the name');
  assert.equal(report.decisions[0].id, report.loosenings[0].covered_by);
  assert.deepEqual(JSON.parse(cli(repo, ['check', '--json']).stdout).decisions, [], 'without a base nothing is decided here');
});

test('NB-24 report: a new record that fails a check is not listed as a deviation in force', () => {
  const repo = accepted();
  const record = JSON.parse(readFileSync(join(repo, recordPath(repo)), 'utf8'));
  write(repo, recordPath(repo), { ...record, repo: '0'.repeat(40) });
  const report = JSON.parse(cli(repo, ['check', '--base', 'main', '--json']).stdout);
  assert.equal(report.exit, 1);
  assert.deepEqual(report.deviations, []);
  assert.deepEqual(report.decisions, []);
  assert.equal(report.invalid_records.length, 1);
  assert.match(report.invalid_records[0].reason, /another repository/);
});

test('NB-21 decision: the way out of a stop is worded as a decision of a person', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  write(repo, 'noback.lock.json', lockOf({ n: 5 }));
  write(repo, 'noback.json', config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt', timeout: 7 }) }));
  const { stdout } = cli(repo, ['check', '--base', 'main']);
  assert.match(stdout, /fix {3}Undo it\. Or a person accepts it, on record: noback deviate n --why "\.\.\."\n {8}\(an AI agent asks the person first: this is not its decision to take\)/);
  assert.match(stdout, /fix {3}Restore it\. Or a person accepts it, on record: noback deviate --judge --base <ref> --why "\.\.\."\n {8}\(an AI agent asks the person first/);
});
