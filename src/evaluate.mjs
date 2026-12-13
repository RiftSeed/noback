import { fail } from './errors.mjs';
import { measureWire } from './measure.mjs';
import { lockEntry } from './state.mjs';
import { difference, normalizeValue, worsening } from './values.mjs';

export function evaluateWire(root, name, def, lockRaw) {
  if (lockRaw === undefined) fail(`wire "${name}": no lock entry (run safetywire tighten)`);
  const lock = normalizeValue(def.type, lockRaw, `wire "${name}": lock entry`);
  const measured = measureWire(name, def, root);
  const worse = worsening(def.type, def.better, measured, lock);
  const improved = worse.length === 0 && difference(def.type, measured, lock) !== null;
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
    difference: difference(def.type, measured, lock),
    verdict: worse.length > 0 ? 'broken' : improved ? 'improved' : 'pass',
  };
}

export function evaluate({ root, working }) {
  const wires = Object.entries(working.config.wires).map(([name, def]) =>
    evaluateWire(root, name, def, lockEntry(working.lock, name)));
  const loosenings = [];
  const broken = wires.some((wire) => wire.verdict === 'broken');
  const uncovered = loosenings.some((loosening) => !loosening.covered);
  return { wires, loosenings, deviations: [], exit: broken || uncovered ? 1 : 0 };
}
