// The human report (NB-05, NB-11): summary, slipped ratchets, loosenings, passing ratchets.
// Whatever comes from the repository is escaped before it is printed (NB-36).
import { DEVIATIONS_DIR } from './config.mjs';
import { decisionText } from './decision.mjs';
import { escapeText as esc } from './escape.mjs';
import { movedAmount } from './moved.mjs';

export const MAX_LISTED = 20;

const paint = (color, code, text) => (color ? `\u001b[${code}m${text}\u001b[0m` : text);
const bad = (color) => paint(color, 31, '✖');
const good = (color) => paint(color, 32, '✔');
const GAP = '   ';

export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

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
  return lines;
}

// NB-40: a number is told in one line; for counts and sets only what is still worse is listed.
const expiredLines = (ratchet) => ratchet.expired.flatMap((item) => {
  const head = `    deviation ${esc(item.id)} expired on ${item.until}`;
  // NB-22: a value that cannot be compared is told, and the deadline stands.
  if (item.note !== null) return [`${head}: ${item.note}`];
  if (ratchet.type === 'number') return [`${head}: bring the value back to ${item.from}`];
  return [`${head}: bring these back to where they were`, ...worseLines(item.worse, '      ', BEFORE)];
});

// The lock is one file: taking it from the base takes back the entry of every ratchet.
const BASE_LOCK = 'take the lock of the base again';
const ALL_BACK = '        (that takes back the lock of every ratchet, so delete the other records of this change on a ratchet too, run noback deviate once for each ratchet they covered, with the same --until if it had one, and noback tighten again if the change had tightened)';
const deviateCommand = (target) => `noback deviate ${esc(target)} --why "..."`;
// Mode `record` cannot stop an agent from writing the record. It can say whose decision this is.
const ASK_FIRST = '        (an AI agent asks the person first: this is not its decision to take)';

// NB-22: only a record of the base can be renewed. One the change itself brought, and that lapsed
// before the change went in, is written again: `deviate` here would write a renewal the check refuses.
function lapsedFix(ratchet, ownIds) {
  const own = ratchet.expired.find((item) => ownIds.has(item.id));
  if (own !== undefined) {
    return [
      `  fix   Undo it. Or a person accepts it again. The record is new in this change, so it is written again: delete ${DEVIATIONS_DIR}/${esc(own.id)}.json,`,
      `        take the lock of the base again (git checkout <base> -- noback.lock.json), then run ${deviateCommand(ratchet.name)} --until YYYY-MM-DD`,
      ALL_BACK,
    ];
  }
  return [
    `  fix   Undo it. Or a person accepts it, on record: ${deviateCommand(ratchet.name)}`,
    // The command as printed accepts the value for good, which is not what a deadline was.
    ...(ratchet.expired.length > 0 ? ['        (add --until YYYY-MM-DD to set a new date: without it the value is accepted for good)'] : []),
  ];
}

function slippedBlock(ratchet, color, ownIds) {
  const lines = [`${bad(color)} ${esc(ratchet.name)}`, ...entryLines(ratchet), ...expiredLines(ratchet), `  why   ${esc(ratchet.why)}`];
  if (ratchet.refs.length > 0) lines.push(`  refs  ${esc(ratchet.refs.join(', '))}`);
  lines.push(...lapsedFix(ratchet, ownIds), ASK_FIRST);
  return lines.join('\n');
}

function looseningFix(loosening) {
  if (!loosening.coverable) return 'Restore the file as it is in the base: deviation records are append-only';
  const target = loosening.key.startsWith('lock:') ? loosening.key.slice(5) : '--judge --base <ref>';
  return `Restore it. Or a person accepts it, on record: ${deviateCommand(target)}\n${ASK_FIRST}`;
}

// A record made for one state of the lock does not follow it. The way back to a state `deviate` can
// record: the record gone, and the lock as the base holds it.
export const AGAIN = 'delete it, take the lock of the base again (git checkout <base> -- noback.lock.json), then run noback deviate';

const uncoveredBlock = (loosening, color) => [
  `${bad(color)} loosening not covered: ${esc(loosening.key)}`,
  `  ${esc(loosening.message)}`,
  ...loosening.refused.flatMap((entry) => [
    `  record ${esc(entry.id)} covers nothing: ${entry.reason}`,
    `        ${AGAIN}`,
    ALL_BACK,
  ]),
  ...(loosening.refused.length > 0 ? [LONG_LIVED] : []),
  `  fix   ${looseningFix(loosening)}`,
].join('\n');

// NB-34: a record that is not valid fails the check. The one that only lacks a signature says how to sign it.
const INVALID_FIX = '  fix   Delete the file. A decision is recorded with noback deviate, by a person';
// A record that reached this branch from another one is already in that branch for good.
const LONG_LIVED = '  note  If the record came from another long-lived branch it cannot be deleted: see "One branch is the base" in the README';
const invalidLine = (entry, color) => [
  `${bad(color)} deviation record ${esc(entry.path)} is invalid and covers nothing: ${esc(entry.reason)}`,
  ...(entry.reason.includes('ssh-keygen -Y sign') ? [] : [INVALID_FIX, ...(entry.reason.includes(BASE_LOCK) ? [ALL_BACK] : []), LONG_LIVED]),
].join('\n');
const improvedNote = (ratchet) => `${GAP}improved${ratchet.stated ? '' : ': run noback tighten'}`;
// The total is the same and it sits under other keys: nothing improved, and the lock names what moved.
const RESTATE = `${GAP}same total, elsewhere: run noback tighten`;


// One line for a value: a number, the size of a set, or a total and where it sits.
// Only a `match` ratchet is known to have files for keys (NB-39).
export function brief(type, value, fileKeys) {
  if (type === 'number') return String(value);
  if (type === 'set') return plural(value.length, 'item');
  const total = Object.values(value).reduce((sum, count) => sum + count, 0);
  return `${total} in ${plural(Object.keys(value).length, fileKeys ? 'file' : 'key')}`;
}

function passDetail(ratchet) {
  const improved = ratchet.verdict === 'improved';
  if (ratchet.type === 'number') {
    const sign = ratchet.better === 'lower' ? '≤' : '≥';
    return `${ratchet.measured} ${sign} ${ratchet.lock}${improved ? improvedNote(ratchet) : ''}`;
  }
  if (ratchet.type === 'set') {
    const added = ratchet.difference?.added.length ?? 0;
    const removed = ratchet.difference?.removed.length ?? 0;
    const notes = [added > 0 ? `${added} added` : null, removed > 0 ? `${removed} removed` : null].filter(Boolean);
    return [plural(ratchet.measured.length, 'item'), ...notes].join(', ');
  }
  const amount = movedAmount(ratchet.moved);
  const moved = amount > 0 ? `, ${amount} moved from deleted files` : '';
  const next = improved ? improvedNote(ratchet) : ratchet.difference !== null && !ratchet.stated ? RESTATE : '';
  return `${brief('counts', ratchet.measured, ratchet.fileKeys)}${moved}${next}`;
}

function summaryLine(result, slipped, uncovered) {
  const count = result.ratchets.length;
  const invalid = result.invalid.length > 0 ? `${plural(result.invalid.length, 'new record')} ${result.invalid.length === 1 ? 'is' : 'are'} not valid` : null;
  const idle = result.idle.length > 0 ? `${plural(result.idle.length, 'new record')} ${result.idle.length === 1 ? 'does' : 'do'} nothing` : null;
  if (slipped.length === 0 && uncovered.length === 0) {
    const behind = result.behind.length > 0 ? `the lock is behind on ${result.behind.length} of ${plural(count, 'ratchet')}` : null;
    const wrong = [behind, invalid, idle].filter(Boolean);
    if (wrong.length > 0) return `noback: no ratchet slipped, and ${wrong.join(', and ')}`;
    return `noback: all ${plural(count, 'ratchet')} ${count === 1 ? 'holds' : 'hold'}`;
  }
  const tail = [uncovered.length > 0 ? `${plural(uncovered.length, 'loosening')} not covered` : null, invalid, idle].filter(Boolean).map((text) => `, ${text}`).join('');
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

export function renderHuman(result, { color }) {
  const slipped = result.ratchets.filter((ratchet) => ratchet.verdict === 'slipped');
  // The records this change brings and the check counts: one of them that lapsed is written again, not renewed.
  const ownIds = new Set(result.decisions.map((item) => item.id));
  const passing = result.ratchets.filter((ratchet) => ratchet.verdict !== 'slipped');
  const uncovered = result.loosenings.filter((l) => !l.covered);
  const width = Math.max(0, ...passing.map((ratchet) => esc(ratchet.name).length));
  const holding = [
    ...result.loosenings.filter((l) => l.covered)
      .map((l) => `${good(color)} loosening ${esc(l.key)} covered by ${l.records.map(esc).join(', then ')}`),
    ...passing.map((ratchet) => `${good(color)} ${esc(ratchet.name).padEnd(width)}${GAP}${passDetail(ratchet)}`),
  ];
  const idle = result.ratchets.flatMap((ratchet) => ratchet.idle_globs.map((glob) => `note  ${esc(ratchet.name)}: the glob "${esc(glob)}" reaches no tracked file now`));
  const notes = [...notSearchedNotes(result.ratchets), ...emptiedNotes(result.ratchets), ...idle];
  // NB-41
  const behind = result.behind.map((name) => [
    `${bad(color)} ${esc(name)}`,
    '    the lock does not state what is measured now',
    '  fix   run noback tighten and commit noback.lock.json (asked by --tight)',
  ].join('\n'));
  // A decision that arrives with the change is shown to whoever reviews it, never only counted as a pass.
  const decisions = result.decisions.map((item) => `decision in this change: ${decisionText(item, esc)}`);
  // NB-40: a deviation with an end date is a deadline, so it is shown until it lapses.
  const dated = result.deviations.filter((item) => item.until !== null && item.until !== undefined)
    .map((item) => `note  deviation ${esc(item.id)} on ${item.ratchet ? esc(item.ratchet) : 'the judge'} ends on ${item.until}: ${esc(item.why)}`);
  notes.push(...result.judge_changes.map((item) => `note  judge change: ${esc(item.message)}`), ...dated);
  // NB-21: a new record that does nothing is not left to sit there. Records are append-only.
  const idleRecords = result.idle.map((id) => [
    `${bad(color)} record ${esc(id)} in this change covers nothing and renews nothing`,
    `  fix   Delete ${DEVIATIONS_DIR}/${esc(id)}.json: once a record is in the base it can never be removed`,
    LONG_LIVED,
  ].join('\n'));
  const sections = [
    summaryLine(result, slipped, uncovered),
    ...slipped.map((ratchet) => slippedBlock(ratchet, color, ownIds)),
    ...uncovered.map((l) => uncoveredBlock(l, color)),
    ...behind,
    ...result.invalid.map((entry) => invalidLine(entry, color)),
    ...idleRecords,
    ...(decisions.length > 0 ? [decisions.join('\n')] : []),
    ...(holding.length > 0 ? [holding.join('\n')] : []),
    ...(notes.length > 0 ? [notes.join('\n')] : []),
  ];
  return `${sections.join('\n\n')}\n`;
}
