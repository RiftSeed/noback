import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG_FILE, LOCK_FILE, emptyLock, parseConfig, parseLock } from './config.mjs';
import { loadBaseDeviations, loadWorkingDeviations } from './deviations.mjs';
import { fail } from './errors.mjs';
import { changedFields } from './fields.mjs';
import { globToRegex, matchesAny } from './glob.mjs';
import { changedSince, mergeBase, showAt } from './git.mjs';
import { loadConfig, loadLock, lockEntry } from './state.mjs';
import { cmp, deepEqual, sortedUnique } from './util.mjs';
import { checkValue, normalizeValue, worsening } from './values.mjs';

export function loadWorkingState(root) {
  return { config: loadConfig(root), lock: loadLock(root), deviations: loadWorkingDeviations(root) };
}

// SW-15: configuration, lock and deviations come from the merge base.
export function loadBaseState(root, ref) {
  const commit = mergeBase(root, ref);
  const configFile = showAt(root, commit, CONFIG_FILE);
  const lockFile = showAt(root, commit, LOCK_FILE);
  const config = configFile ? parseConfig(configFile.toString('utf8'), `${CONFIG_FILE} at base`) : null;
  const lock = lockFile ? parseLock(lockFile.toString('utf8'), `${LOCK_FILE} at base`) : emptyLock();
  // SW-17: a base wire without a base lock entry has nothing to be held to.
  for (const name of Object.keys(config?.wires ?? {})) {
    if (lockEntry(lock, name) === undefined) fail(`wire "${name}": no lock entry in the base (run safetywire tighten there)`);
  }
  return { commit, config, lock, deviations: loadBaseDeviations(root, commit) };
}

export function resolveBaseRef(option, env) {
  if (option !== undefined) {
    if (option === '') fail('--base needs a ref');
    return option;
  }
  const fromActions = env.GITHUB_BASE_REF;
  return fromActions ? `origin/${fromActions}` : null;
}

const loosening = (key, message, coverable = true) => ({ key, message, coverable });
const own = (object, key) => (Object.hasOwn(object, key) ? object[key] : undefined);
function lockLoosening(name, wire, baseLock, workLock) {
  const before = lockEntry(baseLock, name);
  if (before === undefined || checkValue(wire.type, before) !== null) return null;
  const after = lockEntry(workLock, name);
  if (after === undefined) return loosening(`lock:${name}`, `the lock entry of "${name}" was removed`);
  if (checkValue(wire.type, after) !== null) return loosening(`lock:${name}`, `the lock entry of "${name}" is not a ${wire.type} value`);
  const worse = worsening(wire.type, wire.better, normalizeValue(wire.type, after, name), normalizeValue(wire.type, before, name));
  if (worse.length === 0) return null;
  return loosening(`lock:${name}`, 'the lock entry is weaker than in the base');
}

function wireLoosenings(base, working) {
  const found = [];
  for (const name of Object.keys(base.config.wires)) {
    const before = base.config.wires[name];
    const after = own(working.config.wires, name);
    if (after === undefined) {
      found.push(loosening(`wire-removed:${name}`, `wire "${name}" was removed from ${CONFIG_FILE}`));
      continue;
    }
    const fields = changedFields(before, after);
    if (fields.length > 0) found.push(loosening(`wire-changed:${name}`, `wire "${name}" changed: ${fields.join(', ')}`));
    const weaker = lockLoosening(name, before, base.lock, working.lock);
    if (weaker) found.push(weaker);
  }
  return found;
}

function settingLoosenings(base, working) {
  const found = [];
  if (!deepEqual(base.config.approval, working.config.approval)) found.push(loosening('approval', 'the approval setting changed'));
  if (!deepEqual(base.config.judge, working.config.judge)) found.push(loosening('judge', 'the judge globs changed'));
  return found;
}

function judgeFileLoosenings(root, base) {
  const regexes = base.config.judge.map(globToRegex);
  if (regexes.length === 0) return [];
  const paths = changedSince(root, base.commit).filter((path) => matchesAny(path, regexes));
  return paths.map((path) => {
    const inBase = showAt(root, base.commit, path) !== null;
    const inTree = existsSync(join(root, path));
    const what = !inBase ? 'added' : !inTree ? 'deleted' : 'changed';
    return loosening(`judge:${path}`, `judge file ${what}: ${path}`);
  });
}

// SW-18: a record of the base may never change, and nothing can cover that.
function alteredRecords(root, base, working) {
  const found = [];
  for (const [path, before] of base.deviations.files) {
    const after = working.deviations.files.get(path);
    if (after === undefined || !before.equals(after)) {
      const what = after === undefined ? 'deleted' : 'changed';
      found.push(loosening(`deviation-altered:${path}`, `${path} is in the base and was ${what}; deviation records are append-only`, false));
    }
  }
  return found;
}

// SW-17
export function detectLoosenings(root, base, working) {
  const fromConfig = base.config ? [
    ...wireLoosenings(base, working), ...settingLoosenings(base, working), ...judgeFileLoosenings(root, base),
  ] : [];
  return [...fromConfig, ...alteredRecords(root, base, working)].sort((a, b) => cmp(a.key, b.key));
}

function pickBaseWire(name, base, working, covered) {
  const before = base.config.wires[name];
  const after = own(working.config.wires, name);
  if (after === undefined && covered.has(`wire-removed:${name}`)) return null;
  const useWorking = after !== undefined && covered.has(`wire-changed:${name}`);
  const def = useWorking ? after : { ...before, why: after?.why ?? before.why, refs: after?.refs ?? before.refs };
  const preferWorking = useWorking || covered.has(`lock:${name}`);
  const fromBase = lockEntry(base.lock, name);
  const fromTree = lockEntry(working.lock, name);
  return { name, def, lockRaw: preferWorking ? (fromTree ?? fromBase) : fromBase };
}

// Which definition and lock judge each wire. SW-16: a new wire is judged by the working tree.
export function judgedWires(working, base, loosenings) {
  const names = sortedUnique([...Object.keys(working.config.wires), ...Object.keys(base?.config?.wires ?? {})]);
  const covered = new Set(loosenings.filter((item) => item.covered).map((item) => item.key));
  const picks = names.map((name) => {
    if (base?.config && Object.hasOwn(base.config.wires, name)) return pickBaseWire(name, base, working, covered);
    return { name, def: working.config.wires[name], lockRaw: lockEntry(working.lock, name) };
  });
  return picks.filter((pick) => pick !== null);
}
