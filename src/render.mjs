// The human report (SW-05, SW-11): summary, broken wires, loosenings, passing wires.
export const MAX_LISTED = 20;

const paint = (color, code, text) => (color ? `\u001b[${code}m${text}\u001b[0m` : text);
const bad = (color) => paint(color, 31, '✖');
const good = (color) => paint(color, 32, '✔');
const GAP = '   ';

export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

function entryLines(wire) {
  const shown = wire.worse.slice(0, MAX_LISTED);
  const width = Math.max(0, ...shown.filter((e) => e.kind === 'count').map((e) => e.key.length));
  const lines = shown.map((entry) => {
    if (entry.kind === 'number') return `    ${entry.lock} → ${entry.value}`;
    if (entry.kind === 'count') return `    ${entry.key.padEnd(width)}${GAP}${entry.lock} → ${entry.value}`;
    if (entry.change === 'added') return `    + ${entry.item}${GAP}not in the lock`;
    return `    - ${entry.item}${GAP}in the lock, missing now`;
  });
  const hidden = wire.worse.length - shown.length;
  if (hidden > 0) lines.push(`    ... and ${hidden} more`);
  if (wire.worse.length > 1) lines.push(`    total: ${wire.worse.length}`);
  return lines;
}

const expiredLines = (wire) => wire.expired.map(
  (item) => `    deviation ${item.id} expired on ${item.until}: bring the value back to ${JSON.stringify(item.from)}`,
);

const deviateCommand = (target) => `safetywire deviate ${target} --why "..."`;

function brokenBlock(wire, color) {
  const lines = [`${bad(color)} ${wire.name}`, ...entryLines(wire), ...expiredLines(wire), `  why   ${wire.why}`];
  if (wire.refs.length > 0) lines.push(`  refs  ${wire.refs.join(', ')}`);
  lines.push(`  fix   Bring it back, or record a decision: ${deviateCommand(wire.name)}`);
  return lines.join('\n');
}

function looseningFix(loosening) {
  if (!loosening.coverable) return 'Restore the file as it is in the base: deviation records are append-only';
  const target = loosening.key.startsWith('lock:') ? loosening.key.slice(5) : '--judge --base <ref>';
  return `Restore it, or record a decision: ${deviateCommand(target)}`;
}

const uncoveredBlock = (loosening, color) => [
  `${bad(color)} loosening not covered: ${loosening.key}`,
  `  ${loosening.message}`,
  `  fix   ${looseningFix(loosening)}`,
].join('\n');

const invalidLine = (entry) => `! deviation record ${entry.path} is invalid and covers nothing: ${entry.reason}`;
const IMPROVED = `${GAP}improved: run safetywire tighten`;

function passDetail(wire) {
  const improved = wire.verdict === 'improved';
  if (wire.type === 'number') {
    const sign = wire.better === 'lower' ? '≤' : '≥';
    return `${wire.measured} ${sign} ${wire.lock}${improved ? IMPROVED : ''}`;
  }
  if (wire.type === 'set') {
    const added = wire.difference?.added.length ?? 0;
    const removed = wire.difference?.removed.length ?? 0;
    const notes = [added > 0 ? `${added} added` : null, removed > 0 ? `${removed} removed` : null].filter(Boolean);
    return [plural(wire.measured.length, 'item'), ...notes].join(', ');
  }
  const total = Object.values(wire.measured).reduce((sum, count) => sum + count, 0);
  return `${total} in ${plural(Object.keys(wire.measured).length, 'file')}${improved ? IMPROVED : ''}`;
}

function summaryLine(result, broken, uncovered) {
  const count = result.wires.length;
  if (broken.length === 0 && uncovered.length === 0) {
    return `safetywire: all ${plural(count, 'wire')} ${count === 1 ? 'holds' : 'hold'}`;
  }
  const tail = uncovered.length > 0 ? `, ${plural(uncovered.length, 'loosening')} not covered` : '';
  return `safetywire: ${broken.length} of ${plural(count, 'wire')} broken${tail}`;
}

export function renderHuman(result, { color }) {
  const broken = result.wires.filter((wire) => wire.verdict === 'broken');
  const passing = result.wires.filter((wire) => wire.verdict !== 'broken');
  const uncovered = result.loosenings.filter((l) => !l.covered);
  const width = Math.max(0, ...passing.map((wire) => wire.name.length));
  const holding = [
    ...result.loosenings.filter((l) => l.covered)
      .map((l) => `${good(color)} loosening ${l.key} covered by ${l.covered_by}`),
    ...passing.map((wire) => `${good(color)} ${wire.name.padEnd(width)}${GAP}${passDetail(wire)}`),
  ];
  const sections = [
    summaryLine(result, broken, uncovered),
    ...broken.map((wire) => brokenBlock(wire, color)),
    ...uncovered.map((l) => uncoveredBlock(l, color)),
    ...result.invalid.map(invalidLine),
    ...(holding.length > 0 ? [holding.join('\n')] : []),
  ];
  return `${sections.join('\n\n')}\n`;
}
