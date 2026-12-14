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

const own = (object, key) => (Object.hasOwn(object, key) ? object[key] : 0);

function worseCounts(better, value, lock) {
  const keys = sortedUnique([...Object.keys(value), ...Object.keys(lock)]);
  const entries = keys.map((key) => ({ kind: 'count', key, lock: own(lock, key), value: own(value, key) }));
  return entries.filter((e) => (better === 'lower' ? e.value > e.lock : e.value < e.lock));
}

function worseSet(better, value, lock) {
  if (better === 'lower') {
    const added = value.filter((item) => !lock.includes(item));
    return added.map((item) => ({ kind: 'item', item, change: 'added' }));
  }
  const removed = lock.filter((item) => !value.includes(item));
  return removed.map((item) => ({ kind: 'item', item, change: 'removed' }));
}

// NB-04, NB-05: what got worse, empty when the ratchet holds.
export function worsening(type, better, value, lock) {
  if (type === 'number') {
    const worse = better === 'lower' ? value > lock : value < lock;
    return worse ? [{ kind: 'number', lock, value }] : [];
  }
  if (type === 'set') return worseSet(better, value, lock);
  return worseCounts(better, value, lock);
}

export const isSame = (a, b) => deepEqual(a, b);

// Full difference for the report: what changed, in either direction.
export function difference(type, value, lock) {
  if (isSame(value, lock)) return null;
  if (type === 'number') return value - lock;
  if (type === 'set') {
    const added = value.filter((item) => !lock.includes(item));
    return { added, removed: lock.filter((item) => !value.includes(item)) };
  }
  const keys = sortedUnique([...Object.keys(value), ...Object.keys(lock)]);
  const changed = keys.filter((key) => own(value, key) !== own(lock, key));
  return Object.fromEntries(changed.map((key) => [key, { lock: own(lock, key), measured: own(value, key) }]));
}
