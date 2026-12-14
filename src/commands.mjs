import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { CONFIG_FILE, LOCK_FILE, validateConfig } from './config.mjs';
import { escapeText as esc } from './escape.mjs';
import { evaluate } from './evaluate.mjs';
import { fail } from './errors.mjs';
import { headCommit, repoRoot, trackedPaths } from './git.mjs';
import { assertJudgeReaches, loadBaseState, loadWorkingState, resolveBaseRef } from './judge.mjs';
import { measureRatchet } from './measure.mjs';
import { goneKeys, hasFileKeys } from './moved.mjs';
import { brief, renderHuman } from './render.mjs';
import { assertCleanStart, trackedState } from './tree.mjs';
import { renderAnnotations, renderSummary } from './summary.mjs';
import { buildReport } from './report.mjs';
import { loadConfig, loadLock, lockEntry, writeLock } from './state.mjs';
import { todayOf } from './today.mjs';
import { stringify } from './util.mjs';
import { isSame, normalizeValue, worsening } from './values.mjs';

const JUDGE_LINE = 'judge: working tree (a change can edit its own judge here; use --base in CI)';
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
  const working = loadWorkingState(root);
  const base = chooseBase(root, options, io.env);
  assertJudgeReaches(root, base, working);
  const before = trackedState(root);
  if (isCi(io.env)) assertCleanStart(before);
  const today = todayOf(io.env);
  const result = evaluate({ root, working, base, today: today.date, before });
  const report = buildReport({ root, base, result, today });
  if (options.report) writeFileSync(resolve(io.cwd, options.report), stringify(report));
  if (io.env.GITHUB_STEP_SUMMARY) appendFileSync(io.env.GITHUB_STEP_SUMMARY, renderSummary(result));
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
  const lock = normalizeValue(def.type, lockRaw, `ratchet "${name}": lock entry`);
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
  const measured = names.map((name) => measureRatchet(name, config.ratchets[name], root));
  const ratchets = { ...lock.ratchets };
  const lines = [];
  let worse = 0;
  names.forEach((name, index) => {
    const step = tightenOne(root, name, config.ratchets[name], lockEntry(lock, name), measured[index]);
    ratchets[name] = step.kept;
    lines.push(step.line);
    if (step.worse) worse += 1;
  });
  writeLock(root, ratchets);
  io.out(`${lines.join('\n')}\n`);
  return worse > 0 ? 1 : 0;
}

// Written as is, so the keys keep this human order (NB-14).
const STARTER = {
  version: 1,
  approval: { mode: 'record' },
  judge: [],
  ratchets: {
    suppressions: {
      type: 'counts',
      better: 'lower',
      // The bracket keeps the committed configuration from matching its own pattern.
      match: { pattern: 'eslint-disabl[e]|@ts-ignor[e]|@ts-expect-erro[r]|@ts-nochec[k]|# noq[a]|type: ignor[e]', in: ['**'] },
      why: 'A suppression hides a problem instead of fixing it.',
    },
    'skipped-tests': {
      type: 'counts',
      better: 'lower',
      match: { pattern: '\\.skip\\(|\\bxit\\(|\\bxdescribe\\(|@pytest\\.mark\\.skip|\\bt\\.Skip\\(', in: ['**'] },
      why: 'A skipped test checks nothing.',
    },
  },
};

const INIT_NEXT = 'next: commit both files, then run "noback check --base <your main branch>" on every change';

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
  const entries = Object.entries(config.ratchets).map(([name, def]) => [name, measureRatchet(name, def, root)]);
  writeFileSync(join(root, CONFIG_FILE), `${JSON.stringify(STARTER, null, 2)}\n`);
  writeLock(root, Object.fromEntries(entries));
  const width = Math.max(...entries.map(([name]) => name.length));
  const values = entries.map(([name, value]) => `  ${name.padEnd(width)}   ${brief(config.ratchets[name].type, value, true)}`);
  io.out(`wrote ${CONFIG_FILE} and ${LOCK_FILE}\n\n${values.join('\n')}\n\n${INIT_NEXT}\n`);
  return 0;
}
