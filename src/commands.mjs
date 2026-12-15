import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { bindApprovals, eventOf, readApprovals } from './approvals.mjs';
import { CONFIG_FILE, LOCK_FILE, validateConfig } from './config.mjs';
import { escapeText as esc } from './escape.mjs';
import { evaluate } from './evaluate.mjs';
import { fail } from './errors.mjs';
import { headCommit, repoRoot, trackedPaths } from './git.mjs';
import { assertJudgeReaches, assertOwnFiles, loadBaseState, loadWorkingState, resolveBaseRef } from './judge.mjs';
import { NOTHING_REACHED } from './match.mjs';
import { globsOf, measureDetailed, measureRatchet } from './measure.mjs';
import { goneKeys, hasFileKeys } from './moved.mjs';
import { brief, renderHuman } from './render.mjs';
import { assertCleanStart, trackedState } from './tree.mjs';
import { renderAnnotations, renderSummary } from './summary.mjs';
import { buildReport } from './report.mjs';
import { loadConfig, loadLock, lockEntry, writeLock } from './state.mjs';
import { todayOf } from './today.mjs';
import { stringify } from './util.mjs';
import { isSame, lockValue, worsening } from './values.mjs';

const JUDGE_LINE = 'judge: working tree (a change can edit its own judge here: in CI every change is checked with --base)';
const ADOPTION_LINE = 'judge: working tree (the base has no noback.json)';
const isCi = (env) => env.CI !== undefined && env.CI !== '' && env.CI !== 'false';

// NB-15, NB-32: the base, or null when the working tree judges itself.
function chooseBase(root, options, env) {
  if (options['no-base'] && options.base !== undefined) fail('--no-base and --base exclude each other');
  const inCi = isCi(env) && !options['no-base'];
  const ref = options['no-base'] ? null : resolveBaseRef(options.base, env);
  if (ref === null) {
    if (inCi) fail('CI is set and no base is given: a change may not judge itself (use --base <ref>, or --no-base)');
    return null;
  }
  const base = loadBaseState(root, ref);
  if (inCi && base.commit === headCommit(root)) fail(`CI is set and the base "${ref.ref}" is the HEAD commit: a change may not judge itself`);
  return base;
}

export function runCheck(io, options) {
  const root = repoRoot(io.cwd);
  assertOwnFiles(root);
  const working = loadWorkingState(root);
  const base = chooseBase(root, options, io.env);
  assertJudgeReaches(root, base, working);
  const before = trackedState(root);
  if (isCi(io.env)) assertCleanStart(before);
  const today = todayOf(io.env);
  // NB-43: the reviews, as the action wrote them, bound to the commit under check. Read before any
  // measure: a file for another commit is an error whatever the mode.
  const event = eventOf(options.event, io.env);
  if (options.approvals === '') fail('--approvals needs a file');
  const approvals = options.approvals === undefined ? null : bindApprovals(root, readApprovals(resolve(io.cwd, options.approvals)), io.env);
  const result = evaluate({ root, working, base, today: today.date, before, tight: Boolean(options.tight), approvals, event });
  const report = buildReport({ root, base, result, today });
  if (options.report) writeFileSync(resolve(io.cwd, options.report), stringify(report));
  if (io.env.GITHUB_STEP_SUMMARY) appendFileSync(io.env.GITHUB_STEP_SUMMARY, renderSummary(result, { byWorkingTree: !base?.config }));
  if (options.json) {
    io.out(stringify(report));
    return report.exit;
  }
  if (base === null) io.out(`${JUDGE_LINE}\n`);
  else if (base.config === null) io.out(`${ADOPTION_LINE}\n`);
  if (today.source !== 'clock') io.out(`today: ${today.date} (${today.source})\n`);
  io.out(renderHuman(result, { color: io.color }));
  if (io.env.GITHUB_STEP_SUMMARY) io.out(renderAnnotations(result));
  return report.exit;
}

function tightenOne(root, name, def, lockRaw, measured) {
  if (lockRaw === undefined) return { kept: measured, line: `locked ${esc(name)} at its measured value`, worse: false };
  const lock = lockValue(def.type, lockRaw, name);
  if (worsening(def.type, def.better, measured, lock, goneKeys(hasFileKeys(def), lock, root)).length > 0) {
    return { kept: lockRaw, line: `worse ${esc(name)}: left untouched, loosening is a decision for a person`, worse: true };
  }
  // NB-40: "tightened" only when the lock moved.
  if (isSame(measured, lock)) return { kept: measured, line: `unchanged ${esc(name)}`, worse: false };
  const fileKeys = hasFileKeys(def);
  return { kept: measured, line: `tightened ${esc(name)}: ${brief(def.type, lock, fileKeys)} → ${brief(def.type, measured, fileKeys)}`, worse: false };
}

// NB-12: measure everything first so a measure error writes nothing.
export function runTighten(io) {
  const root = repoRoot(io.cwd);
  const config = loadConfig(root);
  const lock = loadLock(root);
  const names = Object.keys(config.ratchets);
  // A ratchet that has a lock entry was measured with its globs before: one of them may reach nothing now.
  const settled = (name) => (lockEntry(lock, name) === undefined ? [] : globsOf(config.ratchets[name]));
  const detailed = names.map((name) => measureDetailed(name, config.ratchets[name], root, settled(name)));
  const measured = detailed.map((detail) => detail.value);
  const ratchets = { ...lock.ratchets };
  const lines = [];
  let worse = 0;
  names.forEach((name, index) => {
    const step = tightenOne(root, name, config.ratchets[name], lockEntry(lock, name), measured[index]);
    ratchets[name] = step.kept;
    lines.push(step.line);
    if (step.worse) worse += 1;
  });
  // An entry of a ratchet that is gone is not removed here: taking it out is part of removing the ratchet.
  const orphans = Object.keys(lock.ratchets).filter((name) => !names.includes(name)).sort();
  lines.push(...orphans.map((name) => `kept ${esc(name)}: the lock holds it and ${CONFIG_FILE} has no ratchet of that name`));
  // NB-07: a glob that reaches nothing passes, and is named, as in `check`.
  lines.push(...names.flatMap((name, index) => detailed[index].idleGlobs.map((glob) => `note  ${esc(name)}: the glob "${esc(glob)}" reaches no tracked file now`)));
  writeLock(root, ratchets);
  io.out(`${lines.join('\n')}\n`);
  return worse > 0 ? 1 : 0;
}

// What the starter leaves out: code that is not the project's own, generated files, lock files,
// prose that may name the patterns, and the configuration itself.
const NOT_SOURCE = [
  '!**/node_modules/**', '!**/vendor/**', '!**/third_party/**',
  '!**/*.min.*', '!**/*.map', '!**/*.lock', '!**/package-lock.json', '!**/pnpm-lock.yaml',
  '!**/*.md', '!**/*.mdx', '!**/*.rst', '!**/*.txt',
];
const SOURCE = ['**', ...NOT_SOURCE];

const SUPPRESSIONS = [
  'eslint-disable', '@ts-ignore', '@ts-expect-error', '@ts-nocheck', 'biome-ignore',
  '#\\s*noqa', '#\\s*type:\\s*ignore', '#\\s*pylint:\\s*(?:disable|skip-file)', '#\\s*pyright:\\s*ignore',
  '//\\s*nolint', '#!?\\[(?:allow|expect)\\(', '@SuppressWarnings', 'rubocop:(?:disable|todo)',
  // A rule switched off for a whole file, and the comments of mypy, staticcheck, bandit and gosec.
  '/\\*\\s*eslint\\s', '#\\s*mypy:\\s*ignore-errors', '//\\s*lint:(?:file-)?ignore', '#\\s*nosec\\b',
  // A whole file left out of flake8 or ruff, and the comment of the linter of Deno.
  '#\\s*(?:flake8|ruff):\\s*noqa', 'deno-lint-ignore', '\\bNOSONAR\\b',
].join('|');
const SKIPPED = [
  // Not followed by a number: `it.skip(1)` is an iterator, not a test.
  '\\b(?:it|test|describe)\\.(?:skip|todo|fixme)\\b(?!\\s*\\(\\s*\\d)', '\\bx(?:it|test|describe)\\(',
  '@pytest\\.mark\\.skip\\b', '@unittest\\.skip', '\\bt\\.Skip(?:f|Now)?\\(',
  '#\\[ignore', '@Disabled\\b', '@Ignore\\b',
].join('|');
// Anchored at the start of a line: a test commented out line by line no longer counts.
// `concurrent` and `each` still run; `only`, `skip` and `todo` are not counted here.
const TESTS = [
  '^\\s*(?:it|test)(?:\\.(?:concurrent|sequential|each))*\\s*[(`]', '^\\s*(?:async\\s+)?def test_', '^func Test', '^\\s*#\\[(?:\\w+::)?test\\]', '^\\s*@Test\\b',
].join('|');

// Written as is, so the keys keep this human order (NB-14).
const STARTER = {
  version: 1,
  approval: { mode: 'record' },
  judge: [],
  ratchets: {
    suppressions: {
      type: 'counts',
      better: 'lower',
      match: { pattern: SUPPRESSIONS, in: SOURCE },
      why: 'A suppression hides a problem instead of fixing it.',
    },
    'skipped-tests': {
      type: 'counts',
      better: 'lower',
      match: { pattern: SKIPPED, in: SOURCE },
      why: 'A skipped test checks nothing.',
    },
    tests: {
      type: 'number',
      better: 'higher',
      match: { pattern: TESTS, in: SOURCE },
      why: 'A test may be added or moved, never removed without a decision.',
    },
  },
};

const INIT_NEXT = [
  'These three stop a silenced warning, a test switched off and a test removed.',
  'They are text searches: adjust the patterns and the "in" globs to your project.',
  'next: commit both files, then run "noback check --base <your main branch>" on every change',
].join('\n');

// NB-40: someone trying it out has not seen a glob yet, and the reason is what git tracks.
function starterValue(name, def, root) {
  try {
    return measureRatchet(name, def, root);
  } catch (error) {
    if (!String(error?.message).endsWith(NOTHING_REACHED)) throw error;
    return fail('git tracks only files the starter leaves out here (prose, vendored code, generated files): add a source file (git add), then run noback init');
  }
}

// NB-14
export function runInit(io) {
  const root = repoRoot(io.cwd);
  for (const file of [CONFIG_FILE, LOCK_FILE]) {
    if (existsSync(join(root, file))) fail(`${file} already exists, init will not overwrite it`);
  }
  // NB-40: in an empty repository the starter globs reach nothing, and the reason is not the globs.
  if (trackedPaths(root).length === 0) fail('git tracks no file here yet: add your files (git add), then run noback init');
  // Measure first: a failed measure must leave no file behind.
  const config = validateConfig(STARTER);
  // NB-40: someone trying it out has not seen a glob yet, and the reason is what git tracks.
  const entries = Object.entries(config.ratchets).map(([name, def]) => [name, starterValue(name, def, root)]);
  writeFileSync(join(root, CONFIG_FILE), `${JSON.stringify(STARTER, null, 2)}\n`);
  writeLock(root, Object.fromEntries(entries));
  const width = Math.max(...entries.map(([name]) => name.length));
  const values = entries.map(([name, value]) => `  ${name.padEnd(width)}   ${brief(config.ratchets[name].type, value, true)}`);
  io.out(`wrote ${CONFIG_FILE} and ${LOCK_FILE}\n\n${values.join('\n')}\n\n${INIT_NEXT}\n`);
  return 0;
}
