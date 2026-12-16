import { rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { digestLockEntry, digestOfItem, digestValue, prepareFileDigests, wasOfItem, ABSENT } from './digest.mjs';
import { CHANGED, createRecord, isDateText, isExpired, MIN_WHY, signRecord, WHOLE, writeRecord } from './deviations.mjs';
import { escapeText as esc } from './escape.mjs';
import { fail } from './errors.mjs';
import { identity, repoIdentifier, repoRoot } from './git.mjs';
import { approversAt } from './approvals.mjs';
import { assertOwnFiles, detectLoosenings, loadBaseState, loadWorkingState, resolveBaseRef } from './judge.mjs';
import { lapsedOn } from './evaluate.mjs';
import { agentWarning } from './signed.mjs';
import { measureRatchet } from './measure.mjs';
import { lockEntry, writeLock } from './state.mjs';
import { todayOf } from './today.mjs';
import { cmp } from './util.mjs';
import { checkValue, isSame, normalizeValue, onlyChanged } from './values.mjs';

// `at` is the time of the clock on the date `todayOf` gives: the two differ only when NOBACK_TODAY sets the date.
function commonFields(io, root, options) {
  const why = (options.why ?? '').trim();
  if (why.length < MIN_WHY) fail(`--why is mandatory and needs at least ${MIN_WHY} characters`);
  if (options.until !== undefined && !isDateText(options.until)) fail('--until must be a valid date, YYYY-MM-DD');
  const today = todayOf(io.env).date;
  if (options.until !== undefined && options.until < today) fail(`--until ${options.until} is in the past: the deviation would lapse at once`);
  if (Boolean(options.sign) !== (options.key !== undefined)) fail('--sign and --key go together');
  const refs = (options.refs ?? '').split(',').map((ref) => ref.trim()).filter((ref) => ref !== '');
  return { why, refs, until: options.until ?? null, by: identity(root), at: `${today}${new Date().toISOString().slice(10)}`, repo: repoIdentifier(root) };
}

// Writes the record, and its signature when asked; a failed signature leaves nothing behind.
// A record without a signature covers nothing in mode `signed`: better to say so now than at the next check.
// The mode is that of the judge when one is known (`--judge --base`), otherwise that of the working tree.
function assertSignedWhenRequired(approval, options) {
  if (approval.mode === 'signed' && !options.sign) {
    fail(`this repository accepts only signed records (approval.mode is "signed"): add --sign --key <your SSH private key>, listed in ${approval.signers}`);
  }
}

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
const wasOfLock = (lock, name) => (lockEntry(lock, name) === undefined ? ABSENT : digestLockEntry(lockEntry(lock, name)));

// NB-42: in mode `review` the record says what was accepted, and an approval of the pull request decides.
function reviewNote(root, side) {
  if (side.config?.approval.mode !== 'review') return '';
  const approvers = approversAt(root, side);
  const who = approvers.length > 0 ? ` (${approvers.map((login) => `@${esc(login)}`).join(', ')})` : '';
  return `note: in mode review this record counts only once an approver${who} approves the pull request\n`;
}

function nextLine(options, withLock, count = 1) {
  const parts = [count === 1 ? 'the record' : `the ${count} records`, ...(options.sign ? [count === 1 ? 'its .sig' : 'their .sig files'] : []), ...(withLock ? ['noback.lock.json'] : [])];
  const listed = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
  return `next: commit ${listed} together with the change\n`;
}

// NB-40: the two ways someone lands here. A date cannot be moved before it comes (NB-22), and a
// lock the change already moved leaves nothing to record.
function nothingToAccept(name, records, today) {
  const running = records
    .filter((record) => record.ratchet === name && record.until !== null && !isExpired(record, today))
    .sort((a, b) => cmp(a.until, b.until) || cmp(a.id, b.id))[0];
  const dated = running ? `The deviation ${esc(running.id)} on it runs until ${running.until}: it can be renewed after that day, not before. ` : '';
  const moved = 'If this change moved the lock, take the lock of the base again first (git checkout <base> -- noback.lock.json): that takes back the lock of every ratchet, so delete the records of this change on a ratchet, then run noback deviate once for each ratchet they covered, with the same --until if it had one, and noback tighten again if the change had tightened';
  return `"${name}" is not worse than its lock, and no lapsed deviation holds it back: there is nothing to accept. ${dated}${moved}`;
}

// NB-19: what one record on one ratchet will be. Nothing is written here, so that a name that
// fails among several leaves no record behind.
function planRatchet(io, root, name, { common, state, options }) {
  const def = state.config.ratchets[name];
  const held = currentLock(def, name, state.lock);
  // NB-22: a deadline is the day a value is due back, and without a lock entry there is none.
  if (held === null && options.until !== undefined) {
    const isOther = lockEntry(state.lock, name) !== undefined;
    fail(isOther
      ? `the lock entry of "${name}" is not a ${def.type} value, so --until has no value to return to: record the new value first, without --until`
      : `"${name}" has no lock entry, so --until has no value to return to: run noback tighten first, or leave --until out`);
  }
  const records = state.deviations.records.map((entry) => entry.record);
  // With a lock to compare with, a record is written only for something to accept: a value worse
  // than the lock, or a lapsed deviation that asks for an old value back. The second is a renewal.
  const now = held === null ? null : lapsedOn(root, name, def, lockEntry(state.lock, name), records, todayOf(io.env).date);
  if (now !== null && now.ratchet.worse.length === 0 && now.expired.length === 0) fail(nothingToAccept(name, records, todayOf(io.env).date));
  const to = now === null ? measureRatchet(name, def, root) : now.ratchet.measured;
  // NB-22: the record names the lapsed deviation it takes the place of. Nothing else moves a deadline.
  const renewed = now?.expired[0] ?? null;
  // NB-19: with an end date the old value is due back, so both values are kept whole. A renewal
  // starts from the lock like any other record: what the lapsed record asked back stays due through
  // `renews`, and the check reads it there.
  const isWhole = common.until !== null || def.type === 'number' || held === null;
  const shown = isWhole ? { from: held, to } : onlyChanged(def.type, held, to);
  const record = createRecord({
    ...common,
    covers: [{ item: `lock:${name}`, was: wasOfLock(state.lock, name), digest: digestValue(to) }],
    ratchet: name, ...shown, values: isWhole ? WHOLE : CHANGED, renews: renewed?.id ?? null,
  });
  // One record renews one lapsed deviation: the others still hold the ratchet back, and are told.
  const left = (now?.expired.length ?? 0) - 1;
  return { name, record, to, renewed, left, lockMoved: held === null || !isSame(held, to) };
}

// NB-19, 4.7 of the plan to ten: `deviate a b --why "..."` writes one record for each ratchet
// (NB-34: a record covers one lock entry), with the same reason, and moves each lock entry.
function deviateRatchets(io, root, names, options) {
  const twice = names.find((name, index) => names.indexOf(name) !== index);
  if (twice !== undefined) fail(`"${twice}" is named twice: one record for each ratchet`);
  const common = commonFields(io, root, options);
  const state = loadWorkingState(root);
  const unknown = names.find((name) => !Object.hasOwn(state.config.ratchets, name));
  if (unknown !== undefined) fail(`unknown ratchet "${unknown}" (ratchets: ${Object.keys(state.config.ratchets).join(', ')})`);
  assertSignedWhenRequired(state.config.approval, options);
  const plans = names.map((name) => planRatchet(io, root, name, { common, state, options }));
  const written = [];
  try {
    for (const plan of plans) written.push(persist(io, root, plan.record, options));
  } catch (error) {
    for (const rel of written) {
      rmSync(join(root, rel), { force: true });
      rmSync(join(root, `${rel}.sig`), { force: true });
    }
    throw error;
  }
  writeLock(root, { ...state.lock.ratchets, ...Object.fromEntries(plans.map((plan) => [plan.name, plan.to])) });
  const lines = plans.flatMap((plan, index) => {
    const what = plan.renewed ? `it takes the place of the lapsed ${esc(plan.renewed.id)}` : `lock of ${esc(plan.name)} set to the measured value`;
    const more = plan.left > 0 ? [`note: ${plan.left} more lapsed deviation${plan.left === 1 ? '' : 's'} on ${esc(plan.name)}: run noback deviate once for each`] : [];
    return [`deviation ${esc(plan.record.id)} written to ${esc(written[index])}, ${what}`, ...more];
  });
  io.out(`${lines.join('\n')}\n${reviewNote(root, state)}${nextLine(options, plans.some((plan) => plan.lockMoved), plans.length)}`);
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
  assertSignedWhenRequired((base.config ?? working.config).approval, options);
  const found = detectLoosenings(root, base, working).filter((item) => item.coverable && !item.key.startsWith('lock:'));
  prepareFileDigests(root, found.map((item) => item.key));
  const covers = found
    .map((item) => ({ item: item.key, was: wasOfItem(item.key, base, root), digest: digestOfItem(item.key, working, root) }));
  if (covers.length === 0) fail('no loosening of the judge to cover');
  const record = createRecord({ ...common, covers, ratchet: null, from: null, to: null });
  const rel = persist(io, root, record, options);
  io.out(`deviation ${esc(record.id)} written to ${esc(rel)}, covering ${esc(covers.map((entry) => entry.item).join(', '))}\n${reviewNote(root, base.config ? base : working)}${nextLine(options, false)}`);
  return 0;
}

export function runDeviate(io, positionals, options) {
  const root = repoRoot(io.cwd);
  assertOwnFiles(root);
  // NB-94: said before anything is signed, where the key is used.
  const warning = options.sign && options.key ? agentWarning(io.env, resolve(io.cwd, options.key)) : null;
  if (warning !== null) io.out(`${warning}\n`);
  if (options.judge) {
    if (positionals.length > 0) fail('deviate --judge takes no ratchet name');
    return deviateJudge(io, root, options);
  }
  if (options.base !== undefined) fail('--base is only valid with --judge');
  if (positionals.length === 0) fail('deviate needs a ratchet name, or --judge');
  return deviateRatchets(io, root, positionals, options);
}
