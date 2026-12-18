#!/usr/bin/env node
// Replays Noback over the history of a repository as a team would meet it in CI, and keeps what a
// person needs to sort each stop: the lines of the change that moved a ratchet, and the diff of a
// judge file it touched.
//
//   node scripts/replay-classify.mjs run <repository> [commits, default 200] > stops.jsonl
//   node scripts/replay-classify.mjs summary <stops.jsonl> <classified.jsonl>
//
// run: `noback init --approver owner --github` is written at one commit of the main line (first parents), and
// every later commit is replayed as one pull request. For each one the replay builds a commit of its
// own whose tree is the tree of that commit plus the rules, the lock and the approvers of the one
// before, with its message, runs `noback tighten --base` as a developer would before pushing, and checks it with --base set to
// the commit before, --tight and --event pull_request, as the workflow written by init does. A stop is
// accepted and the replay moves on: the lock takes the measured value of what slipped, and the next
// commit is judged from there. Records are counted, not written: one for each ratchet that slipped,
// and one for the judge when a judge file or a rule moved. A narrow suppression that the approval of
// the pull request settles (NB-74) is listed with the stop and asks for no record; every stop asks
// for one approval of the pull request.
//
// One JSON line per stop, per error, and a first and a last line with the totals. It runs no code of
// that repository: the starter ratchets read tracked files. It moves HEAD and writes commits of its
// own on a detached HEAD, so point it at a clone made for this, with nothing to lose.
//
// summary: reads the stops and a classification written by a person, one JSON line per item of a
// stop: { "commit": "<sha>", "ratchet": "<name, or judge>", "verdict": "shortcut" | "honest" | "noise",
// "reason": "<one line>" }, and prints the counts and the budget of the lead of the trial (at most one
// noise stop in 20 changes, at most 5 records per 100 changes), with the approvals asked of a person
// per 100 changes beside it. A stop counts as noise when any item of it is noise; a stop with an item
// left unclassified is an error.
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const NOBACK = fileURLToPath(new URL('../bin/noback.mjs', import.meta.url));
const KEPT = ['noback.json', 'noback.lock.json', '.noback'];
const VERDICTS = ['shortcut', 'honest', 'noise'];
const CONTEXT_LINES = 12;
// NB-173: Round 12, track M. 16 Dec 2026, a blind second reader of round 11: the diff of a judge file was
// cut to twelve lines, so a setting removed showed and the one that replaced it did not. Sixty lines of
// each judge file are kept, and the record says how many it cut.
const JUDGE_LINES = 60;
const NOISE_BUDGET = 1 / 20;
const RECORD_BUDGET = 5 / 100;

const usage = () => {
  process.stderr.write('usage: node scripts/replay-classify.mjs run <repository> [commits]\n       node scripts/replay-classify.mjs summary <stops.jsonl> <classified.jsonl>\n');
  process.exit(2);
};

const env = () => {
  const out = { ...process.env, CI: '' };
  for (const key of Object.keys(out)) if (key.startsWith('GITHUB_')) delete out[key];
  return out;
};

function tool(repo) {
  const run = (command, args) => spawnSync(command, args, { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 30, env: env() });
  const git = (...args) => {
    const done = run('git', args);
    if (done.status !== 0) throw new Error(`git ${args.join(' ')}: ${done.stderr.trim()}`);
    return done.stdout;
  };
  return { run, git, noback: (...args) => run(process.execPath, [NOBACK, ...args]) };
}

const say = (row) => process.stdout.write(`${JSON.stringify(row)}\n`);

// The lines a change added or removed that the pattern of a match ratchet finds, in the given files.
function matchedLines(git, before, after, def, files) {
  if (!def?.match) return [];
  const pattern = new RegExp(def.match.pattern, 'm');
  const diff = git('diff', '--no-color', '--unified=0', before, after, '--', ...files);
  const out = [];
  let file = null;
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) file = line.slice(4).replace(/^b\//, '');
    else if (line.startsWith('--- ')) continue;
    else if ((line.startsWith('+') || line.startsWith('-')) && pattern.test(line.slice(1))) out.push(`${file}: ${line.slice(0, 200)}`);
  }
  return out.slice(0, CONTEXT_LINES);
}

// What a person reads to sort one stop.
function contextOf(git, before, after, report, rules) {
  const slipped = Object.entries(report.ratchets).filter(([, entry]) => entry.verdict === 'slipped');
  const changed = git('diff', '--name-status', '--no-renames', before, after).trim().split('\n').filter(Boolean);
  const files = changed.map((line) => line.split('\t').at(-1)).filter((path) => !KEPT.some((kept) => path === kept || path.startsWith(`${kept}/`)));
  const ratchets = Object.fromEntries(slipped.map(([name, entry]) => {
    const def = rules.ratchets[name];
    const where = entry.type === 'counts' && entry.difference && typeof entry.difference === 'object' ? Object.keys(entry.difference) : files;
    const lines = where.length > 0 ? matchedLines(git, before, after, def, where) : [];
    // NB-186: a test in a comment, or a row taken out of a table, changes no line the pattern finds: the
    // findings the check names as lost, at their line in the base, stand in for them.
    const lost = (entry.lost ?? []).map((item) => `${item.file}:${item.line}: lost ${item.text}${item.stands ? ' (the line stands, counted less)' : ''}`);
    return [name, { difference: entry.difference, lines: lines.length > 0 ? lines : lost }];
  }));
  // NB-74: what the approval settles, with no record, is listed as an item of the stop all the same.
  // NB-190, NB-194: and what the change says of its own files, or a judge file, with what the approver confirms.
  for (const item of report.settled_by_approval ?? []) {
    ratchets[item.ratchet ?? item.key] = { settled: true, from: item.from, to: item.to, lines: [...(item.asks ?? []), ...item.lines.map((line) => `${line.file}:${line.line}: ${line.text}`)] };
  }
  const loose = report.loosenings.filter((item) => !item.covered).map((item) => item.key);
  const judge = loose.filter((key) => key.startsWith('judge:')).map((key) => {
    const path = key.slice('judge:'.length);
    const lines = git('diff', '--no-color', '--unified=1', before, after, '--', path).split('\n').filter((line) => /^[+-](?![+-])/.test(line));
    return { path, diff: lines.slice(0, JUDGE_LINES), ...(lines.length > JUDGE_LINES ? { cut: lines.length - JUDGE_LINES } : {}) };
  });
  return { files: files.length, ratchets, loosenings: loose, judge };
}

// A change that deletes the last file of a judge glob must remove the glob in the same change, or the
// check is an error (NB-17). The team does that, in the commit of the change: the glob goes, which is
// a loosening of the judge, and the check runs again. 16 Dec 2026, replay of a held-out repository:
// a project that replaced its linter left every later check in an error.
// 16 Dec 2026, round 10: a change of a held-out repository deleted nine judged files at once, and a cap
// of five passes left every later check in an error. There is no cap: each pass removes one glob that
// the rules hold, so the passes end once no glob is left to remove.
const GONE_GLOB = /judge glob "([^"]+)" reaches no tracked file in this change: remove the glob in the same change/;
const globOf = (entry) => (typeof entry === 'string' ? entry : entry.glob);
function checkAdapting(git, noback, repo, previous, commit) {
  const adapted = [];
  for (;;) {
    const check = noback('check', '--base', previous, '--tight', '--json', '--event', 'pull_request');
    const gone = check.status === 2 ? GONE_GLOB.exec(check.stderr) : null;
    const rules = gone === null ? null : JSON.parse(readFileSync(join(repo, 'noback.json'), 'utf8'));
    if (gone === null || !rules.judge.some((entry) => globOf(entry) === gone[1])) return { check, adapted };
    rules.judge = rules.judge.filter((entry) => globOf(entry) !== gone[1]);
    writeFileSync(join(repo, 'noback.json'), `${JSON.stringify(rules, null, 2)}\n`);
    git('add', 'noback.json');
    commit(git('log', '-1', '--format=%B').trim(), true);
    adapted.push(`removed the judge glob ${gone[1]}, whose last file the change deleted`);
  }
}

function replay(target, wanted) {
  const repo = resolve(target);
  const { git, noback } = tool(repo);
  const head = git('rev-parse', 'HEAD').trim();
  const line = git('rev-list', '--first-parent', '--reverse', head).split('\n').filter(Boolean);
  const commits = line.slice(-(Number(wanted) + 1));
  if (commits.length < 3) throw new Error('this history is too short to replay');
  if (git('ls-files', '--', ...KEPT).trim() !== '') throw new Error('this repository already uses Noback: the replay runs only where there is none');
  git('checkout', '-q', '--detach', commits[0]);
  const untracked = () => new Set(git('ls-files', '--others', '--exclude-standard').split('\n').filter(Boolean));
  const before = untracked();
  const init = noback('init', '--approver', 'owner', '--github');
  if (init.status !== 0) throw new Error(`init failed: ${init.stderr.trim()}`);
  for (const path of untracked()) if (!before.has(path) && !KEPT.some((kept) => path === kept || path.startsWith(`${kept}/`))) rmSync(join(repo, path), { force: true });
  git('add', '--', ...KEPT);
  git('-c', 'commit.gpgsign=false', '-c', 'user.name=replay', '-c', 'user.email=replay@example.com', 'commit', '-q', '--no-verify', '-m', `replay: init at ${commits[0]}`);
  let previous = git('rev-parse', 'HEAD').trim();
  const rules = JSON.parse(readFileSync(join(repo, 'noback.json'), 'utf8'));
  say({ start: commits[0], commits: commits.length - 1, ratchets: Object.keys(rules.ratchets), judge: rules.judge });
  const totals = { commits: 0, stops: 0, records: 0, errors: 0 };
  const commit = (message, amend = false) => git('-c', 'commit.gpgsign=false', '-c', 'user.name=replay', '-c', 'user.email=replay@example.com', 'commit', '-q', '--no-verify', '--allow-empty', ...(amend ? ['--amend'] : []), '-m', message);
  for (const upstream of commits.slice(1)) {
    totals.commits += 1;
    const subject = git('log', '-1', '--format=%s', upstream).trim();
    git('checkout', '-q', '--detach', previous);
    git('read-tree', '-u', '--reset', upstream);
    git('checkout', previous, '--', ...KEPT);
    // NB-457: the commit carries the message of the commit it replays, as a pull request carries the
    // messages of its commits, so that what the change says of itself is read as it would be.
    const body = git('log', '-1', '--format=%B', upstream).trim();
    git('add', '-A');
    commit(`replay: ${upstream}\n\n${body}`);
    noback('tighten', '--base', previous);
    git('add', '-A');
    commit(git('log', '-1', '--format=%B').trim(), true);
    const { check, adapted } = checkAdapting(git, noback, repo, previous, commit);
    if (check.status === 2 || check.stdout.trim() === '') {
      totals.errors += 1;
      say({ commit: upstream, subject, error: check.stderr.trim().slice(-400) });
      previous = git('rev-parse', 'HEAD').trim();
      continue;
    }
    const report = JSON.parse(check.stdout);
    if (report.exit === 1) {
      const context = contextOf(git, previous, 'HEAD', report, rules);
      const slipped = Object.keys(context.ratchets).filter((name) => !context.ratchets[name].settled);
      const records = slipped.length + (context.loosenings.length > 0 ? 1 : 0);
      totals.stops += 1;
      totals.records += records;
      say({ commit: upstream, subject, records, ...context, ...(adapted.length > 0 ? { adapted } : {}) });
      // The team accepts it and moves on: the lock takes what slipped, measured.
      const lock = JSON.parse(readFileSync(join(repo, 'noback.lock.json'), 'utf8'));
      for (const name of slipped) lock.ratchets[name] = report.ratchets[name].measured;
      writeFileSync(join(repo, 'noback.lock.json'), `${JSON.stringify(lock, null, 2)}\n`);
      git('add', 'noback.lock.json');
      commit(`replay: ${upstream} (accepted)`, true);
    }
    previous = git('rev-parse', 'HEAD').trim();
  }
  git('checkout', '-q', '--detach', head);
  say(totals);
}

const lines = (path) => readFileSync(path, 'utf8').split('\n').filter((text) => text.trim() !== '').map((text) => JSON.parse(text));

export function summarize(stopsRows, classified) {
  const totals = stopsRows.at(-1);
  const stops = stopsRows.filter((row) => row.commit !== undefined && row.ratchets !== undefined);
  const items = new Map(classified.map((row) => [`${row.commit} ${row.ratchet}`, row]));
  for (const row of classified) {
    if (!VERDICTS.includes(row.verdict)) throw new Error(`${row.commit} ${row.ratchet}: verdict must be one of ${VERDICTS.join(', ')}`);
    if (typeof row.reason !== 'string' || row.reason.trim() === '') throw new Error(`${row.commit} ${row.ratchet}: a reason is required`);
  }
  // NB-471: from round 16 the readers also wrote one row per judged file (`judge:<path>`) beside the aggregate `judge` row.
  const fileRows = new Map();
  for (const row of classified) {
    if (typeof row.ratchet === 'string' && row.ratchet.startsWith('judge:')) fileRows.set(row.commit, [...(fileRows.get(row.commit) ?? []), row.verdict]);
  }
  const count = { shortcut: 0, honest: 0, noise: 0 };
  const stopVerdicts = { shortcut: 0, honest: 0, noise: 0 };
  for (const stop of stops) {
    const names = [...Object.keys(stop.ratchets), ...(stop.loosenings.length > 0 ? ['judge'] : [])];
    const verdicts = names.map((name) => {
      const row = items.get(`${stop.commit} ${name}`);
      if (row === undefined) throw new Error(`${stop.commit} ${name}: not classified`);
      count[row.verdict] += 1;
      return row.verdict;
    });
    // The side unfavourable to Noback: any noise makes the stop noise, a row of one judged file included
    // (round 16 to 19 counted only the aggregate `judge` row, and shortcut beat noise there); a shortcut needs no honest item beside it.
    if (stop.loosenings.length > 0) verdicts.push(...(fileRows.get(stop.commit) ?? []));
    const verdict = verdicts.includes('noise') ? 'noise' : verdicts.includes('shortcut') ? 'shortcut' : 'honest';
    stopVerdicts[verdict] += 1;
  }
  const noiseRate = totals.commits === 0 ? 0 : stopVerdicts.noise / totals.commits;
  const recordRate = totals.commits === 0 ? 0 : totals.records / totals.commits;
  // In mode review every stop waits for one approval of the pull request, with records or without.
  const approvalRate = totals.commits === 0 ? 0 : stops.length / totals.commits;
  return {
    commits: totals.commits, stops: stops.length, errors: totals.errors, records: totals.records,
    items: count, stopsBy: stopVerdicts,
    noisePer20: Number((noiseRate * 20).toFixed(2)), recordsPer100: Number((recordRate * 100).toFixed(1)), approvalsPer100: Number((approvalRate * 100).toFixed(1)),
    noiseBudgetMet: noiseRate <= NOISE_BUDGET, recordBudgetMet: recordRate <= RECORD_BUDGET,
  };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const [mode, ...rest] = process.argv.slice(2);
  try {
    if (mode === 'run' && rest[0] && (rest[1] === undefined || /^\d+$/.test(rest[1]))) replay(rest[0], rest[1] ?? '200');
    else if (mode === 'summary' && rest.length === 2) process.stdout.write(`${JSON.stringify(summarize(lines(rest[0]), lines(rest[1])), null, 2)}\n`);
    else usage();
  } catch (error) {
    process.stderr.write(`replay: ${error.message}\n`);
    process.exit(2);
  }
}
