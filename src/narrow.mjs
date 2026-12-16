// NB-74: narrow suppressions. 15 Dec 2026, second round of the evaluators: "Records ≤ 5 per 100: not
// met. The excess is mostly honest typing suppressions with an error code" (the engineering lead).
// A `match` on a per-file count may name `narrow`, the findings of `pattern` that name their rule or
// error code on one line (`# type: ignore[attr-defined]`, `// eslint-disable-next-line no-console`).
// In mode review a rise made of such findings only is settled by the approval of the pull request,
// with no record: an agent can write a code and a reason as easily as a record, so a person still
// approves, and the lines are shown to that person. A finding that names nothing still needs a record.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { showAt } from './git.mjs';
import { countsIn, identitiesIn } from './match.mjs';
import { goneKeys, hasFileKeys, lineMoves } from './moved.mjs';
import { checkValue, normalizeValue, worsening } from './values.mjs';
import { deepEqual } from './util.mjs';
import { lockEntry } from './state.mjs';

const EMPTY = Buffer.alloc(0);
// The lines shown to the person who approves, at most this many for one ratchet.
export const SHOWN_LINES = 5;
const LINE_WIDTH = 160;

export const hasNarrow = (def) => hasFileKeys(def) && def.better === 'lower' && typeof def.match.narrow === 'string';

function readNow(root, key) {
  try {
    return readFileSync(join(root, key));
  } catch {
    return EMPTY;
  }
}

const own = (counts, key) => (Object.hasOwn(counts, key) ? counts[key] : 0);
const narrowDef = (def) => ({ ...def, match: { ...def.match, pattern: def.match.narrow } });

// The narrow findings each file gained, as lines a person can read: path, line number and text.
function addedLines(root, name, def, keys, now, before) {
  const found = identitiesIn(name, narrowDef(def), root, [...now, ...before]);
  const lines = [];
  keys.forEach((key, index) => {
    const left = new Map();
    // By the line alone: a line added after an old finding changes the neighbour of that finding.
    const firstLine = (identity) => identity.split('\n')[0];
    for (const identity of found[index].map(firstLine)) left.set(identity, (left.get(identity) ?? 0) + 1);
    for (const identity of found[keys.length + index].map(firstLine)) if (left.has(identity)) left.set(identity, left.get(identity) - 1);
    const text = now[index].toString('utf8').split('\n');
    const used = new Set();
    for (const [first, count] of left) {
      for (let taken = 0; taken < count; taken += 1) {
        const at = text.findIndex((line, number) => !used.has(number) && line.trim() === first);
        if (at >= 0) used.add(at);
        lines.push({ file: key, line: at >= 0 ? at + 1 : null, text: first.length > LINE_WIDTH ? `${first.slice(0, LINE_WIDTH - 3)}...` : first });
      }
    }
  });
  return lines.slice(0, SHOWN_LINES);
}

// Whether what `keys` gained since `commit` is narrow: in none of them did the findings that name no
// rule rise. Returns what is measured now in each key and the lines gained, or null.
export function narrowRise(root, name, def, commit, keys) {
  if (!hasNarrow(def) || !commit || keys.length === 0) return null;
  const now = keys.map((key) => readNow(root, key));
  const before = keys.map((key) => showAt(root, commit, key) ?? EMPTY);
  const all = countsIn(name, def, root, [...now, ...before]);
  const narrow = countsIn(name, narrowDef(def), root, [...now, ...before]);
  const bare = all.map((count, index) => Math.max(0, count - narrow[index]));
  if (keys.some((key, index) => bare[index] > bare[keys.length + index])) return null;
  const measured = Object.fromEntries(keys.map((key, index) => [key, all[index]]));
  return { measured, lines: addedLines(root, name, def, keys, now, before) };
}

const worseKeys = (worse) => (worse.every((entry) => entry.kind === 'count') ? worse.map((entry) => entry.key) : null);
const pick = (counts, keys) => Object.fromEntries(keys.map((key) => [key, own(counts, key)]));

// For `check`: the slip of a ratchet that a narrow rise explains, so that the fix names tighten.
export function isNarrowSlip(root, name, def, commit, ratchet) {
  const keys = worseKeys(ratchet.worse);
  return keys !== null && narrowRise(root, name, def, commit, keys) !== null;
}

// For `tighten` in mode review: 'narrow' when the rise since `since` is narrow, 'committed' when the
// files that rose read the same there (the rise was committed before: NB-62, read it with --base), or
// null. The check judges the step again against its base: tighten only writes the lock.
export function narrowTighten(root, name, def, since, worse) {
  const keys = worseKeys(worse);
  if (keys === null || !hasNarrow(def) || !since) return null;
  const same = keys.every((key) => readNow(root, key).equals(showAt(root, since, key) ?? EMPTY));
  if (same) return 'committed';
  return narrowRise(root, name, def, since, keys) === null ? null : 'narrow';
}

// A lock entry raised by the change, from the base to the change, that only takes narrow findings:
// the definition is the base's and the change keeps it, the base is in mode review, and no key of
// the lock goes past what is measured now, so it leaves no room for a later finding that names nothing.
function settledStep(root, base, working, name) {
  const def = Object.hasOwn(base.config.ratchets, name) ? base.config.ratchets[name] : null;
  const mine = Object.hasOwn(working.config.ratchets, name) ? working.config.ratchets[name] : null;
  if (def === null || mine === null || !hasNarrow(def) || !deepEqual(def, { ...mine, why: def.why, refs: def.refs })) return null;
  const [held, next] = [lockEntry(base.lock, name), lockEntry(working.lock, name)];
  if (held === undefined || next === undefined || checkValue(def.type, held) !== null || checkValue(def.type, next) !== null) return null;
  const [was, now] = [normalizeValue(def.type, held, name), normalizeValue(def.type, next, name)];
  const lines = lineMoves(root, name, def, base.commit, now, was);
  const keys = worseKeys(worsening(def.type, def.better, now, was, goneKeys(true, was, root), lines?.excuse ?? null));
  if (keys === null || keys.length === 0) return null;
  const rise = narrowRise(root, name, def, base.commit, keys);
  if (rise === null || keys.some((key) => own(now, key) > own(rise.measured, key))) return null;
  return { ratchet: name, why: def.why, from: pick(was, keys), to: pick(now, keys), lines: rise.lines };
}

// The lock loosenings no record covers that the approval of the pull request settles, marked as
// covered, and what each one accepted.
export function settleNarrow(root, base, working, loosenings) {
  if (base?.config?.approval.mode !== 'review') return { loosenings, settled: [] };
  const settled = [];
  const marked = loosenings.map((item) => {
    if (item.covered || !item.coverable || item.refused.length > 0 || !item.key.startsWith('lock:')) return item;
    const step = settledStep(root, base, working, item.key.slice('lock:'.length));
    if (step === null) return item;
    settled.push({ id: `settled:${step.ratchet}`, ...step });
    return { ...item, covered: true, settled: true };
  });
  return { loosenings: marked, settled };
}
