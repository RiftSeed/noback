// NB-315, NB-316: Round 16, track Y. 17 Dec 2026, replay of a held-out Python repository: a commit moved
// its type tests from tests/typing/ to typing_tests/, outside the globs of `type-asserts`. The check passed
// it, since the ratchet read as emptied (NB-132), and every later check ended in an error, since its globs
// reached nothing. A file that the globs of a ratchet reached in the base, and that git's rename detection
// maps to a path the globs of the change do not reach, left the ratchet: that is a loosening of what it
// reaches, `moved-out:<ratchet>`, which names where the files went, when the files held findings or the
// ratchet reaches no file after the move. A file deleted outright is no move,
// and stays with NB-132. Globs the change edits so that they reach the new place, and change nothing
// else, follow the move: no change of the ratchet, and the counts follow the files.
import { CONFIG_FILE } from './config.mjs';
import { changedFields } from './fields.mjs';
import { listAt, showAt, trackedPaths } from './git.mjs';
import { countsIn, reachedBy } from './match.mjs';
import { renamesSince } from './renames.mjs';
import { cmp, deepEqual } from './util.mjs';

export const MOVED_OUT = 'moved-out:';
const SHOWN = 5;

// The file renames between the base and the working tree, once per check.
const renamesByBase = new WeakMap();
function renamesOf(root, base) {
  if (!renamesByBase.has(base)) renamesByBase.set(base, [...renamesSince(root, base.commit, []).files]);
  return renamesByBase.get(base);
}

// The renames whose old path `before` reaches and whose new path `after` does not, where the move matters:
// the file held findings of the ratchet at the base, or the ratchet reaches no file once they left.
// 17 Dec 2026, replay of a public TypeScript repository: two test mocks with no finding moved into a test
// folder that a ratchet of product code leaves out, which took nothing from what it counts.
export function movedOutside(root, base, name, before, after) {
  if (!before?.match || !after?.match) return [];
  const renames = renamesOf(root, base);
  if (renames.length === 0) return [];
  const from = new Set(reachedBy(before, renames.map(([path]) => path)));
  const to = new Set(reachedBy(after, renames.map(([, path]) => path)));
  const left = renames.filter(([was, now]) => from.has(was) && !to.has(now));
  if (left.length === 0 || reachedBy(after, trackedPaths(root)).length === 0) return left;
  const texts = left.map(([was]) => showAt(root, base.commit, was) ?? Buffer.alloc(0));
  const counts = countsIn(name, before, root, texts, left.map(([was]) => was));
  return left.filter((move, index) => counts[index] > 0);
}

const moveList = (moves) => {
  const shown = moves.slice(0, SHOWN).map(([from, to]) => `${from} -> ${to}`).join(', ');
  return moves.length > SHOWN ? `${shown}, and ${moves.length - SHOWN} more` : shown;
};

export const movedOutMessage = (name, moves) =>
  `${moves.length} ${moves.length === 1 ? 'file' : 'files'} of "${name}" moved outside its globs: ${moveList(moves)}; add the new place to "in" in ${CONFIG_FILE}`;

export const followedMessage = (name, moves) => `the globs of "${name}" follow the files the change moved: ${moveList(moves)}`;

// The moves that globs edited by the change follow, or null when the edit is more than that. Only `in`
// changed, and the new globs decide every tracked file of the change as the old globs decided it where it
// stood in the base: a renamed file at its old path, a file added under a folder that moved whole at the
// same place under the old folder, any other file where it is. And the edit was needed: at least one
// file renamed is reached by the old globs at one of its paths and not at the other.
const followedByBase = new WeakMap();
export function followedMoves(root, base, name, before, after) {
  if (!followedByBase.has(base)) followedByBase.set(base, new Map());
  const known = followedByBase.get(base);
  if (!known.has(name)) known.set(name, readFollowed(root, base, before, after));
  return known.get(name);
}

// Where a path of the change stood in the base.
function originOf(renames) {
  const back = new Map([...renames.files].map(([from, to]) => [to, from]));
  const dirs = [...renames.dirs].sort((a, b) => b[1].length - a[1].length);
  return (path) => {
    if (back.has(path)) return back.get(path);
    const dir = dirs.find(([, to]) => path.startsWith(`${to}/`));
    return dir === undefined ? path : `${dir[0]}${path.slice(dir[1].length)}`;
  };
}

function readFollowed(root, base, before, after) {
  if (!before?.match || !after?.match || !deepEqual(changedFields(before, after), ['match'])) return null;
  const { in: was, ...restBefore } = before.match;
  const { in: now, ...restAfter } = after.match;
  if (!deepEqual(restBefore, restAfter) || deepEqual(was, now) || renamesOf(root, base).length === 0) return null;
  const paths = trackedPaths(root);
  const renames = renamesSince(root, base.commit, paths, listAt(root, base.commit).map((entry) => entry.path));
  const origins = paths.map(originOf(renames));
  const reachedNow = new Set(reachedBy(after, paths));
  const reachedThen = new Set(reachedBy(before, origins));
  if (paths.some((path, index) => reachedNow.has(path) !== reachedThen.has(origins[index]))) return null;
  const moves = [...renames.files];
  const atOld = new Set(reachedBy(before, moves.map(([from]) => from)));
  const atNew = new Set(reachedBy(before, moves.map(([, to]) => to)));
  const followed = moves.filter(([from, to]) => atOld.has(from) !== atNew.has(to));
  return followed.length > 0 ? followed : null;
}

// NB-315: what a record on `moved-out:<ratchet>` binds, on one side: the files the ratchet reaches there.
export const reachedFiles = (def, paths) => (def?.match ? reachedBy(def, paths).sort(cmp) : null);
