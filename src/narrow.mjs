// NB-74: narrow suppressions. 15 Dec 2026, second round of the evaluators: "Records ≤ 5 per 100: not
// met. The excess is mostly honest typing suppressions with an error code" (the engineering lead).
// A `match` on a per-file count may name `narrow`, the findings of `pattern` that name their rule or
// error code on one line (`# type: ignore[attr-defined]`, `// eslint-disable-next-line no-console`).
// In mode review a rise made of such findings only is settled by the approval of the pull request,
// with no record: an agent can write a code and a reason as easily as a record, so a person still
// approves, and the lines are shown to that person. A finding that names nothing still needs a record.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { headCommit, showAt } from './git.mjs';
import { countsIn } from './match.mjs';
import { gainedLines, goneKeys, hasFileKeys, lineMoves } from './moved.mjs';
import { checkValue, normalizeValue, worsening } from './values.mjs';
import { deepEqual } from './util.mjs';
import { lockEntry } from './state.mjs';
import { globsOf, measureDetailed } from './measure.mjs';
import { removalAsks, removalClaim, removalLines } from './removed.mjs';
import { testMoves } from './testmoves.mjs';
import { statedJudge } from './stated.mjs';
import { widenedExtras } from './widened.mjs';

const EMPTY = Buffer.alloc(0);
// The lines shown to the person who approves, at most this many for one ratchet.
export const SHOWN_LINES = 5;
const CLAIMED_LINES = 50;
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
  const gained = gainedLines(name, narrowDef(def), root, keys.map((key, index) => [now[index], before[index], key]));
  const cut = (text) => (text.length > LINE_WIDTH ? `${text.slice(0, LINE_WIDTH - 3)}...` : text);
  return keys.flatMap((key, index) => gained[index].map(({ line, text }) => ({ file: key, line, text: cut(text) }))).slice(0, SHOWN_LINES);
}

// Whether what `keys` gained since `commit` is narrow: in none of them did the findings that name no
// rule rise. Returns what is measured now in each key and the lines gained, or null.
export function narrowRise(root, name, def, commit, keys) {
  if (!hasNarrow(def) || !commit || keys.length === 0) return null;
  const now = keys.map((key) => readNow(root, key));
  const before = keys.map((key) => showAt(root, commit, key) ?? EMPTY);
  const all = countsIn(name, def, root, [...now, ...before], [...keys, ...keys]);
  const narrow = countsIn(name, narrowDef(def), root, [...now, ...before], [...keys, ...keys]);
  const bare = all.map((count, index) => Math.max(0, count - narrow[index]));
  if (keys.some((key, index) => bare[index] > bare[keys.length + index])) return null;
  const measured = Object.fromEntries(keys.map((key, index) => [key, all[index]]));
  return { measured, lines: addedLines(root, name, def, keys, now, before) };
}

const worseKeys = (worse) => (worse.every((entry) => entry.kind === 'count') ? worse.map((entry) => entry.key) : null);
const pick = (counts, keys) => Object.fromEntries(keys.map((key) => [key, own(counts, key)]));

// For `check`: the slip of a ratchet that a narrow rise explains, so that the fix names tighten.
// NB-90: 'committed' when the files that rose read at HEAD as they read now, so that plain tighten,
// which reads against HEAD, would see no rise and the fix names tighten with the base.
export function isNarrowSlip(root, name, def, commit, ratchet) {
  const keys = worseKeys(ratchet.worse);
  if (keys === null || narrowRise(root, name, def, commit, keys) === null) return false;
  const head = headCommit(root);
  return head !== null && keys.every((key) => readNow(root, key).equals(showAt(root, head, key) ?? EMPTY)) ? 'committed' : 'narrow';
}

// NB-468: Round 18, track E4. 17 Dec 2026, a new evaluator: after a feature removed with its tests the check
// said "Undo it, or deviate", though `tighten` would settle the fall with the approval alone. For `check`
// in mode review: whether `tighten --base` would take this slip as a claim of the change (a fall a removal
// explains, NB-296; findings the change says it brings, NB-190, NB-455), so that the fix names tighten
// and then the approval.
export function isClaimSlip(root, name, def, commit, ratchet, ratchets) {
  if (!commit || ratchet.worse.length === 0) return false;
  if (def.better === 'higher') return removalClaim(root, name, def, commit, ratchet.measured, ratchet.lock, ratchets) !== null;
  if (!hasFileKeys(def) || def.better !== 'lower') return false;
  const lines = lineMoves(root, name, def, commit, ratchet.measured, ratchet.lock, { asserted: true });
  if ((lines?.claimed ?? []).length === 0) return false;
  return worsening(def.type, def.better, ratchet.measured, ratchet.lock, goneKeys(true, ratchet.lock, root), lines?.excuse ?? null).length === 0;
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

// NB-190: what the approver is asked to confirm, one sentence per kind of claim, each file with its count.
const plural = (count, name) => `${count} ${count === 1 && name.endsWith('s') ? name.slice(0, -1) : name}`;
const CLAIMS = [
  ['generated', 'the change says these files are generated'],
  ['copied', 'the change says these files are copies of files that stay'],
  ['checker', 'the change raises a checker and appends the coded suppressions its new version asks for'],
  ['typetest', 'the change says these files are type tests that mypy checks for unused ignores'],
  ['tagged', 'the change says a test step passes the build tags of these files'],
  ['failing', 'the change adds tests marked to fail, known failures it documents'],
  // NB-341: a new test that skips itself on a condition, with its reason.
  ['conditional', 'the change adds tests that skip themselves on a condition, each with its reason'],
  // NB-405: a new Go test that skips after deferring a check: the skip is what it checks.
  ['deferred', 'the change adds tests that skip after deferring a check, the skip being what they check'],
  // NB-406: a new test file that repeats a line test files of the base hold in the same position.
  ['boilerplate', 'the change adds test files that repeat lines test files of the base hold in the same position'],
  // NB-253: a type test new in the change, in a folder the base did not hold.
  ['typed', 'the change says these files are type tests, where a @ts-expect-error fails once its error is gone'],
  // NB-455: a skip, an xfail, a pragma or a suppression that says why, in words the change wrote.
  ['reasoned', 'the change adds findings that say why, in words it wrote itself'],
];
function asksOf(name, claimed) {
  return CLAIMS.flatMap(([kind, text]) => {
    const items = claimed.filter((item) => item.claim === kind);
    if (items.length === 0) return [];
    const detail = (item) => (item.from ? ` of ${item.from}` : item.raises ? `, ${item.raises}` : item.said ? `, ${item.said}` : '');
    return [`${text}: ${items.map((item) => `${item.file}${detail(item)} (${plural(item.count, name)})`).join(', ')}`];
  });
}

// Per file, how many findings the change claims for itself.
function claimedBy(claimed) {
  const out = {};
  for (const { file, count } of claimed) out[file] = own(out, file) + count;
  return out;
}

// A lock entry raised by the change, from the base to the change, that only takes narrow findings or
// findings the change claims for itself (NB-190): the definition is the base's and the change keeps it,
// the base is in mode review, and no key of the lock goes past what is measured now, so it leaves no room
// for a later finding that names nothing.
function settledStep(root, base, working, name) {
  const def = Object.hasOwn(base.config.ratchets, name) ? base.config.ratchets[name] : null;
  const mine = Object.hasOwn(working.config.ratchets, name) ? working.config.ratchets[name] : null;
  if (def === null || mine === null || !deepEqual(def, { ...mine, why: def.why, refs: def.refs })) return null;
  if (def.better === 'higher') return removalStep(root, base, working, name, def);
  if (!hasFileKeys(def) || def.better !== 'lower') return null;
  const [held, next] = [lockEntry(base.lock, name), lockEntry(working.lock, name)];
  if (held === undefined || next === undefined || checkValue(def.type, held) !== null || checkValue(def.type, next) !== null) return null;
  const [was, now] = [normalizeValue(def.type, held, name), normalizeValue(def.type, next, name)];
  const lines = lineMoves(root, name, def, base.commit, now, was, { asserted: false });
  const keys = worseKeys(worsening(def.type, def.better, now, was, goneKeys(true, was, root), lines?.excuse ?? null));
  if (keys === null || keys.length === 0) return null;
  const claims = claimedBy(lines?.claimed ?? []);
  const rise = (key) => own(now, key) - own(was, key) - own(lines?.excuse ?? {}, key);
  const claimedKeys = keys.filter((key) => own(claims, key) >= rise(key));
  const rest = keys.filter((key) => !claimedKeys.includes(key));
  const narrow = rest.length === 0 ? { measured: {}, lines: [] } : narrowRise(root, name, def, base.commit, rest);
  if (narrow === null) return null;
  const counted = countsIn(name, def, root, claimedKeys.map((key) => readNow(root, key)), claimedKeys);
  // NB-520: 18 Dec 2026, the 0.2.1 replay on click: a narrow skip removed and two new ones the change explains, in one
  // file, were measured with the swap of NB-488, and tighten wrote that into the lock; read here without it, the lock
  // stood above what was measured and no approval could settle it. The claimed files are read as they are measured.
  const widened = new Map(widenedExtras(name, def, root, claimedKeys.map((key) => ({ rel: key, real: join(root, key) })), base.commit));
  const measured = { ...narrow.measured, ...Object.fromEntries(claimedKeys.map((key, index) => [key, counted[index] + (widened.get(key) ?? 0)])) };
  if (keys.some((key) => own(now, key) > own(measured, key))) return null;
  const used = (lines?.claimed ?? []).filter((item) => claimedKeys.includes(item.file));
  const shown = claimedKeys.length === 0 ? [] : gainedOf(root, name, def, base.commit, claimedKeys);
  const asks = asksOf(name, used);
  // NB-197: every line the change claims for itself is shown and annotated, up to CLAIMED_LINES.
  return { ratchet: name, why: def.why, from: pick(was, keys), to: pick(now, keys), lines: [...shown.slice(0, CLAIMED_LINES), ...narrow.lines].slice(0, shown.length > 0 ? CLAIMED_LINES : SHOWN_LINES), ...(asks.length > 0 ? { asks } : {}) };
}

// NB-296: a lock entry the change lowered, where higher is better, that a feature removed with its tests
// explains (removed.mjs): read against the base, with the lines moved to other files left out, and never
// lower than what is measured now, so that it leaves no room for a later test deleted with no reason.
function removalStep(root, base, working, name, def) {
  const [held, next] = [lockEntry(base.lock, name), lockEntry(working.lock, name)];
  if (held === undefined || next === undefined || checkValue(def.type, held) !== null || checkValue(def.type, next) !== null) return null;
  const [was, now] = [normalizeValue(def.type, held, name), normalizeValue(def.type, next, name)];
  const lines = hasFileKeys(def) ? lineMoves(root, name, def, base.commit, now, was, { asserted: false }) : testMoves(root, def, base.commit, now, was);
  const worse = worsening(def.type, def.better, now, was, goneKeys(hasFileKeys(def), was, root), lines?.excuse ?? null);
  if (worse.length === 0) return null;
  // A set is listed by running a command: its ids that went are read one by one by the claim instead.
  if (def.type !== 'set') {
    const { value: measured } = measureDetailed(name, def, root, globsOf(def), { lockRaw: next, before: base.commit });
    if (def.type === 'number' ? now < measured : Object.keys(measured).some((key) => own(now, key) < measured[key])) return null;
  }
  const claim = removalClaim(root, name, def, base.commit, now, was, base.config.ratchets);
  if (claim === null) return null;
  const keys = hasFileKeys(def) ? worse.map((entry) => entry.key) : null;
  const from = def.type === 'number' ? was : def.type === 'set' ? was : pick(was, keys);
  const to = def.type === 'number' ? now : def.type === 'set' ? now : pick(now, keys);
  return { ratchet: name, why: def.why, from, to, lines: removalLines(claim), asks: removalAsks(name, claim) };
}

// The findings `keys` gained since `commit`, as lines a person can read.
function gainedOf(root, name, def, commit, keys) {
  const cut = (text) => (text.length > LINE_WIDTH ? `${text.slice(0, LINE_WIDTH - 3)}...` : text);
  const gained = gainedLines(name, def, root, keys.map((key) => [readNow(root, key), showAt(root, commit, key) ?? EMPTY, key]));
  return keys.flatMap((key, index) => gained[index].map(({ line, text }) => ({ file: key, line, text: cut(text) })));
}

// NB-194: a judge file whose change the approval settles: the key and the sentence the approver confirms.
const settledJudge = (item) => ({ ratchet: null, key: item.key, why: item.approvable, from: {}, to: {}, lines: [], asks: [item.approvable] });

// The lock loosenings no record covers that the approval of the pull request settles (NB-74, NB-190),
// and the judge files whose change it settles (NB-193, NB-194), marked as covered, and what each one accepted.
export function settleNarrow(root, base, working, loosenings) {
  if (base?.config?.approval.mode !== 'review') return { loosenings, settled: [] };
  const settled = [];
  const marked = loosenings.map((item) => {
    if (item.covered || !item.coverable || item.refused.length > 0) return item;
    if (typeof item.approvable === 'string') {
      settled.push({ id: `settled:${item.key}`, ...settledJudge(item) });
      return { ...item, covered: true, settled: true };
    }
    // NB-465, NB-466: a judge file the change returns to before a commit it inverts whole, or says why it relaxes.
    if (item.key.startsWith('judge:')) {
      const stated = statedJudge(root, base, item);
      if (stated === null) return item;
      settled.push({ id: `settled:${item.key}`, ratchet: null, key: item.key, why: stated, from: {}, to: {}, lines: [], asks: [stated] });
      return { ...item, covered: true, settled: true };
    }
    if (!item.key.startsWith('lock:')) return item;
    const step = settledStep(root, base, working, item.key.slice('lock:'.length));
    if (step === null) return item;
    settled.push({ id: `settled:${step.ratchet}`, ...step });
    return { ...item, covered: true, settled: true };
  });
  return { loosenings: marked, settled };
}
