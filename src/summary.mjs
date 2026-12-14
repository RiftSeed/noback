// GitHub step summary and annotations (NB-25). Repository text is escaped (NB-36).
import { escapeAnnotation, escapeSummary } from './escape.mjs';
import { movedAmount } from './moved.mjs';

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

const expiredText = (ratchet) => ratchet.expired.map(
  (item) => `deviation ${item.id} expired on ${item.until}: ${lapsedText(item.worse[0])}`,
);

export function renderSummary(result) {
  const rows = result.ratchets.map(
    (ratchet) => `| ${escapeSummary(ratchet.name)} | ${ratchet.verdict} | ${cell(ratchet.lock)} | ${cell(ratchet.measured)} |`,
  );
  const loose = result.loosenings.map((l) => `- ${l.covered ? 'covered' : 'NOT covered'}: ${escapeSummary(l.key)}`);
  // NB-39: a pass that rests on a moved file says so.
  const moved = result.ratchets.filter((ratchet) => ratchet.verdict !== 'slipped' && movedAmount(ratchet.moved) > 0)
    .map((ratchet) => `- ${escapeSummary(ratchet.name)}: ${movedAmount(ratchet.moved)} moved from deleted files`);
  const parts = ['## Noback', '', '| Ratchet | Verdict | Lock | Measured |', '| --- | --- | --- | --- |', ...rows, ''];
  // NB-07, NB-31: what the globs reached and was not searched is named here too, every path of it.
  const left = result.ratchets.filter((ratchet) => ratchet.not_searched.length > 0)
    .map((ratchet) => `- ${escapeSummary(ratchet.name)}: not searched (a submodule, or a link to a directory): ${ratchet.not_searched.map(escapeSummary).join(', ')}`);
  return `${[...parts, ...loose, ...moved, ...left].join('\n')}\n`;
}

export function renderAnnotations(result) {
  const slipped = result.ratchets.filter((ratchet) => ratchet.verdict === 'slipped');
  return slipped.map((ratchet) => {
    const first = ratchet.worse[0] ? entryText(ratchet.worse[0]) : expiredText(ratchet)[0];
    return `::error title=noback::${escapeAnnotation(`ratchet "${ratchet.name}" got worse: ${first}`)}\n`;
  }).join('');
}
