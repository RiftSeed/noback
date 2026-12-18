import { spawnSync } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_TIMEOUT_S } from './config.mjs';
import { NobackError, fail } from './errors.mjs';
import { compileGlob, matchesAny } from './glob.mjs';
import { blobsOf, listAt, listTrackedEntries, showAt } from './git.mjs';
import { outsideInclude } from './include.mjs';
import { underRoot } from './paths.mjs';
import { isDefaultTestGlob } from './starter.mjs';
import { countsFromEntries } from './values.mjs';
import { widenedExtras } from './widened.mjs';
import { isPlainObject } from './util.mjs';

const WORKER = fileURLToPath(new URL('./match-worker.mjs', import.meta.url));
const MAX_BUFFER = 256 * 1024 * 1024;
const LINK_MODE = '120000';
const GITLINK_MODE = '160000';

// Both are byte strings: a real path need not be UTF-8 (NB-07).
// On Windows a real path is written with backslashes.
const SEPARATORS = process.platform === 'win32' ? [0x2f, 0x5c] : [0x2f];
const isInside = (real, realRoot) => real.equals(realRoot)
  || (real.length > realRoot.length && real.subarray(0, realRoot.length).equals(realRoot) && SEPARATORS.includes(real[realRoot.length]));

const LINKED_DIRECTORY = Symbol('a link to a directory');
const NARROW = 'fix the link, or narrow the "in" globs of this ratchet so that they do not reach it';

// NB-31: the real file behind a tracked path, null when the path is gone from the working tree,
// LINKED_DIRECTORY for a link to a directory of this repository.
function resolveFile(name, root, realRoot, entry) {
  const abs = underRoot(root, entry.bytes);
  const stat = lstatSync(abs, { throwIfNoEntry: false });
  if (!stat) return null;
  const isLink = entry.mode === LINK_MODE || stat.isSymbolicLink();
  if (!isLink && !stat.isFile()) return null;
  let real;
  try {
    real = realpathSync.native(abs, { encoding: 'buffer' });
  } catch (error) {
    throw new NobackError(`ratchet "${name}": ${entry.path} is a broken link (${error.code}): ${NARROW}`, { cause: error });
  }
  if (!isInside(real, realRoot)) fail(`ratchet "${name}": ${entry.path} resolves outside the repository: ${NARROW}`);
  const target = statSync(real);
  // 14 Dec 2026, field test on a real project: one tracked link to a directory stopped `init` at once.
  // Git tracks the files behind such a link under their own paths, and there the globs reach them.
  if (target.isDirectory()) return LINKED_DIRECTORY;
  if (!target.isFile()) fail(`ratchet "${name}": ${entry.path} is a link to something that is neither a file nor a directory: ${NARROW}`);
  return real;
}

// NB-07: the search runs in a child process so that the ratchet's timeout can stop it.
function search(name, ratchet, root, input, size) {
  const seconds = ratchet.timeout ?? DEFAULT_TIMEOUT_S;
  const result = spawnSync(process.execPath, [WORKER], {
    cwd: root,
    input: JSON.stringify({ pattern: ratchet.match.pattern, rows: ratchet.match.rows === true, skipStrings: ratchet.match.skip_strings === true, ...input }),
    encoding: 'utf8',
    timeout: seconds * 1000,
    killSignal: 'SIGKILL',
    maxBuffer: MAX_BUFFER,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  if (result.error?.code === 'ETIMEDOUT') fail(`ratchet "${name}": measure timed out after ${seconds}s`);
  if (result.error) fail(`ratchet "${name}": cannot run the search (${result.error.message})`);
  if (result.status !== 0) fail(`ratchet "${name}": the search failed: ${String(result.stderr).trim().split('\n')[0]}`);
  const found = JSON.parse(result.stdout);
  if (!Array.isArray(found) || found.length !== size) fail(`ratchet "${name}": the search returned an unexpected result`);
  return found;
}

// The paths travel as base64: they are bytes, and JSON text is not.
const countAll = (name, ratchet, root, paths) => search(name, ratchet, root, { files: paths.map((path) => path.toString('base64')) }, paths.length);

// NB-246: Round 14, track S. 16 Dec 2026, the team lead evaluator: "init took 91 s and one check took
// 93 s" on about 11k tracked files; each ratchet read and decoded every file again. Before the measures
// of a run, one search reads each file that a match ratchet reaches once, and counts every pattern
// that reaches it. It is only a shortcut: a ratchet takes a count from it only for a plain file that
// is still the file that was read (NB-248), and reads every other file itself, as before; a shared
// search that fails is left aside, and each ratchet then searches alone and fails as it fails alone.
// NB-247: a blob of a commit whose id is the id of a file read here has the counts of that file.
const shared = { root: null, byPath: new Map(), byBlob: new Map() };
export function forgetSearches() {
  shared.root = null;
  shared.byPath.clear();
  shared.byBlob.clear();
}

const searchKey = (match) => `${match.rows === true ? 'rows' : 'plain'}:${match.skip_strings === true ? 'code' : 'all'}:${match.pattern}`;
// NB-425: a count that reads string literals depends on the language of the path, so a blob found again
// under another extension is not given the count it had under the first one.
const extensionOf = (path) => /\.[^./]*$/.exec(path)?.[0] ?? '';
const blobKey = (key, path) => (/^\w+:code:/.test(key) ? `${key}\u0000${extensionOf(path)}` : key);
const statKey = (stat) => `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
// Below this many bytes one thread does it faster than several can start.
const THREAD_BYTES = 8 * 1024 * 1024;
const MAX_THREADS = 8;

// Whether the globs of a match reach a path, Noback's own files aside: one answer per path and list of
// globs, kept for the run, since each ratchet asks it of every tracked path, here and in its measure.
const MAX_REACHES = 64;
const MAX_ANSWERS = 200000;
const reaches = new Map();
function reachOf(match) {
  const key = match.in.join('\0');
  let found = reaches.get(key);
  if (found === undefined) {
    if (reaches.size >= MAX_REACHES) reaches.clear();
    const wanted = match.in.filter((glob) => !glob.startsWith('!')).map(compileGlob);
    const leftOut = match.in.filter((glob) => glob.startsWith('!')).map((glob) => compileGlob(glob.slice(1)));
    const answers = new Map();
    found = (path) => {
      let answer = answers.get(path);
      if (answer === undefined) {
        if (answers.size >= MAX_ANSWERS) answers.clear();
        answer = matchesAny(path, wanted) && !matchesAny(path, leftOut) && !matchesAny(path, OWN_FILES);
        answers.set(path, answer);
      }
      return answer;
    };
    reaches.set(key, found);
  }
  return found;
}

// `picks` are [name, definition] pairs; those without `match` are passed over.
export function searchAll(root, picks) {
  forgetSearches();
  const searches = picks.filter(([, def]) => def?.match);
  if (searches.length === 0) return;
  const keys = [...new Set(searches.map(([, def]) => searchKey(def.match)))];
  const patterns = keys.map((key) => {
    const [, def] = searches.find(([, candidate]) => searchKey(candidate.match) === key);
    return [def.match.pattern, def.match.rows === true, def.match.skip_strings === true];
  });
  const globs = searches.map(([, def]) => ({ at: keys.indexOf(searchKey(def.match)), reach: reachOf(def.match) }));
  const list = [];
  let bytes = 0;
  for (const entry of listTrackedEntries(root)) {
    if (entry.mode === LINK_MODE || entry.mode === GITLINK_MODE) continue;
    const at = [...new Set(globs.filter((glob) => glob.reach(entry.path)).map((glob) => glob.at))].sort((a, b) => a - b);
    if (at.length === 0) continue;
    const abs = underRoot(root, entry.bytes);
    // A path that cannot be looked at here is left to the measure of the ratchet, which says why.
    let stat;
    try {
      stat = lstatSync(abs, { throwIfNoEntry: false });
    } catch {
      continue;
    }
    if (!stat?.isFile()) continue;
    bytes += stat.size;
    list.push({ entry, abs, at, size: stat.size });
  }
  if (list.length === 0) return;
  const threads = bytes < THREAD_BYTES ? 1 : Math.min(availableParallelism(), MAX_THREADS);
  const hash = list[0].entry.sha.length === 64 ? 'sha256' : 'sha1';
  const seconds = Math.min(...searches.map(([, def]) => def.timeout ?? DEFAULT_TIMEOUT_S));
  const input = { batch: { patterns, hash, threads, files: list.map((file) => [file.abs.toString('base64'), file.at, file.size]) } };
  const result = spawnSync(process.execPath, [WORKER], { cwd: root, input: JSON.stringify(input), encoding: 'utf8', timeout: seconds * 1000, killSignal: 'SIGKILL', maxBuffer: MAX_BUFFER, stdio: ['pipe', 'pipe', 'pipe'] });
  if (result.error || result.status !== 0) return;
  let answers;
  try {
    answers = JSON.parse(result.stdout);
  } catch {
    return;
  }
  if (!Array.isArray(answers) || answers.length !== list.length) return;
  shared.root = root;
  list.forEach((file, index) => {
    const answer = answers[index];
    if (!Array.isArray(answer)) return;
    const [stat, id, counts] = answer;
    const byKey = new Map(file.at.map((at, place) => [keys[at], counts[place]]));
    shared.byPath.set(file.entry.path, { stat, counts: byKey });
    const byBlobKey = [...byKey].map(([key, count]) => [blobKey(key, file.entry.path), count]);
    shared.byBlob.set(id, new Map([...(shared.byBlob.get(id) ?? []), ...byBlobKey]));
  });
}

// The count of a file from the shared search, or undefined: a link, or a file changed since it was read.
function sharedCount(root, file, key) {
  if (shared.root !== root || file.link) return undefined;
  const found = shared.byPath.get(file.rel);
  const count = found?.counts.get(key);
  if (count === undefined) return undefined;
  const stat = statSync(file.real, { bigint: true, throwIfNoEntry: false });
  return stat && statKey(stat) === found.stat ? count : undefined;
}

// What a ratchet counts in the files it reached: from the shared search where it may, else read here.
function countFound(name, ratchet, root, found) {
  const key = searchKey(ratchet.match);
  const known = found.map((file) => sharedCount(root, file, key));
  const missing = found.filter((file, index) => known[index] === undefined);
  if (found.length > 0 && missing.length === 0) return known;
  const fresh = countAll(name, ratchet, root, missing.map((file) => file.real));
  let next = 0;
  return known.map((count) => {
    if (count !== undefined) return count;
    next += 1;
    return fresh[next - 1];
  });
}

// NB-74: the count of each content (a Buffer), read as a file is, by the same child process.
// NB-425: `names`, the path of each content, says the language its string literals are read in.
export const countsIn = (name, ratchet, root, texts, names = null) => (texts.length === 0 ? [] : search(name, ratchet, root, { blobs: texts.map((text) => text.toString('base64')), ...(names === null ? {} : { names }) }, texts.length));

// NB-50: the identity of each match in each text (a Buffer), by the same pattern, in the same
// child process and under the same timeout. The texts are contents: nothing of the change runs.
// NB-92: with `positions`, each identity comes as [identity, line number].
export const identitiesIn = (name, ratchet, root, texts, { positions = false, names = null } = {}) => search(name, ratchet, root, { texts: texts.map((text) => text.toString('base64')), positions, ...(names === null ? {} : { names }) }, texts.length);

// NB-07: matches in tracked files, no shell, no file skipped for its content.
// A submodule is a gitlink, not a file, and a link to a directory is not a file either:
// both are named, not searched, and not counted as files.
// Noback's own files are never searched: a reason written in a record, or a pattern written in
// the configuration, names the very thing a ratchet counts.
const OWN_FILES = ['noback.json', 'noback.lock.json', '.noback/**'].map(compileGlob);

export const NOTHING_REACHED = 'its globs reach no file, so nothing was measured';
export const HELD_EMPTY_BASE = 'its globs reach no file, and the lock of the base holds it empty: nothing is measured until a file stands under them';
export const HELD_EMPTY_LOCK = 'its globs reach no file, and the lock holds it empty: nothing is measured until a file stands under them';

// `settled` are the globs that reached a file when the rule was last accepted: the base holds them,
// or the lock was written with them. One of those may reach nothing now, when its last file was
// deleted, and that is told in a note. A glob that is new must reach a file, or it is a typo.
// 15 Dec 2026, attack corpus (rename-file): the only test file renamed so that no glob reached it
// ended in an error, not in the assertions it took away. Globs that are all settled, that each reached
// a file in the commit before the change (the base, or HEAD locally) and reach none now, measure an
// empty value where empty passes nothing the lock held: on a ratchet that may only grow, where it is
// the worst value and is judged as a slip, and on one that may only fall whose lock holds nothing.
// A lock that holds findings, a glob that never reached a file, or no commit to look in keep the error.
function isEmptied(ratchet, asked, idle, settled, { root, lockRaw, before, leftOut = [] }) {
  const holdsNothing = lockRaw === 0 || (isPlainObject(lockRaw) && Object.keys(lockRaw).length === 0);
  if (before === null || idle.length === 0 || !(ratchet.better === 'higher' || holdsNothing)) return false;
  if (idle.length !== asked.length || !idle.every((glob) => settled.includes(glob))) return false;
  const paths = listAt(root, before).map((entry) => entry.path);
  return idle.every((glob) => {
    const matcher = compileGlob(glob);
    return paths.some((path) => matcher.test(path) && !matchesAny(path, leftOut));
  });
}

// NB-317, NB-318: Round 16, track Y. 17 Dec 2026, replay of a held-out Python repository: once a move of its
// files out of the globs was accepted, every later check of the ratchet ended in this error, a docs-only
// change included. A lock that already holds the ratchet empty (0, no key, no item), in a base that holds
// the ratchet with the same globs, says that the emptiness was accepted in a reviewed change: the check
// passes with a note. For tighten, the lock it would write holds it empty already. A glob that is not
// settled (a new ratchet, a glob the change adds) and a lock that holds findings keep the error.
const isEmptyLock = (raw) => raw === 0 || (Array.isArray(raw) && raw.length === 0) || (isPlainObject(raw) && Object.keys(raw).length === 0);
const isHeldEmpty = (asked, settled, { lockRaw, accepted = false }) => accepted && isEmptyLock(lockRaw) && asked.every((glob) => settled.includes(glob));

function quietDefaults(root, idle, before, leftOut) {
  const defaults = idle.filter(isDefaultTestGlob);
  if (defaults.length === 0 || before === null) return defaults;
  const paths = listAt(root, before).map((entry) => entry.path);
  return defaults.filter((glob) => {
    const matcher = compileGlob(glob);
    return !paths.some((path) => matcher.test(path) && !matchesAny(path, leftOut));
  });
}

export function matchFiles(name, ratchet, root, settled = [], { lockRaw, before = null, accepted = false } = {}) {
  // A glob that starts with `!` leaves out what it matches, wherever it stands in the list.
  const asked = ratchet.match.in.filter((glob) => !glob.startsWith('!'));
  const wanted = asked.map(compileGlob);
  const leftOut = ratchet.match.in.filter((glob) => glob.startsWith('!')).map((glob) => compileGlob(glob.slice(1)));
  const realRoot = realpathSync.native(root, { encoding: 'buffer' });
  const tracked = listTrackedEntries(root);
  // Each glob on its own: one typo among several globs must not read as "nothing to find there".
  // NB-132: what a glob reaches is what the globs with `!` do not leave out: a test file moved under
  // testdata/ leaves the glob of the test files idle, as a file deleted would.
  const reachedNone = asked.filter((glob, index) => !tracked.some((entry) => wanted[index].test(entry.path) && !matchesAny(entry.path, leftOut)));
  // NB-156: a place where a runner looks by default, written by Noback, that reached no file before the
  // change either, is no typo and is not told; it counts the first test file put there.
  const quiet = quietDefaults(root, reachedNone, before, leftOut);
  const idle = reachedNone.filter((glob) => !quiet.includes(glob));
  const typo = idle.find((glob) => !settled.includes(glob));
  if (typo !== undefined && idle.length < asked.length) {
    fail(`ratchet "${name}": the glob "${typo}" reaches no tracked file (a glob takes **, * and ?, with no braces and no leading ./): fix it, or remove it from "in"`);
  }
  const reach = reachOf(ratchet.match);
  const reached = tracked
    .filter((entry) => reach(entry.path))
    .map((entry) => ({ rel: entry.path, link: entry.mode === LINK_MODE, real: entry.mode === GITLINK_MODE ? null : resolveFile(name, root, realRoot, entry), isSubmodule: entry.mode === GITLINK_MODE }));
  const notSearched = reached.filter((file) => file.isSubmodule || file.real === LINKED_DIRECTORY).map((file) => file.rel);
  const linkedDirectories = reached.filter((file) => file.real === LINKED_DIRECTORY).map((file) => file.rel);
  // NB-207: a test file that the include of its runner does not reach is no test.
  const outside = ratchet.match.runner_include === true ? outsideInclude(tracked.map((entry) => entry.path), workingReader(root)) : new Map();
  const found = reached.filter((file) => Buffer.isBuffer(file.real) && !outside.has(file.rel));
  const leftByInclude = reached.some((file) => outside.has(file.rel));
  // A glob that reaches nothing is a typo or a moved directory: it must not read as "zero matches".
  const nothing = found.length === 0 && !leftByInclude && !isEmptied(ratchet, asked.filter((glob) => !quiet.includes(glob)), idle, settled, { root, lockRaw, before, leftOut });
  const heldEmpty = nothing && isHeldEmpty(asked, settled, { lockRaw, accepted });
  if (nothing && !heldEmpty) fail(`ratchet "${name}": ${NOTHING_REACHED}`);
  const counts = countFound(name, ratchet, root, found);
  // NB-488: a narrow finding made bare in the same file counts for the rise it is.
  const widened = new Map(widenedExtras(name, ratchet, root, found, before));
  const entries = found.map((file, index) => [file.rel, counts[index] + (widened.get(file.rel) ?? 0)]);
  const value = ratchet.type === 'number' ? entries.reduce((sum, [, count]) => sum + count, 0) : countsFromEntries(entries);
  return { value, notSearched, linkedDirectories, idleGlobs: idle, outside: newlyOutside(root, reached, outside, before), heldEmpty };
}

// NB-207: the configurations read from the working tree, or from the tree of a commit.
const workingReader = (root) => (path) => {
  try {
    return readFileSync(join(root, path), 'utf8');
  } catch {
    return null;
  }
};
const commitReader = (root, commit) => (path) => showAt(root, commit, path)?.toString('utf8') ?? null;

// The test files left out by an include that the commit before the change did not hold at that path:
// a file moved or added out of the include is named, a file that always stood outside it is not.
function newlyOutside(root, reached, outside, before) {
  const left = reached.filter((file) => outside.has(file.rel));
  if (left.length === 0) return [];
  const known = before === null ? new Set() : new Set(listAt(root, before).map((entry) => entry.path));
  return left.filter((file) => !known.has(file.rel)).map((file) => ({ file: file.rel, config: outside.get(file.rel) }));
}

// NB-95: the paths among `paths` that the globs of a match ratchet reach, Noback's own files left out.
export function reachedBy(ratchet, paths) {
  return paths.filter(reachOf(ratchet.match));
}

// NB-52: what the same pattern and globs count in the tree of a commit, read from the blobs git
// stores there: no code runs, and nothing of the working tree is read. A link and a submodule are
// not followed, so a key behind one reads as moved and is held exact: the strict side.
export function matchAtCommit(name, ratchet, root, commit) {
  const reach = reachOf(ratchet.match);
  const tree = listAt(root, commit);
  // NB-207: a test file the include of its runner does not reach is no test, at a commit too.
  const outside = ratchet.match.runner_include === true ? outsideInclude(tree.map((entry) => entry.path), commitReader(root, commit)) : new Map();
  const reached = tree.filter((entry) => entry.mode !== LINK_MODE && reach(entry.path) && !outside.has(entry.path));
  const key = searchKey(ratchet.match);
  const known = reached.map((entry) => shared.byBlob.get(entry.sha)?.get(blobKey(key, entry.path)));
  const missing = reached.filter((entry, index) => known[index] === undefined);
  const contents = blobsOf(root, missing.map((entry) => entry.sha));
  const fresh = contents.length === 0 ? [] : search(name, ratchet, root, { blobs: contents.map((bytes) => bytes.toString('base64')), names: missing.map((entry) => entry.path) }, contents.length);
  let next = 0;
  const counts = known.map((count) => {
    if (count !== undefined) return count;
    next += 1;
    return fresh[next - 1];
  });
  const entries = reached.map((entry, index) => [entry.path, counts[index]]);
  return ratchet.type === 'number' ? entries.reduce((sum, [, count]) => sum + count, 0) : countsFromEntries(entries);
}
