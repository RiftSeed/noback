import { existsSync } from 'node:fs';
import { posix } from 'node:path';
import { CONFIG_FILE, DEVIATIONS_DIR, LOCK_FILE, emptyLock, parseConfig, parseLock, signersPath } from './config.mjs';
import { loadBaseDeviations, loadWorkingDeviations } from './deviations.mjs';
import { fail } from './errors.mjs';
import { changedFields } from './fields.mjs';
import { compileGlob, matchesAny } from './glob.mjs';
import { changedSince, isAncestorOfHead, isShallow, listAt, listTrackedEntries, resolveCommit, showAt, trackedPaths } from './git.mjs';
import { gitlinkAt, goneKeys, hasFileKeys } from './moved.mjs';
import { underRoot } from './paths.mjs';
import { loadConfig, loadLock, lockEntry } from './state.mjs';
import { cmp, deepEqual, sortedUnique } from './util.mjs';
import { checkValue, normalizeValue, worsening } from './values.mjs';

const REGULAR = new Set(['100644', '100755']);

// NB-17: the files Noback is judged by are plain files where the next check looks for them. A link
// in the place of the rules or of the lock, a folder or a link among the records, or a file there
// that is no record, would pass here and then stop every later check, or sit there for good.
export function assertOwnFiles(root) {
  const entries = listTrackedEntries(root);
  const tracked = new Set(entries.map((entry) => entry.path));
  for (const { path, mode } of entries) {
    // The folder of the records, or the one above it, tracked as one entry: a file, a link, or a submodule.
    if (DEVIATIONS_DIR === path || DEVIATIONS_DIR.startsWith(`${path}/`)) fail(`${path} is tracked as a file, a link or a submodule, not as a folder: the next check would find no record there`);
    const isOwn = path === CONFIG_FILE || path === LOCK_FILE;
    if (!isOwn && !path.startsWith(`${DEVIATIONS_DIR}/`)) continue;
    if (!REGULAR.has(mode)) fail(`${path} is tracked as a link, not as a file: the next check could not read it`);
    if (isOwn) continue;
    const name = path.slice(DEVIATIONS_DIR.length + 1);
    if (name.includes('/')) fail(`${path}: a record stands directly in ${DEVIATIONS_DIR}, not in a folder under it`);
    if (!name.endsWith('.json') && !name.endsWith('.json.sig')) fail(`${path} is neither a record (.json) nor its signature (.json.sig): nothing in ${DEVIATIONS_DIR} can be removed later, so remove it now`);
    if (name.endsWith('.json.sig') && !tracked.has(path.slice(0, -4))) fail(`${path} is a signature with no record: nothing in ${DEVIATIONS_DIR} can be removed later, so remove it now, or git add the record beside it`);
  }
}

export function loadWorkingState(root) {
  return { config: loadConfig(root), lock: loadLock(root), deviations: loadWorkingDeviations(root) };
}

// NB-15: configuration, lock and deviations come from the commit the ref names, which must be
// an ancestor of HEAD: judging from a merge base would let a branch that is behind be judged by old rules.
export function loadBaseState(root, base) {
  const { ref, exact } = base;
  const commit = resolveCommit(root, ref, { exact });
  if (!isAncestorOfHead(root, commit)) {
    const shallow = isShallow(root) ? ' (this clone is shallow, so the history that would tell is missing: clone the full history)' : '';
    fail(`the base "${ref}" is not an ancestor of HEAD: the branch is behind its base (merge the base first), or its history was rewritten (pass the commit the branch now starts from)${shallow}`);
  }
  const configFile = showAt(root, commit, CONFIG_FILE);
  const lockFile = showAt(root, commit, LOCK_FILE);
  const config = configFile ? parseConfig(configFile.toString('utf8'), `${CONFIG_FILE} at base`) : null;
  const lock = lockFile ? parseLock(lockFile.toString('utf8'), `${LOCK_FILE} at base`) : emptyLock();
  // NB-17: a base ratchet without a base lock entry has nothing to be held to.
  for (const name of Object.keys(config?.ratchets ?? {})) {
    if (lockEntry(lock, name) === undefined) fail(`ratchet "${name}": no lock entry in the base (run noback tighten there)`);
  }
  return { commit, config, lock, deviations: loadBaseDeviations(root, commit) };
}

// NB-17: a judge glob that reaches no tracked file is a typo that would switch the judge off.
// The files are those of the tree that holds the configuration: the base commit, or the working tree.
export function assertJudgeReaches(root, base, working) {
  const holder = base?.config ? base : working;
  const globs = holder.config.judge;
  const paths = globs.length === 0 ? [] : base?.config ? listAt(root, base.commit, undefined, { links: true }).map((entry) => entry.path) : trackedPaths(root);
  for (const glob of globs) {
    const matcher = compileGlob(glob);
    if (!paths.some((path) => matcher.test(path))) fail(`judge glob "${glob}" reaches no tracked file: a typo cannot switch the judge off`);
  }
  if (base?.config) assertNextJudge(root, base, working);
  else if (working.config.approval.mode === 'signed') assertSigners(working.config.approval, null, trackedPaths(root));
}

// In mode `signed` the list of signers is read from the base of the next check: a change that
// leaves none there would stop every later check, the one that adds the list included.
function assertSigners(approval, before, paths) {
  if (approval.mode !== 'signed' || paths.includes(signersPath(approval))) return;
  if (before === null) fail(`approval.signers "${approval.signers}" is not a tracked file: the list of signers is committed with the change that asks for signatures`);
  if (!deepEqual(before, approval)) fail(`approval.signers "${approval.signers}", set by this change, is not a tracked file`);
  fail(`approval.signers "${approval.signers}" is not a tracked file in this change: no record could be signed after it`);
}

// What the change leaves is the judge of the checks that come after it, and it is held to the same
// rule now, in its own tree: a glob that reaches nothing, or a list of signers that is not there,
// would stop every later check, the one that puts the file back included.
function assertNextJudge(root, base, working) {
  const paths = trackedPaths(root);
  for (const glob of working.config.judge) {
    const matcher = compileGlob(glob);
    if (paths.some((path) => matcher.test(path))) continue;
    if (!base.config.judge.includes(glob)) fail(`judge glob "${glob}", added by this change, reaches no tracked file: a typo cannot switch the judge off`);
    fail(`judge glob "${glob}" reaches no tracked file in this change: remove the glob in the same change, or keep a file under it`);
  }
  assertSigners(working.config.approval, base.config.approval, paths);
}

// NB-15: `--base <name>`, or under GitHub Actions exactly the remote branch of GITHUB_BASE_REF.
// Returns { ref, exact }, or null when the working tree judges.
export function resolveBaseRef(option, env) {
  if (option !== undefined) {
    if (option === '') fail('--base needs a ref');
    return { ref: option, exact: false };
  }
  const fromActions = env.GITHUB_BASE_REF;
  return fromActions ? { ref: `refs/remotes/origin/${fromActions}`, exact: true } : null;
}

const loosening = (key, message, coverable = true) => ({ key, message, coverable });
const own = (object, key) => (Object.hasOwn(object, key) ? object[key] : undefined);
function lockLoosening(root, name, ratchet, baseLock, workLock, turned) {
  const before = lockEntry(baseLock, name);
  if (before === undefined || checkValue(ratchet.type, before) !== null) return null;
  const after = lockEntry(workLock, name);
  if (after === undefined) return loosening(`lock:${name}`, `the lock entry of "${name}" was removed`);
  if (checkValue(ratchet.type, after) !== null) return loosening(`lock:${name}`, `the lock entry of "${name}" is not a ${ratchet.type} value`);
  const held = normalizeValue(ratchet.type, before, name);
  // NB-39: the lock of a change may follow a moved file.
  const next = normalizeValue(ratchet.type, after, name);
  const worse = worsening(ratchet.type, ratchet.better, next, held, goneKeys(hasFileKeys(ratchet), held, root));
  if (worse.length > 0) return loosening(`lock:${name}`, 'the lock entry is weaker than in the base');
  // A change that turns the direction round is judged in the new direction too: a lock that only
  // got "better" the old way may sit at the far end the new way.
  if (turned !== undefined && turned !== ratchet.better && worsening(ratchet.type, turned, next, held).length > 0) {
    return loosening(`lock:${name}`, `the direction of "${name}" changed, and the lock entry is weaker than in the base in the new direction`);
  }
  return null;
}

function ratchetLoosenings(root, base, working) {
  const found = [];
  for (const name of Object.keys(base.config.ratchets)) {
    const before = base.config.ratchets[name];
    const after = own(working.config.ratchets, name);
    if (after === undefined) {
      found.push(loosening(`ratchet-removed:${name}`, `ratchet "${name}" was removed from ${CONFIG_FILE}`));
      continue;
    }
    const fields = changedFields(before, after);
    if (fields.length > 0) found.push(loosening(`ratchet-changed:${name}`, `ratchet "${name}" changed: ${fields.join(', ')}`));
    const weaker = lockLoosening(root, name, before, base.lock, working.lock, after.better);
    if (weaker) found.push(weaker);
  }
  return found;
}

// What makes the judge stricter is no loosening: a glob added to `judge` protects more files, and
// from mode `record`, where anyone who commits can write a record, a list of signers only narrows who can.
function settingLoosenings(base, working) {
  const found = [];
  const before = base.config.approval;
  const stricter = before.mode === 'record' && working.config.approval.mode === 'signed';
  if (!deepEqual(before, working.config.approval) && !stricter) found.push(loosening('approval', 'the approval setting changed'));
  const gone = base.config.judge.filter((glob) => !working.config.judge.includes(glob));
  if (gone.length > 0) found.push(loosening('judge', `removed from the judge globs: ${gone.join(', ')}`));
  return found;
}

// NB-17: what the change makes stricter passes without a record, and is still told: a list of
// signers the change brings with it decides who can accept a step back from now on.
export function judgeChanges(base, working) {
  if (!base?.config) return [];
  const found = [];
  const { mode, signers } = working.config.approval;
  if (base.config.approval.mode === 'record' && mode === 'signed') {
    found.push({ key: 'approval', message: `records must be signed from now on, by a key listed in ${signers}: check whose keys that file holds` });
  }
  const added = working.config.judge.filter((glob) => !base.config.judge.includes(glob));
  if (added.length > 0) found.push({ key: 'judge', message: `added to the judge globs: ${added.join(', ')}` });
  return found;
}

// The list of who may sign is part of the judge without being listed: a change that adds a key
// to it would otherwise pass, and that key could sign the next loosening.
function signersMatcher(config) {
  if (config.approval.mode !== 'signed') return [];
  const path = posix.normalize(config.approval.signers);
  return [{ test: (candidate) => candidate === path }];
}

function judgeFileLoosenings(root, base) {
  const regexes = [...base.config.judge.map(compileGlob), ...signersMatcher(base.config)];
  if (regexes.length === 0) return [];
  const changed = changedSince(root, base.commit).filter((entry) => matchesAny(entry.path, regexes));
  if (changed.length === 0) return [];
  // Paths are compared as bytes: two different byte names can share one escaped text.
  const inBaseTree = new Set(listAt(root, base.commit, undefined, { links: true }).map((entry) => entry.bytes.toString('latin1')));
  return changed.map(({ path, bytes }) => {
    const inBase = inBaseTree.has(bytes.toString('latin1'));
    const inTree = existsSync(underRoot(root, bytes)) || gitlinkAt(root, path) !== undefined;
    const what = !inBase ? 'added' : !inTree ? 'deleted' : 'changed';
    return loosening(`judge:${path}`, `judge file ${what}: ${path}`);
  });
}

// A record stands directly in the folder as `<id>.json`, and its signature beside it.
function isRecordPath(path, all) {
  const name = path.slice(DEVIATIONS_DIR.length + 1);
  if (name.includes('/')) return false;
  return name.endsWith('.json') || (name.endsWith('.json.sig') && all.has(path.slice(0, -4)));
}

// NB-18: a record of the base may never change, and nothing can cover that.
function alteredRecords(root, base, working) {
  const found = [];
  for (const [path, before] of base.deviations.files) {
    const after = working.deviations.files.get(path);
    // A file of the base that is no record came in before any check, and `assertOwnFiles` asks to remove it.
    if (after === undefined && !isRecordPath(path, base.deviations.files)) continue;
    if (after === undefined || !before.equals(after)) {
      const what = after === undefined ? 'deleted' : 'changed';
      found.push(loosening(`deviation-altered:${path}`, `${path} is in the base and was ${what}; deviation records are append-only`, false));
    }
  }
  return found;
}

// NB-17
export function detectLoosenings(root, base, working) {
  const fromConfig = base.config ? [
    ...ratchetLoosenings(root, base, working), ...settingLoosenings(base, working), ...judgeFileLoosenings(root, base),
  ] : [];
  return [...fromConfig, ...alteredRecords(root, base, working)].sort((a, b) => cmp(a.key, b.key));
}

function pickBaseRatchet(name, base, working, covered) {
  const before = base.config.ratchets[name];
  const after = own(working.config.ratchets, name);
  if (after === undefined && covered.has(`ratchet-removed:${name}`)) return null;
  const useWorking = after !== undefined && covered.has(`ratchet-changed:${name}`);
  const def = useWorking ? after : { ...before, why: after?.why ?? before.why, refs: after?.refs ?? before.refs };
  const preferWorking = useWorking || covered.has(`lock:${name}`);
  const fromBase = lockEntry(base.lock, name);
  const fromTree = lockEntry(working.lock, name);
  return { name, def, lockRaw: preferWorking ? (fromTree ?? fromBase) : fromBase };
}

// Which definition and lock judge each ratchet. NB-16: a new ratchet is judged by the working tree.
export function judgedRatchets(working, base, loosenings) {
  const names = sortedUnique([...Object.keys(working.config.ratchets), ...Object.keys(base?.config?.ratchets ?? {})]);
  const covered = new Set(loosenings.filter((item) => item.covered).map((item) => item.key));
  const picks = names.map((name) => {
    if (base?.config && Object.hasOwn(base.config.ratchets, name)) return pickBaseRatchet(name, base, working, covered);
    return { name, def: working.config.ratchets[name], lockRaw: lockEntry(working.lock, name) };
  });
  return picks.filter((pick) => pick !== null);
}
