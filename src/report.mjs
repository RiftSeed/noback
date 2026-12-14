import { movedAmount } from './moved.mjs';
import { headCommit, isDirty } from './git.mjs';
import { VERSION } from './version.mjs';

const ratchetEntry = (ratchet) => ({
  type: ratchet.type,
  better: ratchet.better,
  why: ratchet.why,
  refs: ratchet.refs,
  verdict: ratchet.verdict,
  lock: ratchet.lock,
  measured: ratchet.measured,
  difference: ratchet.difference,
  // NB-39: present only where something moved, so every other entry reads as before.
  ...(movedAmount(ratchet.moved) > 0 ? { moved: ratchet.moved } : {}),
  expired: ratchet.expired,
  not_searched: ratchet.not_searched,
});

// NB-24: the evidence. Key order is stable because the writer sorts keys.
export function buildReport({ root, base, result, today, now = new Date() }) {
  return {
    schema: 'noback.report/1',
    tool: { name: 'noback', version: VERSION },
    timestamp: now.toISOString(),
    head: headCommit(root),
    base: base ? base.commit : null,
    // NB-32: a base without a configuration judges nothing; the working tree does.
    judge: base?.config ? base.commit : 'working-tree',
    dirty: isDirty(root),
    ratchets: Object.fromEntries(result.ratchets.map((ratchet) => [ratchet.name, ratchetEntry(ratchet)])),
    invalid_records: result.invalid,
    loosenings: result.loosenings,
    deviations: result.deviations,
    decisions: result.decisions,
    behind: result.behind,
    today: { date: today.date, source: today.source },
    exit: result.exit,
  };
}
