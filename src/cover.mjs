import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, posix } from 'node:path';
import { emailOf, verifyRecord } from './deviations.mjs';
import { fail } from './errors.mjs';
import { ratchetFields } from './fields.mjs';
import { repoIdentifier, showAt } from './git.mjs';
import { pathBytes, underRoot } from './paths.mjs';
import { lockEntry } from './state.mjs';
import { canonical, cmp, parseJson } from './util.mjs';

export const ABSENT = 'absent';
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

// NB-33: the digest of a value is the SHA-256 of its canonical JSON (sorted keys, no whitespace).
export const digestValue = (value) => sha256(JSON.stringify(canonical(value)));

// The key of a judge item holds the escaped text of the path; the file is opened by its bytes.
function fileDigest(root, path) {
  const abs = underRoot(root, pathBytes(path));
  if (lstatSync(abs, { throwIfNoEntry: false }) === undefined) return ABSENT;
  return sha256(readFileSync(abs));
}

const JUDGE_PREFIX = 'judge:';
const own = (object, key) => (Object.hasOwn(object, key) ? object[key] : undefined);

// NB-33: what the working tree holds for a covered item; null for items nothing can cover.
export function digestOfItem(item, working, root) {
  if (item === 'approval') return digestValue(working.config.approval);
  if (item === 'judge') return digestValue(working.config.judge);
  if (item.startsWith(JUDGE_PREFIX)) return fileDigest(root, item.slice(JUDGE_PREFIX.length));
  if (item.startsWith('lock:')) {
    const entry = lockEntry(working.lock, item.slice(5));
    return entry === undefined ? ABSENT : digestValue(entry);
  }
  const ratchetName = item.slice(item.indexOf(':') + 1);
  if (item.startsWith('ratchet-removed:') || item.startsWith('ratchet-changed:')) {
    const ratchet = own(working.config.ratchets, ratchetName);
    return ratchet === undefined ? ABSENT : digestValue(ratchetFields(ratchet));
  }
  return null;
}

function baseIds(base) {
  const ids = new Set();
  for (const [path, buffer] of base.deviations.files) {
    if (!path.endsWith('.json')) continue;
    ids.add(basename(path, '.json'));
    try {
      const id = parseJson(buffer.toString('utf8'), path).id;
      if (typeof id === 'string') ids.add(id);
    } catch {
      // a base file that is not a record names no id besides its file name
    }
  }
  return ids;
}

// NB-34, NB-35: a record must be named by its id, its id must be new, and it must belong to this repository.
function splitValid(fresh, base, root) {
  const known = baseIds(base);
  const mine = fresh.length > 0 ? repoIdentifier(root) : null;
  const valid = [];
  const invalid = [];
  for (const entry of fresh) {
    const name = basename(entry.path, '.json');
    if (entry.record.id !== name) {
      invalid.push({ path: entry.path, id: entry.record.id, reason: `its id differs from its file name "${name}"` });
    } else if (known.has(entry.record.id)) {
      invalid.push({ path: entry.path, id: entry.record.id, reason: 'its id already exists in the base' });
    } else if (entry.record.repo !== mine) {
      invalid.push({ path: entry.path, id: entry.record.id, reason: 'it was written for another repository' });
    } else {
      valid.push(entry);
    }
  }
  return { valid, invalid };
}

function signersFile(root, base, directory) {
  const signers = posix.normalize(base.config.approval.signers);
  if (posix.isAbsolute(signers) || signers.split('/').includes('..')) fail(`approval.signers "${signers}" must be inside the repository`);
  const content = showAt(root, base.commit, signers);
  if (content === null) fail(`approval.signers "${signers}" does not exist in the base`);
  const path = join(directory, 'allowed_signers');
  writeFileSync(path, content);
  return path;
}

function signedOnly(root, base, valid) {
  if (valid.length === 0) return [];
  const directory = mkdtempSync(join(tmpdir(), 'noback-'));
  try {
    const signersPath = signersFile(root, base, directory);
    return valid.filter((entry) => verifyRecord({
      recordPath: join(root, entry.path), signersPath, email: emailOf(entry.record.by),
    }));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

// NB-21, NB-23, NB-34: new records that are valid and satisfy the base's approval mode.
export function approvedRecords(root, base, working) {
  const fresh = working.deviations.records.filter((entry) => !base.deviations.files.has(entry.path));
  const { valid, invalid } = splitValid(fresh, base, root);
  const mode = base.config?.approval.mode ?? 'record';
  const ok = mode === 'record' ? valid : signedOnly(root, base, valid);
  return {
    approved: ok.map((entry) => entry.record).sort((a, b) => cmp(a.id, b.id)),
    invalid: invalid.sort((a, b) => cmp(a.path, b.path)),
  };
}

// NB-21, NB-33: covered only by a record that lists the item with the digest the working tree has now.
export function coverLoosenings(loosenings, approved, working, root) {
  return loosenings.map((item) => {
    const digest = item.coverable ? digestOfItem(item.key, working, root) : null;
    const hit = (record) => record.covers.some((entry) => entry.item === item.key && entry.digest === digest);
    const record = digest === null ? undefined : approved.find(hit);
    return { ...item, covered: record !== undefined, covered_by: record ? record.id : null };
  });
}
