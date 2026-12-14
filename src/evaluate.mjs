import { isExpired } from './deviations.mjs';
import { fail } from './errors.mjs';
import { approvedRecords, coverLoosenings } from './cover.mjs';
import { detectLoosenings, judgeChanges, judgedRatchets } from './judge.mjs';
import { globsOf, measureDetailed } from './measure.mjs';
import { goneKeys, hasFileKeys } from './moved.mjs';
import { assertUnchanged, trackedState } from './tree.mjs';
import { cmp } from './util.mjs';
import { lockEntry } from './state.mjs';
import { checkValue, difference, isSame, lockValue, movedCounts, normalizeValue, worsening } from './values.mjs';

export function evaluateRatchet(root, name, def, lockRaw, settled = []) {
  if (lockRaw === undefined) fail(`ratchet "${name}": no lock entry (run noback tighten)`);
  const lock = lockValue(def.type, lockRaw, name);
  const { value: measured, notSearched, linkedDirectories, idleGlobs } = measureDetailed(name, def, root, settled);
  const fileKeys = hasFileKeys(def);
  const gone = goneKeys(fileKeys, lock, root);
  const worse = worsening(def.type, def.better, measured, lock, gone);
  const changed = difference(def.type, measured, lock);
  return {
    name,
    type: def.type,
    better: def.better,
    why: def.why,
    refs: def.refs,
    lock,
    measured,
    worse,
    fileKeys,
    moved: fileKeys ? movedCounts(def.better, measured, lock, gone) : null,
    expired: [],
    not_searched: notSearched,
    linkedDirectories,
    idle_globs: idleGlobs,
    emptied: Boolean(def.run) && def.type !== 'number' && isEmpty(measured) && !isEmpty(lock),
    difference: changed,
    verdict: worse.length > 0 ? 'slipped' : isBetter(def.type, measured, lock, changed) ? 'improved' : 'pass',
  };
}

const isEmpty = (value) => (Array.isArray(value) ? value : Object.keys(value)).length === 0;
const total = (counts) => Object.values(counts).reduce((sum, count) => sum + count, 0);

// Not worse and not the same. Counts that only changed file, with the same total, did not improve (NB-39).
function isBetter(type, measured, lock, changed) {
  if (changed === null) return false;
  return type !== 'counts' || total(measured) !== total(lock);
}

// NB-22: on the day a deviation lapses the whole value is due back to where the record started,
// by the rule of any other change (NB-39): what was accepted may have moved to another file, and
// nothing in a record or in the history tells a move from a new finding. A decision taken later on
// the same ratchet is asked about again on that day, and renewing is how a person answers.
function worseAtLapse(root, ratchet, from) {
  return worsening(ratchet.type, ratchet.better, ratchet.measured, from, goneKeys(ratchet.fileKeys, from, root));
}

// A lapsed record whose value is not one of this ratchet (its type changed since, or the record
// holds none) cannot be compared, and a deadline is not dropped for that.
const UNREADABLE = 'the value this deviation started from is not a value of this ratchet now, so it cannot be compared: renew the deviation with noback deviate, or fix what it accepted and renew it without an end date';

// NB-22: a deadline is moved, or dropped, only by a record that names the lapsed one in `renews`.
// Any other decision on the same ratchet, earlier or later, leaves the deadline where it is.
// A renewal that lapsed in its turn still stands for the first record when it was renewed itself.
function isRenewed(lapsed, counted, today, seen = []) {
  if (seen.includes(lapsed.id)) return false;
  const heirs = counted.filter((record) => record.renews === lapsed.id && record.ratchet === lapsed.ratchet);
  return heirs.some((record) => !isExpired(record, today) || isRenewed(record, counted, today, [...seen, lapsed.id]));
}

// NB-22: a lapsed deviation holds its ratchet to the value it started from.
function expiredFor(root, ratchet, records, today, counted) {
  const lapsed = records.filter((record) => record.ratchet === ratchet.name && isExpired(record, today))
    .filter((record) => !isRenewed(record, counted, today));
  const judged = lapsed.map((record) => {
    if (record.from === null || checkValue(ratchet.type, record.from) !== null) return { id: record.id, until: record.until, from: null, worse: [], note: UNREADABLE };
    const from = normalizeValue(ratchet.type, record.from, record.id);
    return { id: record.id, until: record.until, from, worse: worseAtLapse(root, ratchet, from), note: null };
  });
  return judged.filter((item) => item.worse.length > 0 || item.note !== null);
}

function applyExpiry(root, ratchets, records, today, counted) {
  return ratchets.map((ratchet) => {
    const expired = expiredFor(root, ratchet, records, today, counted);
    if (expired.length === 0) return ratchet;
    return { ...ratchet, expired, verdict: 'slipped' };
  });
}

// The records that count: those the base already holds, and the new ones that passed every check
// (NB-34, NB-35, the signature in mode `signed`). Without a base nothing was checked, and all are listed.
function standing(working, base, approved) {
  const all = working.deviations.records;
  if (!base) return all.map((entry) => entry.record);
  const passed = new Set(approved.map((record) => record.id));
  return all.filter((entry) => base.deviations.files.has(entry.path) || passed.has(entry.record.id)).map((entry) => entry.record);
}

const inForce = (records, today) => records
  .filter((record) => !isExpired(record, today))
  .map(({ id, ratchet, covers, until, why }) => ({ id, ratchet, covers: covers.map((entry) => entry.item), until, why }))
  .sort((a, b) => cmp(a.id, b.id));

// NB-38: the text searches run first, since they run no code: nothing a command does to the tree
// can reach them. Then the commands of the base, then those only the change holds, each group in
// name order; the result goes back to name order, so the output does not show the difference.
function measureInOrder(root, base, picks, before) {
  const inBase = (pick) => Boolean(base?.config) && Object.hasOwn(base.config.ratchets, pick.name);
  const searches = picks.filter((pick) => !pick.def.run);
  const commands = picks.filter((pick) => pick.def.run);
  const ordered = [...searches, ...commands.filter(inBase), ...commands.filter((pick) => !inBase(pick))];
  // With a base that holds the rules, a glob is settled when the base has it. Without one the
  // working tree judges, and the lock it holds was written with the globs it has.
  const settledOf = (name, def) => globsOf(base?.config ? (Object.hasOwn(base.config.ratchets, name) ? base.config.ratchets[name] : null) : def);
  const done = ordered.map(({ name, def, lockRaw }) => {
    const result = evaluateRatchet(root, name, def, lockRaw, settledOf(name, def));
    assertUnchanged(before, trackedState(root), name);
    return result;
  });
  return done.sort((a, b) => cmp(a.name, b.name));
}

// NB-41: with --tight the lock of the change must state what is measured now.
function isLockExact(working, ratchet) {
  const entry = lockEntry(working.lock, ratchet.name);
  if (entry === undefined || checkValue(ratchet.type, entry) !== null) return false;
  return isSame(normalizeValue(ratchet.type, entry, ratchet.name), ratchet.measured);
}

// The decisions this change brings with it: the new records that cover one of its loosenings, or
// take the place of another record. They pass the check, and whoever reviews the change must still
// read who accepted what. `signed` says whether a key of the base vouches for the name.
function decisionsOf(approved, loosenings, signed) {
  const used = new Set(loosenings.flatMap((item) => item.records));
  // NB-34: a new record that names another in `renews` passed the check that it is a record with an end date on its ratchet.
  const decided = approved.filter((record) => used.has(record.id) || record.renews !== null);
  const decisions = decided.map(({ id, ratchet, by, why, until, renews: renewed }) => ({ id, ratchet, by, signed, why, until, renews: renewed }));
  // A new record that does neither has no effect, and is named so that it does not sit there unread.
  const refused = new Set(loosenings.flatMap((item) => item.refused.map((entry) => entry.id)));
  const idle = approved.filter((record) => !decided.includes(record) && !refused.has(record.id)).map((record) => record.id);
  return { decisions: decisions.sort((a, b) => cmp(a.id, b.id)), idle: idle.sort(cmp) };
}

export function evaluate({ root, working, base, today, before, tight = false }) {
  const { approved, invalid } = base ? approvedRecords(root, base, working, today) : { approved: [], invalid: [] };
  const found = base ? detectLoosenings(root, base, working) : [];
  const loosenings = coverLoosenings(found, approved, working, root, base);
  const measured = measureInOrder(root, base, judgedRatchets(working, base, loosenings), before);
  const records = working.deviations.records.map((entry) => entry.record);
  const counted = standing(working, base, approved);
  // `stated`: the lock of the change already says what is measured.
  const ratchets = applyExpiry(root, measured, records, today, counted).map((ratchet) => ({ ...ratchet, stated: isLockExact(working, ratchet) }));
  const behind = tight ? ratchets.filter((ratchet) => ratchet.verdict !== 'slipped' && !ratchet.stated).map((ratchet) => ratchet.name) : [];
  // NB-34: a new record that is not valid would stand as a decision once it is in the base.
  const failing = ratchets.some((ratchet) => ratchet.verdict === 'slipped') || loosenings.some((item) => !item.covered) || behind.length > 0 || invalid.length > 0;
  const signed = base?.config?.approval.mode === 'signed';
  const told = decisionsOf(approved, loosenings, signed);
  // NB-21: a new record that does nothing fails too. Once in the base it could never be removed.
  return {
    ratchets, loosenings, invalid, behind, judge_changes: judgeChanges(base, working), ...told,
    deviations: inForce(counted, today), exit: failing || told.idle.length > 0 ? 1 : 0,
  };
}

// For `deviate`: the lapsed deviations that hold this ratchet back now. First those no other record
// took the place of: renewing the last renewal frees the records before it too.
export function lapsedOn(root, name, def, lockRaw, records, today) {
  const ratchet = evaluateRatchet(root, name, def, lockRaw, globsOf(def));
  const expired = expiredFor(root, ratchet, records, today, records).sort((a, b) => cmp(a.id, b.id));
  const isRenewal = (item) => records.some((record) => record.renews === item.id && record.ratchet === name);
  return { ratchet, expired: [...expired.filter((item) => !isRenewal(item)), ...expired.filter(isRenewal)] };
}
