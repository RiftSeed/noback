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
