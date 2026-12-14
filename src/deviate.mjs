import { rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { digestOfItem, digestValue, wasOfItem, ABSENT } from './digest.mjs';
import { createRecord, isDateText, MIN_WHY, signRecord, writeRecord } from './deviations.mjs';
import { escapeText as esc } from './escape.mjs';
import { fail } from './errors.mjs';
import { identity, repoIdentifier, repoRoot } from './git.mjs';
import { detectLoosenings, loadBaseState, loadWorkingState, resolveBaseRef } from './judge.mjs';
import { measureRatchet } from './measure.mjs';
import { lockEntry, writeLock } from './state.mjs';
import { checkValue, normalizeValue } from './values.mjs';

function commonFields(io, root, options) {
  const why = (options.why ?? '').trim();
  if (why.length < MIN_WHY) fail(`--why is mandatory and needs at least ${MIN_WHY} characters`);
  if (options.until !== undefined && !isDateText(options.until)) fail('--until must be a valid date, YYYY-MM-DD');
  if (Boolean(options.sign) !== (options.key !== undefined)) fail('--sign and --key go together');
  const refs = (options.refs ?? '').split(',').map((ref) => ref.trim()).filter((ref) => ref !== '');
  return { why, refs, until: options.until ?? null, by: identity(root), at: new Date().toISOString(), repo: repoIdentifier(root) };
}

// Writes the record, and its signature when asked; a failed signature leaves nothing behind.
function persist(io, root, record, options) {
  const rel = writeRecord(root, record);
  if (options.sign) {
    try {
      signRecord(join(root, rel), resolve(io.cwd, options.key));
    } catch (error) {
      rmSync(join(root, rel), { force: true });
      throw error;
    }
  }
  return rel;
}

function currentLock(def, name, lock) {
  const raw = lockEntry(lock, name);
  if (raw === undefined || checkValue(def.type, raw) !== null) return null;
  return normalizeValue(def.type, raw, name);
}

// NB-33: what the decision replaces is the lock entry the working tree holds before it is rewritten.
const wasOfLock = (lock, name) => (lockEntry(lock, name) === undefined ? ABSENT : digestValue(lockEntry(lock, name)));

const NEXT = 'next: commit the record and noback.lock.json together with the change\n';
const NEXT_JUDGE = 'next: commit the record together with the change\n';

// NB-19
function deviateRatchet(io, root, name, options) {
  const common = commonFields(io, root, options);
  const state = loadWorkingState(root);
  const def = Object.hasOwn(state.config.ratchets, name) ? state.config.ratchets[name] : undefined;
  if (def === undefined) fail(`unknown ratchet "${name}" (ratchets: ${Object.keys(state.config.ratchets).join(', ')})`);
  const to = measureRatchet(name, def, root);
  const record = createRecord({
    ...common,
    covers: [{ item: `lock:${name}`, was: wasOfLock(state.lock, name), digest: digestValue(to) }],
    ratchet: name, from: currentLock(def, name, state.lock), to,
  });
  const rel = persist(io, root, record, options);
  writeLock(root, { ...state.lock.ratchets, [name]: to });
  io.out(`deviation ${esc(record.id)} written to ${esc(rel)}, lock of ${esc(name)} set to the measured value\n${NEXT}`);
  return 0;
}

// NB-20
function deviateJudge(io, root, options) {
  if (options.until !== undefined) fail('--until is not accepted with --judge');
  const ref = resolveBaseRef(options.base, io.env);
  if (ref === null) fail('deviate --judge needs --base <ref>');
  const common = commonFields(io, root, options);
  const working = loadWorkingState(root);
  const base = loadBaseState(root, ref);
  const covers = detectLoosenings(root, base, working)
    .filter((item) => item.coverable && !item.key.startsWith('lock:'))
    .map((item) => ({ item: item.key, was: wasOfItem(item.key, base, root), digest: digestOfItem(item.key, working, root) }));
  if (covers.length === 0) fail('no loosening of the judge to cover');
  const record = createRecord({ ...common, covers, ratchet: null, from: null, to: null });
  const rel = persist(io, root, record, options);
  io.out(`deviation ${esc(record.id)} written to ${esc(rel)}, covering ${esc(covers.map((entry) => entry.item).join(', '))}\n${NEXT_JUDGE}`);
  return 0;
}

export function runDeviate(io, positionals, options) {
  const root = repoRoot(io.cwd);
  if (options.judge) {
    if (positionals.length > 0) fail('deviate --judge takes no ratchet name');
    return deviateJudge(io, root, options);
  }
  if (options.base !== undefined) fail('--base is only valid with --judge');
  if (positionals.length !== 1) fail('deviate needs one ratchet name, or --judge');
  return deviateRatchet(io, root, positionals[0], options);
}
