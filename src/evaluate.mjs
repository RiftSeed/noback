import { isExpired } from './deviations.mjs';
import { fail } from './errors.mjs';
import { approvedRecords, coverLoosenings } from './cover.mjs';
import { detectLoosenings, judgedWires } from './judge.mjs';
import { measureWire } from './measure.mjs';
import { cmp } from './util.mjs';
import { checkValue, difference, normalizeValue, worsening } from './values.mjs';

export function evaluateWire(root, name, def, lockRaw) {
  if (lockRaw === undefined) fail(`wire "${name}": no lock entry (run safetywire tighten)`);
  const lock = normalizeValue(def.type, lockRaw, `wire "${name}": lock entry`);
  const measured = measureWire(name, def, root);
  const worse = worsening(def.type, def.better, measured, lock);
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
    expired: [],
    difference: changed,
    verdict: worse.length > 0 ? 'broken' : changed !== null ? 'improved' : 'pass',
  };
}

// SW-22: a lapsed deviation holds its wire to the value it started from.
function expiredFor(wire, records, today) {
  const lapsed = records.filter((record) => record.wire === wire.name && isExpired(record, today));
  const usable = lapsed.filter((record) => record.from !== null && checkValue(wire.type, record.from) === null);
  const found = usable.map((record) => ({ record, from: normalizeValue(wire.type, record.from, record.id) }));
  const stillWorse = found.filter(({ from }) => worsening(wire.type, wire.better, wire.measured, from).length > 0);
  return stillWorse.map(({ record, from }) => ({ id: record.id, until: record.until, from }));
}

function applyExpiry(wires, records, today) {
  return wires.map((wire) => {
    const expired = expiredFor(wire, records, today);
    if (expired.length === 0) return wire;
    return { ...wire, expired, verdict: 'broken' };
  });
}

const inForce = (records, today) => records
  .filter((record) => !isExpired(record, today))
  .map(({ id, wire, covers, until, why }) => ({ id, wire, covers: covers.map((entry) => entry.item), until, why }))
  .sort((a, b) => cmp(a.id, b.id));

export function evaluate({ root, working, base, today }) {
  const { approved, invalid } = base ? approvedRecords(root, base, working) : { approved: [], invalid: [] };
  const found = base ? detectLoosenings(root, base, working) : [];
  const loosenings = coverLoosenings(found, approved, working, root);
  const measured = judgedWires(working, base, loosenings)
    .map(({ name, def, lockRaw }) => evaluateWire(root, name, def, lockRaw));
  const records = working.deviations.records.map((entry) => entry.record);
  const wires = applyExpiry(measured, records, today);
  const failing = wires.some((wire) => wire.verdict === 'broken') || loosenings.some((item) => !item.covered);
  return { wires, loosenings, invalid, deviations: inForce(records, today), exit: failing ? 1 : 0 };
}
