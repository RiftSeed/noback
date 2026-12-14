import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG_FILE, LOCK_FILE, emptyLock, parseConfig, parseLock } from './config.mjs';
import { fail } from './errors.mjs';
import { stringify } from './util.mjs';

export function readOptional(root, rel) {
  const path = join(root, rel);
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

export function loadConfig(root) {
  const text = readOptional(root, CONFIG_FILE);
  if (text === null) fail(`${CONFIG_FILE} not found (run noback init)`);
  return parseConfig(text);
}

// NB-40: two changes that both tightened the lock meet in a merge conflict, and the file is no longer JSON.
const CONFLICT = /^(?:<{7}|={7}|>{7})(?: |$)/m;

export function loadLock(root) {
  const text = readOptional(root, LOCK_FILE);
  if (text === null) return emptyLock();
  if (CONFLICT.test(text)) {
    fail(`${LOCK_FILE} holds a merge conflict: take the file of the branch you are merging into (git checkout <that branch> -- ${LOCK_FILE}), then run noback tighten`);
  }
  return parseLock(text);
}

export const lockEntry = (lock, name) => (Object.hasOwn(lock.ratchets, name) ? lock.ratchets[name] : undefined);

export function writeLock(root, ratchets) {
  writeFileSync(join(root, LOCK_FILE), stringify({ version: 1, ratchets }));
}
