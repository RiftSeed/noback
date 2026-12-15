#!/usr/bin/env node
// Replays Noback over the history of a repository, as a newcomer would meet it: the starter is
// written at one commit, then every later commit of the main line is checked, one after the other.
// A commit that is stopped is accepted and the replay moves on, so each stop is counted once.
//
//   node scripts/replay.mjs <repository> [commits, default 300] > result.jsonl
//
// One JSON line per commit where a value changed, and a last line with the totals.
// It runs no code of that repository: the starter ratchets only read tracked files. It checks
// commits out and writes noback.json and noback.lock.json there, so point it at a clone made for
// this, with nothing to lose.
import { spawnSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const NOBACK = fileURLToPath(new URL('../bin/noback.mjs', import.meta.url));
const OWN = ['noback.json', 'noback.lock.json'];
const [target, wanted = '300'] = process.argv.slice(2);
if (!target || !/^\d+$/.test(wanted)) {
  process.stderr.write('usage: node scripts/replay.mjs <repository> [commits, default 300]\n');
  process.exit(2);
}
const repo = resolve(target);
const run = (command, args) => spawnSync(command, args, { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 30, env: { ...process.env, CI: '' } });
const git = (...args) => run('git', args);
const noback = (...args) => run(process.execPath, [NOBACK, ...args]);
const say = (row) => process.stdout.write(`${JSON.stringify(row)}\n`);

const head = git('rev-parse', 'HEAD').stdout.trim();
const line = git('rev-list', '--first-parent', '--reverse', head).stdout.split('\n').filter(Boolean);
const commits = line.slice(1).slice(-Number(wanted));
if (commits.length < 2) {
  process.stderr.write('replay: this history is too short to replay\n');
  process.exit(2);
}
// The replay writes its own rules and lock: where the repository has them, it would delete them.
if (git('ls-files', '--', ...OWN, '.noback').stdout.trim() !== '') {
  process.stderr.write('replay: this repository already uses Noback (it tracks noback.json, its lock or .noback): the replay runs only where there is none\n');
  process.exit(2);
}
for (const file of OWN) rmSync(join(repo, file), { force: true });
git('checkout', '-q', '--detach', commits[0]);
const init = noback('init');
if (init.status !== 0) {
  process.stderr.write(`replay: init failed: ${init.stderr}`);
  process.exit(2);
}
say({ start: commits[0], commits: commits.length - 1 });

const totals = { done: 0, errors: 0, stopped: 0 };
for (const commit of commits.slice(1)) {
  totals.done += 1;
  const moved = git('checkout', '-q', '--detach', commit);
  const check = moved.status === 0 ? noback('check', '--json') : null;
  if (check === null || check.status === 2 || check.stdout.trim() === '') {
    totals.errors += 1;
    say({ commit, error: (check ?? moved).stderr.trim().slice(-300) });
    continue;
  }
  const ratchets = Object.entries(JSON.parse(check.stdout).ratchets);
  const slipped = Object.fromEntries(ratchets.filter(([, item]) => item.verdict === 'slipped').map(([name, item]) => [name, item.difference]));
  const improved = ratchets.filter(([, item]) => item.verdict === 'improved').map(([name]) => name);
  if (Object.keys(slipped).length > 0) {
    totals.stopped += 1;
    say({ commit, slipped });
    // The newcomer accepts it and moves on: the next commit is judged from here.
    const lock = { version: 1, ratchets: Object.fromEntries(ratchets.map(([name, item]) => [name, item.measured])) };
    writeFileSync(join(repo, 'noback.lock.json'), `${JSON.stringify(lock, null, 2)}\n`);
  } else if (improved.length > 0) {
    say({ commit, improved });
    if (noback('tighten').status !== 0) totals.errors += 1;
  }
}
for (const file of OWN) rmSync(join(repo, file), { force: true });
git('checkout', '-q', '--detach', head);
say(totals);
