import { isExpired } from './deviations.mjs';
import { fail } from './errors.mjs';
import { approvedRecords, coverLoosenings } from './cover.mjs';
import { detectLoosenings, judgedRatchets } from './judge.mjs';
import { measureDetailed } from './measure.mjs';
import { goneKeys, hasFileKeys } from './moved.mjs';
import { assertUnchanged, trackedState } from './tree.mjs';
import { cmp } from './util.mjs';
import { lockEntry } from './state.mjs';
import { checkValue, difference, isSame, movedCounts, normalizeValue, worsening } from './values.mjs';

export function evaluateRatchet(root, name, def, lockRaw) {
  if (lockRaw === undefined) fail(`ratchet "${name}": no lock entry (run noback tighten)`);
  const lock = normalizeValue(def.type, lockRaw, `ratchet "${name}": lock entry`);
  const { value: measured, notSearched, linkedDirectories } = measureDetailed(name, def, root);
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

const NO_KEYS = new Set();

// NB-22 with NB-39. A file the deviation let get worse comes back to where it was for as long as
// it exists: a file deleted later, for another reason, does not pay for it. Only the files that
// were already gone when the record was written free their counts. When one of the accepted files
// is itself gone, nothing tells a move from a deletion, and the rule of any other change applies.
function worseAtLapse(root, ratchet, record, from) {
  const gone = goneKeys(ratchet.fileKeys, from, root);
  const against = (keys) => worsening(ratchet.type, ratchet.better, ratchet.measured, from, keys);
  if (!ratchet.fileKeys || checkValue(ratchet.type, record.to) !== null) return against(gone);
  const to = normalizeValue(ratchet.type, record.to, record.id);
  const accepted = new Set(worsening(ratchet.type, ratchet.better, to, from, NO_KEYS).map((entry) => entry.key));
  if (accepted.size === 0 || [...accepted].some((key) => gone.has(key))) return against(gone);
  const goneThen = new Set([...gone].filter((key) => !Object.hasOwn(to, key)));
  return against(goneThen).filter((entry) => accepted.has(entry.key));
}

// A later decision on the same ratchet that is still in force takes the place of a lapsed one:
// that is how a deadline is moved, or dropped, on record.
const isRenewedBy = (lapsed, today) => (record) => record.ratchet === lapsed.ratchet && record.at > lapsed.at && !isExpired(record, today);

// NB-22: a lapsed deviation holds its ratchet to the value it started from.
function expiredFor(root, ratchet, records, today, inForce) {
  const lapsed = records.filter((record) => record.ratchet === ratchet.name && isExpired(record, today))
    .filter((record) => !inForce.some(isRenewedBy(record, today)));
  const usable = lapsed.filter((record) => record.from !== null && checkValue(ratchet.type, record.from) === null);
  const found = usable.map((record) => ({ record, from: normalizeValue(ratchet.type, record.from, record.id) }));
  const judged = found.map(({ record, from }) => ({ id: record.id, until: record.until, from, worse: worseAtLapse(root, ratchet, record, from) }));
  return judged.filter((item) => item.worse.length > 0);
}

function applyExpiry(root, ratchets, records, today, inForce) {
  return ratchets.map((ratchet) => {
    const expired = expiredFor(root, ratchet, records, today, inForce);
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

// NB-38: the ratchets of the base run first, then those only the change holds, each group in
// name order; the result goes back to name order, so the output does not show the difference.
function measureInOrder(root, base, picks, before) {
  const inBase = (pick) => Boolean(base?.config) && Object.hasOwn(base.config.ratchets, pick.name);
  const ordered = [...picks.filter(inBase), ...picks.filter((pick) => !inBase(pick))];
  const done = ordered.map(({ name, def, lockRaw }) => {
    const result = evaluateRatchet(root, name, def, lockRaw);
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
// renew a lapsed deviation. They pass the check, and whoever reviews the change must still read who accepted what.
function decisionsOf(approved, loosenings, records, today) {
  const used = new Set(loosenings.flatMap((item) => item.records));
  const renews = (record) => records.some((old) => isExpired(old, today) && isRenewedBy(old, today)(record));
  return approved.filter((record) => used.has(record.id) || renews(record))
    .map(({ id, ratchet, by, why, until }) => ({ id, ratchet, by, why, until }))
    .sort((a, b) => cmp(a.id, b.id));
}

export function evaluate({ root, working, base, today, before, tight = false }) {
  const { approved, invalid } = base ? approvedRecords(root, base, working) : { approved: [], invalid: [] };
  const found = base ? detectLoosenings(root, base, working) : [];
  const loosenings = coverLoosenings(found, approved, working, root, base);
  const measured = measureInOrder(root, base, judgedRatchets(working, base, loosenings), before);
  const records = working.deviations.records.map((entry) => entry.record);
  const counted = standing(working, base, approved);
  const ratchets = applyExpiry(root, measured, records, today, counted);
  const behind = tight ? ratchets.filter((ratchet) => ratchet.verdict !== 'slipped' && !isLockExact(working, ratchet)).map((ratchet) => ratchet.name) : [];
  const failing = ratchets.some((ratchet) => ratchet.verdict === 'slipped') || loosenings.some((item) => !item.covered) || behind.length > 0;
  return {
    ratchets, loosenings, invalid, behind, decisions: decisionsOf(approved, loosenings, records, today),
    deviations: inForce(counted, today), exit: failing ? 1 : 0,
  };
}

// For `deviate`: the lapsed deviations that hold this ratchet back now, oldest first.
export function lapsedOn(root, name, def, lockRaw, records, today) {
  const ratchet = evaluateRatchet(root, name, def, lockRaw);
  const expired = expiredFor(root, ratchet, records, today, records);
  return { ratchet, expired: expired.sort((a, b) => cmp(a.id, b.id)) };
}
