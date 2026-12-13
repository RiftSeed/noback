// GitHub step summary and annotations (SW-25).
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

const expiredText = (wire) => wire.expired.map(
  (item) => `deviation ${item.id} expired on ${item.until}: bring the value back to ${JSON.stringify(item.from)}`,
);

export function renderSummary(result) {
  const rows = result.wires.map(
    (wire) => `| ${wire.name} | ${wire.verdict} | ${cell(wire.lock)} | ${cell(wire.measured)} |`,
  );
  const loose = result.loosenings.map((l) => `- ${l.covered ? 'covered' : 'NOT covered'}: ${l.key}`);
  const parts = ['## Safetywire', '', '| Wire | Verdict | Lock | Measured |', '| --- | --- | --- | --- |', ...rows, ''];
  return `${[...parts, ...loose].join('\n')}\n`;
}

const escapeAnnotation = (text) => text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');

export function renderAnnotations(result) {
  const broken = result.wires.filter((wire) => wire.verdict === 'broken');
  return broken.map((wire) => {
    const first = wire.worse[0] ? entryText(wire.worse[0]) : expiredText(wire)[0];
    return `::error title=safetywire::${escapeAnnotation(`wire "${wire.name}" got worse: ${first}`)}\n`;
  }).join('');
}
