import { isExpired } from './deviations.mjs';
import { fail } from './errors.mjs';
import { approvedRecords, coverLoosenings } from './cover.mjs';
import { detectLoosenings, judgedRatchets } from './judge.mjs';
import { measureDetailed } from './measure.mjs';
import { goneKeys, hasFileKeys } from './moved.mjs';
import { assertUnchanged, trackedState } from './tree.mjs';
import { cmp } from './util.mjs';
import { checkValue, difference, movedCounts, normalizeValue, worsening } from './values.mjs';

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
    difference: changed,
    verdict: worse.length > 0 ? 'slipped' : changed !== null ? 'improved' : 'pass',
  };
}

// NB-22: a lapsed deviation holds its ratchet to the value it started from.
function expiredFor(root, ratchet, records, today) {
  const lapsed = records.filter((record) => record.ratchet === ratchet.name && isExpired(record, today));
  const usable = lapsed.filter((record) => record.from !== null && checkValue(ratchet.type, record.from) === null);
  const found = usable.map((record) => ({ record, from: normalizeValue(ratchet.type, record.from, record.id) }));
  const worseThan = (from) => worsening(ratchet.type, ratchet.better, ratchet.measured, from, goneKeys(ratchet.fileKeys, from, root));
  const judged = found.map(({ record, from }) => ({ id: record.id, until: record.until, from, worse: worseThan(from) }));
  return judged.filter((item) => item.worse.length > 0);
}

function applyExpiry(root, ratchets, records, today) {
  return ratchets.map((ratchet) => {
    const expired = expiredFor(root, ratchet, records, today);
    if (expired.length === 0) return ratchet;
    return { ...ratchet, expired, verdict: 'slipped' };
  });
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

export function evaluate({ root, working, base, today, before }) {
  const { approved, invalid } = base ? approvedRecords(root, base, working) : { approved: [], invalid: [] };
  const found = base ? detectLoosenings(root, base, working) : [];
  const loosenings = coverLoosenings(found, approved, working, root, base);
  const measured = measureInOrder(root, base, judgedRatchets(working, base, loosenings), before);
  const records = working.deviations.records.map((entry) => entry.record);
  const ratchets = applyExpiry(root, measured, records, today);
  const failing = ratchets.some((ratchet) => ratchet.verdict === 'slipped') || loosenings.some((item) => !item.covered);
  return { ratchets, loosenings, invalid, deviations: inForce(records, today), exit: failing ? 1 : 0 };
}
