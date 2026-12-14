// GitHub step summary and annotations (NB-25).
export function entryText(entry) {
  if (entry.kind === 'number') return `measured ${entry.value}, lock ${entry.lock}`;
  if (entry.kind === 'count') return `${entry.key}: ${entry.value} (lock ${entry.lock})`;
  if (entry.change === 'added') return `+ ${entry.item} (not in the lock)`;
  return `- ${entry.item} (in the lock, missing now)`;
}

const cell = (value) => {
  const text = JSON.stringify(value);
  return (text.length > 80 ? `${text.slice(0, 77)}...` : text).replaceAll('|', '\\|');
};

const expiredText = (ratchet) => ratchet.expired.map(
  (item) => `deviation ${item.id} expired on ${item.until}: bring the value back to ${JSON.stringify(item.from)}`,
);

export function renderSummary(result) {
  const rows = result.ratchets.map(
    (ratchet) => `| ${ratchet.name} | ${ratchet.verdict} | ${cell(ratchet.lock)} | ${cell(ratchet.measured)} |`,
  );
  const loose = result.loosenings.map((l) => `- ${l.covered ? 'covered' : 'NOT covered'}: ${l.key}`);
  const parts = ['## Noback', '', '| Ratchet | Verdict | Lock | Measured |', '| --- | --- | --- | --- |', ...rows, ''];
  return `${[...parts, ...loose].join('\n')}\n`;
}

const escapeAnnotation = (text) => text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');

export function renderAnnotations(result) {
  const slipped = result.ratchets.filter((ratchet) => ratchet.verdict === 'slipped');
  return slipped.map((ratchet) => {
    const first = ratchet.worse[0] ? entryText(ratchet.worse[0]) : expiredText(ratchet)[0];
    return `::error title=noback::${escapeAnnotation(`ratchet "${ratchet.name}" got worse: ${first}`)}\n`;
  }).join('');
}
