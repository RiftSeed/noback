// GitHub step summary and annotations (NB-25). Repository text is escaped (NB-36).
import { escapeAnnotation, escapeMarkdown, escapeText } from './escape.mjs';

export function entryText(entry) {
  if (entry.kind === 'number') return `measured ${entry.value}, lock ${entry.lock}`;
  if (entry.kind === 'count') return `${entry.key}: ${entry.value} (lock ${entry.lock})`;
  if (entry.change === 'added') return `+ ${entry.item} (not in the lock)`;
  return `- ${entry.item} (in the lock, missing now)`;
}

// JSON-like text for a lock or measured value, with control characters shown as \n and \x1b (not \u001b).
function show(value) {
  if (typeof value === 'string') return `"${escapeText(value.replaceAll('\\', '\\\\').replaceAll('"', '\\"'))}"`;
  if (Array.isArray(value)) return `[${value.map(show).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value).map(([key, item]) => `${show(key)}:${show(item)}`).join(',')}}`;
  }
  return String(value);
}

const cell = (value) => {
  const text = show(value);
  return escapeMarkdown(text.length > 80 ? `${text.slice(0, 77)}...` : text);
};

const expiredText = (ratchet) => ratchet.expired.map(
  (item) => `deviation ${item.id} expired on ${item.until}: bring the value back to ${JSON.stringify(item.from)}`,
);

export function renderSummary(result) {
  const rows = result.ratchets.map(
    (ratchet) => `| ${escapeMarkdown(ratchet.name)} | ${ratchet.verdict} | ${cell(ratchet.lock)} | ${cell(ratchet.measured)} |`,
  );
  const loose = result.loosenings.map((l) => `- ${l.covered ? 'covered' : 'NOT covered'}: ${escapeMarkdown(l.key)}`);
  const parts = ['## Noback', '', '| Ratchet | Verdict | Lock | Measured |', '| --- | --- | --- | --- |', ...rows, ''];
  return `${[...parts, ...loose].join('\n')}\n`;
}

export function renderAnnotations(result) {
  const slipped = result.ratchets.filter((ratchet) => ratchet.verdict === 'slipped');
  return slipped.map((ratchet) => {
    const first = ratchet.worse[0] ? entryText(ratchet.worse[0]) : expiredText(ratchet)[0];
    return `::error title=noback::${escapeAnnotation(`ratchet "${ratchet.name}" got worse: ${first}`)}\n`;
  }).join('');
}
