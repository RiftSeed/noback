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
  // NB-50: present only where a line moved between files that stay.
  ...(ratchet.moves.length > 0 ? { moves: ratchet.moves } : {}),
  ...((ratchet.excused ?? []).length > 0 ? { excused: ratchet.excused } : {}),
  expired: ratchet.expired,
  not_searched: ratchet.not_searched,
  idle_globs: ratchet.idle_globs,
  // NB-207: present only where a test file moved or added out of the include of its runner.
  ...((ratchet.outside_include ?? []).length > 0 ? { outside_include: ratchet.outside_include } : {}),
  // A `run` that printed nothing while the lock held something: it passes, and may be a broken command.
  emptied: ratchet.emptied,
  // NB-74: present only on a slip made of narrow suppressions, which tighten settles in mode review.
  ...(ratchet.narrow ? { narrow: true } : {}),
  // NB-186: present only on a slip of a ratchet that may only grow: the findings lost, at their line in the base.
  ...((ratchet.lost ?? []).length > 0 ? { lost: ratchet.lost } : {}),
});

const approvalEntry = ({ pending, file, ...rest }) => rest;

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
    judge_changes: result.judge_changes,
    decisions: result.decisions,
    // NB-74: the narrow suppressions of this change that the approval of the pull request settles.
    settled_by_approval: result.settled ?? [],
    idle_records: result.idle,
    behind: result.behind,
    // NB-52: on a push, the ratchets whose lock is behind, as a warning.
    behind_warned: result.behind_warned,
    // NB-63: the ratchets where a move of this change left the lock behind, on any event.
    behind_moved: result.behind_moved,
    // NB-42: the decisions that wait for an approval, and what the approval mode found.
    pending_approval: result.approval.pending,
    approval: approvalEntry(result.approval),
    // NB-45: who owns the records in mode record.
    codeowners: result.codeowners,
    today: { date: today.date, source: today.source },
    exit: result.exit,
  };
}
