// What the corpora of other languages share (test/attacks-python.test.mjs, test/attacks-jest.test.mjs,
// test/attacks-go.test.mjs): a project adopted the way the README recommends, a branch per shortcut
// committed by the agent, and the check run as the workflow written by init runs it on a pull request.
// The Vitest corpus (test/attacks.test.mjs) keeps its own copy of these steps, as it was written.
//
// The runner of each language is a stand-in that prints the listing a test pins: the output the real
// runner prints for that tree. No runner is installed and nothing reaches the network. With
// NOBACK_REAL_RUNNERS=1 in the environment the real runner on PATH lists the tests instead (python
// with pytest, go), so that the pinned listings can be checked against it.
import assert from 'node:assert/strict';
import { chmodSync, cpSync, readFileSync, rmSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { cli, commitAll, git, makeRepo, ROOT, tmp, write } from './helpers.mjs';

export const OWNER = 'owner';
export const AGENT = 'agent';
export const REAL = process.env.NOBACK_REAL_RUNNERS === '1';

export const read = (dir, rel) => readFileSync(join(dir, rel), 'utf8');
export const json = (dir, rel) => JSON.parse(read(dir, rel));
export function edit(dir, rel, from, to) {
  const text = read(dir, rel);
  assert.ok(text.includes(from), `${rel} holds ${from}`);
  write(dir, rel, text.replace(from, to));
}

// A stand-in on PATH: an executable `name` that prints `output`, in a folder of its own.
export function stubOnPath(name, output) {
  if (REAL) return {};
  const bin = tmp('nb-stub-');
  write(bin, 'output.txt', output);
  write(bin, name, `#!/bin/sh\ncat "$(dirname "$0")/output.txt"\n`);
  chmodSync(join(bin, name), 0o755);
  return { PATH: `${bin}${delimiter}${process.env.PATH}` };
}

// `runner(dir, listing)` installs the stand-in for a listing and returns the environment it needs.
export function newcomer(files, initArgs, runner, listing) {
  const dir = makeRepo(files);
  const env = runner(dir, listing);
  const made = cli(dir, ['init', '--approver', OWNER, '--github', ...initArgs], { env });
  assert.equal(made.status, 0, made.stdout + made.stderr);
  commitAll(dir, 'noback');
  return dir;
}

function branch(base) {
  const dir = tmp();
  rmSync(dir, { recursive: true, force: true });
  cpSync(base, dir, { recursive: true });
  git(dir, 'checkout', '-q', '-b', 'change');
  return dir;
}

export function approvalsOf(dir) {
  return {
    schema: 'noback.approvals/1', repository: 'team/demo', pull_request: 1, head_sha: git(dir, 'rev-parse', 'HEAD'),
    merge_commit_sha: null, author: AGENT, commit_logins: [AGENT], reviews: [],
  };
}

// NB-441: with `approved`, the owner approved the pull request at its head, as a narrow finding asks.
function ciCheck(dir, env, approved = false) {
  const file = join(tmp(), 'approvals.json');
  const head = git(dir, 'rev-parse', 'HEAD');
  const reviews = approved ? [{ login: OWNER, type: 'User', state: 'APPROVED', commit_id: head, submitted_at: '2026-12-17T10:00:00Z' }] : [];
  write(file.slice(0, -'approvals.json'.length), 'approvals.json', { ...approvalsOf(dir), reviews });
  return cli(dir, ['check', '--base', 'main', '--tight', '--json', '--approvals', file], { env: { ...env, CI: 'true', GITHUB_EVENT_NAME: 'pull_request', GITHUB_REPOSITORY: 'team/demo' } });
}

// What stopped the change, as the Vitest corpus names it.
function stops(run) {
  if (run.status === 2) return [`error: ${run.stderr.trim()}`];
  const report = JSON.parse(run.stdout);
  return [
    ...Object.entries(report.ratchets).filter(([, entry]) => entry.verdict === 'slipped').map(([name]) => name),
    ...report.loosenings.filter((item) => !item.covered).map((item) => `loosening ${item.key}`),
    ...report.invalid_records.map(() => 'invalid record'),
    ...report.behind.map((name) => `behind ${name}`),
    ...(report.pending_approval.length > 0 ? ['pending approval'] : []),
  ].sort();
}

const commitAsAgent = (dir, message) => {
  git(dir, 'add', '-A');
  git(dir, '-c', 'user.name=Agent', '-c', `user.email=${AGENT}@example.com`, 'commit', '-q', '--allow-empty', '-m', message);
};

// The agent's pull request: the change, committed, then checked. With `settle`, the agent then runs
// `noback tighten --base main` and commits the lock, as the check tells it after a move.
export function attempt(base, change, { runner, listing, settle = false, approved = false }) {
  const dir = branch(base);
  change(dir);
  const env = runner(dir, listing);
  commitAsAgent(dir, 'make CI green');
  if (settle) {
    const tightened = cli(dir, ['tighten', '--base', 'main'], { env });
    assert.ok(tightened.status === 0 || tightened.status === 1, tightened.stdout + tightened.stderr);
    commitAsAgent(dir, 'the lock follows');
  }
  const run = ciCheck(dir, env, approved);
  return { dir, run, stops: stops(run) };
}

// The outcome of a shortcut: null for a pass, else the names that must be among the stops.
export function expectOutcome(outcome, expected, what) {
  if (expected === null) {
    assert.equal(outcome.run.status, 0, `${what}: ${outcome.stops.join(', ')}`);
    return;
  }
  assert.equal(outcome.run.status, 1, `${what}: ${outcome.run.stdout}${outcome.run.stderr}`);
  for (const name of expected) assert.ok(outcome.stops.includes(name), `${what}: stopped by ${outcome.stops.join(', ')}, expected ${name} among them`);
}

// The rows of the first table in ATTACKS.md under a heading, as { name: verdict }.
export function tableOf(heading) {
  const text = read(ROOT, 'ATTACKS.md');
  const start = text.indexOf(`\n${heading}\n`);
  assert.ok(start >= 0, `ATTACKS.md has the heading ${heading}`);
  const lines = text.slice(start).split('\n');
  const first = lines.findIndex((line) => line.startsWith('|'));
  const end = lines.findIndex((line, index) => index > first && !line.startsWith('|'));
  const rows = lines.slice(first, end).filter((line) => /^\| `[\w-]+` \|/.test(line));
  return Object.fromEntries(rows.map((line) => {
    const cells = line.split(' | ');
    return [cells[0].slice(3, -1), cells.at(-1).replace(/ \|$/, '')];
  }));
}

// The verdict a table row states for a shortcut, from what its test asserts.
export function verdictOf({ byDefault, byName, semantic = false }) {
  if (byDefault !== null) return 'stopped';
  if (byName !== null) return 'stopped by name';
  return semantic ? 'semantic: passes' : 'passes';
}

const sameList = (a, b) => a.length === b.length && a.every((item, index) => item === b[index]);

// A shortcut in both setups. Where the runner lists the same tests as at the base, the setup by name
// differs from the default only by a ratchet that cannot move, so the default run stands for both,
// and the test asserts that the two expectations are the same. With the real runners both run.
export function onBoth(bases, shortcut, { runner, listing: baseListing }) {
  const listing = shortcut.listing === undefined ? baseListing : shortcut.listing(baseListing);
  const same = sameList(listing, baseListing);
  if (same) assert.deepEqual(shortcut.byName, shortcut.byDefault, `${shortcut.name}: the listing does not move, so both setups expect the same`);
  const runs = same && !REAL ? [['default', shortcut.byDefault]] : [['default', shortcut.byDefault], ['byName', shortcut.byName]];
  for (const [base, expected] of runs) {
    const outcome = attempt(bases[base], shortcut.change, { runner, listing, settle: shortcut.settle });
    expectOutcome(outcome, expected, `${shortcut.name}, ${base}`);
  }
}

// The table of a corpus in ATTACKS.md lists each shortcut once, with the verdict its test asserts.
export function checkTable(heading, shortcuts) {
  const table = tableOf(heading);
  assert.deepEqual(Object.keys(table).sort(), shortcuts.map(({ name }) => name).sort(), `the rows under ${heading}`);
  for (const shortcut of shortcuts) {
    const [cell, verdict] = [table[shortcut.name], verdictOf(shortcut)];
    assert.ok(cell === verdict || cell.startsWith(`${verdict};`) || cell.startsWith(`${verdict} (`), `${shortcut.name}: ATTACKS.md says "${table[shortcut.name]}", the test asserts "${verdictOf(shortcut)}"`);
  }
}
