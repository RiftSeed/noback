import { fail } from './errors.mjs';
import { cmp, deepEqual, isPlainObject, sortedUnique } from './util.mjs';

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

const preview = (text) => JSON.stringify(text.length > 40 ? `${text.slice(0, 40)}...` : text);

// NB-01
export function parseNumber(stdout) {
  const text = stdout.trim();
  if (!NUMBER.test(text)) fail(`expected exactly one number, got ${preview(text)}`);
  const number = Number(text);
  if (!Number.isFinite(number)) fail(`expected a finite number, got ${preview(text)}`);
  return number === 0 ? 0 : number;
}

// NB-02
export function parseSet(stdout) {
  const lines = stdout.split(/\r?\n/).map((line) => line.trim());
  return sortedUnique(lines.filter((line) => line !== ''));
}

const isCount = (value) => Number.isSafeInteger(value) && value >= 0;

// Sums duplicate keys, drops zero counts, sorts keys.
export function countsFromEntries(entries) {
  const totals = new Map();
  for (const [key, count] of entries) totals.set(key, (totals.get(key) ?? 0) + count);
  const kept = [...totals].filter(([, count]) => count > 0).sort((a, b) => cmp(a[0], b[0]));
  return Object.fromEntries(kept);
}

function countsFromJson(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`counts output is not valid JSON (${error.message})`, { cause: error });
  }
  if (!isPlainObject(parsed)) fail('counts output must be a JSON object');
  const entries = Object.entries(parsed);
  for (const [key, count] of entries) {
    if (!isCount(count)) fail(`count for "${key}" must be a non-negative integer`);
  }
  return countsFromEntries(entries);
}

// NB-03
export function parseCounts(stdout) {
  const text = stdout.trim();
  if (text.startsWith('{')) return countsFromJson(text);
  const entries = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '') continue;
    const found = /^(\d+)\s+(.+)$/.exec(line);
    if (!found || !isCount(Number(found[1]))) fail(`counts line is not "<count> <key>": ${preview(line)}`);
    entries.push([found[2], Number(found[1])]);
  }
  return countsFromEntries(entries);
}

export function parseValue(type, stdout) {
  if (type === 'number') return parseNumber(stdout);
  if (type === 'set') return parseSet(stdout);
  return parseCounts(stdout);
}

// Returns an error text, or null when `raw` is a valid value of `type`.
export function checkValue(type, raw) {
  if (type === 'number') return typeof raw === 'number' && Number.isFinite(raw) ? null : 'not a finite number';
  if (type === 'set') {
    const ok = Array.isArray(raw) && raw.every((item) => typeof item === 'string');
    return ok ? null : 'not an array of strings';
  }
  const ok = isPlainObject(raw) && Object.values(raw).every(isCount);
  return ok ? null : 'not an object of non-negative integers';
}

export function normalizeValue(type, raw, label) {
  const problem = checkValue(type, raw);
  if (problem) fail(`${label}: ${problem}, expected a ${type} value`);
  if (type === 'number') return raw === 0 ? 0 : raw;
  if (type === 'set') return sortedUnique(raw);
  return countsFromEntries(Object.entries(raw));
}

// NB-40: a lock entry that is not a value of its ratchet means the ratchet changed type, and the
// message names the way on: no command but `deviate` writes over a lock it cannot compare.
export function lockValue(type, raw, name) {
  if (checkValue(type, raw) !== null) {
    fail(`ratchet "${name}": its lock entry is not a ${type} value. If the ratchet changed type, record the new value: noback deviate ${name} --why "..."`);
  }
  return normalizeValue(type, raw, `ratchet "${name}": lock entry`);
}

const own = (object, key) => (Object.hasOwn(object, key) ? object[key] : 0);

const NONE = new Set();
const sum = (numbers) => numbers.reduce((total, number) => total + number, 0);

function countEntries(value, lock) {
  const keys = sortedUnique([...Object.keys(value), ...Object.keys(lock)]);
  return keys.map((key) => ({ kind: 'count', key, lock: own(lock, key), value: own(value, key) }));
}

// NB-39: what the keys of deleted files held, and what the other keys took in the same change.
// `taken` counts every rise with `lower`, and the rises of the files that still exist with `higher`.
export function movedCounts(better, value, lock, gone = NONE) {
  const entries = countEntries(value, lock);
  const freed = sum(entries.filter((e) => gone.has(e.key) && e.value < e.lock).map((e) => e.lock - e.value));
  if (freed === 0) return null;
  const rises = entries.filter((e) => e.value > e.lock && (better === 'lower' || !gone.has(e.key)));
  return { freed, taken: sum(rises.map((e) => e.value - e.lock)) };
}

// NB-50: `excuse` holds, per file, how many findings of its rise moved there from a file that fell.
// NB-64: where higher is better, how many findings of its fall moved from it to a file that rose.
function worseCounts(better, value, lock, gone, excuse) {
  const entries = countEntries(value, lock);
  const moved = movedCounts(better, value, lock, gone);
  const excused = (e) => (excuse !== null && Object.hasOwn(excuse, e.key) ? excuse[e.key] : 0);
  if (better === 'lower') {
    const rest = (e) => e.value - e.lock - excused(e);
    const rises = entries.filter((e) => rest(e) > 0);
    return moved && sum(rises.map(rest)) <= moved.freed ? [] : rises;
  }
  const falls = entries.filter((e) => e.lock - e.value - excused(e) > 0);
  return moved && moved.taken >= moved.freed ? falls.filter((e) => !gone.has(e.key)) : falls;
}

// One lookup table per comparison: a list of fifty thousand test titles must not cost a scan per item.
const notIn = (items, other) => {
  const known = new Set(other);
  return items.filter((item) => !known.has(item));
};

// NB-222: `excuse` holds the items that went and moved, which are no step back.
function worseSet(better, value, lock, excuse) {
  if (better === 'lower') return notIn(value, lock).map((item) => ({ kind: 'item', item, change: 'added' }));
  const moved = excuse instanceof Set ? excuse : new Set();
  return notIn(lock, value).filter((item) => !moved.has(item)).map((item) => ({ kind: 'item', item, change: 'removed' }));
}

// NB-04, NB-05: what got worse, empty when the ratchet holds.
export function worsening(type, better, value, lock, gone = NONE, excuse = null) {
  if (type === 'number') {
    const worse = better === 'lower' ? value > lock : value < lock;
    return worse ? [{ kind: 'number', lock, value }] : [];
  }
  if (type === 'set') return worseSet(better, value, lock, excuse);
  return worseCounts(better, value, lock, gone, excuse);
}

export const isSame = (a, b) => deepEqual(a, b);

// Full difference for the report: what changed, in either direction.
export function difference(type, value, lock) {
  if (isSame(value, lock)) return null;
  if (type === 'number') return value - lock;
  if (type === 'set') {
    return { added: notIn(value, lock), removed: notIn(lock, value) };
  }
  const keys = sortedUnique([...Object.keys(value), ...Object.keys(lock)]);
  const changed = keys.filter((key) => own(value, key) !== own(lock, key));
  return Object.fromEntries(changed.map((key) => [key, { lock: own(lock, key), measured: own(value, key) }]));
}

// For a record without an end date: only what the decision changed. The whole values of a long
// list would make every record as long as the list, and nothing reads them back.
export function onlyChanged(type, from, to) {
  if (type === 'number' || from === null) return { from, to };
  if (type === 'set') return { from: notIn(from, to), to: notIn(to, from) };
  const keys = sortedUnique([...Object.keys(from), ...Object.keys(to)]).filter((key) => own(from, key) !== own(to, key));
  const pick = (counts) => Object.fromEntries(keys.filter((key) => own(counts, key) > 0).map((key) => [key, counts[key]]));
  return { from: pick(from), to: pick(to) };
}
