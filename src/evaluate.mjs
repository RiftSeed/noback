import { approversAt, approversExcluded, qualify, unlinkedCommits } from './approvals.mjs';
import { DEVIATIONS_DIR, approversPath } from './config.mjs';
import { isExpired } from './deviations.mjs';
import { fail } from './errors.mjs';
import { headCommit } from './git.mjs';
import { approvedRecords, coverLoosenings } from './cover.mjs';
import { digestOfItem, wasOfItem } from './digest.mjs';
import { detectLoosenings, followingRatchets, judgeChanges, judgedRatchets } from './judge.mjs';
import { uncountedTests } from './uncounted.mjs';
import { matchAtCommit, searchAll } from './match.mjs';
import { globsOf, measureDetailed } from './measure.mjs';
import { firstGained, goneKeys, hasFileKeys, lineMoves, lostLines } from './moved.mjs';
import { testMoves } from './testmoves.mjs';
import { hasNarrow, isClaimSlip, isNarrowSlip, settleNarrow } from './narrow.mjs';
import { assertUnchanged, trackedState } from './tree.mjs';
import { cmp } from './util.mjs';
import { lockEntry } from './state.mjs';
import { checkValue, difference, isSame, lockValue, movedCounts, normalizeValue, worsening } from './values.mjs';

// `commit` is where a moved line is read from before the change (NB-50): the base, or HEAD locally.
// NB-190: `asserted` false (any mode but review) takes no excuse that rests on what the change writes.
// NB-317: `accepted`, the base holds the ratchet, so a lock that holds it empty was accepted in review.
export function evaluateRatchet(root, name, def, lockRaw, settled = [], commit = null, asserted = true, accepted = false) {
  if (lockRaw === undefined) fail(`ratchet "${name}": no lock entry (run noback tighten)`);
  const lock = lockValue(def.type, lockRaw, name);
  const { value: measured, notSearched, linkedDirectories, idleGlobs, outside = [], heldEmpty = false } = measureDetailed(name, def, root, settled, { lockRaw, before: commit, accepted });
  const fileKeys = hasFileKeys(def);
  const gone = goneKeys(fileKeys, lock, root);
  // NB-222: on a set of tests held by name, the tests that moved, read against `commit` too.
  const lines = fileKeys ? lineMoves(root, name, def, commit, measured, lock, { asserted }) : testMoves(root, def, commit, measured, lock);
  const worse = worsening(def.type, def.better, measured, lock, gone, lines?.excuse ?? null);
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
    moves: lines?.moves ?? [],
    excused: lines?.excused ?? [],
    expired: [],
    not_searched: notSearched,
    linkedDirectories,
    idle_globs: idleGlobs,
    held_empty: heldEmpty,
    outside_include: outside,
    emptied: Boolean(def.run) && def.type !== 'number' && isEmpty(measured) && !isEmpty(lock),
    difference: changed,
    // NB-197: a rise that an excuse pays for is no improvement, whatever the total says.
    verdict: worse.length > 0 ? 'slipped' : (lines?.excused ?? []).length === 0 && isBetter(def.type, measured, lock, changed) ? 'improved' : 'pass',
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

// A value due back that is not one of this ratchet (its type changed since, or the record holds
// none) cannot be compared, and a deadline is not dropped for that.
const UNREADABLE = 'a value due back for this deviation is not a value of this ratchet now, so it cannot be compared: renew the deviation with noback deviate, or fix what it accepted and renew it without an end date';

// NB-22: a renewal moves the date, never the value due back. A lapsed record stands for itself and
// for each record it took the place of, back to the first, and the value is due back to where each
// of them started. Those records are in the base, where nothing can change them, so no line a
// person writes in a renewal decides what is due.
function lineOf(record, counted) {
  const line = [record];
  for (let at = record; at.renews !== null;) {
    const before = counted.find((other) => other.id === at.renews && other.ratchet === record.ratchet);
    if (before === undefined || line.includes(before)) break;
    line.push(before);
    at = before;
  }
  return line;
}

// Whether the value `a` asks for more than `b`: `b` is worse than `a`, and not the other way round.
const asksMore = (ratchet, a, b) => worsening(ratchet.type, ratchet.better, b, a).length > 0 && worsening(ratchet.type, ratchet.better, a, b).length === 0;

// NB-22: a deadline is moved, or dropped, only by a record that names the lapsed one in `renews`.
// Any other decision on the same ratchet, earlier or later, leaves the deadline where it is.
// A renewed record is not named again: the record that took its place answers for it, also once
// that one has lapsed in its turn (`lineOf`). Records that name each other in a ring have no last
// one to answer, so each of them is still named.
const heirsOf = (record, counted) => counted.filter((other) => other.renews === record.id && other.ratchet === record.ratchet);
const endsSomewhere = (record, counted, seen) => {
  const heirs = heirsOf(record, counted);
  return heirs.length === 0 || heirs.some((heir) => !seen.includes(heir.id) && endsSomewhere(heir, counted, [...seen, record.id]));
};
const isRenewed = (lapsed, counted) => heirsOf(lapsed, counted).some((heir) => endsSomewhere(heir, counted, [lapsed.id]));

const ownCount = (counts, key) => (Object.hasOwn(counts, key) ? counts[key] : 0);

// Whether the step of a record made this entry worse: its key or its item. A number has one value,
// so any step on it did. A value that is not one of this ratchet accepted nothing that can be named.
function accepts(ratchet, record, entry) {
  if (ratchet.type === 'number') return true;
  if (record.from === null || record.to === null || checkValue(ratchet.type, record.from) !== null || checkValue(ratchet.type, record.to) !== null) return false;
  if (ratchet.type === 'set') {
    const [gained, lost] = entry.change === 'added' ? [record.to, record.from] : [record.from, record.to];
    return gained.includes(entry.item) && !lost.includes(entry.item);
  }
  const was = ownCount(record.from, entry.key);
  const now = ownCount(record.to, entry.key);
  return ratchet.better === 'lower' ? now > was : now < was;
}

const sameEntry = (a, b) => (a.kind === 'count' ? b.kind === 'count' && a.key === b.key : a.kind === b.kind && a.item === b.item);

// 4.5 of the plan to ten (15 Dec 2026, the engineering lead: "list only what the lapsed record owes,
// show still-covered findings apart"). The debt stays the whole value (NB-22): this only sorts the
// lines. What a record in force on the same ratchet accepted is shown apart, with its id; a new
// slip of the change that no record accepted is listed once, above, with the ratchet.
function sortDebt(ratchet, line, worse, others) {
  const owes = [];
  const stillCovered = [];
  for (const entry of worse) {
    if (ratchet.type === 'number' || line.some((member) => accepts(ratchet, member, entry))) {
      owes.push(entry);
      continue;
    }
    const records = others.filter((other) => accepts(ratchet, other, entry)).map((other) => other.id);
    if (records.length > 0) stillCovered.push({ ...entry, records });
    else if (!ratchet.worse.some((slip) => sameEntry(slip, entry))) owes.push(entry);
  }
  return { owes, still_covered: stillCovered };
}

// NB-22: a lapsed deviation holds its ratchet to the value it started from.
function expiredFor(root, ratchet, records, today, counted) {
  const lapsed = records.filter((record) => record.ratchet === ratchet.name && isExpired(record, today))
    .filter((record) => !isRenewed(record, counted));
  const judged = lapsed.map((record) => {
    const line = lineOf(record, counted);
    const told = { id: record.id, until: record.until, by: record.by };
    if (line.some((member) => member.from === null || checkValue(ratchet.type, member.from) !== null)) return { ...told, from: null, worse: [], owes: [], still_covered: [], note: UNREADABLE };
    const due = line.map((member) => normalizeValue(ratchet.type, member.from, member.id))
      .map((from) => ({ from, worse: worseAtLapse(root, ratchet, from) }))
      .filter((item) => item.worse.length > 0);
    if (due.length === 0) return null;
    // The one that asks for most is shown: reaching it reaches the others it is stricter than.
    const most = due.reduce((best, other) => (asksMore(ratchet, other.from, best.from) ? other : best));
    const others = counted.filter((other) => other.ratchet === ratchet.name && !line.includes(other) && !isExpired(other, today));
    return { ...told, from: most.from, worse: most.worse, ...sortDebt(ratchet, line, most.worse, others), note: null };
  });
  return judged.filter((item) => item !== null);
}

// NB-34: a new record with an end date promises that a value is due back on that date. The promise
// is judged the way the date will be: what is measured now, against where the record started and
// where each record it renews started, by the rule of the lapse. When none of them asks anything
// back today the date is hollow (the step was already accepted for good by another record, or it
// names files that are not there, or its lock is not what is measured), and the record is refused.
// A value that cannot be compared is left to the lapse, which stops on it.
const HOLLOW = 'on its end date nothing would be due back: what is measured now is not worse than where it started';
const HOLLOW_FIX = 'Delete the record, take the lock of the base again (git checkout <base> -- noback.lock.json), then run noback deviate without --until';
const hollowReason = (ratchet) => `${ratchet?.fileKeys ? `${HOLLOW}, counting all files together` : HOLLOW}. ${HOLLOW_FIX}`;

// On a per-file count a deleted file frees what it held (NB-22), and any file can be gone or
// emptied on the day with no record at all. So the date is judged by the total, in either
// direction. Found in review on 15 Dec 2026: with only the files of the start counted as gone,
// a step that moved a check back into such a file kept its date where higher is better.
function dueOnItsDay(ratchet, from) {
  if (!ratchet.fileKeys) return worsening(ratchet.type, ratchet.better, ratchet.measured, from);
  return worsening('number', ratchet.better, total(ratchet.measured), total(from));
}

function hollowRecords(root, ratchets, approved, counted) {
  return approved.filter((record) => {
    const ratchet = record.until === null ? undefined : ratchets.find((candidate) => candidate.name === record.ratchet);
    if (ratchet === undefined) return false;
    const line = lineOf(record, counted);
    if (line.some((member) => member.from === null || checkValue(ratchet.type, member.from) !== null)) return false;
    return line.every((member) => dueOnItsDay(ratchet, normalizeValue(ratchet.type, member.from, member.id)).length === 0);
  });
}

// NB-34: a renewal is shown as a decision whether or not the lock moved, so its cover is checked
// here: it is a step on the way from the lock the base holds to the lock of the change (the whole
// way, or no way at all when the lock did not move). Otherwise its values state nothing real.
const UNREAL = 'its cover is not a step from the lock the base holds to the lock of this change, as after a tighten in the same change. Delete the record, take the lock of the base again (git checkout <base> -- noback.lock.json), then run noback deviate once';

function isOnTheWay(record, approved, was, digest) {
  const key = `lock:${record.ratchet}`;
  const steps = approved.flatMap((other) => other.covers.filter((entry) => entry.item === key));
  const reach = (from) => {
    const seen = new Set([from]);
    for (const queue = [from]; queue.length > 0;) {
      const at = queue.shift();
      for (const step of steps.filter((candidate) => candidate.was === at && !seen.has(candidate.digest))) {
        seen.add(step.digest);
        queue.push(step.digest);
      }
    }
    return seen;
  };
  const own = record.covers.find((entry) => entry.item === key);
  return reach(was).has(own.was) && reach(own.digest).has(digest);
}

function unrealRenewals(root, base, working, approved) {
  return approved.filter((record) => record.renews !== null
    && !isOnTheWay(record, approved, wasOfItem(`lock:${record.ratchet}`, base, root), digestOfItem(`lock:${record.ratchet}`, working, root)));
}

// NB-51: on a pull request a lapsed deviation stops only the change that alters its ratchet; the
// push that lands on the base branch is judged as before. An event this version does not know, or
// none, is judged like a push.
const PULL_REQUEST_EVENTS = ['pull_request', 'pull_request_target', 'pull_request_review'];

// Whether the change alters the ratchet: its value differs from the lock entry of the base (slack
// included, the strict side), or the change moves that entry, rewrites the ratchet, or brings a
// record on it.
function altersRatchet(base, working, ratchet) {
  const held = lockEntry(base.lock, ratchet.name);
  if (held === undefined || checkValue(ratchet.type, held) !== null) return true;
  const value = normalizeValue(ratchet.type, held, ratchet.name);
  const mine = lockEntry(working.lock, ratchet.name);
  if (mine === undefined || checkValue(ratchet.type, mine) !== null || !isSame(normalizeValue(ratchet.type, mine, ratchet.name), value)) return true;
  if (!isSame(ratchet.measured, value)) return true;
  const before = Object.hasOwn(base.config.ratchets, ratchet.name) ? base.config.ratchets[ratchet.name] : undefined;
  const after = Object.hasOwn(working.config.ratchets, ratchet.name) ? working.config.ratchets[ratchet.name] : undefined;
  if (!isSame(before, after)) return true;
  return working.deviations.records.some((entry) => !base.deviations.files.has(entry.path) && entry.record.ratchet === ratchet.name);
}

const canDefer = ({ base, working, event }) => (ratchet) => Boolean(base?.config) && PULL_REQUEST_EVENTS.includes(event) && !altersRatchet(base, working, ratchet);

function applyExpiry(root, ratchets, { records, today, counted, deferrable }) {
  return ratchets.map((ratchet) => {
    const expired = expiredFor(root, ratchet, records, today, counted);
    if (expired.length === 0) return ratchet;
    const deferred = deferrable(ratchet);
    const marked = expired.map((item) => ({ ...item, deferred }));
    return deferred ? { ...ratchet, expired: marked } : { ...ratchet, expired: marked, verdict: 'slipped' };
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
function measureInOrder(root, base, picks, before, commit, review) {
  // A command is the base's when the base holds the ratchet with that very command: one the change
  // rewrote, with a record that covers the rewrite, is a command of the change.
  const inBase = (pick) => Boolean(base?.config) && Object.hasOwn(base.config.ratchets, pick.name) && base.config.ratchets[pick.name].run === pick.def.run;
  const searches = picks.filter((pick) => !pick.def.run);
  const commands = picks.filter((pick) => pick.def.run);
  const ordered = [...searches, ...commands.filter(inBase), ...commands.filter((pick) => !inBase(pick))];
  // With a base that holds the rules, a glob is settled when the base has it. Without one the
  // working tree judges, and the lock it holds was written with the globs it has.
  const settledOf = (name, def) => globsOf(base?.config ? (Object.hasOwn(base.config.ratchets, name) ? base.config.ratchets[name] : null) : def);
  // NB-246: the files of every search are read once, before the first measure.
  searchAll(root, searches.map(({ name, def }) => [name, def]));
  const done = ordered.map(({ name, def, lockRaw }) => {
    const accepted = Boolean(base?.config) && Object.hasOwn(base.config.ratchets, name);
    const result = evaluateRatchet(root, name, def, lockRaw, settledOf(name, def), commit, review, accepted);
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

// NB-52, round 6 of the plan to ten (15 Dec 2026, the engineering lead: "two PRs that each tighten the
// same lock, merged without updating, never turn main red"). With --tight, which ratchets whose lock
// is behind fail. On a push none does: the lock that two merged pull requests leave behind is a
// warning there, and a slip still fails. On a pull request
// the lock of the change must state exactly only what the change measures differently from its base:
// a `match` ratchet is measured again on the blobs of the base commit, by the same rule; a `run`
// ratchet is not run there, and the lock of the base stands for it. Any other event, or none, and a
// ratchet the base does not hold, ask for the whole lock as before (NB-41).
function movedKeysBehind(root, base, working, ratchet, def) {
  if (!Object.hasOwn(base.config.ratchets, ratchet.name)) return true;
  const entry = lockEntry(working.lock, ratchet.name);
  if (entry === undefined || checkValue(ratchet.type, entry) !== null) return true;
  const lock = normalizeValue(ratchet.type, entry, ratchet.name);
  const held = lockEntry(base.lock, ratchet.name);
  if (!def.match && (held === undefined || checkValue(ratchet.type, held) !== null)) return true;
  const reference = def.match ? matchAtCommit(ratchet.name, def, root, base.commit) : normalizeValue(ratchet.type, held, ratchet.name);
  const { measured } = ratchet;
  if (ratchet.type === 'number') return measured !== reference && lock !== measured;
  if (ratchet.type === 'set') {
    const [now, before, held] = [measured, reference, lock].map((items) => new Set(items));
    const moved = [...measured.filter((item) => !before.has(item)), ...reference.filter((item) => !now.has(item))];
    return moved.some((item) => held.has(item) !== now.has(item));
  }
  const keys = [...new Set([...Object.keys(measured), ...Object.keys(reference)])];
  return keys.some((key) => ownCount(measured, key) !== ownCount(reference, key) && ownCount(lock, key) !== ownCount(measured, key));
}

function judgeBehind({ root, base, working, event, picks }, ratchets) {
  const names = ratchets.map((ratchet) => ratchet.name);
  if (event === 'push') return { behind: [], warned: names };
  if (!base?.config || !PULL_REQUEST_EVENTS.includes(event)) return { behind: names, warned: [] };
  const defOf = (name) => picks.find((pick) => pick.name === name).def;
  return { behind: ratchets.filter((ratchet) => movedKeysBehind(root, base, working, ratchet, defOf(ratchet.name))).map((ratchet) => ratchet.name), warned: [] };
}

// NB-63, round 8 of the plan to ten (15 Dec 2026, the engineering lead: "a move PR merged without
// --tight, then every unrelated PR fails with src/price.ts 1 → 2, a file it never touched"). A move
// is read against the commit before the change, so it is known only in the change that makes it:
// the next change reads the moved line as already there. The lock must follow a move in the same
// change, with or without --tight and on every event, for each file the move left or reached.
function followsMoves(working, ratchet) {
  const entry = lockEntry(working.lock, ratchet.name);
  if (entry === undefined || checkValue(ratchet.type, entry) !== null) return false;
  const lock = normalizeValue(ratchet.type, entry, ratchet.name);
  // NB-222: a test that moved leaves the lock under its old id and enters it under the new one.
  if (ratchet.type === 'set') return ratchet.moves.every(({ from, to }) => !lock.includes(from) && lock.includes(to));
  return ratchet.moves.every(({ from, to }) => [from, to].every((key) => ownCount(lock, key) === ownCount(ratchet.measured, key)))
    && (ratchet.excused ?? []).every(({ file }) => ownCount(lock, file) === ownCount(ratchet.measured, file));
}

const movesBehind = (working, ratchets) => ratchets
  .filter((ratchet) => ratchet.verdict !== 'slipped' && (ratchet.moves.length > 0 || (ratchet.excused ?? []).length > 0) && !followsMoves(working, ratchet))
  .map((ratchet) => ratchet.name);

// The decisions this change brings with it: the new records that cover one of its loosenings, or
// take the place of another record. They pass the check, and whoever reviews the change must still
// read who accepted what. `signed` says whether a key of the base vouches for the name.
function decisionsOf(approved, loosenings, isSigned) {
  const used = new Set(loosenings.flatMap((item) => item.records));
  // NB-34: a new record that names another in `renews` passed the check that it is a record with an end date on its ratchet.
  const decided = approved.filter((record) => used.has(record.id) || record.renews !== null);
  // 4.6: the values from and to travel with the decision, so a reviewer need not open the record.
  const decisions = decided.map(({ id, ratchet, by, why, until, renews: renewed, from, to }) => ({ id, ratchet, by, signed: isSigned(id), why, until, renews: renewed, from, to }));
  // A new record that does neither has no effect, and is named so that it does not sit there unread.
  const refused = new Set(loosenings.flatMap((item) => item.refused.map((entry) => entry.id)));
  const idle = approved.filter((record) => !decided.includes(record) && !refused.has(record.id)).map((record) => record.id);
  return { decisions: decisions.sort((a, b) => cmp(a.id, b.id)), idle: idle.sort(cmp) };
}

// NB-42: whether a person approved the decisions of this change. In mode `record` they are visible
// and nobody approved them; in mode `signed` a key vouches for each one; in mode `review` they wait
// for an approval of the pull request at its head, unless a key of `signers` vouches for them. In a
// merge queue the wait is a warning: every pull request in the queue passed its own check.
function approvalOf({ root, base, working, decisions, approvals, event }) {
  const judged = Boolean(base?.config);
  const mode = judged ? base.config.approval.mode : working.config.approval.mode;
  // Without a base nothing is judged, and the list of the working tree only names whom to ask.
  const side = judged ? base : working;
  const approvers = approversAt(root, side);
  const file = mode === 'review' ? approversPath(side.config.approval) : null;
  const told = { mode, state: 'none', event, file, head: approvals?.head_sha ?? null, reviews_read: approvals !== null, approvers, approved_by: [], not_counted: [], pending: [] };
  if (decisions.length === 0) return told;
  if (mode === 'record') return { ...told, state: 'visible' };
  const waiting = decisions.filter((item) => !item.signed);
  if (mode === 'signed' || waiting.length === 0) return { ...told, state: 'signed' };
  const verdict = approvals === null ? { approved_by: [], not_counted: [] } : qualify(approvals, approvers, file);
  // NB-71, NB-73: who wrote the pull request, as far as the file can tell.
  const writers = approvals === null ? {} : { unlinked_commits: unlinkedCommits(approvals), approvers_excluded: approversExcluded(approvals, approvers) };
  if (verdict.approved_by.length > 0) return { ...told, ...verdict, ...writers, state: 'approved' };
  return { ...told, ...verdict, ...writers, state: event === 'merge_group' ? 'deferred' : 'pending', pending: waiting.map((item) => item.id) };
}

// NB-74: in mode review, a slip whose every new finding is narrow: the fix is tighten, not a record.
function narrowSlipOf(root, base, picks) {
  if (base?.config?.approval.mode !== 'review') return () => false;
  return (ratchet) => {
    const def = picks.find((pick) => pick.name === ratchet.name)?.def;
    if (ratchet.verdict !== 'slipped' || ratchet.expired.length > 0 || def === undefined) return false;
    const narrow = hasNarrow(def) ? isNarrowSlip(root, ratchet.name, def, base.commit, ratchet) : false;
    if (narrow !== false) return narrow;
    // NB-468: what tighten would take as a claim of the change.
    return isClaimSlip(root, ratchet.name, def, base.commit, ratchet, base.config.ratchets) ? 'claim' : false;
  };
}

// NB-92: 16 Dec 2026, third round of the evaluators: ratchet errors "carry line=1, not the line of the
// finding" (the engineering lead). The file the annotation names is the key of the first entry that
// got worse; the line is that of the first finding it gained against `commit`, where lower is better.
function annotationLine(root, picks, commit, ratchet) {
  const entry = ratchet.worse[0] ?? ratchet.expired.find((item) => !item.deferred)?.owes[0];
  const def = picks.find((pick) => pick.name === ratchet.name)?.def;
  if (ratchet.verdict !== 'slipped' || !ratchet.fileKeys || ratchet.better !== 'lower' || entry?.kind !== 'count' || def === undefined || !commit) return {};
  const line = firstGained(root, ratchet.name, def, commit, entry.key);
  return line === null ? {} : { annotationLine: line };
}

// NB-186: the findings a slip of a ratchet that may only grow lost, at their line in the base.
function lostOf(root, picks, commit, ratchet) {
  const def = picks.find((pick) => pick.name === ratchet.name)?.def;
  if (ratchet.verdict !== 'slipped' || ratchet.better !== 'higher' || def === undefined || !commit) return {};
  const files = ratchet.fileKeys ? ratchet.worse.filter((entry) => entry.kind === 'count').map((entry) => entry.key) : null;
  const lost = lostLines(root, ratchet.name, def, commit, files);
  return lost.length === 0 ? {} : { lost };
}

// NB-90: a narrow slip already committed is settled by tighten with the base, which the output names.
const narrowOf = (found) => (found === false ? {} : found === 'claim' ? { claim: true } : { narrow: true, ...(found === 'committed' ? { narrowCommitted: true } : {}) });

export function evaluate({ root, working, base, today, before, tight = false, approvals = null, event = null, annotate = false }) {
  const first = base ? approvedRecords(root, base, working, today) : { approved: [], invalid: [], signed: new Set() };
  const found = base ? detectLoosenings(root, base, working) : [];
  // NB-74: a lock loosening made of narrow suppressions only waits for the approval of the pull request.
  const covered = settleNarrow(root, base, working, coverLoosenings(found, first.approved, working, root, base));
  // NB-50: locally, with no base, a moved line is read against HEAD.
  const picks = judgedRatchets(working, base, covered.loosenings, new Set(followingRatchets(root, base, working).keys()));
  // NB-190: an excuse the change claims for itself is taken in mode review only, where the approval settles it.
  const review = (base?.config ?? working.config).approval.mode === 'review';
  const measured = measureInOrder(root, base, picks, before, base?.commit ?? headCommit(root), review);
  const records = working.deviations.records.map((entry) => entry.record);
  // NB-34: a record whose end date is hollow covers nothing, like any other record that is not valid.
  const unreal = base ? unrealRenewals(root, base, working, first.approved) : [];
  const hollow = hollowRecords(root, measured, first.approved, standing(working, base, first.approved)).filter((record) => !unreal.includes(record));
  const approved = first.approved.filter((record) => !hollow.includes(record) && !unreal.includes(record));
  const refusedLate = [...unreal.map((record) => [record, UNREAL]), ...hollow.map((record) => [record, hollowReason(measured.find((ratchet) => ratchet.name === record.ratchet))])]
    .map(([record, reason]) => ({ path: `${DEVIATIONS_DIR}/${record.id}.json`, id: record.id, reason }));
  const invalid = [...first.invalid, ...refusedLate].sort((a, b) => cmp(a.path, b.path));
  const { loosenings, settled } = refusedLate.length > 0 ? settleNarrow(root, base, working, coverLoosenings(found, approved, working, root, base)) : covered;
  const counted = standing(working, base, approved);
  // `stated`: the lock of the change already says what is measured.
  const deferrable = canDefer({ base, working, event });
  const narrowSlip = narrowSlipOf(root, base, picks);
  const lineAt = annotate ? (ratchet) => annotationLine(root, picks, base?.commit ?? headCommit(root), ratchet) : () => ({});
  const lostAt = base ? (ratchet) => lostOf(root, picks, base.commit, ratchet) : () => ({});
  const ratchets = applyExpiry(root, measured, { records, today, counted, deferrable }).map((ratchet) => ({ ...ratchet, stated: isLockExact(working, ratchet), ...narrowOf(narrowSlip(ratchet)), ...lineAt(ratchet), ...lostAt(ratchet) }));
  const loose = tight ? ratchets.filter((ratchet) => ratchet.verdict !== 'slipped' && !ratchet.stated) : [];
  const judged = judgeBehind({ root, base, working, event, picks }, loose);
  const behindMoved = movesBehind(working, ratchets);
  const behind = [...new Set([...judged.behind, ...behindMoved])].sort(cmp);
  const warned = judged.warned.filter((name) => !behindMoved.includes(name));
  // NB-34: a new record that is not valid would stand as a decision once it is in the base.
  const failing = ratchets.some((ratchet) => ratchet.verdict === 'slipped') || loosenings.some((item) => !item.covered) || behind.length > 0 || invalid.length > 0;
  const signedMode = base?.config?.approval.mode === 'signed';
  const told = decisionsOf(approved, loosenings, (id) => signedMode || first.signed.has(id));
  const approval = approvalOf({ root, base, working, decisions: [...told.decisions, ...settled.map((item) => ({ ...item, signed: false }))], approvals, event });
  // NB-42: the records that wait for an approval, whole, for the output.
  const waiting = approved.filter((record) => approval.pending.includes(record.id));
  // NB-21: a new record that does nothing fails too. Once in the base it could never be removed.
  return {
    ratchets, loosenings, settled, invalid, behind, behind_warned: warned, behind_moved: behindMoved, judge_changes: [...judgeChanges(root, base, working), ...uncountedTests(root, base)], ...told, approval, waiting,
    deviations: inForce(counted, today), exit: failing || told.idle.length > 0 || approval.state === 'pending' ? 1 : 0,
  };
}

// For `deviate`: the lapsed deviations that hold this ratchet back now.
export function lapsedOn(root, name, def, lockRaw, records, today) {
  const ratchet = evaluateRatchet(root, name, def, lockRaw, globsOf(def));
  return { ratchet, expired: expiredFor(root, ratchet, records, today, records).sort((a, b) => cmp(a.id, b.id)) };
}
