import { headCommit, isDirty } from './git.mjs';
import { VERSION } from './version.mjs';

const wireEntry = (wire) => ({
  type: wire.type,
  better: wire.better,
  why: wire.why,
  refs: wire.refs,
  verdict: wire.verdict,
  lock: wire.lock,
  measured: wire.measured,
  difference: wire.difference,
  expired: wire.expired,
});

// SW-24: the evidence. Key order is stable because the writer sorts keys.
export function buildReport({ root, base, result, now = new Date() }) {
  return {
    schema: 'safetywire.report/1',
    tool: { name: 'safetywire', version: VERSION },
    timestamp: now.toISOString(),
    head: headCommit(root),
    base: base ? base.commit : null,
    judge: base ? base.commit : 'working-tree',
    dirty: isDirty(root),
    wires: Object.fromEntries(result.wires.map((wire) => [wire.name, wireEntry(wire)])),
    invalid_records: result.invalid,
    loosenings: result.loosenings,
    deviations: result.deviations,
    exit: result.exit,
  };
}
