// NB-33: what a covered item is made of, as the SHA-256 of its canonical form. `digest` is
// taken from the working tree (what was accepted), `was` from the base (what it replaced).
import { createHash } from 'node:crypto';
import { approversAt } from './approvals.mjs';
import { lstatSync } from 'node:fs';
import { ratchetFields } from './fields.mjs';
import { blobAt, listAt, trackedPaths } from './git.mjs';
import { MOVED_OUT, reachedFiles } from './outside.mjs';
import { gitlinkAt } from './moved.mjs';
import { pathBytes, underRoot } from './paths.mjs';
import { lockEntry } from './state.mjs';
import { storedForm, storedForms } from './stored.mjs';
import { canonical, isPlainObject, sortedUnique } from './util.mjs';

export const ABSENT = 'absent';
const JUDGE_PREFIX = 'judge:';
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const own = (object, key) => (Object.hasOwn(object, key) ? object[key] : undefined);

// The digest of a value is the SHA-256 of its canonical JSON (sorted keys, no whitespace).
export const digestValue = (value) => sha256(JSON.stringify(canonical(value)));

// A lock entry has one digest however it was written: the tool writes a set sorted and leaves out
// a count of zero, a person may not.
const isTextList = (entry) => Array.isArray(entry) && entry.every((item) => typeof item === 'string');
const withoutZero = (entry) => Object.fromEntries(Object.entries(entry).filter(([, count]) => count !== 0));
export function digestLockEntry(entry) {
  if (isTextList(entry)) return digestValue(sortedUnique(entry));
  return digestValue(isPlainObject(entry) ? withoutZero(entry) : entry);
}

// A submodule under a judge glob is the id of its commit, on both sides: the one staged in the
// change, and the one the base holds. Its directory may be empty (a clone without submodules).
const linkDigest = (id) => sha256(`gitlink ${id}\n`);

// The digests of the judge files of this run, taken together: one copy of the index for all of them.
const fileDigests = new Map();
export const forgetFileDigests = () => fileDigests.clear();
const cacheKey = (root, path) => `${root}\0${path}`;
const isOnDisk = (root, path) => lstatSync(underRoot(root, pathBytes(path)), { throwIfNoEntry: false }) !== undefined;

export function prepareFileDigests(root, items) {
  const paths = items.filter((item) => item.startsWith(JUDGE_PREFIX)).map((item) => item.slice(JUDGE_PREFIX.length))
    .filter((path) => !fileDigests.has(cacheKey(root, path)) && gitlinkAt(root, path) === undefined && isOnDisk(root, path));
  const forms = storedForms(root, paths.map(pathBytes));
  paths.forEach((path, index) => fileDigests.set(cacheKey(root, path), sha256(forms[index])));
}

// The key of a judge item holds the escaped text of the path; the file is opened by its bytes.
function fileDigest(root, path) {
  const link = gitlinkAt(root, path);
  if (link !== undefined) return linkDigest(link);
  if (fileDigests.has(cacheKey(root, path))) return fileDigests.get(cacheKey(root, path));
  if (!isOnDisk(root, path)) return ABSENT;
  // As git stores it, so that the digest is the same on a machine that converts line endings.
  return sha256(storedForm(root, pathBytes(path)));
}

const treeCache = new WeakMap();
function baseFileDigest(root, base, path) {
  if (!treeCache.has(base)) treeCache.set(base, listAt(root, base.commit, undefined, { links: true }));
  const wanted = pathBytes(path);
  const found = treeCache.get(base).find((entry) => entry.bytes.equals(wanted));
  if (found === undefined) return ABSENT;
  return found.link ? linkDigest(found.sha) : sha256(blobAt(root, found.sha));
}

// One reading of an item from one side: `lock` and `config` are those of the side, `file` reads a judge file.
function readItem(item, { lock, config }, file, approvers, paths) {
  if (item === 'approval') return digestValue(config.approval);
  // NB-44: the logins, sorted and in lower case: a comment or the order of the lines decides nothing.
  if (item === 'approvers') return digestValue(approvers());
  if (item === 'judge') return digestValue(config.judge);
  if (item.startsWith(JUDGE_PREFIX)) return file(item.slice(JUDGE_PREFIX.length));
  if (item.startsWith('lock:')) {
    const entry = lockEntry(lock, item.slice(5));
    return entry === undefined ? ABSENT : digestLockEntry(entry);
  }
  // NB-315: a move out of the globs binds the files the ratchet reaches on that side.
  if (item.startsWith(MOVED_OUT)) {
    const files = reachedFiles(own(config.ratchets, item.slice(MOVED_OUT.length)), paths());
    return files === null ? ABSENT : digestValue(files);
  }
  if (item.startsWith('ratchet-removed:') || item.startsWith('ratchet-changed:')) {
    const ratchet = own(config.ratchets, item.slice(item.indexOf(':') + 1));
    return ratchet === undefined ? ABSENT : digestValue(ratchetFields(ratchet));
  }
  return null;
}

// What the working tree holds for a covered item; null for items nothing can cover.
export const digestOfItem = (item, working, root) => readItem(item, working, (path) => fileDigest(root, path), () => approversAt(root, working), () => trackedPaths(root));

// What the base holds for the same item: what a decision about it replaced.
export const wasOfItem = (item, base, root) => readItem(item, base, (path) => baseFileDigest(root, base, path), () => approversAt(root, base), () => listAt(root, base.commit).map((entry) => entry.path));
