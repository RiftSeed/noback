// One sentence for a decision that arrives with the change: who, on what, in place of which record,
// until when, and why. The caller passes the escape of its output (NB-36).
// In mode `record` the name is whatever the record says: nothing checked it, and the sentence says so.
export function decisionText(item, esc) {
  const on = item.ratchet ? esc(item.ratchet) : 'the judge';
  const who = `${esc(item.by)} (${item.signed ? 'signed' : 'name not verified'})`;
  const renews = item.renews ? `, in place of ${esc(item.renews)}` : '';
  // A decision on a ratchet that names no date stands for good, and says so.
  const until = item.until ? `, until ${item.until}` : item.ratchet ? ', with no end date' : '';
  return `${esc(item.id)} on ${on}, by ${who}${renews}${until}: ${esc(item.why)}`;
}

// 4.6 of the plan to ten: what a record accepted, from and to, without the name of its ratchet: the
// two numbers, the items added and removed, or the keys that moved, at most three of each.
const SHOWN_STEPS = 3;
const firstFew = (parts) => `${parts.slice(0, SHOWN_STEPS).join(', ')}${parts.length > SHOWN_STEPS ? `, and ${parts.length - SHOWN_STEPS} more` : ''}`;
export function stepOf(record, esc) {
  const { from, to } = record;
  if (typeof to === 'number') return `${from ?? 'no lock'} → ${to}`;
  if (Array.isArray(to)) {
    const before = Array.isArray(from) ? from : [];
    return firstFew([...to.filter((item) => !before.includes(item)).map((item) => `+${esc(item)}`), ...before.filter((item) => !to.includes(item)).map((item) => `-${esc(item)}`)]);
  }
  const was = from !== null && typeof from === 'object' ? from : {};
  const now = to !== null && typeof to === 'object' ? to : {};
  const count = (counts, key) => (Object.hasOwn(counts, key) ? counts[key] : 0);
  const keys = [...new Set([...Object.keys(was), ...Object.keys(now)])].sort().filter((key) => count(was, key) !== count(now, key));
  return firstFew(keys.map((key) => `${esc(key)} ${count(was, key)} → ${count(now, key)}`));
}
