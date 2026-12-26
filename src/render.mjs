// The human report (NB-05, NB-11): summary, slipped ratchets, loosenings, passing ratchets.
// Whatever comes from the repository is escaped before it is printed (NB-36).
import { ALONE_WAYS, excludedText, hasUnlinked, unlinkedText } from './approvals.mjs';
import { DEVIATIONS_DIR } from './config.mjs';
import { decisionText, stepOf } from './decision.mjs';
import { escapeText as esc } from './escape.mjs';
import { movedAmount } from './moved.mjs';
import { HELD_EMPTY_BASE } from './match.mjs';

export const MAX_LISTED = 20;

const paint = (color, code, text) => (color ? `\u001b[${code}m${text}\u001b[0m` : text);
const bad = (color) => paint(color, 31, '✖');
const good = (color) => paint(color, 32, '✔');
const GAP = '   ';

export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// NB-50
// NB-222, NB-224: a test held by name that moved is named by its old id and its new one.
const TEST_MOVE = { 'same-body': 'moved, same body', 'table-row': 'moved, a row of a table' };
export const moveText = (move, escape) => (Object.hasOwn(TEST_MOVE, move.kind ?? '')
  ? `${TEST_MOVE[move.kind]}: ${escape(move.from)} → ${escape(move.to)}`
  : `moved: ${move.count} from ${escape(move.from)} to ${escape(move.to)}`);
// NB-166, NB-169: a rise excused by what the file is: a build constraint a test step passes, a generated file.
export const excusedText = (item, escape) => `${escape(item.file)}: ${escape(item.reason)}`;

// NB-39: why a deleted file did not pay for the rises (lower), or was not made up for (higher).
const movedLine = ({ better, moved }) => (better === 'lower'
  ? `deleted files held ${moved.freed}, the rises add up to ${moved.taken}`
  : `deleted files held ${moved.freed}, the other files rose by ${moved.taken}`);

// What got worse, one entry per line, at most MAX_LISTED of them.
const IN_LOCK = { added: 'not in the lock', removed: 'in the lock, missing now' };
const BEFORE = { added: 'not there before the deviation', removed: 'there before the deviation, missing now' };

function worseLines(worse, pad = '    ', words = IN_LOCK) {
  const shown = worse.slice(0, MAX_LISTED);
  const width = Math.max(0, ...shown.filter((e) => e.kind === 'count').map((e) => esc(e.key).length));
  const lines = shown.map((entry) => {
    if (entry.kind === 'number') return `${pad}${entry.lock} → ${entry.value}`;
    if (entry.kind === 'count') return `${pad}${esc(entry.key).padEnd(width)}${GAP}${entry.lock} → ${entry.value}`;
    if (entry.change === 'added') return `${pad}+ ${esc(entry.item)}${GAP}${words.added}`;
    return `${pad}- ${esc(entry.item)}${GAP}${words.removed}`;
  });
  const hidden = worse.length - shown.length;
  if (hidden > 0) lines.push(`${pad}... and ${hidden} more`);
  if (worse.length > 1) lines.push(`${pad}total: ${worse.length}`);
  return lines;
}

function entryLines(ratchet) {
  const lines = worseLines(ratchet.worse);
  if (ratchet.moved && ratchet.worse.length > 0) lines.push(`    ${movedLine(ratchet)}`);
  // NB-186: the findings lost, at their line in the base.
  for (const { file, line, text, stands } of ratchet.lost ?? []) lines.push(`  lost  ${esc(file)}:${line}  ${esc(text)}${stands ? STANDS : ''}`);
  return lines;
}
const STANDS = '  (the line stands, no longer counted, or counted fewer times: in a comment, or a row of its table gone)';

// NB-40: a number is told in one line; for counts and sets only what is still worse is listed.
// 4.5: what the record owes first, then apart what a record in force still covers, which is due
// with it on that day (NB-22).
const expiredLines = (ratchet) => ratchet.expired.filter((item) => !item.deferred).flatMap((item) => {
  const head = `    deviation ${esc(item.id)} expired on ${item.until}`;
  // NB-22: a value that cannot be compared is told, and the deadline stands.
  if (item.note !== null) return [`${head}: ${item.note}`];
  if (ratchet.type === 'number') return [`${head}: bring the value back to ${item.from}`];
  const covering = [...new Set(item.still_covered.flatMap((entry) => entry.records))].map(esc).join(', ');
  const apart = item.still_covered.length === 0 ? [] : [
    `      still covered by ${covering}, and due with it on this day (a deadline asks the whole value back):`,
    ...worseLines(item.still_covered, '        ', BEFORE),
  ];
  const lead = item.owes.length > 0 ? 'bring these back to where they were' : item.still_covered.length > 0 ? 'what it accepted is back, and the whole value is still due' : 'what it owes is the slip listed above';
  return [`${head}: ${lead}`, ...worseLines(item.owes, '      ', BEFORE), ...apart];
});

// 4.5: the exact step that pays a lapsed deviation back, and the exact command that renews it.
const TIGHTEN_AFTER = 'then run noback tighten and commit noback.lock.json';
const PAY_BACK = {
  counts: `bring each count listed under the deviation back to the number on the left, ${TIGHTEN_AFTER}`,
  set: `undo each line listed under the deviation (remove what is marked +, bring back what is marked -), ${TIGHTEN_AFTER}`,
};
export const renewCommand = (name) => `noback deviate ${esc(name)} --until YYYY-MM-DD --why "..."`;

function payAndRenew(ratchet, ownIds, approval) {
  const due = ratchet.expired.filter((item) => !item.deferred);
  if (due.length === 0) return [];
  const readable = due.find((item) => item.note === null);
  const pay = readable === undefined ? [] : [`  pay   ${ratchet.type === 'number' ? `bring the value back to ${readable.from}, ${TIGHTEN_AFTER}` : PAY_BACK[ratchet.type]}`];
  const renewable = due.filter((item) => !ownIds.has(item.id));
  if (renewable.length === 0) return pay;
  const which = renewable.length === 1 ? `a new date for ${esc(renewable[0].id)}` : `once for each of ${renewable.map((item) => esc(item.id)).join(', ')}`;
  const counts = isReview(approval) ? ` ${ONLY_APPROVED}` : '';
  return [...pay, `  renew ${renewCommand(ratchet.name)}${GAP}(${which}: what it owes stays due)${counts}`];
}

// NB-51: a lapsed deviation on a ratchet this pull request leaves as the base holds it.
const deferredNotes = (ratchets) => ratchets.flatMap((ratchet) => ratchet.expired.filter((item) => item.deferred).map((item) => (
  `note  deviation ${esc(item.id)} on ${esc(ratchet.name)} expired on ${item.until}, by ${esc(item.by)}: deferred on this pull request, which leaves ${esc(ratchet.name)} as the base holds it; the push to the base branch fails until it is paid back or renewed: ${renewCommand(ratchet.name)}`
)));
export const deferredCount = (ratchets) => ratchets.reduce((sum, ratchet) => sum + ratchet.expired.filter((item) => item.deferred).length, 0);

// The lock is one file: taking it from the base takes back the entry of every ratchet.
const BASE_LOCK = 'take the lock of the base again';
const ALL_BACK = '        (that takes back the lock of every ratchet, so delete the other records of this change on a ratchet too, run noback deviate once for each ratchet they covered, with the same --until if it had one, and noback tighten again if the change had tightened)';
const deviateCommand = (target) => `noback deviate ${esc(target)} --why "..."`;
// Mode `record` cannot stop an agent from writing the record. It can say whose decision this is.
const ASK_FIRST = '        (an AI agent asks the person first: this is not its decision to take)';

// NB-42: in mode `review` the decision is a person's approval of the pull request. The command is
// still shown, since the record says what was accepted, and marked as counting only with that approval.
const who = (approval) => (approval.approvers.length > 0
  ? `(${approval.approvers.map((login) => `@${esc(login)}`).join(', ')})`
  : `(nobody is listed in ${esc(approval.file)} at the base yet)`);
const ONLY_APPROVED = '(it counts only once an approver approves the pull request)';
const isReview = (approval) => approval?.mode === 'review';
const accept = (lead, target, approval) => (isReview(approval)
  ? [`  fix   ${lead} Or ask an approver ${who(approval)} to review the pull request, with the decision on record:`, `        ${deviateCommand(target)}${GAP}${ONLY_APPROVED}`]
  : [`  fix   ${lead} Or a person accepts it, on record: ${deviateCommand(target)}`]);
const askFirst = (approval) => (isReview(approval) ? [] : [ASK_FIRST]);

// NB-22: only a record of the base can be renewed. One the change itself brought, and that lapsed
// before the change went in, is written again: `deviate` here would write a renewal the check refuses.
function lapsedFix(ratchet, ownIds, approval) {
  const own = ratchet.expired.find((item) => ownIds.has(item.id));
  if (own !== undefined) {
    return [
      `  fix   Undo it. Or a person accepts it again. The record is new in this change, so it is written again: delete ${DEVIATIONS_DIR}/${esc(own.id)}.json,`,
      `        take the lock of the base again (git checkout <base> -- noback.lock.json), then run ${deviateCommand(ratchet.name)} --until YYYY-MM-DD`,
      ALL_BACK,
      ...(isReview(approval) ? [`        ${ONLY_APPROVED}`] : []),
    ];
  }
  return [
    ...accept('Undo it.', ratchet.name, approval),
    // The command as printed accepts the value for good, which is not what a deadline was.
    ...(ratchet.expired.length > 0 ? ['        (add --until YYYY-MM-DD to set a new date: without it the value is accepted for good)'] : []),
  ];
}

// NB-74: every finding the change added names its rule or code, and the approval settles it.
// NB-90: committed already, it is read against the base, as a move is (NB-62).
const narrowFix = (command) => [
  `  fix   Undo it. Or keep it: every finding added names its rule or code on its line, so run ${command} and commit noback.lock.json;`,
  '        the approval of the pull request by an approver then settles it, with no record',
];

// NB-468: a fall or a rise `tighten` takes as a claim of the change: tighten with the base, then the approval.
const claimFix = (command) => [
  `  fix   Undo it. Or keep it: the change explains it (a feature removed with its tests, or what it says of its own findings), so run ${command}`,
  '        and commit noback.lock.json; the approval of the pull request by an approver then settles it, with no record',
];

function slippedBlock(ratchet, color, ownIds, approval, command) {
  const lines = [`${bad(color)} ${esc(ratchet.name)}`, ...entryLines(ratchet), ...expiredLines(ratchet), `  why   ${esc(ratchet.why)}`];
  if (ratchet.refs.length > 0) lines.push(`  refs  ${esc(ratchet.refs.join(', '))}`);
  if (ratchet.narrow) lines.push(...narrowFix(ratchet.narrowCommitted ? command : 'noback tighten'));
  else if (ratchet.claim) lines.push(...claimFix(command));
  else lines.push(...lapsedFix(ratchet, ownIds, approval), ...askFirst(approval), ...payAndRenew(ratchet, ownIds, approval));
  return lines.join('\n');
}

function looseningFix(loosening, approval) {
  if (!loosening.coverable) return ['  fix   Restore the file as it is in the base: deviation records are append-only'];
  const target = loosening.key.startsWith('lock:') ? loosening.key.slice(5) : '--judge --base <ref>';
  return [...accept('Restore it.', target, approval), ...askFirst(approval)];
}

// A record made for one state of the lock does not follow it. The way back to a state `deviate` can
// record: the record gone, and the lock as the base holds it.
export const AGAIN = 'delete it, take the lock of the base again (git checkout <base> -- noback.lock.json), then run noback deviate';

const uncoveredBlock = (loosening, color, approval) => [
  `${bad(color)} loosening not covered: ${esc(loosening.key)}`,
  `  ${esc(loosening.message)}`,
  ...loosening.refused.flatMap((entry) => [
    `  record ${esc(entry.id)} covers nothing: ${entry.reason}`,
    `        ${AGAIN}`,
    ALL_BACK,
  ]),
  ...(loosening.refused.length > 0 ? [LONG_LIVED] : []),
  ...looseningFix(loosening, approval),
].join('\n');

// NB-34: a record that is not valid fails the check. The one that only lacks a signature says how to sign it.
const INVALID_FIX = '  fix   Delete the file. A decision is recorded with noback deviate, by a person';
// A record that reached this branch from another one is already in that branch for good.
const LONG_LIVED = '  note  If the record came from another long-lived branch it cannot be deleted: see "One branch is the base" in the README';
const invalidLine = (entry, color) => [
  `${bad(color)} deviation record ${esc(entry.path)} is invalid and covers nothing: ${esc(entry.reason)}`,
  ...(entry.reason.includes('ssh-keygen -Y sign') ? [] : [INVALID_FIX, ...(entry.reason.includes(BASE_LOCK) ? [ALL_BACK] : []), LONG_LIVED]),
].join('\n');
const improvedNote = (ratchet, command) => `${GAP}improved${ratchet.stated ? '' : `: run ${command}`}`;
// The total is the same and it sits under other keys: nothing improved, and the lock names what moved.
const restate = (command) => `${GAP}same total, elsewhere: run ${command}`;
// NB-62: a line moved between files is read against the base, so its lock is settled with --base.
const tightenFor = (ratchet, command = 'noback tighten') => (ratchet.moves?.length > 0 ? command : 'noback tighten');


// One line for a value: a number, the size of a set, or a total and where it sits.
// Only a `match` ratchet is known to have files for keys (NB-39).
export function brief(type, value, fileKeys) {
  if (type === 'number') return String(value);
  if (type === 'set') return plural(value.length, 'item');
  const total = Object.values(value).reduce((sum, count) => sum + count, 0);
  return `${total} in ${plural(Object.keys(value).length, fileKeys ? 'file' : 'key')}`;
}

function passDetail(ratchet, command) {
  const improved = ratchet.verdict === 'improved';
  const tighten = tightenFor(ratchet, command);
  if (ratchet.type === 'number') {
    const sign = ratchet.better === 'lower' ? '≤' : '≥';
    return `${ratchet.measured} ${sign} ${ratchet.lock}${improved ? improvedNote(ratchet, tighten) : ''}`;
  }
  if (ratchet.type === 'set') {
    const added = ratchet.difference?.added.length ?? 0;
    const removed = ratchet.difference?.removed.length ?? 0;
    const notes = [added > 0 ? `${added} added` : null, removed > 0 ? `${removed} removed` : null].filter(Boolean);
    return [plural(ratchet.measured.length, 'item'), ...notes].join(', ');
  }
  const amount = movedAmount(ratchet.moved);
  const moved = amount > 0 ? `, ${amount} moved from deleted files` : '';
  const next = improved ? improvedNote(ratchet, tighten) : ratchet.difference !== null && !ratchet.stated ? restate(tighten) : '';
  return `${brief('counts', ratchet.measured, ratchet.fileKeys)}${moved}${next}`;
}

function summaryLine(result, slipped, uncovered) {
  const count = result.ratchets.length;
  const waiting = result.approval.state === 'pending' ? result.approval.pending.length : 0;
  const pending = waiting > 0 ? `${plural(waiting, 'decision')} ${waiting === 1 ? 'waits' : 'wait'} for approval` : null;
  const unowned = result.codeowners?.state === 'unowned' ? 'no code owner reviews the records of mode record' : null;
  const invalid = result.invalid.length > 0 ? `${plural(result.invalid.length, 'new record')} ${result.invalid.length === 1 ? 'is' : 'are'} not valid` : null;
  const idle = result.idle.length > 0 ? `${plural(result.idle.length, 'new record')} ${result.idle.length === 1 ? 'does' : 'do'} nothing` : null;
  const lapsed = deferredCount(result.ratchets);
  const deferred = lapsed > 0 ? `${plural(lapsed, 'lapsed deviation')} ${lapsed === 1 ? 'waits' : 'wait'} for the push to the base branch` : null;
  if (slipped.length === 0 && uncovered.length === 0) {
    const behind = result.behind.length > 0 ? `the lock is behind on ${result.behind.length} of ${plural(count, 'ratchet')}` : null;
    const wrong = [behind, invalid, idle, pending, deferred, unowned].filter(Boolean);
    if (wrong.length === 1 && unowned !== null) return `noback: all ${plural(count, 'ratchet')} ${count === 1 ? 'holds' : 'hold'}, and ${unowned}`;
    if (wrong.length > 0) return `noback: no ratchet slipped, and ${wrong.join(', and ')}`;
    return `noback: all ${plural(count, 'ratchet')} ${count === 1 ? 'holds' : 'hold'}`;
  }
  const tail = [uncovered.length > 0 ? `${plural(uncovered.length, 'loosening')} not covered` : null, invalid, idle, pending, unowned].filter(Boolean).map((text) => `, ${text}`).join('');
  return `noback: ${slipped.length} of ${plural(count, 'ratchet')} slipped${tail}`;
}

// Every path is named: a list cut short would let a few harmless links hide the one that matters.
const pathList = (paths) => paths.map(esc).join(', ');

// What the globs reached and `match` did not search. Ratchets that left out the same paths share one line:
// a repository with a few links and many ratchets must not print a note for each pair.
function notSearchedNotes(ratchets) {
  const lines = new Map();
  const add = (text, name) => lines.set(text, [...(lines.get(text) ?? []), esc(name)]);
  for (const ratchet of ratchets) {
    const links = ratchet.not_searched.filter((path) => ratchet.linkedDirectories.includes(path));
    const submodules = ratchet.not_searched.filter((path) => !ratchet.linkedDirectories.includes(path));
    if (submodules.length === 1) add(`submodule not searched: ${esc(submodules[0])}`, ratchet.name);
    if (submodules.length > 1) add(`${submodules.length} submodules not searched: ${pathList(submodules)}`, ratchet.name);
    if (links.length === 1) add(`link to a directory not searched: ${esc(links[0])} (its files count under their own paths)`, ratchet.name);
    if (links.length > 1) add(`${links.length} links to directories not searched: ${pathList(links)} (their files count under their own paths)`, ratchet.name);
  }
  return [...lines].map(([text, names]) => `note  ${names.join(', ')}: ${text}`);
}

// A command that breaks without a failing exit status prints nothing, and nothing is the best
// value a `lower` ratchet can have. It passes; it must not pass unseen.
function emptiedNotes(ratchets) {
  const emptied = ratchets.filter((ratchet) => ratchet.emptied);
  return emptied.map((ratchet) => `note  ${esc(ratchet.name)}: the command printed nothing, and the lock holds ${brief(ratchet.type, ratchet.lock, false)}: check that it still measures`);
}

// NB-42: what a waiting decision accepted, in one line: the two numbers, the keys or items that moved
// (at most three), or what a record on the judge covers.
function stepText(record) {
  if (record.ratchet === null) return `the judge (${esc(record.covers.map((entry) => entry.item).join(', '))})`;
  return `${esc(record.ratchet)}: ${stepOf(record, esc)}`;
}

function reviewLines(approval) {
  if (!approval.reviews_read) return ['  reviews not read here: they are read in CI, where the workflow passes them with --approvals'];
  if (approval.not_counted.length === 0) return ['  reviews no approval and no request for changes yet'];
  return approval.not_counted.map((item, index) => `${index === 0 ? '  reviews ' : '          '}@${esc(item.login)}: not counted, ${esc(item.reason)}`);
}

// NB-74: what a narrow suppression settled by the approval accepted, and the lines it added.
// NB-191: what the change claims for itself, and a judge file, say what the approver is asked to confirm.
const settledHead = (item) => (item.ratchet === null ? `${esc(item.key)}, no record` : `${esc(item.ratchet)}: ${stepOf(item, esc)}, ${item.asks ? 'what the change says of its own files' : 'narrow suppressions only'}, no record`);
const settledLines = (item, pad) => [
  ...(item.asks ?? []).map((ask) => `${pad}the approver confirms: ${esc(ask)}`),
  ...item.lines.map((line) => `${pad}${esc(line.file)}${line.line === null ? '' : `:${line.line}`}${GAP}${esc(line.text)}`),
];
// The rule a settled loosening went by: a narrow suppression (NB-74), or what the change says of itself (NB-190).
const settledBy = (result, loosening) => {
  const item = (result.settled ?? []).find((entry) => entry.id === `settled:${loosening.key.startsWith('lock:') ? loosening.key.slice('lock:'.length) : loosening.key}`);
  return item?.asks === undefined ? 'NB-74' : 'NB-190';
};
const settledLabel = (item) => (item.asks ? 'to confirm in this change' : 'narrow suppression in this change');

function pendingBlock(result, color) {
  const { approval, waiting } = result;
  if (approval.state !== 'pending') return [];
  const count = approval.pending.length;
  const settled = (result.settled ?? []).filter((item) => approval.pending.includes(item.id));
  const asked = approval.approvers.length > 0
    ? `  fix   ask an approver ${who(approval)} to approve the pull request at its last commit`
    : `  fix   nobody is listed in ${esc(approval.file)} at the base: list the approvers in a change of their own first`;
  // NB-73: a person working alone, whose agent commits under the person's own account.
  const fix = approval.approvers_excluded
    ? [`  fix   ${esc(excludedText(approval.approvers))}; two ways through:`, ...ALONE_WAYS.map((line) => `        ${line}`)].join('\n')
    : asked;
  return [[
    `${bad(color)} pending approval: ${plural(count, 'decision')} of this change ${count === 1 ? 'counts' : 'count'} only once an approver approves the pull request`,
    ...waiting.map((record) => `    ${esc(record.id)} on ${stepText(record)}, by ${esc(record.by)}: ${esc(record.why)}`),
    ...settled.flatMap((item) => [`    ${esc(item.id)} on ${settledHead(item)}`, ...settledLines(item, '      ')]),
    ...reviewLines(approval),
    fix,
  ].join('\n')];
}

// NB-42: what the approval mode says, as notes: who approved, a merge queue, a file nobody reads,
// and in mode `record` that the decisions are visible and nobody approved them.
function approvalNotes(approval) {
  const notes = [];
  if (approval.state === 'visible') notes.push('note  mode record: the decisions above are visible, not approved: nothing checks who wrote them');
  if (approval.state === 'approved') notes.push(`note  approved by ${approval.approved_by.map((login) => `@${esc(login)}`).join(', ')} at the last commit of the pull request (${approval.head.slice(0, 7)})`);
  if (approval.state === 'deferred') notes.push(`note  merge queue: ${plural(approval.pending.length, 'decision')} without an approval here; each pull request in the queue passed its own check`);
  if (approval.reviews_read && approval.mode !== 'review') notes.push(`note  the approvals file is not used in mode ${approval.mode}`);
  if (hasUnlinked(approval)) notes.push(`note  ${unlinkedText(approval.unlinked_commits)}`);
  return notes;
}

// NB-45: mode `record` goes without a code owner only for a reason that is shown on every run.
export const optOutLine = (reason) => `note  mode record without code owners, as noback.json says: ${esc(reason)}`;

// NB-45: in CI, mode `record` with nobody to review its records.
function unownedBlock(codeowners, color) {
  if (codeowners.state === 'brought') return [`note  the base of mode record has no code owner of .noback/, and the next change is checked against what this one brings: ${esc(codeowners.brought)}`];
  if (codeowners.state !== 'unowned') return [];
  const where = codeowners.file === null
    ? 'the base has no CODEOWNERS file (.github/CODEOWNERS, CODEOWNERS or docs/CODEOWNERS)'
    : `no line of ${esc(codeowners.file)} at the base gives an owner to .noback/`;
  return [[
    `${bad(color)} mode record, and no code owner: ${where}`,
    '    anyone who can commit writes a record, an AI agent included, and nobody is asked to review it',
    `  fix   add "/.noback/ @<login>" to ${esc(codeowners.file ?? '.github/CODEOWNERS')} and make the rule of the default branch ask for a review from code owners, or move to mode review,`,
    '        or write the reason in approval.without_codeowners',
    '  note  Noback cannot see branch protection: a code owner decides only where the branch rule requires their review',
  ].join('\n')];
}

// NB-63: each move named, and the command that makes the lock follow it.
function movedBehindBlock(ratchet, command, color) {
  return [
    `${bad(color)} ${esc(ratchet.name)}`,
    ...ratchet.moves.map((move) => `    ${moveText(move, esc)}, and the lock does not follow: a later change would fail on these files`),
    `  fix   run ${esc(command)} and commit noback.lock.json`,
    // NB-468: a rise paid by what the change says of its findings settles only with the approval.
    ...((ratchet.excused ?? []).some((item) => item.claim !== undefined) ? ['        then the approval of the pull request by an approver settles it, with no record'] : []),
  ].join('\n');
}

export function renderHuman(result, { color }) {
  const command = result.tighten ?? 'noback tighten';
  const slipped = result.ratchets.filter((ratchet) => ratchet.verdict === 'slipped');
  // The records this change brings and the check counts: one of them that lapsed is written again, not renewed.
  const ownIds = new Set(result.decisions.map((item) => item.id));
  const passing = result.ratchets.filter((ratchet) => ratchet.verdict !== 'slipped');
  const uncovered = result.loosenings.filter((l) => !l.covered);
  const width = Math.max(0, ...passing.map((ratchet) => esc(ratchet.name).length));
  const holding = [
    ...result.loosenings.filter((l) => l.covered)
      .map((l) => (l.settled ? `${good(color)} loosening ${esc(l.key)} settled by the approval of the pull request (${settledBy(result, l)})` : `${good(color)} loosening ${esc(l.key)} covered by ${l.records.map(esc).join(', then ')}`)),
    ...passing.map((ratchet) => `${good(color)} ${esc(ratchet.name).padEnd(width)}${GAP}${passDetail(ratchet, esc(command))}`),
  ];
  const idle = result.ratchets.flatMap((ratchet) => ratchet.idle_globs.map((glob) => `note  ${esc(ratchet.name)}: the glob "${esc(glob)}" reaches no tracked file now`));
  // NB-50: a line moved from a file that fell to one that rose is named with both files.
  const moves = result.ratchets.flatMap((ratchet) => ratchet.moves.map((move) => `note  ${esc(ratchet.name)}: ${moveText(move, esc)}`));
  const excused = result.ratchets.flatMap((ratchet) => (ratchet.excused ?? []).map((item) => `note  ${esc(ratchet.name)}: ${excusedText(item, esc)}`));
  // NB-207: a test file the include of its runner does not reach, named once whatever ratchets left it out.
  const outside = [...new Set(result.ratchets.flatMap((ratchet) => (ratchet.outside_include ?? []).map(({ file, config }) => `note  ${esc(file)} is outside the include of ${esc(config)}: its runner does not find it, so its tests are not counted`)))];
  // NB-317: globs that reach nothing, where the lock of the base already holds the ratchet empty.
  const heldEmpty = result.ratchets.filter((ratchet) => ratchet.held_empty).map((ratchet) => `note  ${esc(ratchet.name)}: ${HELD_EMPTY_BASE}`);
  const notes = [...notSearchedNotes(result.ratchets), ...emptiedNotes(result.ratchets), ...idle, ...heldEmpty, ...outside, ...moves, ...excused];
  // NB-41, NB-63: a move whose lock does not follow fails on any event, and says how to settle it.
  const movedBehind = result.behind_moved ?? [];
  const behind = result.behind.map((name) => (movedBehind.includes(name) ? movedBehindBlock(result.ratchets.find((ratchet) => ratchet.name === name), command, color) : [
    `${bad(color)} ${esc(name)}`,
    '    the lock does not state what is measured now',
    '  fix   run noback tighten and commit noback.lock.json (asked by --tight)',
  ].join('\n')));
  // A decision that arrives with the change is shown to whoever reviews it, never only counted as a pass.
  const decisions = [
    ...result.decisions.map((item) => `decision in this change: ${decisionText(item, esc)}`),
    // NB-74: shown whether or not the approval is there yet: it is what the approver accepts.
    ...(result.settled ?? []).flatMap((item) => [`${settledLabel(item)}, settled by the approval of the pull request: ${settledHead(item)}`, ...settledLines(item, '    ')]),
  ];
  // NB-40: a deviation with an end date is a deadline, so it is shown until it lapses.
  const dated = result.deviations.filter((item) => item.until !== null && item.until !== undefined)
    .map((item) => `note  deviation ${esc(item.id)} on ${item.ratchet ? esc(item.ratchet) : 'the judge'} ends on ${item.until}: ${esc(item.why)}`);
  // NB-52: on a push a lock that is behind is a warning: two merged pull requests may leave one.
  notes.push(...result.behind_warned.map((name) => `note  ${esc(name)}: the lock is behind what is measured; on a push this is a warning: run noback tighten in the next change`));
  notes.push(...deferredNotes(result.ratchets), ...approvalNotes(result.approval), ...result.judge_changes.map((item) => `note  ${item.key === 'uncounted' ? 'tests not counted' : 'judge change'}: ${esc(item.message)}`), ...dated);
  // NB-21: a new record that does nothing is not left to sit there. Records are append-only.
  const idleRecords = result.idle.map((id) => [
    `${bad(color)} record ${esc(id)} in this change covers nothing and renews nothing`,
    `  fix   Delete ${DEVIATIONS_DIR}/${esc(id)}.json: once a record is in the base it can never be removed`,
    LONG_LIVED,
  ].join('\n'));
  const sections = [
    summaryLine(result, slipped, uncovered),
    ...slipped.map((ratchet) => slippedBlock(ratchet, color, ownIds, result.approval, esc(command))),
    ...uncovered.map((l) => uncoveredBlock(l, color, result.approval)),
    ...behind,
    ...result.invalid.map((entry) => invalidLine(entry, color)),
    ...idleRecords,
    ...pendingBlock(result, color),
    ...unownedBlock(result.codeowners, color),
    ...(decisions.length > 0 ? [decisions.join('\n')] : []),
    ...(holding.length > 0 ? [holding.join('\n')] : []),
    ...(notes.length > 0 ? [notes.join('\n')] : []),
  ];
  return `${sections.join('\n\n')}\n`;
}
