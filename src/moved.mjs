// NB-39: on a `counts` ratchet measured with `match` a key is a file, so a deleted file can be told
// from a cleaned one. What deleted files held may move to other files: a rename, a split or a
// merge is not a slip, and the total still cannot get worse.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { listTrackedEntries, showAt } from './git.mjs';
import { identitiesIn } from './match.mjs';
import { sortedUnique } from './util.mjs';

const NONE = new Set();
const trackedByRoot = new Map();

// The listing is kept for one run. Each command starts by forgetting it.
export const forgetTracked = () => trackedByRoot.clear();

export const hasFileKeys = (def) => Boolean(def.match) && def.type === 'counts';

const GITLINK_MODE = '160000';

// One listing per run: no measure may change what git tracks (NB-38).
function tracked(root) {
  if (!trackedByRoot.has(root)) {
    const entries = listTrackedEntries(root);
    const links = entries.filter((entry) => entry.mode === GITLINK_MODE).map((entry) => [entry.path, entry.sha]);
    trackedByRoot.set(root, { paths: new Set(entries.map((entry) => entry.path)), links: new Map(links) });
  }
  return trackedByRoot.get(root);
}

const trackedPaths = (root) => tracked(root).paths;

// A submodule is stored as the id of its commit: the one git has staged for this path, or undefined.
export const gitlinkAt = (root, path) => tracked(root).links.get(path);

// The keys of `lock` that git no longer tracks. A tracked file that is only missing from the
// working tree (a sparse checkout, an unstaged removal) is not deleted, and frees nothing.
export function goneKeys(fileKeys, lock, root) {
  const keys = fileKeys ? Object.keys(lock) : [];
  if (keys.length === 0) return NONE;
  const paths = trackedPaths(root);
  return new Set(keys.filter((key) => !paths.has(key)));
}

// How much moved, for the output: the smaller of what was freed and what was taken.
export const movedAmount = (moved) => (moved ? Math.min(moved.freed, moved.taken) : 0);

// NB-50: lines moved between files that stay. A finding is known by its line, trimmed, and the next
// line that is not empty: a copied generic marker carries its own neighbour, so it is no move of
// another one. A rise in a file is excused by the findings it received that left a file which fell
// in the same change, each one once, up to what the rise and the fall allow. "Before" is the blob
// of `commit` (the base, or HEAD locally): contents only, nothing of the change runs. Only while the
// total is no higher than the lock: otherwise every rise is a slip, as before.
const own = (counts, key) => (Object.hasOwn(counts, key) ? counts[key] : 0);
const totalOf = (counts) => Object.values(counts).reduce((sum, count) => sum + count, 0);
const EMPTY = Buffer.alloc(0);

// Null when the working tree does not hold the file: one left out by a sparse checkout, or removed
// without git knowing, fell in no change and is no source of a move (NB-39).
function readNow(root, key) {
  try {
    return readFileSync(join(root, key));
  } catch {
    return null;
  }
}

// What `a` holds that `b` does not, counted as a multiset.
function minus(a, b) {
  const left = new Map();
  for (const item of a) left.set(item, (left.get(item) ?? 0) + 1);
  for (const item of b) if (left.has(item)) left.set(item, left.get(item) - 1);
  return left;
}

// NB-64: where higher is better the roles turn round. A fall in a file that stays is excused by the
// findings that left it and arrived in a file that rose in the same change, by the same identity,
// each once, while the total measured is no lower than the total of the lock. A test moved to another
// test file keeps its assertions; a test deleted while a different one is added elsewhere does not.
// `excuse` is keyed by the file it excuses: the one that rose where lower is better, the one that fell
// where higher is better. A move is named from the file the findings left to the one they reached.
const holds = (better, value, lock) => (better === 'lower' ? totalOf(value) <= totalOf(lock) : totalOf(value) >= totalOf(lock));

export function lineMoves(root, name, def, commit, value, lock) {
  if (!hasFileKeys(def) || !commit || !holds(def.better, value, lock)) return null;
  const paths = trackedPaths(root);
  const keys = sortedUnique([...Object.keys(value), ...Object.keys(lock)]);
  const rising = keys.filter((key) => own(value, key) > own(lock, key));
  const fallen = keys.filter((key) => own(value, key) < own(lock, key) && paths.has(key));
  if (rising.length === 0 || fallen.length === 0) return null;
  const texts = new Map([...rising, ...fallen].map((key) => [key, readNow(root, key)]));
  const falling = fallen.filter((key) => texts.get(key) !== null);
  if (falling.length === 0) return null;
  const files = [...rising, ...falling];
  const found = identitiesIn(name, def, root, [...files.map((key) => texts.get(key) ?? EMPTY), ...files.map((key) => showAt(root, commit, key) ?? EMPTY)]);
  const now = (key) => found[files.indexOf(key)];
  const before = (key) => found[files.length + files.indexOf(key)];
  const sources = falling.map((key) => ({ from: key, left: minus(before(key), now(key)), room: own(lock, key) - own(value, key) }));
  const excuse = {};
  const moves = new Map();
  for (const to of rising) {
    let room = own(value, to) - own(lock, to);
    for (const [identity, count] of minus(now(to), before(to))) {
      for (let taken = 0; taken < count && room > 0; taken += 1) {
        const source = sources.find((candidate) => candidate.room > 0 && (candidate.left.get(identity) ?? 0) > 0);
        if (source === undefined) break;
        source.left.set(identity, source.left.get(identity) - 1);
        source.room -= 1;
        room -= 1;
        const excused = def.better === 'lower' ? to : source.from;
        excuse[excused] = own(excuse, excused) + 1;
        const pair = `${source.from}\0${to}`;
        moves.set(pair, { from: source.from, to, count: (moves.get(pair)?.count ?? 0) + 1 });
      }
    }
  }
  return moves.size === 0 ? null : { excuse, moves: [...moves.values()] };
}
