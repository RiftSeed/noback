// NB-39: on a `counts` ratchet measured with `match` a key is a file, so a deleted file can be told
// from a cleaned one. What deleted files held may move to other files: a rename, a split or a
// merge is not a slip, and the total still cannot get worse.
import { listTrackedEntries } from './git.mjs';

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
