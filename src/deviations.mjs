import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DEVIATIONS_DIR, onlyKeys, requireObject } from './config.mjs';
import { fail } from './errors.mjs';
import { blobAt, listAt } from './git.mjs';
import { pathText } from './paths.mjs';
import { storedForms } from './stored.mjs';
import { cmp, isPlainObject, parseJson, stringify } from './util.mjs';

const FIELDS = ['id', 'repo', 'covers', 'ratchet', 'from', 'to', 'why', 'refs', 'by', 'at', 'until'];
// Fields a record may leave out: a record without them was written before they existed.
// `version` is then 1, `renews` is null, and `values` is not stated.
const LATER_FIELDS = ['version', 'renews', 'values'];
export const RECORD_VERSION = 1;
const LOCK_PREFIX = 'lock:';
// `from` and `to` hold the whole values, or only what the decision changed (see onlyChanged).
export const WHOLE = 'whole';
export const CHANGED = 'changed';
const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;
const isTimestamp = (text) => typeof text === 'string' && AT.test(text) && isDateText(text.slice(0, 10)) && Number.isFinite(Date.parse(text));
const NAMESPACE = 'noback';
export const MIN_WHY = 10;

export function isDateText(text) {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const time = Date.parse(`${text}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === text;
}

const isText = (value) => typeof value === 'string' && value.trim() !== '';
const isCover = (entry) => {
  if (!isPlainObject(entry) || Object.keys(entry).sort().join() !== 'digest,item,was') return false;
  return isText(entry.item) && isText(entry.was) && isText(entry.digest);
};

// NB-34: a record says one thing. On a ratchet it covers the lock entry of that ratchet and
// nothing else; on the judge it covers no lock entry and has no end date, since no value is due
// back. No item is named twice: the entry that is checked is then the entry that covers.
function assertCovers(raw, label) {
  const items = raw.covers.map((entry) => entry.item);
  if (new Set(items).size !== items.length) fail(`${label}: "covers" names an item more than once`);
  if (raw.ratchet === null) {
    if (items.some((item) => item.startsWith(LOCK_PREFIX))) fail(`${label}: a record on the judge covers no lock entry`);
    if (raw.until !== null) fail(`${label}: a record on the judge has no end date`);
  } else if (items.length !== 1 || items[0] !== `${LOCK_PREFIX}${raw.ratchet}`) {
    fail(`${label}: a record on the ratchet "${raw.ratchet}" covers its lock entry (${LOCK_PREFIX}${raw.ratchet}) and nothing else`);
  }
}

export function validateRecord(raw, label) {
  requireObject(raw, label);
  onlyKeys(raw, [...FIELDS, ...LATER_FIELDS], label);
  if ('version' in raw && raw.version !== RECORD_VERSION) {
    fail(`${label}: "version" is ${JSON.stringify(raw.version)}, and this noback reads version ${RECORD_VERSION}: use a newer noback`);
  }
  for (const field of FIELDS) {
    if (!(field in raw)) fail(`${label}: missing field "${field}"`);
  }
  if (!isText(raw.id)) fail(`${label}: "id" must be a non-empty string`);
  if (!isText(raw.repo)) fail(`${label}: "repo" must be a non-empty string`);
  if (!Array.isArray(raw.covers) || !raw.covers.every(isCover)) {
    fail(`${label}: "covers" must be an array of { item, was, digest } entries`);
  }
  if (raw.ratchet !== null && !isText(raw.ratchet)) fail(`${label}: "ratchet" must be a string or null`);
  assertCovers(raw, label);
  if (!isText(raw.why) || raw.why.trim().length < MIN_WHY) fail(`${label}: "why" is too short`);
  if (!Array.isArray(raw.refs) || !raw.refs.every((ref) => typeof ref === 'string')) fail(`${label}: "refs" must be an array`);
  if (!isText(raw.by)) fail(`${label}: "by" must be a non-empty string`);
  if (!isTimestamp(raw.at)) fail(`${label}: "at" must be a UTC timestamp like 2026-01-31T12:00:00.000Z`);
  if (raw.until !== null && !isDateText(raw.until)) fail(`${label}: "until" must be YYYY-MM-DD or null`);
  const renews = raw.renews ?? null;
  if (renews !== null && (!isText(renews) || raw.ratchet === null)) fail(`${label}: "renews" must be the id of a record on the same ratchet, or null`);
  const values = raw.values ?? null;
  if (values !== null && values !== WHOLE && values !== CHANGED) fail(`${label}: "values" must be "${WHOLE}", "${CHANGED}" or null`);
  // NB-22: the value to return to must be there whole on the day the deviation lapses.
  if (values === CHANGED && raw.until !== null) fail(`${label}: a record with an end date keeps whole values`);
  return { ...raw, renews, values };
}

const slash = (name) => `${DEVIATIONS_DIR}/${name}`;

// Files of the working tree: path -> Buffer, plus the parsed records.
export function loadWorkingDeviations(root) {
  const dir = join(root, DEVIATIONS_DIR);
  if (!existsSync(dir)) return { files: new Map(), records: [] };
  // Names as bytes, like every other path (NB-07): a record file may have a name that is not UTF-8.
  const found = readdirSync(Buffer.from(dir), { withFileTypes: true, encoding: 'buffer' }).filter((e) => e.isFile()).map((e) => e.name);
  // As git stores them (see stored.mjs): a checkout that converts line endings alters no record.
  const prefix = Buffer.from(`${DEVIATIONS_DIR}/`);
  const contents = storedForms(root, found.map((bytes) => Buffer.concat([prefix, bytes])));
  const named = found.map((bytes, index) => [slash(pathText(bytes)), contents[index]]);
  const files = new Map(named.sort((a, b) => cmp(a[0], b[0])));
  const records = [...files]
    .filter(([path]) => path.endsWith('.json'))
    .map(([path, buffer]) => ({ path, record: validateRecord(parseJson(buffer.toString('utf8'), path), path) }));
  return { files, records };
}

export function loadBaseDeviations(root, commit) {
  const entries = listAt(root, commit, DEVIATIONS_DIR).sort((a, b) => cmp(a.path, b.path));
  return { files: new Map(entries.map((entry) => [entry.path, blobAt(root, entry.sha)])) };
}

export const isExpired = (record, today) => record.until !== null && record.until < today;

const slugOf = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'judge';

export function createRecord({ repo, covers, ratchet, from, to, why, refs, by, at, until, renews = null, values = null }) {
  const digest = createHash('sha256').update(JSON.stringify([covers, ratchet, from, to, why, by, at])).digest('hex');
  const stamp = at.slice(0, 10).replaceAll('-', '');
  const id = `${stamp}-${slugOf(ratchet ?? 'judge')}-${digest.slice(0, 8)}`;
  return { version: RECORD_VERSION, id, repo, covers, ratchet, from, to, values, why, refs, by, at, until, renews };
}

// Returns the repository-relative path. Never overwrites a record.
export function writeRecord(root, record) {
  const rel = slash(`${record.id}.json`);
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), stringify(record), { flag: 'wx' });
  return rel;
}

function keygen(args, input) {
  const result = spawnSync('ssh-keygen', args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  if (result.error) fail(`cannot run ssh-keygen: ${result.error.message}`);
  return result;
}

// NB-23: writes <record>.sig next to the record.
export function signRecord(recordPath, keyPath) {
  const result = keygen(['-Y', 'sign', '-f', keyPath, '-n', NAMESPACE, recordPath], undefined);
  if (result.status !== 0) fail(`ssh-keygen could not sign: ${result.stderr.trim().split('\n')[0]}`);
}

export const emailOf = (by) => /<([^<>]+)>\s*$/.exec(by)?.[1] ?? by.trim();

// `record` and `signature` are the bytes git stores for the two files; `directory` is a scratch place.
export function verifyRecord({ record, signature, signersPath, email, directory }) {
  if (signature === undefined || email === '') return false;
  const sigPath = join(directory, 'record.sig');
  writeFileSync(sigPath, signature);
  const args = ['-Y', 'verify', '-f', signersPath, '-I', email, '-n', NAMESPACE, '-s', sigPath];
  return keygen(args, record).status === 0;
}
