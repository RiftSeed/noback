// GitHub step summary and annotations (NB-25). Repository text is escaped (NB-36).
import { ALONE_WAYS, excludedText, hasUnlinked, unlinkedText } from './approvals.mjs';
import { decisionText, stepOf } from './decision.mjs';
import { escapeAnnotation, escapeSummary } from './escape.mjs';
import { movedAmount } from './moved.mjs';
import { brief, moveText, plural } from './render.mjs';
import { isSame } from './values.mjs';

export function entryText(entry) {
  if (entry.kind === 'number') return `measured ${entry.value}, lock ${entry.lock}`;
  if (entry.kind === 'count') return `${entry.key}: ${entry.value} (lock ${entry.lock})`;
  if (entry.change === 'added') return `+ ${entry.item} (not in the lock)`;
  return `- ${entry.item} (in the lock, missing now)`;
}

// The same for a lapsed deviation: there the value to return to is the one the record started from,
// which is no longer the lock.
function lapsedText(entry) {
  if (entry.kind === 'number') return `measured ${entry.value}, it was ${entry.lock} before the deviation`;
  if (entry.kind === 'count') return `${entry.key}: ${entry.value} (it was ${entry.lock} before the deviation)`;
  if (entry.change === 'added') return `+ ${entry.item} (not there before the deviation)`;
  return `- ${entry.item} (there before the deviation, missing now)`;
}

// JSON-like text for a lock or measured value. Escaping happens afterwards, on the whole cell.
function show(value) {
  if (typeof value === 'string') return `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
  if (Array.isArray(value)) return `[${value.map(show).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value).map(([key, item]) => `${show(key)}:${show(item)}`).join(',')}}`;
  }
  return String(value);
}

const MAX_CELL = 80;
const cell = (value) => {
  const letters = Array.from(show(value));
  return escapeSummary(letters.length > MAX_CELL ? `${letters.slice(0, MAX_CELL - 3).join('')}...` : letters.join(''));
};

const expiredText = (ratchet) => ratchet.expired.filter((item) => !item.deferred).map(
  (item) => `deviation ${item.id} expired on ${item.until}: ${item.note ?? lapsedText(item.owes[0] ?? item.still_covered[0] ?? item.worse[0])}`,
);

// NB-51: a lapsed deviation this pull request does not touch, in a sentence.
const deferredItems = (result) => result.ratchets.flatMap((ratchet) => ratchet.expired.filter((item) => item.deferred).map((item) => ({ ratchet, item })));
const deferredText = ({ ratchet, item }) => `deviation ${item.id} on "${ratchet.name}" expired on ${item.until}, owner ${item.by}: deferred on this pull request, which leaves "${ratchet.name}" as the base holds it; the push to the base branch fails until it is paid back or renewed: noback deviate ${ratchet.name} --until YYYY-MM-DD --why "..."`;

// 4.6: the values a decision accepted, from and to. A renewal moves a date: what it owes is where
// the first record started, so its own two values would mislead, and they are left out.
const valuesOf = (item, escape) => (item.ratchet === null || item.renews !== null || isSame(item.from, item.to) ? null : stepOf(item, escape));

// NB-42: where a reviewer reads the result, what the approval mode says about the decisions.
const logins = (list) => list.map((login) => `@${login}`).join(', ');
// NB-73: whom to ask, or, when every approver wrote the pull request, the two ways through.
const askText = (approval, escape) => {
  if (approval.approvers_excluded) return `${escape(excludedText(approval.approvers))}; two ways through: ${ALONE_WAYS.join(', ')}`;
  return approval.approvers.length > 0 ? `ask an approver (${escape(logins(approval.approvers))}) to approve the pull request at its last commit` : 'nobody is listed as an approver at the base yet';
};
function approvalSummary(approval) {
  const unlinked = hasUnlinked(approval) ? [`- ${unlinkedText(approval.unlinked_commits)}`] : [];
  return [...approvalState(approval), ...unlinked];
}
function approvalState(approval) {
  if (approval.state === 'visible') return ['- mode record: the decisions above are visible, not approved'];
  if (approval.state === 'approved') return [`- approved by ${escapeSummary(logins(approval.approved_by))} at the last commit of the pull request`];
  if (approval.state === 'deferred') return [`- merge queue: ${plural(approval.pending.length, 'decision')} without an approval here; each pull request in the queue passed its own check`];
  if (approval.state !== 'pending') return [];
  const ask = askText(approval, escapeSummary);
  return [
    `- PENDING approval: ${plural(approval.pending.length, 'decision')} of this change ${approval.pending.length === 1 ? 'counts' : 'count'} only once an approver approves the pull request: ${ask}`,
    ...approval.not_counted.map((item) => `- review by ${escapeSummary(`@${item.login}`)} not counted: ${escapeSummary(item.reason)}`),
  ];
}

// NB-197: Round 14, track O. 16 Dec 2026, the veteran evaluator: "the step summary marks suppressions as
// improved" where a rise was excused. A ratchet whose rise an excuse pays for, or whose raised lock the
// approval settles, says so in place of its verdict.
function verdictCell(result, ratchet) {
  if (ratchet.verdict === 'slipped') return ratchet.verdict;
  const settled = (result.settled ?? []).find((item) => item.ratchet === ratchet.name);
  const claimed = (ratchet.excused ?? []).some((item) => item.claim !== undefined);
  if (settled !== undefined || claimed) return result.approval.state === 'approved' ? 'excused, approved' : 'excused, waits for approval';
  return (ratchet.excused ?? []).length > 0 ? 'excused' : ratchet.verdict;
}

export function renderSummary(result, { byWorkingTree = false } = {}) {
  const rows = result.ratchets.map(
    (ratchet) => `| ${escapeSummary(ratchet.name)} | ${verdictCell(result, ratchet)} | ${cell(ratchet.lock)} | ${cell(ratchet.measured)} |`,
  );
  const loose = result.loosenings.map((l) => `- ${l.covered ? 'covered' : 'NOT covered'}: ${escapeSummary(l.key)}`);
  // NB-39: a pass that rests on a moved file says so.
  const moved = result.ratchets.filter((ratchet) => ratchet.verdict !== 'slipped' && movedAmount(ratchet.moved) > 0)
    .map((ratchet) => `- ${escapeSummary(ratchet.name)}: ${movedAmount(ratchet.moved)} moved from deleted files`);
  // NB-50: a line moved between files that stay, with both files.
  const lines = result.ratchets.flatMap((ratchet) => ratchet.moves.map((move) => `- ${escapeSummary(ratchet.name)}: ${moveText(move, escapeSummary)}`));
  // NB-32: a run without a base says so here too, where a reviewer reads the result.
  const judged = byWorkingTree ? ['- judged by the working tree, with no base: a change to the rules, the lock or the records is not checked in this run'] : [];
  // NB-45: the reason mode record goes without a code owner, first.
  const optOut = result.codeowners?.without_codeowners ? [`- mode record without code owners, as noback.json says: ${escapeSummary(result.codeowners.without_codeowners)}`, ''] : [];
  const parts = ['## Noback', '', ...optOut, '| Ratchet | Verdict | Lock | Measured |', '| --- | --- | --- | --- |', ...rows, '', ...judged];
  // NB-07, NB-31: what the globs reached and was not searched is named here too, every path of it.
  const left = result.ratchets.filter((ratchet) => ratchet.not_searched.length > 0)
    .map((ratchet) => `- ${escapeSummary(ratchet.name)}: not searched (a submodule, or a link to a directory): ${ratchet.not_searched.map(escapeSummary).join(', ')}`);
  const decisions = result.decisions.map((item) => {
    const values = valuesOf(item, escapeSummary);
    return `- decision in this change: ${decisionText(item, escapeSummary)}${values === null ? '' : ` (${escapeSummary(item.ratchet)}: ${values})`}`;
  });
  // NB-74: the narrow suppressions the approval settles, with the lines they added.
  // NB-191: and what the approver is asked to confirm.
  const settled = (result.settled ?? []).flatMap((item) => [
    item.ratchet === null
      ? `- to confirm in this change, settled by the approval of the pull request: ${escapeSummary(item.key)}`
      : `- ${item.asks ? 'to confirm' : 'narrow suppression'} in this change, settled by the approval of the pull request: ${escapeSummary(item.ratchet)}: ${stepOf(item, escapeSummary)}`,
    ...(item.asks ?? []).map((ask) => `  - the approver confirms: ${escapeSummary(ask)}`),
    ...item.lines.map((line) => `  - ${escapeSummary(line.file)}${line.line === null ? '' : `:${line.line}`}: ${escapeSummary(line.text)}`),
  ]);
  const deferred = deferredItems(result).map((found) => `- deferred: ${escapeSummary(deferredText(found))}`);
  const movedBehind = result.behind_moved ?? [];
  const behind = [
    ...result.behind.filter((name) => movedBehind.includes(name)).map((name) => `- ${escapeSummary(name)}: the lock does not follow a move of this change: run ${escapeSummary(result.tighten ?? 'noback tighten')} and commit noback.lock.json`),
    ...result.behind.filter((name) => !movedBehind.includes(name)).map((name) => `- ${escapeSummary(name)}: the lock is behind what is measured (--tight)`),
    ...result.behind_warned.map((name) => `- ${escapeSummary(name)}: the lock is behind what is measured (--tight), a warning on a push`),
  ];
  const emptied = result.ratchets.filter((ratchet) => ratchet.emptied)
    .map((ratchet) => `- ${escapeSummary(ratchet.name)}: the command printed nothing, and the lock holds ${brief(ratchet.type, ratchet.lock, false)}: check that it still measures`);
  const judge = result.judge_changes.map((item) => `- judge change: ${escapeSummary(item.message)}`);
  // NB-34: a new record that is not valid fails the check.
  const invalid = result.invalid.map((entry) => `- NOT valid: record ${escapeSummary(entry.path)}: ${escapeSummary(entry.reason)}`);
  const idle = result.idle.map((id) => `- record ${escapeSummary(id)} covers nothing and renews nothing: delete it`);
  const unowned = result.codeowners?.state === 'unowned' ? ['- NOT reviewed: mode record, and no code owner of .noback/ in the CODEOWNERS of the base (Noback cannot see branch protection)'] : [];
  return `${[...parts, ...loose, ...invalid, ...idle, ...moved, ...lines, ...left, ...emptied, ...behind, ...judge, ...deferred, ...decisions, ...settled, ...approvalSummary(result.approval), ...unowned].join('\n')}\n`;
}

const PLAIN_ID = /^[A-Za-z0-9._-]+$/;
const PLAIN_PATH = /^\.noback\/deviations\/[A-Za-z0-9._-]+$/;
// A path of plain characters only: a property of a workflow command is not escaped text.
const PLAIN_FILE = /^(?!.*(?:^|\/)\.\.?(?:\/|$))[A-Za-z0-9._/-]+$/;

// What a loosening is about, named once: a message that does not name it gets its key in front.
function looseningText({ key, message }) {
  const at = key.indexOf(':');
  const [kind, rest] = at < 0 ? [key, ''] : [key.slice(0, at), key.slice(at + 1)];
  if (kind === 'lock') return `the lock of "${rest}": ${message}`;
  return rest === '' || message.includes(rest) ? message : `${key}: ${message}`;
}

// The file a loosening is about, for the annotation of NB-25.
function looseningFile(key) {
  const [kind, ...rest] = key.split(':');
  const path = rest.join(':');
  if ((kind === 'judge' || kind === 'deviation-altered') && path !== '') return PLAIN_FILE.test(path) ? path : null;
  if (kind === 'lock') return 'noback.lock.json';
  if (kind === 'approvers') return null;
  return 'noback.json';
}

// 15 Dec 2026, second round of the evaluators: "Ratchet ::error annotations carry no file=, although
// the file is known." On a per-file count read by match the key of the first entry is a path.
function slippedFile(ratchet) {
  const entry = ratchet.worse[0] ?? ratchet.expired.find((item) => !item.deferred)?.owes[0];
  if (!ratchet.fileKeys || entry?.kind !== 'count') return null;
  return PLAIN_FILE.test(entry.key) ? entry.key : null;
}

export function renderAnnotations(result) {
  const slipped = result.ratchets.filter((ratchet) => ratchet.verdict === 'slipped');
  const errors = slipped.map((ratchet) => {
    const first = ratchet.worse[0] ? entryText(ratchet.worse[0]) : expiredText(ratchet)[0];
    const file = slippedFile(ratchet);
    return `::error ${file === null ? '' : `file=${file},line=${ratchet.annotationLine ?? 1},`}title=noback::${escapeAnnotation(`ratchet "${ratchet.name}" got worse: ${first}`)}\n`;
  });
  // A covered loosening passes the check. The person who reviews the change must still see it.
  const decisions = result.decisions.map((item) => {
    const what = item.renews ? `takes the place of the deviation ${item.renews}` : 'accepts a worse value';
    const who = `${item.by} (${item.signed ? 'signed' : 'name not verified'})`;
    const values = valuesOf(item, (text) => text);
    const text = `this change ${what} on ${item.ratchet ? `"${item.ratchet}"` : 'the judge'}${values === null ? '' : ` (${values})`}, by ${who}: ${item.why}`;
    // The warning sits on the record, so it shows in the diff of the pull request. An id made of
    // anything but plain characters names no file here: a property of a workflow command is not escaped text.
    const where = PLAIN_ID.test(item.id) ? `file=.noback/deviations/${item.id}.json,line=1,` : '';
    return `::warning ${where}title=noback decision to review::${escapeAnnotation(text)}\n`;
  });
  // 15 Dec 2026, simulated field trial: a loosening not covered fails the check, and the reviewer
  // saw nothing on the pull request. It is an error on the file it names.
  const loose = result.loosenings.filter((item) => !item.covered).map((item) => {
    const file = looseningFile(item.key);
    const where = file === null ? '' : `file=${file},line=1,`;
    return `::error ${where}title=noback::${escapeAnnotation(`loosening not covered: ${looseningText(item)}`)}\n`;
  });
  // NB-42: a decision that waits for an approval fails the check, and says whom to ask.
  const ask = askText(result.approval, (text) => text);
  const pending = result.approval.state === 'pending'
    ? [`::error title=noback::${escapeAnnotation(`pending approval: ${plural(result.approval.pending.length, 'decision')} of this change ${result.approval.pending.length === 1 ? 'counts' : 'count'} only once an approver approves the pull request: ${ask}`)}\n`]
    : [];
  // Who may sign or approve from now on is a decision too, taken by whoever wrote the list.
  const judge = result.judge_changes.filter((item) => item.key === 'approval')
    .map((item) => `::warning file=noback.json,line=1,title=noback judge change to review::${escapeAnnotation(item.message)}\n`);
  // NB-82: a workflow changed outside its test steps, on its file, for the code owner.
  const workflows = result.judge_changes.filter((item) => item.key === 'workflow')
    .map((item) => `::warning ${PLAIN_FILE.test(item.file ?? '') ? `file=${item.file},line=1,` : ''}title=noback workflow change to review::${escapeAnnotation(item.message)}\n`);
  // NB-156: test files the change adds that a ratchet of the tests does not read.
  const uncounted = result.judge_changes.filter((item) => item.key === 'uncounted')
    .map((item) => `::warning title=noback tests not counted::${escapeAnnotation(item.message)}\n`);
  const invalid = result.invalid.map((entry) => {
    const where = PLAIN_PATH.test(entry.path) ? `file=${entry.path},line=1,` : '';
    return `::error ${where}title=noback::${escapeAnnotation(`deviation record ${entry.path} is not valid: ${entry.reason}`)}\n`;
  });
  const idle = result.idle.map((id) => {
    const where = PLAIN_ID.test(id) ? `file=.noback/deviations/${id}.json,line=1,` : '';
    return `::error ${where}title=noback::${escapeAnnotation(`record ${id} covers nothing and renews nothing: delete it`)}\n`;
  });
  const unowned = result.codeowners?.state === 'unowned'
    ? ['::error file=noback.json,line=1,title=noback::mode record, and no code owner of .noback/ in the CODEOWNERS of the base: add one and make the branch rule ask for their review, move to mode review, or write the reason in approval.without_codeowners\n']
    : [];
  // NB-51: the lapsed deviation stays visible on the pull request it does not stop, on its record.
  const deferred = deferredItems(result).map((found) => {
    const where = PLAIN_ID.test(found.item.id) ? `file=.noback/deviations/${found.item.id}.json,line=1,` : '';
    return `::warning ${where}title=noback deadline passed::${escapeAnnotation(deferredText(found))}\n`;
  });
  // NB-63: on the lock, which is the file the fix changes.
  const movedBehind = (result.behind_moved ?? []).map((name) => {
    const moves = result.ratchets.find((ratchet) => ratchet.name === name).moves.map((move) => moveText(move, (text) => text)).join('; ');
    return `::error file=noback.lock.json,line=1,title=noback lock behind a move::${escapeAnnotation(`the lock of "${name}" does not follow the move of this change (${moves}): run ${result.tighten ?? 'noback tighten'} and commit noback.lock.json`)}\n`;
  });
  // NB-74: each line a narrow suppression added, on its line, for the person who approves.
  const settled = (result.settled ?? []).flatMap((item) => [
    ...(item.asks ?? []).map((ask) => `::warning title=noback claim to confirm::${escapeAnnotation(`${ask} (settled by the approval of the pull request, with no record)`)}\n`),
    ...item.lines.map((line) => {
      const where = PLAIN_FILE.test(line.file) ? `file=${line.file},line=${line.line ?? 1},` : '';
      const title = item.asks ? 'noback claim to confirm' : 'noback narrow suppression to review';
      return `::warning ${where}title=${title}::${escapeAnnotation(`"${item.ratchet}": ${line.text} (settled by the approval of the pull request, with no record)`)}\n`;
    }),
  ]);
  // NB-197: each rise an excuse pays for, on its file, whatever the excuse rests on.
  const excused = result.ratchets.flatMap((ratchet) => (ratchet.excused ?? []).map((item) => {
    const where = PLAIN_FILE.test(item.file) ? `file=${item.file},line=${item.line ?? 1},` : '';
    const wait = item.claim === undefined ? '' : ' (what the change says of its own file: it waits for the approval of the pull request)';
    return `::warning ${where}title=noback excused rise::${escapeAnnotation(`"${ratchet.name}": ${item.file}: ${item.reason}${wait}`)}\n`;
  }));
  // NB-71
  const unlinked = hasUnlinked(result.approval) ? [`::warning title=noback commit without login::${escapeAnnotation(unlinkedText(result.approval.unlinked_commits))}\n`] : [];
  // NB-52
  const warned = result.behind_warned.map((name) => `::warning title=noback lock behind::${escapeAnnotation(`the lock of "${name}" is behind what is measured: run noback tighten in the next change`)}\n`);
  return [...errors, ...loose, ...movedBehind, ...invalid, ...idle, ...pending, ...unowned, ...decisions, ...settled, ...excused, ...deferred, ...unlinked, ...warned, ...judge, ...workflows, ...uncounted].join("");
}
