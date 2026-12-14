// NB-33: what a covered item is made of, as the SHA-256 of its canonical form. `digest` is
// taken from the working tree (what was accepted), `was` from the base (what it replaced).
import { createHash } from 'node:crypto';
import { lstatSync } from 'node:fs';
import { ratchetFields } from './fields.mjs';
import { blobAt, listAt } from './git.mjs';
import { pathBytes, underRoot } from './paths.mjs';
import { lockEntry } from './state.mjs';
import { storedForm } from './stored.mjs';
import { canonical, sortedUnique } from './util.mjs';

export const ABSENT = 'absent';
const JUDGE_PREFIX = 'judge:';
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const own = (object, key) => (Object.hasOwn(object, key) ? object[key] : undefined);

// The digest of a value is the SHA-256 of its canonical JSON (sorted keys, no whitespace).
export const digestValue = (value) => sha256(JSON.stringify(canonical(value)));

// A lock entry that is a set has one digest whatever order it was written in: the tool writes it
// sorted, a person may not.
const isTextList = (entry) => Array.isArray(entry) && entry.every((item) => typeof item === 'string');
export const digestLockEntry = (entry) => digestValue(isTextList(entry) ? sortedUnique(entry) : entry);

// The key of a judge item holds the escaped text of the path; the file is opened by its bytes.
function fileDigest(root, path) {
  const abs = underRoot(root, pathBytes(path));
  if (lstatSync(abs, { throwIfNoEntry: false }) === undefined) return ABSENT;
  // As git stores it, so that the digest is the same on a machine that converts line endings.
  return sha256(storedForm(root, pathBytes(path)));
}

const treeCache = new WeakMap();
function baseFileDigest(root, base, path) {
  if (!treeCache.has(base)) treeCache.set(base, listAt(root, base.commit));
  const wanted = pathBytes(path);
  const found = treeCache.get(base).find((entry) => entry.bytes.equals(wanted));
  return found === undefined ? ABSENT : sha256(blobAt(root, found.sha));
}

// One reading of an item from one side: `lock` and `config` are those of the side, `file` reads a judge file.
function readItem(item, { lock, config }, file) {
  if (item === 'approval') return digestValue(config.approval);
  if (item === 'judge') return digestValue(config.judge);
  if (item.startsWith(JUDGE_PREFIX)) return file(item.slice(JUDGE_PREFIX.length));
  if (item.startsWith('lock:')) {
    const entry = lockEntry(lock, item.slice(5));
    return entry === undefined ? ABSENT : digestLockEntry(entry);
  }
  if (item.startsWith('ratchet-removed:') || item.startsWith('ratchet-changed:')) {
    const ratchet = own(config.ratchets, item.slice(item.indexOf(':') + 1));
    return ratchet === undefined ? ABSENT : digestValue(ratchetFields(ratchet));
  }
  return null;
}

// What the working tree holds for a covered item; null for items nothing can cover.
export const digestOfItem = (item, working, root) => readItem(item, working, (path) => fileDigest(root, path));

// What the base holds for the same item: what a decision about it replaced.
export const wasOfItem = (item, base, root) => readItem(item, base, (path) => baseFileDigest(root, base, path));
