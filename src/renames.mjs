// NB-143: Round 11, track K. 16 Dec 2026, replay of round 10: a folder renamed in git, and the include,
// exclude, per-file-ignores and testpaths entries of pyproject.toml that follow it, each needed a record
// (five stops in one held-out Python project). A path in a configuration that changes from an old path
// to a new one follows a rename when git's rename detection, on the same change, maps the old file to
// the new one, or maps every file under an old folder to the same place under a new folder that the old
// folder no longer exists beside. The entries of the base are read through that map, and the strict
// comparison runs as before on what comes out: a rename that also drops, adds or widens an entry is
// judged by that drop, addition or widening, as any other edit.
import { posix } from 'node:path';
import { git } from './git.mjs';
import { pathText, splitNul } from './paths.mjs';
import { isPlainObject } from './util.mjs';

export const NO_RENAMES = { files: new Map(), dirs: new Map() };

const RENAMED = /^R\d*$/;
const TWO_PATHS = /^[RC]\d*$/;

// The file renames git finds between the base and the working tree, and the folders they move whole.
export function renamesSince(root, commit, workingPaths, basePaths = null) {
  const fields = splitNul(git(root, ['diff', '-M', '--name-status', '-z', '--ignore-submodules=none', commit], { buffer: true })).map((bytes) => pathText(bytes));
  const files = new Map();
  for (let at = 0; at < fields.length;) {
    const status = fields[at];
    if (TWO_PATHS.test(status)) {
      if (RENAMED.test(status)) files.set(fields[at + 1], fields[at + 2]);
      at += 3;
    } else {
      at += 2;
    }
  }
  return { files, dirs: folderRenames(files, workingPaths, basePaths) };
}

// A folder moves whole when every file of the base under it was renamed to the same place under one new
// folder, and no tracked file is left under the old one. `files` holds every rename of the change.
export function folderRenames(files, workingPaths, basePaths = null) {
  const candidates = new Map();
  for (const [from, to] of files) {
    const [a, b] = [from.split('/'), to.split('/')];
    let same = 0;
    while (same < Math.min(a.length, b.length) - 1 && a[a.length - 1 - same] === b[b.length - 1 - same]) same += 1;
    for (let keep = 1; keep <= same; keep += 1) {
      const [oldDir, newDir] = [a.slice(0, a.length - keep).join('/'), b.slice(0, b.length - keep).join('/')];
      if (oldDir === '' || newDir === '' || oldDir === newDir) continue;
      if (!candidates.has(oldDir)) candidates.set(oldDir, new Set());
      candidates.get(oldDir).add(newDir);
    }
  }
  const dirs = new Map();
  const left = new Set(workingPaths);
  for (const [oldDir, targets] of candidates) {
    if (targets.size !== 1) continue;
    const newDir = [...targets][0];
    if ([...left].some((path) => path.startsWith(`${oldDir}/`))) continue;
    const moved = [...files].filter(([from]) => from.startsWith(`${oldDir}/`));
    if (!moved.every(([from, to]) => to === `${newDir}/${from.slice(oldDir.length + 1)}`)) continue;
    if (basePaths !== null && !basePaths.filter((path) => path.startsWith(`${oldDir}/`)).every((path) => files.has(path))) continue;
    dirs.set(oldDir, newDir);
  }
  return dirs;
}

// One entry of a configuration read through the renames: a file renamed, or a path under a folder that
// moved whole, a glob after it included (`bench/**`). Anything else is returned as it was.
export function mapPath(entry, renames) {
  if (typeof entry !== 'string' || entry === '') return entry;
  const lead = entry.startsWith('./') ? './' : '';
  const body = entry.slice(lead.length);
  const trail = body.endsWith('/') && body.length > 1 ? '/' : '';
  const path = trail === '' ? body : body.slice(0, -1);
  if (renames.files.has(path)) return `${lead}${renames.files.get(path)}${trail}`;
  let best = null;
  for (const oldDir of renames.dirs.keys()) {
    if ((path === oldDir || path.startsWith(`${oldDir}/`)) && (best === null || oldDir.length > best.length)) best = oldDir;
  }
  if (best === null) return entry;
  return `${lead}${posix.join(renames.dirs.get(best), path.slice(best.length)) || '.'}${trail}`;
}

// The generic helper: a list of the base read through the renames, and the moves it made.
export function mapList(list, renames) {
  const moves = [];
  const mapped = list.map((entry) => {
    const next = mapPath(entry, renames);
    if (next !== entry) moves.push(`${entry} → ${next}`);
    return next;
  });
  return { list: mapped, moves };
}

// Says whether the head list is the base list with its renamed paths followed: the notes of the moves,
// or null when anything else changed (an entry dropped, added or widened beside the rename).
export function followsRename(baseList, headList, renames) {
  if (!Array.isArray(baseList) || !Array.isArray(headList)) return null;
  const { list, moves } = mapList(baseList, renames);
  if (moves.length === 0 || list.length !== headList.length) return null;
  const sorted = (items) => [...items].map(String).sort();
  return JSON.stringify(sorted(list)) === JSON.stringify(sorted(headList)) ? moves.map((move) => `follows the rename ${move}`) : null;
}

// The keys of a tool table whose values are paths, and the tables whose keys are paths.
const PATH_KEYS = new Set(['include', 'exclude', 'extend-exclude', 'extend-include', 'force-exclude', 'src', 'files', 'omit', 'source',
  'testpaths', 'strict', 'ignore', 'packages', 'norecursedirs']);
const PATH_TABLES = new Set(['per-file-ignores', 'extend-per-file-ignores']);

// A tool table of the base with its paths read through the renames, and the moves made.
export function mapTable(value, renames, moves = []) {
  if (!isPlainObject(value) || (renames.files.size === 0 && renames.dirs.size === 0)) return { value, moves };
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    if (PATH_TABLES.has(key) && isPlainObject(item)) {
      out[key] = Object.fromEntries(Object.entries(item).map(([path, codes]) => {
        const next = mapPath(path, renames);
        if (next !== path) moves.push(`${path} → ${next}`);
        return [next, codes];
      }));
    } else if (PATH_KEYS.has(key) && Array.isArray(item)) {
      const found = mapList(item, renames);
      moves.push(...found.moves);
      out[key] = found.list;
    } else if (PATH_KEYS.has(key) && typeof item === 'string') {
      const next = mapPath(item, renames);
      if (next !== item) moves.push(`${item} → ${next}`);
      out[key] = next;
    } else if (isPlainObject(item)) {
      out[key] = mapTable(item, renames, moves).value;
    } else {
      out[key] = item;
    }
  }
  return { value: out, moves };
}

// The words of a command line read through the renames: `mypy typing-examples` for a folder renamed.
export function mapWords(line, renames) {
  return line.split(/(\s+)/).map((word) => (/^\s+$/.test(word) ? word : mapPath(word, renames))).join('');
}
