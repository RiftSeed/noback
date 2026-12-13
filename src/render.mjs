// Human text, step summary and annotations. Plain text, English, no colour
// unless the caller says the output is a terminal (SW-05, SW-11, SW-25).
export const MAX_LISTED = 20;

const paint = (color, code, text) => (color ? `\u001b[${code}m${text}\u001b[0m` : text);
const bad = (color) => paint(color, 31, '✖');
const good = (color) => paint(color, 32, '✔');

export function formatValue(type, value) {
  if (type === 'number') return String(value);
  if (type === 'set') return `${value.length} items`;
  const total = Object.values(value).reduce((sum, count) => sum + count, 0);
  return `${total} in ${Object.keys(value).length} keys`;
}

export function entryText(entry) {
  if (entry.kind === 'number') return `measured ${entry.value}, lock ${entry.lock}`;
  if (entry.kind === 'count') return `${entry.key}: ${entry.value} (lock ${entry.lock})`;
  if (entry.change === 'added') return `+ ${entry.item} (not in the lock)`;
  return `- ${entry.item} (in the lock, missing now)`;
}

function worseLines(wire) {
  if (wire.worse.length === 0) return [];
  const listed = wire.worse.slice(0, MAX_LISTED).map((entry) => `    ${entryText(entry)}`);
  const hidden = wire.worse.length - listed.length;
  if (hidden > 0) listed.push(`    ... and ${hidden} more`);
  return [...listed, `    total: ${wire.worse.length}`];
}

function expiredLines(wire) {
  return wire.expired.map(
    (item) => `    deviation ${item.id} expired on ${item.until}: bring the value back to ${JSON.stringify(item.from)}`,
  );
}

function brokenBlock(wire, color) {
  const lines = [`${bad(color)} ${wire.name} (${wire.type}, ${wire.better} is better)`];
  lines.push(...worseLines(wire), ...expiredLines(wire));
  lines.push(`  why: ${wire.why}`);
  if (wire.refs.length > 0) lines.push(`  refs: ${wire.refs.join(', ')}`);
  lines.push(
    `  fix: bring the value back to the lock (${formatValue(wire.type, wire.lock)}). `
    + `Loosening is a decision for a person: safetywire deviate ${wire.name} --why "<reason>"`,
  );
  return lines.join('\n');
}

function passLine(wire, color) {
  const base = `${good(color)} ${wire.name}: ${formatValue(wire.type, wire.measured)} (lock ${formatValue(wire.type, wire.lock)})`;
  return wire.verdict === 'improved' ? `${base}, improved, run safetywire tighten` : base;
}

function looseningFix(loosening) {
  if (!loosening.coverable) return 'deviation records are append-only: restore the file as it is in the base';
  const target = loosening.key.startsWith('lock:') ? loosening.key.slice(5) : '--judge --base <ref>';
  return `a loosening is a decision for a person: safetywire deviate ${target} --why "<reason>"`;
}

function looseningBlock(loosening, color) {
  if (loosening.covered) return `${good(color)} loosening ${loosening.key} covered by ${loosening.covered_by}`;
  return [`${bad(color)} loosening not covered: ${loosening.key}`, `    ${loosening.message}`, `  fix: ${looseningFix(loosening)}`].join('\n');
}

export function renderHuman(result, { color }) {
  const broken = result.wires.filter((wire) => wire.verdict === 'broken');
  const passing = result.wires.filter((wire) => wire.verdict !== 'broken');
  const uncovered = result.loosenings.filter((l) => !l.covered);
  const covered = result.loosenings.filter((l) => l.covered);
  const blocks = [
    ...broken.map((wire) => brokenBlock(wire, color)),
    ...uncovered.map((l) => looseningBlock(l, color)),
    ...result.invalid.map((entry) => `! invalid deviation record ${entry.path}: ${entry.reason}, it covers nothing`),
    ...passing.map((wire) => passLine(wire, color)),
    ...covered.map((l) => looseningBlock(l, color)),
  ];
  const tally = `safetywire: ${result.wires.length} wires, ${broken.length} broken, ${uncovered.length} loosenings not covered`;
  return `${[...blocks, tally].join('\n\n').replace(/\n\n(✔)/g, '\n$1')}\n`;
}

const cell = (value) => {
  const text = JSON.stringify(value);
  return (text.length > 80 ? `${text.slice(0, 77)}...` : text).replaceAll('|', '\\|');
};

// SW-25: a Markdown table for the GitHub step summary.
export function renderSummary(result) {
  const rows = result.wires.map(
    (wire) => `| ${wire.name} | ${wire.verdict} | ${cell(wire.lock)} | ${cell(wire.measured)} |`,
  );
  const loose = result.loosenings.map((l) => `- ${l.covered ? 'covered' : 'NOT covered'}: ${l.key}`);
  const parts = ['## Safetywire', '', '| Wire | Verdict | Lock | Measured |', '| --- | --- | --- | --- |', ...rows, ''];
  return `${[...parts, ...loose].join('\n')}\n`;
}

const escapeAnnotation = (text) => text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');

// SW-25: one ::error line per broken wire.
export function renderAnnotations(result) {
  const broken = result.wires.filter((wire) => wire.verdict === 'broken');
  return broken.map((wire) => {
    const first = wire.worse[0] ? entryText(wire.worse[0]) : expiredLines(wire)[0].trim();
    return `::error title=safetywire::${escapeAnnotation(`wire "${wire.name}" got worse: ${first}`)}\n`;
  }).join('');
}
