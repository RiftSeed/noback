import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, posix } from 'node:path';
import { emailOf, verifyRecord } from './deviations.mjs';
import { fail } from './errors.mjs';
import { digestOfItem, wasOfItem } from './digest.mjs';
import { repoRoots, showAt } from './git.mjs';
import { cmp, parseJson } from './util.mjs';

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

// NB-34, NB-35: a record must be named by its id, its id must be new, and it must belong to this
// repository: its `repo` is a first commit of the base, so history the change adds cannot vouch for it.
function splitValid(fresh, base, root) {
  const known = baseIds(base);
  const mine = fresh.length > 0 ? repoRoots(root, base.commit) : [];
  const valid = [];
  const invalid = [];
  for (const entry of fresh) {
    const name = basename(entry.path, '.json');
    if (entry.record.id !== name) {
      invalid.push({ path: entry.path, id: entry.record.id, reason: `its id differs from its file name "${name}"` });
    } else if (known.has(entry.record.id)) {
      invalid.push({ path: entry.path, id: entry.record.id, reason: 'its id already exists in the base' });
    } else if (!mine.includes(entry.record.repo)) {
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

const STALE_WAS = 'the base no longer holds what this record replaced';
const STALE_DIGEST = 'the working tree no longer holds what this record accepted';

// What a record says about an item: it does not list it, it covers it, or it lists it and is stale.
function standing(record, key, was, digest) {
  const entry = record.covers.find((candidate) => candidate.item === key);
  if (entry === undefined) return { state: 'unlisted' };
  if (entry.was !== was) return { state: 'stale', reason: STALE_WAS };
  if (entry.digest !== digest) return { state: 'stale', reason: STALE_DIGEST };
  return { state: 'covers' };
}

// NB-21, NB-33: covered only by a record that lists the item with the `was` the base has now and
// the `digest` the working tree has now. A record that lists it but is stale is named in `refused`.
export function coverLoosenings(loosenings, approved, working, root, base) {
  return loosenings.map((item) => {
    if (!item.coverable) return { ...item, covered: false, covered_by: null, refused: [] };
    const digest = digestOfItem(item.key, working, root);
    const was = wasOfItem(item.key, base, root);
    const views = approved.map((record) => ({ id: record.id, ...standing(record, item.key, was, digest) }));
    const covering = views.find((view) => view.state === 'covers');
    const refused = covering ? [] : views.filter((view) => view.state === 'stale').map(({ id, reason }) => ({ id, reason }));
    return { ...item, covered: covering !== undefined, covered_by: covering?.id ?? null, refused };
  });
}
