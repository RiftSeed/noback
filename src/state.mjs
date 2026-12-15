import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG_FILE, LOCK_FILE, emptyLock, parseConfig, parseLock } from './config.mjs';
import { fail } from './errors.mjs';
import { stringify } from './util.mjs';

export function readOptional(root, rel) {
  const path = join(root, rel);
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

// NB-40: two changes that both tightened the lock meet in a merge conflict, and the file is no longer JSON.
const CONFLICT = /^(?:<{7}|={7}|>{7})(?: |$)/m;

export function loadConfig(root) {
  const text = readOptional(root, CONFIG_FILE);
  if (text === null) fail(`${CONFIG_FILE} not found (run noback init)`);
  // Unlike the lock, no command can write this file again: which rules stay is for a person to say.
  if (CONFLICT.test(text)) fail(`${CONFIG_FILE} holds merge conflict markers: resolve the conflict by hand, the rules of both sides are decisions`);
  return parseConfig(text);
}

export function loadLock(root) {
  const text = readOptional(root, LOCK_FILE);
  if (text === null) return emptyLock();
  if (CONFLICT.test(text)) {
    fail(`${LOCK_FILE} holds a merge conflict: take the file of the base branch, the one this change is judged by (git checkout <base branch> -- ${LOCK_FILE}), then run noback tighten; or, while the merge is in progress, run noback merge-lock --resolve, which also writes the records of this branch again`);
  }
  return parseLock(text);
}

export const lockEntry = (lock, name) => (Object.hasOwn(lock.ratchets, name) ? lock.ratchets[name] : undefined);

export function writeLock(root, ratchets) {
  writeFileSync(join(root, LOCK_FILE), stringify({ version: 1, ratchets }));
}
