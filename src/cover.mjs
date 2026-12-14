import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { signersPath } from './config.mjs';
import { emailOf, verifyRecord } from './deviations.mjs';
import { fail } from './errors.mjs';
import { digestLockEntry, digestOfItem, prepareFileDigests, wasOfItem } from './digest.mjs';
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
const DAY_MS = 86400000;
const dayAfter = (date) => new Date(Date.parse(`${date}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);

const sameValue = (a, b) => a !== null && b !== null && digestLockEntry(a) === digestLockEntry(b);

// NB-22, NB-34: what a new record says must be what it does. A renewal names a record with an end
// date on its ratchet, one that exists: a name left free could be taken later by a record that
// would then be renewed before it was written. A record with an end date states the value that is
// due back, so its `from` and `to` are the values its cover replaced and accepted; a renewal starts
// from the value the renewed record started from. Returns the reason it is refused, or null.
function unboundReason(record, all) {
  if (record.ratchet === null) return null;
  const renewed = record.renews === null ? null
    : all.find((other) => other.id === record.renews && other.id !== record.id && other.ratchet === record.ratchet && other.until !== null);
  if (renewed === undefined) return `it renews ${record.renews}, which is no record with an end date on the same ratchet`;
  if (record.until === null) return null;
  const cover = record.covers.find((entry) => entry.item === `lock:${record.ratchet}`);
  if (cover === undefined) return `it has an end date and does not cover the lock entry of "${record.ratchet}"`;
  if (record.to === null || digestLockEntry(record.to) !== cover.digest) return 'its "to" is not the value it accepted';
  if (renewed !== null) return sameValue(record.from, renewed.from) ? null : `its "from" is not the value ${renewed.id} started from`;
  return record.from !== null && digestLockEntry(record.from) === cover.was ? null : 'its "from" is not the value it replaced';
}

function splitValid(fresh, base, root, today, all) {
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
    } else if (entry.record.at.slice(0, 10) > dayAfter(today)) {
      // One day of slack, for a clock that runs a little ahead.
      invalid.push({ path: entry.path, id: entry.record.id, reason: `its date ${entry.record.at.slice(0, 10)} is in the future` });
    } else if (unboundReason(entry.record, all) !== null) {
      invalid.push({ path: entry.path, id: entry.record.id, reason: unboundReason(entry.record, all) });
    } else {
      valid.push(entry);
    }
  }
  return { valid, invalid };
}

function signersFile(root, base, directory) {
  const signers = signersPath(base.config.approval);
  const content = showAt(root, base.commit, signers);
  if (content === null) fail(`approval.signers "${signers}" does not exist in the base`);
  const path = join(directory, 'allowed_signers');
  writeFileSync(path, content);
  return path;
}

function signedOnly(root, base, valid, files) {
  if (valid.length === 0) return [];
  const directory = mkdtempSync(join(tmpdir(), 'noback-'));
  try {
    const signersPath = signersFile(root, base, directory);
    return valid.filter((entry) => verifyRecord({
      record: files.get(entry.path), signature: files.get(`${entry.path}.sig`), signersPath, email: emailOf(entry.record.by), directory,
    }));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

// NB-21, NB-23, NB-34: new records that are valid and satisfy the base's approval mode.
export function approvedRecords(root, base, working, today) {
  const fresh = working.deviations.records.filter((entry) => !base.deviations.files.has(entry.path));
  const { valid, invalid } = splitValid(fresh, base, root, today, working.deviations.records.map((entry) => entry.record));
  const mode = base.config?.approval.mode ?? 'record';
  const ok = mode === 'record' ? valid : signedOnly(root, base, valid, working.deviations.files);
  // NB-23: a record that fails the signature is named, with the way to sign it.
  const unsigned = valid.filter((entry) => !ok.includes(entry)).map((entry) => ({
    path: entry.path, id: entry.record.id, reason: `it has no valid signature by a key listed in ${base.config.approval.signers} at the base (sign it: ssh-keygen -Y sign -f <key> -n noback ${entry.path})`,
  }));
  return {
    approved: ok.map((entry) => entry.record).sort((a, b) => cmp(a.id, b.id)),
    invalid: [...invalid, ...unsigned].sort((a, b) => cmp(a.path, b.path)),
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

// The records that lead, one decision after the other, from what the base holds to what the
// working tree holds: each one starts where the one before ended. Null when no such path exists.
function chainOf(approved, key, was, digest) {
  const steps = approved.flatMap((record) => record.covers.filter((entry) => entry.item === key).map((entry) => ({ id: record.id, ...entry })));
  const reached = new Map([[was, []]]);
  const queue = [was];
  while (queue.length > 0) {
    const at = queue.shift();
    for (const step of steps.filter((candidate) => candidate.was === at && !reached.has(candidate.digest))) {
      reached.set(step.digest, [...reached.get(at), step.id]);
      queue.push(step.digest);
    }
  }
  const path = reached.get(digest);
  return path !== undefined && path.length > 0 ? path : null;
}

// NB-21, NB-33: covered by a record that lists the item with the `was` the base has now and the
// `digest` the working tree has now, or by new records that lead from one to the other in steps
// (a decision taken twice on one branch). A record that lists the item and is on no such path is
// named in `refused`.
export function coverLoosenings(loosenings, approved, working, root, base) {
  prepareFileDigests(root, loosenings.filter((item) => item.coverable).map((item) => item.key));
  return loosenings.map((item) => {
    if (!item.coverable) return { ...item, covered: false, covered_by: null, records: [], refused: [] };
    const digest = digestOfItem(item.key, working, root);
    const was = wasOfItem(item.key, base, root);
    const chain = chainOf(approved, item.key, was, digest);
    if (chain !== null) return { ...item, covered: true, covered_by: chain.at(-1), records: chain, refused: [] };
    const views = approved.map((record) => ({ id: record.id, ...standing(record, item.key, was, digest) }));
    const refused = views.filter((view) => view.state === 'stale').map(({ id, reason }) => ({ id, reason }));
    return { ...item, covered: false, covered_by: null, records: [], refused };
  });
}
