import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { approversAt } from './approvals.mjs';
import { CONFIG_FILE, DEVIATIONS_DIR, LOCK_FILE, approversPath, emptyLock, judgeGlobs, optionalGlobs, parseConfig, parseLock, sectionsByGlob, signersPath } from './config.mjs';
import { onlyCommentsChanged } from './comments.mjs';
import { judgedPart, NOX_SESSIONS, NOXFILE, TEST_STEPS } from './sections.mjs';
import { actionBumps, addedNotes, floorOf, ignoresClaim, stricterNotes, suppressionsClaim } from './stricter.mjs';
import { addedCheckers, raisedCheckers } from './checkers.mjs';
import { movedTools, toolsHeld } from './toolmoves.mjs';
import { statedFailUnder } from './covergate.mjs';
import { shadowLoosenings } from './shadows.mjs';
import { statusNameLoosenings } from './statusnames.mjs';
import { goFloorOf, nodeFloorOf } from './floors.mjs';
import { declaredFloor, pullRequestRuns } from './support.mjs';
import { noxChange } from './nox.mjs';
import { NO_RENAMES, renamesSince } from './renames.mjs';
import { MOVED_OUT, followedMessage, followedMoves, movedOutMessage, movedOutside } from './outside.mjs';
import { toxCommands, toxEnvs } from './tox.mjs';
import { isTestConfig, isViteConfig, isVitestConfig, NO_TEST_PART, testPart, vitestSettings, watchedChange } from './testblock.mjs';
import { isTestLike } from './uncounted.mjs';
import { TYPE_TEST_GLOBS } from './starter.mjs';
import { generatedHeaderLoosenings, warningMarkLoosenings } from './selfclaims.mjs';
import { countsIn } from './match.mjs';
import { ownershipLoosenings } from './ownership.mjs';
import { projectMove } from './projects.mjs';
import { typecheckKept } from './typecheck.mjs';
import { postsStatus, runsTests, testSteps, testStepsChange } from './workflow.mjs';
import { scriptsChange, stepScripts } from './stepscripts.mjs';
import { leavesOf } from './expand.mjs';
import { madeTargets, MAKEFILE, makeChange, makeInvocations, makeScriptNames, makeTargets, parseMakefile, targetMoved } from './makefile.mjs';
import { constraintTags } from './gotags.mjs';
import { freshNotes } from './fresh.mjs';
import { goneWithDirectory, isLiteralGlob } from './gonedir.mjs';
import { inlinedFrom, inlinedNotes } from './inlined.mjs';
import { storedForm } from './stored.mjs';
import { includesNothing } from './tsreach.mjs';
import { leftOutOfBuild } from './tsbuild.mjs';
import { loadBaseDeviations, loadWorkingDeviations } from './deviations.mjs';
import { fail } from './errors.mjs';
import { changedFields } from './fields.mjs';
import { compileGlob, matchesAny } from './glob.mjs';
import { changedSince, isAncestorOfHead, isShallow, linesMatch, listAt, listTrackedEntries, mentionedAt, resolveCommit, showAt, trackedPaths } from './git.mjs';
import { gitlinkAt, goneKeys, hasFileKeys, lineMoves } from './moved.mjs';
import { testMoves } from './testmoves.mjs';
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
  const config = configFile ? parseConfig(configFile.toString('utf8'), `${CONFIG_FILE} at base`, { base: true }) : null;
  const lock = lockFile ? parseLock(lockFile.toString('utf8'), `${LOCK_FILE} at base`) : emptyLock();
  // NB-17: a base ratchet without a base lock entry has nothing to be held to.
  for (const name of Object.keys(config?.ratchets ?? {})) {
    if (lockEntry(lock, name) === undefined) fail(`ratchet "${name}": no lock entry in the base (run noback tighten there)`);
  }
  return { commit, config, lock, deviations: loadBaseDeviations(root, commit) };
}

// NB-17: a judge glob that reaches no tracked file is a typo that would switch the judge off.
// The files are those of the tree that holds the configuration: the base commit, or the working tree.
// NB-46: an optional glob may reach nothing; a file added under it is still a loosening.
const requiredGlobs = (config) => judgeGlobs(config).filter((glob) => !optionalGlobs(config).includes(glob));

export function assertJudgeReaches(root, base, working) {
  const holder = base?.config ? base : working;
  const globs = requiredGlobs(holder.config);
  const paths = globs.length === 0 ? [] : base?.config ? listAt(root, base.commit, undefined, { links: true }).map((entry) => entry.path) : trackedPaths(root);
  for (const glob of globs) {
    const matcher = compileGlob(glob);
    if (!paths.some((path) => matcher.test(path))) fail(`judge glob "${glob}" reaches no tracked file: a typo cannot switch the judge off`);
  }
  if (base?.config) assertNextJudge(root, base, working);
  else assertApprovalFiles(working.config.approval, null, trackedPaths(root), root);
  // NB-44: a list of approvers that cannot be read would stop every later check. Read through a
  // link here, it would say one thing, and read from git by the next check, another.
  approversAt(root, base?.config ? base : { config: null });
  assertApproversFile(root, working.config.approval);
  approversAt(root, working);
}

function assertApproversFile(root, approval) {
  if (approval.mode !== 'review') return;
  const path = approversPath(approval);
  const entry = listTrackedEntries(root).find((candidate) => candidate.path === path);
  if (entry !== undefined && !REGULAR.has(entry.mode)) fail(`approval.approvers "${approval.approvers}" is tracked as a link, not as a file: the next check would read the link`);
}

// In mode `signed` the list of signers, and in mode `review` the list of approvers, is read from the
// base of the next check: a change that leaves none there would stop every later check, the one
// that adds the list included.
// With no base the working tree judges, and a list `init` just wrote may not be committed yet:
// there it is enough that the file is there. The next check reads it from git.
function assertApprovalFiles(approval, before, paths, root = null) {
  const written = (path) => root !== null && existsSync(join(root, path));
  if (approval.mode === 'review' && !written(approversPath(approval))) assertTracked('approvers', approversPath(approval), approval, before, paths);
  if (approval.signers !== undefined) assertTracked('signers', signersPath(approval), approval, before, paths);
}

function assertTracked(field, path, approval, before, paths) {
  if (paths.includes(path)) return;
  const shown = `approval.${field} "${approval[field]}"`;
  if (before === null) fail(`${shown} is not a tracked file: the list of ${field} is committed with the change that names it`);
  if (!deepEqual(before, approval)) fail(`${shown}, set by this change, is not a tracked file`);
  fail(`${shown} is not a tracked file in this change: no record could be ${field === 'signers' ? 'signed' : 'approved'} after it`);
}

// What the change leaves is the judge of the checks that come after it, and it is held to the same
// rule now, in its own tree: a glob that reaches nothing, or a list of signers that is not there,
// would stop every later check, the one that puts the file back included.
function assertNextJudge(root, base, working) {
  const paths = trackedPaths(root);
  for (const glob of requiredGlobs(working.config)) {
    const matcher = compileGlob(glob);
    if (paths.some((path) => matcher.test(path))) continue;
    if (!judgeGlobs(base.config).includes(glob)) fail(`judge glob "${glob}", added by this change, reaches no tracked file: a typo cannot switch the judge off`);
    fail(`judge glob "${glob}" reaches no tracked file in this change: remove the glob in the same change, or keep a file under it`);
  }
  assertApprovalFiles(working.config.approval, base.config.approval, paths);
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
function lockLoosening(root, name, ratchet, { baseLock, workLock, turned, commit }) {
  const before = lockEntry(baseLock, name);
  if (before === undefined || checkValue(ratchet.type, before) !== null) return null;
  const after = lockEntry(workLock, name);
  if (after === undefined) return loosening(`lock:${name}`, `the lock entry of "${name}" was removed`);
  if (checkValue(ratchet.type, after) !== null) return loosening(`lock:${name}`, `the lock entry of "${name}" is not a ${ratchet.type} value`);
  const held = normalizeValue(ratchet.type, before, name);
  // NB-39, NB-50: the lock of a change may follow a moved file, and a line moved to another file.
  // NB-190: never by what the change claims for itself: that is a loosening the approval settles in mode review.
  const next = normalizeValue(ratchet.type, after, name);
  // NB-222: and a test held by name that moved.
  const lines = hasFileKeys(ratchet) ? lineMoves(root, name, ratchet, commit, next, held, { asserted: false }) : testMoves(root, ratchet, commit, next, held);
  const worse = worsening(ratchet.type, ratchet.better, next, held, goneKeys(hasFileKeys(ratchet), held, root), lines?.excuse ?? null);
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
    // NB-316: globs edited only to follow the files the change moved are no change of the ratchet.
    if (fields.length > 0 && followedMoves(root, base, name, before, after) === null) found.push(loosening(`ratchet-changed:${name}`, `ratchet "${name}" changed: ${fields.join(', ')}`));
    // NB-315: a file of the ratchet renamed to where its globs do not reach left it.
    const left = movedOutside(root, base, name, before, after);
    if (left.length > 0) found.push(loosening(`${MOVED_OUT}${name}`, movedOutMessage(name, left)));
    const weaker = lockLoosening(root, name, before, { baseLock: base.lock, workLock: working.lock, turned: after.better, commit: base.commit });
    if (weaker) found.push(weaker);
  }
  return found;
}

// What makes the judge stricter is no loosening: a glob added to `judge` protects more files, and
// from mode `record`, where anyone who commits can write a record, a list of signers or of
// approvers only narrows who can.
const STRICTER_THAN_RECORD = ['signed', 'review'];
function settingLoosenings(root, base, working) {
  const found = [];
  const before = base.config.approval;
  const stricter = before.mode === 'record' && STRICTER_THAN_RECORD.includes(working.config.approval.mode);
  if (!deepEqual(before, working.config.approval) && !stricter) found.push(loosening('approval', 'the approval setting changed'));
  const judge = judgeMoves(base.config, working.config);
  const gone = judge.gone.filter((glob) => !goneWithItsDirectory(root, base, glob));
  const weaker = [
    ...(gone.length > 0 ? [`removed from the judge globs: ${gone.join(', ')}`] : []),
    ...(judge.madeOptional.length > 0 ? [`made optional in the judge globs: ${judge.madeOptional.join(', ')}`] : []),
    ...(judge.sectioned.length > 0 ? [`judged by sections only from now on: ${judge.sectioned.join(', ')}`] : []),
    ...judge.fewerSections.map(({ glob, gone }) => `sections no longer judged in ${glob}: ${gone.join(', ')}`),
  ];
  if (weaker.length > 0) found.push(loosening('judge', weaker.join('; ')));
  // NB-492, NB-494: the owners of the rules, and the merge rule of the lock.
  found.push(...ownershipLoosenings(root, base));
  const approvers = approversChange(root, base, working);
  if (approvers !== null && approvers.start === null && approvers.added.length > 0) {
    found.push(loosening('approvers', `added to ${approvers.path}: ${approvers.added.join(', ')}`));
  }
  return found;
}

// A judge file deleted that took nothing away: NB-157, a JSON module whose data a judged Vite
// configuration now holds inline; NB-152, a configuration deleted with every tracked file of the
// package it governed. Returns what the judge notes, or null.
function deletionExcused(root, base, path, read) {
  const configs = read.basePaths().filter((file) => isTestConfig(file) && read.judgedAtBase(file));
  const inlined = inlinedFrom(path, configs, baseText(root, base), workingText(root));
  if (inlined !== null) return { stricter: [inlined], inlined: true };
  const gone = goneWithDirectory(path, read);
  return gone === null ? null : { stricter: [], gone };
}

// NB-152, NB-157: a glob written as one path whose every file at the base the change deletes that way.
// A pattern stays a loosening: it may reach files a later change adds.
function goneWithItsDirectory(root, base, glob) {
  if (!isLiteralGlob(glob)) return false;
  const read = baseReader(root, base)();
  const matcher = compileGlob(glob);
  const files = read.basePaths().filter((path) => matcher.test(path));
  return files.length > 0 && files.every((path) => !existsSync(join(root, path)) && (deletionExcused(root, base, path, read) !== null || settingsMovedOut(root, base, path)));
}

// NB-272: whether a file deleted held only settings of tools that now read the same from another file
// of its directory the base judges for that tool.
function judgedHome(base, path, tool) {
  if (!matchesAny(path, judgeGlobs(base.config).map(compileGlob))) return false;
  const own = sectionsOfPath(base.config, path);
  return own === null || own.includes(tool) || own.includes(`tool.${tool}`);
}
function movedFrom(root, base, path) {
  return movedTools(path, (file) => ({ before: textOrNull(showAt(root, base.commit, file)), after: workingText(root)(file) }), (file, tool) => judgedHome(base, file, tool));
}
function settingsMovedOut(root, base, path) {
  const text = textOrNull(showAt(root, base.commit, path));
  const tools = text === null ? null : toolsHeld(path, text);
  if (tools === null || tools.length === 0) return false;
  const moved = movedFrom(root, base, path);
  return tools.every((tool) => moved.has(tool));
}

// NB-17, NB-46: how the judge globs moved. A glob removed, or made optional, guards less; a glob
// added, or no longer optional, guards more.
function judgeMoves(before, after) {
  const was = judgeGlobs(before);
  const now = judgeGlobs(after);
  const wasOptional = optionalGlobs(before);
  const nowOptional = optionalGlobs(after);
  const kept = now.filter((glob) => was.includes(glob));
  // NB-60: a whole file judged by sections only, or a section no longer judged, guards less.
  const wasSections = sectionsByGlob(before);
  const nowSections = sectionsByGlob(after);
  return {
    gone: was.filter((glob) => !now.includes(glob)),
    added: now.filter((glob) => !was.includes(glob)),
    madeOptional: kept.filter((glob) => nowOptional.includes(glob) && !wasOptional.includes(glob)),
    required: kept.filter((glob) => wasOptional.includes(glob) && !nowOptional.includes(glob)),
    sectioned: kept.filter((glob) => wasSections.get(glob) === null && nowSections.get(glob) !== null),
    fewerSections: kept.flatMap((glob) => {
      const [then, next] = [wasSections.get(glob), nowSections.get(glob)];
      const gone = then === null || next === null ? [] : then.filter((name) => !next.includes(name));
      return gone.length > 0 ? [{ glob, gone }] : [];
    }),
    wholeAgain: kept.filter((glob) => wasSections.get(glob) !== null && nowSections.get(glob) === null),
    moreSections: kept.flatMap((glob) => {
      const [then, next] = [wasSections.get(glob), nowSections.get(glob)];
      const added = then === null || next === null ? [] : next.filter((name) => !then.includes(name));
      return added.length > 0 ? [{ glob, added }] : [];
    }),
  };
}

// NB-44: who may approve, before and after the change, when the change is in mode `review`. A login
// added can approve the next step back, so it is a loosening; one removed only narrows who can. The
// start is not stopped: the move from another mode (`mode`), and a first list where the base had an
// empty or no list (`empty`). Nobody could approve such a change, so it is shown instead.
export function approversChange(root, base, working) {
  const after = working.config.approval;
  if (after.mode !== 'review') return null;
  const now = approversAt(root, working);
  const path = approversPath(after);
  if (base.config.approval.mode !== 'review') return { path, start: 'mode', now, added: now, removed: [] };
  const was = approversAt(root, base);
  return {
    path,
    start: was.length === 0 ? 'empty' : null,
    now,
    added: now.filter((login) => !was.includes(login)),
    removed: was.filter((login) => !now.includes(login)),
  };
}

function approversNotes(root, base, working) {
  const change = approversChange(root, base, working);
  if (change === null) return [];
  const names = change.now.length > 0 ? change.now.join(', ') : 'nobody yet';
  if (change.start === 'mode' && base.config.approval.mode === 'record') {
    return [{ key: 'approval', message: `a step back needs the approval of a listed person from now on: ${names} (the list this change brings: check who it names)` }];
  }
  if (change.start === 'empty' && change.added.length > 0) {
    return [{ key: 'approval', message: `the first approvers: ${names} (the list at the base was empty: check who it names)` }];
  }
  return change.removed.length > 0 ? [{ key: 'approvers', message: `removed from ${change.path}: ${change.removed.join(', ')}` }] : [];
}

// NB-17: what the change makes stricter passes without a record, and is still told: a list of
// signers or approvers the change brings with it decides who can accept a step back from now on.
export function judgeChanges(root, base, working) {
  if (!base?.config) return [];
  const found = [];
  const { mode, signers } = working.config.approval;
  if (base.config.approval.mode === 'record' && mode === 'signed') {
    found.push({ key: 'approval', message: `records must be signed from now on, by a key listed in ${signers}: check whose keys that file holds` });
  }
  found.push(...approversNotes(root, base, working));
  const { added, required, wholeAgain, moreSections } = judgeMoves(base.config, working.config);
  const optional = optionalGlobs(working.config);
  const shown = added.map((glob) => (optional.includes(glob) ? `${glob} (optional)` : glob));
  if (added.length > 0) found.push({ key: 'judge', message: `added to the judge globs: ${shown.join(', ')}` });
  if (required.length > 0) found.push({ key: 'judge', message: `no longer optional in the judge globs: ${required.join(', ')}` });
  for (const [name, moves] of followingRatchets(root, base, working)) found.push({ key: 'judge', message: followedMessage(name, moves) });
  if (wholeAgain.length > 0) found.push({ key: 'judge', message: `judged whole again: ${wholeAgain.join(', ')}` });
  for (const { glob, added: names } of moreSections) found.push({ key: 'judge', message: `sections judged in ${glob} from now on: ${names.join(', ')}` });
  // NB-75, NB-76: a judge file made stricter passes, and says what moved; NB-79: so does one added.
  // NB-80: and so does one changed only in comments and whitespace.
  const goneGlobs = judgeMoves(base.config, working.config).gone.filter((glob) => goneWithItsDirectory(root, base, glob));
  if (goneGlobs.length > 0) found.push({ key: 'judge', message: `removed from the judge globs with the files they named, deleted with their package or moved inline: ${goneGlobs.join(', ')}` });
  for (const { path, stricter, added, comments, tests, workflow, gone, inlined, moved } of changedJudgeFiles(root, base).filter((entry) => entry.stricter !== null)) {
    if (inlined) found.push({ key: 'judge', message: `test and lint settings read the same, no record needed: ${path}: ${stricter.join('; ')}` });
    else if (gone !== undefined) found.push({ key: 'judge', message: `deleted with ${gone}, every tracked file of which the change deletes, no record needed: ${path}` });
    else if (comments) found.push({ key: 'judge', message: `only comments or whitespace changed, no record needed: ${path}` });
    else if (moved) found.push({ key: 'judge', message: `${added ? 'added' : 'deleted'} with settings that moved, no record needed: ${path}: ${stricter.join('; ')}` });
    else if (tests) found.push({ key: 'judge', message: `${added ? 'added with no test or lint settings' : 'test and lint settings unchanged'}, no record needed: ${path}` });
    else if (workflow === undefined) found.push({ key: 'judge', message: `${added ? 'added' : 'made stricter'}, no record needed: ${path}: ${stricter.join('; ')}` });
    if (workflow !== undefined && !comments) found.push({ key: 'workflow', file: path, message: workflowNote(path, workflow, stricter) });
    if (workflow?.status) found.push({ key: 'workflow', file: path, message: `posts a commit status, for the code owner to review: ${path}: a status named like a required check counts for that check unless a ruleset requires the workflow of the default branch` });
  }
  return found;
}

// The list of who may sign is part of the judge without being listed: a change that adds a key
// to it would otherwise pass, and that key could sign the next loosening. The list of approvers is
// judged by its logins instead (`approversChange`), so that a removal is no loosening.
function signersMatcher(config) {
  if (config.approval.signers === undefined) return [];
  const path = posix.normalize(config.approval.signers);
  return [{ test: (candidate) => candidate === path }];
}

// NB-60: the sections judged in a file, or null when the whole file is: a glob of the base that
// reaches it without sections, or the list of signers, judges it whole.
function sectionsOfPath(config, path) {
  const found = [...sectionsByGlob(config)].filter(([glob]) => compileGlob(glob).test(path));
  if (found.length === 0 || found.some(([, sections]) => sections === null)) return null;
  return sortedUnique(found.flatMap(([, sections]) => sections));
}

const textOrNull = (buffer) => (buffer === null ? null : buffer.toString('utf8'));
const baseText = (root, base) => (path) => textOrNull(showAt(root, base.commit, path));
const workingText = (root) => (path) => (existsSync(join(root, path)) && lstatSync(join(root, path)).isFile() ? readFileSync(join(root, path), 'utf8') : null);

// NB-60: a file judged by sections whose sections read the same on both sides was not loosened.
function sameSections(root, base, { path, bytes }, inTree, sections) {
  if (signersMatcher(base.config).some((matcher) => matcher.test(path))) return false;
  if (sections === null) return false;
  const before = textOrNull(showAt(root, base.commit, path));
  const after = inTree && existsSync(underRoot(root, bytes)) ? storedForm(root, bytes).toString('utf8') : null;
  return judgedPart(path, before, sections) === judgedPart(path, after, sections);
}

// NB-75, NB-76: the notes of a judge file whose change only makes its tool stricter, or null. NB-79: a
// file added is read against the base it extends, or as a new package. NB-80: a file changed only in
// comments and whitespace has no notes and `comments` set. A file deleted, the list of
// signers, and a file read through a submodule are never stricter.
function stricterOf(root, base, { path, bytes }, baseRead, sections, renames = () => NO_RENAMES) {
  const none = { stricter: null, added: false };
  if (signersMatcher(base.config).some((matcher) => matcher.test(path))) return none;
  if (gitlinkAt(root, path) !== undefined) return none;
  // NB-272: the settings of ruff, flake8 or mypy moved to another file the tool reads, with the same values.
  let moved = null;
  const movedOnce = () => {
    moved ??= movedFrom(root, base, path);
    return moved;
  };
  const onlyMoved = (text) => {
    const tools = text === null ? null : toolsHeld(path, sections === null ? text : judgedPart(path, text, sections));
    return tools !== null && tools.length > 0 && tools.every((tool) => movedOnce().has(tool)) ? tools.map((tool) => movedOnce().get(tool)) : null;
  };
  if (!existsSync(underRoot(root, bytes))) {
    const excused = deletionExcused(root, base, path, baseRead());
    if (excused !== null) return { ...excused, added: false };
    const gone = onlyMoved(textOrNull(showAt(root, base.commit, path)));
    return gone === null ? none : { stricter: gone, added: false, moved: true };
  }
  const before = textOrNull(showAt(root, base.commit, path));
  const after = storedForm(root, bytes).toString('utf8');
  if (before === null) {
    const came = onlyMoved(after);
    if (came !== null) return { stricter: came, added: true, moved: true };
  }
  // NB-84: a Vite configuration added with no test or lint settings, and one whose test and lint
  // settings read the same, decide nothing about the tests.
  if (before === null && sections === null && isViteConfig(path) && testPart(after) === NO_TEST_PART) return { stricter: [], added: true, tests: true };
  // NB-116: a configuration in a new package that turns nothing off, or copied from a sibling the base judges.
  const fresh = before === null && sections === null ? freshNotes(path, after, baseRead(), (file) => existsSync(join(root, file))) : null;
  if (fresh !== null) return { stricter: fresh, added: true };
  if (before === null) return { stricter: addedNotes(path, after, { ...baseRead(), sections, renames: renames() }), added: true };
  // NB-80: the part judged, read without its comments; the record is still bound to the raw file.
  const part = (text) => (sections === null ? text : judgedPart(path, text, sections));
  if (isPlainOnBothSides(root, base, path, bytes) && onlyCommentsChanged(path, part(before), part(after))) return { stricter: [], added: false, comments: true };
  // NB-112: the scripts of a package.json read by the rules of a rewrite.
  if (sections !== null && PACKAGE.test(path)) return packageOf(path, before, after, sections, configContext(root, base, baseRead));
  // NB-162: the targets of a Makefile a test step makes, read by the same rules.
  if (sections !== null && MAKEFILE.test(path)) {
    const change = makeChange(before, after, sections, configContext(root, base, baseRead), posix.dirname(path) === '.' ? '' : posix.dirname(path));
    return change.loosened.length > 0 ? { stricter: null, added: false, why: change.loosened } : { stricter: change.stricter, added: false };
  }
  // NB-180: the sessions of a noxfile read statement by statement.
  if (sections !== null && sections.length === 1 && sections[0] === NOX_SESSIONS && NOXFILE.test(path)) {
    const change = noxChange(before, after, projectFloor(root, base));
    if (change.loosened.length > 0) return { stricter: null, added: false, why: change.loosened };
    return { stricter: change.stricter.length > 0 ? change.stricter : ['the same statements, written another way'], added: false };
  }
  if (sections === null && isTestConfig(path) && isPlainOnBothSides(root, base, path, bytes)) {
    const was = testPart(before);
    if (was !== null && was === testPart(after)) return { stricter: [], added: false, tests: true };
    // NB-157: a block moved between a JSON module and the file, with the same data.
    const moved = inlinedNotes(path, before, after, baseText(root, base), workingText(root));
    if (moved !== null) return { stricter: moved, added: false, inlined: true };
  }
  // NB-168: a test file moved between two projects that one judged command runs.
  if (sections === null && (isVitestConfig(path) || isTestConfig(path))) {
    const moved = projectMove(before, after, stepRuns(root, base));
    if (moved !== null) return { stricter: [moved], added: false };
    // NB-302: type-test files left out of the Vitest type check that a tsc command still checks.
    const kept = typecheckKept(path, before, after, { runs: stepRuns(root, base), files: trackedPaths(root), readBase: baseText(root, base), readNow: workingText(root) });
    if (kept !== null) return { stricter: [kept], added: false };
  }
  const why = [];
  const context = { ...baseRead(), renames: renames(), why, projectFloor: () => projectFloor(root, base), goFloor: () => runtimeFloor(root, base, 'go').after,
    packageVersions: () => packageVersions(root, base, path), raised: (names) => raisedSince(root, base, names), movedTools: movedOnce,
    // NB-421: the plugins the change adds, named by no file of the base but the rules of Noback.
    added: (names) => addedCheckers(changedSince(root, base.commit).map((entry) => entry.path), (file) => ({ before: textOrNull(showAt(root, base.commit, file)), after: workingText(root)(file) }),
      names, (name) => mentionedAt(root, base.commit, name, [CONFIG_FILE, LOCK_FILE, '.noback'])),
    // NB-375: Round 17, track A1. 17 Dec 2026, replay of round 17: a `[tool.pyright]` table added where no
    // file of the base named pyright stopped, because noback.json names it (its suppression patterns and
    // judged sections). The rules, the lock and the records of Noback name every tool it knows and run
    // none: they are left out of the search.
    namedAtBase: (word) => mentionedAt(root, base.commit, word, [CONFIG_FILE, LOCK_FILE, '.noback']),
    // NB-373: whether a file of the base or of the change runs tox with arguments after `--`.
    toxArguments: () => [base.commit, null].some((commit) => linesMatch(root, commit, TOX_ARGUMENTS)) };
  const stricter = stricterNotes(path, before, after, sections, context);
  // NB-270: rules turned off where the change raises the linter that owns them, for the approver to confirm.
  const claims = stricter === null ? ignoresClaim(path, before, after, sections, context) : null;
  if (claims !== null) return { stricter: null, added: false, why: claims, approvable: `${path}: ${claims.join('; ')}` };
  // NB-377: rules turned off where the change takes out their inline suppressions, for the approver to confirm.
  const relaxed = stricter === null ? suppressionsClaim(path, before, after, sections, { ...context, suppressionsOf: (rule, tool) => suppressionsMoved(root, base, rule, tool) }) : null;
  if (relaxed !== null) return { stricter: null, added: false, why: relaxed, approvable: `${path}: ${relaxed.join('; ')}` };
  return { stricter, added: false, ...(stricter === null && why.length > 0 ? { why } : {}) };
}

// NB-277: the versions of the packages the nearest package.json names, at the base and in the change.
function packageVersions(root, base, path) {
  const deps = (text) => {
    try {
      const value = JSON.parse(text ?? 'null');
      return new Map(Object.entries({ ...(value?.dependencies ?? {}), ...(value?.devDependencies ?? {}) }).filter(([, spec]) => typeof spec === 'string'));
    } catch {
      return new Map();
    }
  };
  for (let dir = posix.dirname(path); ; dir = posix.dirname(dir)) {
    const file = dir === '.' ? 'package.json' : `${dir}/package.json`;
    const [before, after] = [textOrNull(showAt(root, base.commit, file)), workingText(root)(file)];
    if (before !== null || after !== null) return { before: deps(before), after: deps(after) };
    if (dir === '.' || dir === '' || dir === '/') return { before: new Map(), after: new Map() };
  }
}

const TOX_ARGUMENTS = '(^|[^[:alnum:]_.-])tox([[:space:]].*)?[[:space:]]--([[:space:]]|$)';

// NB-377: the inline suppressions that name `rule`, in the syntax of `tool`, that the change takes out and
// adds, counted file by file over every file it changed.
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const SUPPRESSION_SYNTAX = {
  pyright: (rule) => new RegExp(`#\\s*(?:pyright|type):\\s*ignore\\[[^\\]\\n]*(?<![\\w-])${escaped(rule)}(?![\\w-])`, 'g'),
  ruff: (rule) => new RegExp(`#\\s*noqa:[ \\t]*(?:[A-Z]+[0-9]+[ \\t]*,[ \\t]*)*${escaped(rule)}(?![0-9])`, 'g'),
  pylint: (rule) => new RegExp(`#\\s*pylint:\\s*disable(?:-next)?=[\\w, -]*(?<![\\w-])${escaped(rule)}(?![\\w-])`, 'g'),
  eslint: (rule) => new RegExp(`eslint-disable(?:-next-line|-line)?[ \\t]+[^\\n]*?(?<![\\w/@-])${escaped(rule)}(?![\\w/-])`, 'g'),
  oxlint: (rule) => new RegExp(`(?:eslint|oxlint)-disable(?:-next-line|-line)?[ \\t]+[^\\n]*?(?<![\\w/@-])${escaped(rule)}(?![\\w/-])`, 'g'),
};
const suppressionCache = new Map();
function suppressionsMoved(root, base, rule, tool) {
  const key = `${root}\0${base.commit}\0${tool}\0${rule}`;
  if (suppressionCache.has(key)) return suppressionCache.get(key);
  const pattern = SUPPRESSION_SYNTAX[tool](rule);
  const count = (text) => (text === null ? 0 : [...text.matchAll(pattern)].length);
  const found = { removed: 0, added: 0 };
  for (const { path } of changedSince(root, base.commit)) {
    const [was, now] = [count(textOrNull(showAt(root, base.commit, path))), count(workingText(root)(path))];
    found.removed += Math.max(0, was - now);
    found.added += Math.max(0, now - was);
  }
  suppressionCache.set(key, found);
  return found;
}

// NB-270: the packages the change raises, among `names`, read from every file it changed (checkers.mjs).
const raisedCache = new Map();
function raisedSince(root, base, names) {
  const key = `${root}\0${base.commit}\0${names.join(',')}`;
  if (!raisedCache.has(key)) {
    const paths = changedSince(root, base.commit).map((entry) => entry.path);
    raisedCache.set(key, raisedCheckers(paths, (path) => ({ before: textOrNull(showAt(root, base.commit, path)), after: workingText(root)(path) }), names));
  }
  return raisedCache.get(key);
}

// NB-80: a link is read as the path it points to, where a space is no comment: only a plain file on
// both sides is read without its comments.
function isPlainOnBothSides(root, base, path, bytes) {
  const atBase = listAt(root, base.commit, path).find((entry) => entry.path === path);
  return atBase !== undefined && REGULAR.has(atBase.mode) && lstatSync(underRoot(root, bytes)).isFile();
}

// NB-79: what an added judge file may read of the base: a file there, whether the base judges a path,
// and whether a directory held no tracked file at the base. Read once, and only when a file was added.
function baseReader(root, base) {
  let paths = null;
  const judged = [...judgeGlobs(base.config).map(compileGlob)];
  const signers = signersMatcher(base.config);
  const baseFile = (path) => {
    for (const candidate of [path, `${path}.json`]) {
      const found = showAt(root, base.commit, candidate);
      if (found !== null) return { path: candidate, text: found.toString('utf8') };
    }
    return null;
  };
  return () => {
    paths ??= listAt(root, base.commit, undefined, { links: true }).map((entry) => entry.path);
    return {
      baseFile,
      judgedAtBase: (path) => matchesAny(path, judged) && !signers.some((matcher) => matcher.test(path)),
      isNewDirectory: (dir) => dir !== '.' && dir !== '' && !paths.some((path) => path.startsWith(`${dir}/`)),
      // NB-97: what an added tsconfig includes, against what the judged ones of the base include.
      basePaths: () => paths,
      workingPaths: () => trackedPaths(root),
      // NB-366: a file of the change, read from the working tree.
      workingFile: workingText(root),
    };
  };
}

const PACKAGE = /(?:^|\/)package\.json$/;
function pairsOf(path, text, sections) {
  try {
    const value = JSON.parse(judgedPart(path, text, sections));
    return Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}
function packageOf(path, before, after, sections, context) {
  const [was, now] = [pairsOf(path, before, sections), pairsOf(path, after, sections)];
  if (was === null || now === null) return { stricter: null, added: false };
  const change = scriptsChange(path, was, now, context);
  if (change.loosened.length > 0) return { stricter: null, added: false, why: change.loosened };
  return { stricter: change.stricter, added: false };
}

// NB-145, NB-165: the support floor of the project at the base and in the change, from the files at the root.
function projectFloor(root, base) {
  const readText = (path) => {
    try {
      return readFileSync(join(root, path), 'utf8');
    } catch {
      return null;
    }
  };
  const floorAt = (read) => floorOf(read('pyproject.toml')) ?? floorOf(read('setup.cfg'));
  return { before: floorAt((path) => textOrNull(showAt(root, base.commit, path))), after: floorAt(readText) };
}

// NB-178: the support floor of a runtime at the base and in the change: go.mod for Go, `engines.node` of
// package.json for Node, and the floor of NB-145 for Python, each from the root.
function runtimeFloor(root, base, kind) {
  if (kind === 'python') return projectFloor(root, base);
  const [file, floorIn] = kind === 'go' ? ['go.mod', goFloorOf] : kind === 'node' ? ['package.json', nodeFloorOf] : [null, null];
  if (file === null) return { before: null, after: null };
  let after = null;
  try {
    after = readFileSync(join(root, file), 'utf8');
  } catch {
    after = null;
  }
  return { before: floorIn(textOrNull(showAt(root, base.commit, file))), after: floorIn(after) };
}

// NB-114: where a configuration named by a test step stands: judged at the base, there and not
// judged, added by the change (and whether it includes nothing), or missing.
function configContext(root, base, baseRead) {
  let tags = null;
  let invoked = null;
  const readText = (path) => {
    try {
      return readFileSync(join(root, path), 'utf8');
    } catch {
      return null;
    }
  };
  return {
    // NB-140: the environments a tox.ini beside the step defines, read in the change.
    // NB-284: with the default list of the tox.ini of the base beside it.
    tox: (dir) => {
      const path = posix.join(dir ?? '.', 'tox.ini');
      const text = readText(path);
      const before = textOrNull(showAt(root, base.commit, path));
      return text === null ? null : { ...toxEnvs(text), baseList: before === null ? null : toxEnvs(before)?.list ?? null };
    },
    // NB-281: the command lines of a tox environment, read in the tox.ini of the base beside the step.
    toxCommands: (dir, name) => {
      const text = textOrNull(showAt(root, base.commit, posix.join(dir ?? '.', 'tox.ini')));
      return text === null ? null : toxCommands(text, name);
    },
    floor: () => projectFloor(root, base),
    // NB-372: a script of a package.json of the change, or null.
    scriptNow: (path, name) => {
      try {
        const value = JSON.parse(readText(path) ?? 'null')?.scripts?.[name];
        return typeof value === 'string' ? value : null;
      } catch {
        return null;
      }
    },
    // NB-414: the commands a script of a step runs in the end, read through the scripts of the
    // package.json of its directory at the base or in the change, or null.
    stepLeaves: (side, dir, run) => {
      const path = posix.join(dir ?? '.', 'package.json');
      let scripts = null;
      try {
        scripts = JSON.parse((side === 'base' ? textOrNull(showAt(root, base.commit, path)) : readText(path)) ?? 'null')?.scripts ?? null;
      } catch {
        scripts = null;
      }
      return leavesOf(run, (name) => (scripts !== null && typeof scripts[name] === 'string' ? scripts[name] : null));
    },
    // NB-414: a script of a package.json of the base, or null.
    scriptBase: (path, name) => {
      try {
        const value = JSON.parse(textOrNull(showAt(root, base.commit, path)) ?? 'null')?.scripts?.[name];
        return typeof value === 'string' ? value : null;
      } catch {
        return null;
      }
    },
    // NB-233: the fail_under the coverage configuration of the base states.
    coverage: () => statedFailUnder((path) => textOrNull(showAt(root, base.commit, path))),
    runtimeFloor: (kind) => runtimeFloor(root, base, kind),
    // NB-390: the support the project declares of itself, at the base and in the change.
    declaredFloor: (kind) => declaredFloor((path) => textOrNull(showAt(root, base.commit, path)), readText, kind),
    // NB-167: the tags the build constraints of the .go files name, at the base and in the change.
    goTags: () => {
      tags ??= { before: constraintTags(root, base.commit), after: constraintTags(root) };
      return tags;
    },
    config: (path) => {
      const read = baseRead();
      if (showAt(root, base.commit, path) !== null) return { path, state: read.judgedAtBase(path) ? 'judged' : 'base', empty: false };
      let text = null;
      try {
        text = readFileSync(join(root, path), 'utf8');
      } catch {
        return { path, state: 'missing', empty: false };
      }
      return { path, state: 'added', empty: includesNothing(path, text, read) };
    },
    // NB-182: the targets make is asked for in the change, by the judged workflows, a package.json or
    // another recipe; and whether every Makefile of the base that holds a target holds it, the same,
    // under another name in the change.
    makeInvoked: () => {
      invoked ??= madeInChange(root, base, readText);
      return invoked;
    },
    makeTargetsIn: (text) => makeInvocations(text).flatMap((call) => call.targets),
    makeMoved: (from, to) => {
      const paths = baseScripts(root, base).paths.filter((path) => MAKEFILE.test(path));
      let seen = false;
      for (const path of paths) {
        const before = textOrNull(showAt(root, base.commit, path));
        if (before === null || !parseMakefile(before).targets.has(from)) continue;
        const after = readText(path);
        if (after === null || !targetMoved(before, after, from, to)) return false;
        seen = true;
      }
      return seen;
    },
  };
}

function madeInChange(root, base, readText) {
  const out = new Set();
  for (const path of trackedPaths(root)) {
    const text = stepsJudged(base.config, path) || PACKAGE.test(path) ? readText(path) : MAKEFILE.test(path) ? readText(path) : null;
    if (text === null) continue;
    if (MAKEFILE.test(path)) for (const { recipe } of parseMakefile(text).targets.values()) for (const name of recipe.flatMap(makeTargets)) out.add(name);
    else for (const call of makeInvocations(text)) for (const name of call.targets) out.add(name);
  }
  return out;
}

// NB-112: the scripts each package.json of the base must keep, from the test steps of the judged workflows.
// The scripts of every package.json of the base, by path.
function baseManifests(root, base, paths) {
  const manifests = new Map();
  for (const path of paths.filter((candidate) => PACKAGE.test(candidate))) {
    try {
      const value = JSON.parse(textOrNull(showAt(root, base.commit, path)) ?? 'null');
      if (value !== null && typeof value === 'object' && value.scripts !== null && typeof value.scripts === 'object' && !Array.isArray(value.scripts)) manifests.set(path, value.scripts);
    } catch {
      // A package.json that does not parse is judged as its globs say.
    }
  }
  return manifests;
}

// NB-82, NB-154: the scripts a workflow step may run that the judge reads: those the base judges, and
// any script of a package.json of the base whose text runs a test runner, whatever its name
// (`npm run verify` where `verify` is `vitest run`).
const scriptsCache = new Map();
function baseScripts(root, base) {
  const key = `${root}\0${base.commit}`;
  if (!scriptsCache.has(key)) scriptsCache.set(key, { paths: listAt(root, base.commit, undefined, { links: true }).map((entry) => entry.path) });
  return scriptsCache.get(key);
}
function stepScriptNames(root, base) {
  const found = baseScripts(root, base);
  if (found.names === undefined) {
    found.manifests = baseManifests(root, base, found.paths);
    const running = [...found.manifests.values()].flatMap((scripts) => Object.entries(scripts).filter(([, text]) => runsTests(text)).map(([name]) => name));
    // NB-162: `make <target>` for a target of a Makefile of the base whose recipe runs a test runner.
    const makefiles = found.paths.filter((path) => MAKEFILE.test(path)).map((path) => [path, textOrNull(showAt(root, base.commit, path))]).filter(([, text]) => text !== null);
    found.names = sortedUnique([...judgedScripts(base.config), ...running, ...makeScriptNames(makefiles)]);
  }
  return found;
}

// NB-112, NB-162: the sections each file is judged by because a judged test step runs them: the
// scripts of a package.json (`scripts.<name>`) and the targets of a Makefile.
function derivedScripts(root, base) {
  const workflows = baseScripts(root, base).paths.filter((path) => stepsJudged(base.config, path)).map((path) => textOrNull(showAt(root, base.commit, path))).filter((text) => text !== null);
  if (workflows.length === 0) return new Map();
  const { manifests, names } = stepScriptNames(root, base);
  const scripts = [...stepScripts(manifests, workflows, names)].map(([path, found]) => [path, found.map((name) => `scripts.${name}`)]);
  const targets = madeTargets(workflows, (path) => textOrNull(showAt(root, base.commit, path)), names, baseScripts(root, base).paths);
  return new Map([...scripts, ...targets]);
}

// NB-168: the commands of the judged test steps of the base, and of the scripts of package.json they run.
function stepRuns(root, base) {
  const workflows = baseScripts(root, base).paths.filter((path) => stepsJudged(base.config, path)).map((path) => textOrNull(showAt(root, base.commit, path))).filter((text) => text !== null);
  const { manifests, names } = stepScriptNames(root, base);
  const runs = workflows.flatMap((text) => {
    const steps = testSteps(text, names);
    return (steps?.judged ?? []).flatMap((id) => steps.jobs[id].steps.filter((step) => typeof step.run === 'string' && step.command !== null).map((step) => step.run));
  });
  const scripts = [...stepScripts(manifests, workflows, names)].flatMap(([path, found]) => found.map((name) => manifests.get(path)[name]));
  return [...runs, ...scripts];
}

// NB-82: a workflow judged by its test steps.
function stepsJudged(config, path) {
  if (signersMatcher(config).some((matcher) => matcher.test(path))) return false;
  const sections = sectionsOfPath(config, path);
  return sections !== null && sections.length === 1 && sections[0] === TEST_STEPS;
}

// NB-72, NB-82: the scripts of package.json the base judges, which a workflow step may run by name.
const judgedScripts = (config) => sortedUnique([...sectionsByGlob(config).values()].flatMap((sections) => sections ?? [])
  .filter((name) => name.startsWith('scripts.')).map((name) => name.slice('scripts.'.length)));

const NO_STEPS = { on: {}, jobs: {}, judged: [] };

function workflowNote(path, workflow, stricter) {
  const more = stricter.length > 0 ? ` (${stricter.join('; ')})` : '';
  if (workflow.offline) return `${workflow.deleted ? 'deleted' : 'changed'}, it ran only on a schedule or by hand, so its test steps decided nothing about a change, for the code owner to review: ${path}${more}`;
  if (workflow.deleted) return `deleted, it ran no test step, for the code owner to review: ${path}`;
  if (workflow.added) return `added, for the code owner to review: ${path}${more}`;
  if (workflow.whole) return `changed, read whole, for the code owner to review: ${path}${more}`;
  return `changed outside its test steps, for the code owner to review: ${path}${more}`;
}

// NB-82: the verdict on a workflow judged by its test steps. A file the reader is not sure of is
// judged whole: a change only of comments or of action versions passes as before (NB-80, NB-76).
// NB-285: Round 15, track V. 16 Dec 2026, replay of round 15: a test workflow renamed (`echo.yml` to
// `ci.yml`) with only its `name:` changed stopped as a workflow deleted. A workflow the change deletes,
// which git's rename detection maps to a workflow GitHub runs (`.github/workflows/<name>.yml` or `.yaml`)
// that the base judges by its test steps too, is judged as an edit of the base file into the new one.
const RUNS_AS_WORKFLOW = /^\.github\/workflows\/[^/]+\.ya?ml$/;
function renamedWorkflow(root, base, path, renames) {
  const to = renames?.().files.get(path);
  if (to === undefined || !RUNS_AS_WORKFLOW.test(to) || !stepsJudged(base.config, to)) return null;
  try {
    return { to, text: readFileSync(join(root, to), 'utf8') };
  } catch {
    return null;
  }
}

// NB-388: whether a command runs on every pull request in another workflow the base judges by its test
// steps, at the base and in the change, read once per workflow and only when a trigger narrowed.
function pullRequestCovered(root, base, path, scripts) {
  let covered = null;
  return (command) => {
    if (covered === null) {
      const workflows = baseScripts(root, base).paths.filter((other) => other !== path && RUNS_AS_WORKFLOW.test(other) && stepsJudged(base.config, other));
      const readNow = (file) => {
        try {
          return readFileSync(join(root, file), 'utf8');
        } catch {
          return null;
        }
      };
      covered = pullRequestRuns({
        workflows, scripts, readBase: (file) => textOrNull(showAt(root, base.commit, file)), readNow,
        manifest: { before: parsedScripts(textOrNull(showAt(root, base.commit, 'package.json'))), after: parsedScripts(readNow('package.json')) },
      });
    }
    return covered(command);
  };
}
function parsedScripts(text) {
  try {
    const scripts = JSON.parse(text ?? 'null')?.scripts;
    return scripts !== null && typeof scripts === 'object' && !Array.isArray(scripts) ? scripts : null;
  } catch {
    return null;
  }
}

function workflowOf(root, base, { path, bytes }, context, renames = null) {
  const before = textOrNull(showAt(root, base.commit, path));
  const inTree = gitlinkAt(root, path) === undefined && existsSync(underRoot(root, bytes));
  const moved = inTree || before === null ? null : renamedWorkflow(root, base, path, renames);
  const after = inTree ? storedForm(root, bytes).toString('utf8') : moved?.text ?? null;
  const { names: scripts } = stepScriptNames(root, base);
  const was = before === null ? NO_STEPS : testSteps(before, scripts);
  // A file deleted takes its jobs with it; its triggers are no concern once nothing runs on them.
  const now = after === null ? { ...NO_STEPS, on: was?.on ?? {} } : testSteps(after, scripts);
  const workflow = { loosened: [], added: before === null, deleted: after === null, status: postsStatus(after) && !postsStatus(before), whole: false };
  if (was === null || now === null) {
    const unread = { ...workflow, whole: true, loosened: ['its test steps could not be read with confidence, so the whole file is judged'] };
    if (before === null || after === null || moved !== null) return { stricter: null, added: before === null, workflow: unread };
    if (isPlainOnBothSides(root, base, path, bytes) && onlyCommentsChanged(path, before, after)) return { stricter: [], added: false, comments: true, workflow: { ...unread, loosened: [] } };
    const bumps = actionBumps(before, after);
    return bumps === null ? { stricter: null, added: false, workflow: unread } : { stricter: bumps, added: false, workflow: { ...unread, loosened: [] } };
  }
  const change = testStepsChange(was, now, { ...context, prCovered: pullRequestCovered(root, base, path, scripts) });
  const found = { ...workflow, loosened: [...change.loosened, ...change.narrow], offline: change.offline === true };
  const stricter = moved === null ? change.stricter : [`renamed ${moved.to}`, ...change.stricter];
  // NB-390: rows dropped below the support the change declares are its word, for the approval.
  if (change.loosened.length === 0 && change.narrow.length > 0) {
    return { stricter: null, added: before === null, workflow: found, approvable: `${path}: the change raises the support it declares and drops from CI only what falls below it: ${change.narrow.join('; ')}` };
  }
  return { stricter: found.loosened.length > 0 ? null : stricter, added: before === null, workflow: found };
}

// The judge files the change touched where it matters: each with the notes when it is only stricter.
// NB-112: a package.json whose scripts a judged test step runs is judged by those scripts too.
function changedJudgeFiles(root, base) {
  const regexes = [...judgeGlobs(base.config).map(compileGlob), ...signersMatcher(base.config)];
  if (regexes.length === 0) return [];
  const derived = derivedScripts(root, base);
  const sectionsFor = (path) => {
    const extra = derived.get(path) ?? [];
    if (!matchesAny(path, regexes)) return sortedUnique(extra);
    const own = sectionsOfPath(base.config, path);
    return own === null ? null : sortedUnique([...own, ...extra]);
  };
  const changed = changedSince(root, base.commit).filter((entry) => matchesAny(entry.path, regexes) || derived.has(entry.path));
  const baseRead = baseReader(root, base);
  const context = configContext(root, base, baseRead);
  // NB-143: the renames of the change, found once and only when a judge file needs them.
  let renames = null;
  const renamesOnce = () => {
    renames ??= renamesSince(root, base.commit, trackedPaths(root), baseRead().basePaths());
    return renames;
  };
  return changed.filter((entry) => stepsJudged(base.config, entry.path) || !sameSections(root, base, entry, gitlinkAt(root, entry.path) === undefined, sectionsFor(entry.path)))
    .map((entry) => ({ ...entry, ...(stepsJudged(base.config, entry.path) ? workflowOf(root, base, entry, context, renamesOnce) : vitestReads(root, base, entry, stricterOf(root, base, entry, baseRead, sectionsFor(entry.path), renamesOnce))) }));
}

// NB-194: a `vite.config.*` that Vitest reads, in a package with tests, whose change passes on its test
// block but changes a setting that can stub or rewrite the code under test: a loosening the approval of
// the pull request settles in mode review, named by the keys. Vitest reads it when no `vitest.config.*`
// stands beside it, or when the one beside it imports it (to extend or merge it).
const VITEST_CONFIG = /^vitest\.config\.(?:js|mjs|cjs|ts|mts|cts)$/;
const IMPORTS_VITE = /\bfrom\s*['"]\.\/vite\.config(?:\.[cm]?[jt]s)?['"]|\bimport\s*\(\s*['"]\.\/vite\.config(?:\.[cm]?[jt]s)?['"]/;
function vitestReads(root, base, { path }, found) {
  if (found.stricter === null || found.comments || !isViteConfig(path)) return found;
  const after = workingText(root)(path);
  if (after === null) return found;
  const dir = posix.dirname(path);
  const inside = (file) => dir === '.' || file.startsWith(`${dir}/`);
  const paths = trackedPaths(root);
  const beside = paths.filter((file) => posix.dirname(file) === dir && VITEST_CONFIG.test(posix.basename(file)));
  if (beside.length > 0 && !beside.some((file) => IMPORTS_VITE.test(workingText(root)(file) ?? ''))) return found;
  if (!paths.some((file) => inside(file) && isTestLike(file))) return found;
  const before = textOrNull(showAt(root, base.commit, path));
  const [was, now] = [before === null ? [] : vitestSettings(before), vitestSettings(after)];
  if (was === null || now === null) return found;
  const keys = watchedChange(was, now);
  if (keys.length === 0) return found;
  const named = keys.join(', ');
  return {
    stricter: null,
    added: before === null,
    why: [`${named} changed in a Vite configuration that Vitest reads, which can stub or rewrite the code under test`],
    approvable: `${path}, which Vitest reads, changes ${named}: settings that can stub or rewrite the code under test`,
  };
}

// NB-193: Round 14, track O. 16 Dec 2026, the AI agents expert: a type-test path is believed on its name.
// A file the change adds under a glob that a ratchet leaves out as a type test (NB-172), where that file,
// or the folder that makes it a type test, is new in the change, holds findings the ratchet would count
// elsewhere: the change says it is a type test. A loosening of the file, which the approval of the pull
// request settles in mode review, and a record covers in the other modes. A new file in a type-test
// folder the base held rests on the base, and passes as before.
const TYPE_TEST_FILE_GLOBS = new Set(['**/*.test-d.ts', '**/*.test-d.tsx']);
function typeTestFolder(glob, path) {
  const folder = compileGlob(glob.replace(/\/\*\*$/, ''));
  const parts = path.split('/');
  for (let at = 1; at < parts.length; at += 1) if (folder.test(parts.slice(0, at).join('/'))) return parts.slice(0, at).join('/');
  return null;
}
function typeTestLoosenings(root, base) {
  const scoped = Object.entries(base.config.ratchets).filter(([, def]) => hasFileKeys(def) && def.better === 'lower' && Array.isArray(def.match.in)
    && def.match.in.some((glob) => glob.startsWith('!') && TYPE_TEST_GLOBS.includes(glob.slice(1))));
  if (scoped.length === 0) return [];
  const atBase = listAt(root, base.commit).map((entry) => entry.path);
  const before = new Set(atBase);
  const tracked = new Set(trackedPaths(root));
  const added = changedSince(root, base.commit).map((entry) => entry.path).filter((path) => tracked.has(path) && !before.has(path));
  const found = new Map();
  for (const [name, def] of scoped) {
    const wanted = def.match.in.filter((glob) => !glob.startsWith('!')).map(compileGlob);
    const typed = def.match.in.filter((glob) => glob.startsWith('!') && TYPE_TEST_GLOBS.includes(glob.slice(1))).map((glob) => glob.slice(1));
    const others = def.match.in.filter((glob) => glob.startsWith('!') && !TYPE_TEST_GLOBS.includes(glob.slice(1))).map((glob) => compileGlob(glob.slice(1)));
    const fresh = added.filter((path) => matchesAny(path, wanted) && !matchesAny(path, others) && typed.some((glob) => {
      if (!compileGlob(glob).test(path)) return false;
      if (TYPE_TEST_FILE_GLOBS.has(glob)) return true;
      const folder = typeTestFolder(glob, path);
      return folder !== null && !atBase.some((file) => file.startsWith(`${folder}/`));
    }));
    const counts = countsIn(name, def, root, fresh.map((path) => readFileSync(join(root, path))), fresh);
    fresh.forEach((path, index) => {
      if (counts[index] > 0) found.set(path, [...(found.get(path) ?? []), `${counts[index]} ${name}`]);
    });
  }
  return [...found].map(([path, counted]) => ({
    ...loosening(`judge:${path}`, `type-test file new in this change: ${path}: ${counted.join(', ')} a type test states, not counted`),
    approvable: `the change says this file is a type test, so what it holds is not counted: ${path} (${counted.join(', ')})`,
  }));
}

// NB-451, NB-452: one loosening for each path, the keys already taken by a judge file left as they are.
function selfClaims(root, base) {
  const seen = new Set();
  return [...generatedHeaderLoosenings(root, base), ...warningMarkLoosenings(root, base)].filter((item) => !seen.has(item.key) && seen.add(item.key));
}

// NB-420: the TypeScript files the change adds that the build of the base, read in the change, leaves
// out (tsbuild.mjs).
function buildLoosenings(root, base) {
  const baseSide = { paths: () => listAt(root, base.commit).map((entry) => entry.path), text: (path) => textOrNull(showAt(root, base.commit, path)) };
  const nowSide = { paths: () => trackedPaths(root), text: workingText(root) };
  return leftOutOfBuild(baseSide, nowSide).map(({ path, files }) => {
    const named = `${files.slice(0, 3).join(', ')}${files.length > 3 ? ` and ${files.length - 3} more` : ''}`;
    return {
      ...loosening(`judge:${path}`, `TypeScript files the build of ${path} does not reach: ${named}, which no project of its references includes, so tsc -b never type checks them`),
      approvable: `the change adds TypeScript files that no project of the build of ${path} includes, so they are not type checked: ${named}`,
    };
  });
}

function judgeFileLoosenings(root, base) {
  const loosened = changedJudgeFiles(root, base).filter((entry) => entry.stricter === null);
  if (loosened.length === 0) return [];
  // Paths are compared as bytes: two different byte names can share one escaped text.
  const inBaseTree = new Set(listAt(root, base.commit, undefined, { links: true }).map((entry) => entry.bytes.toString('latin1')));
  return loosened.map(({ path, bytes, workflow, why: reasons, approvable }) => {
    const inBase = inBaseTree.has(bytes.toString('latin1'));
    const inTree = existsSync(underRoot(root, bytes)) || gitlinkAt(root, path) !== undefined;
    const what = !inBase ? 'added' : !inTree ? 'deleted' : 'changed';
    // NB-82: a workflow judged by its test steps says which step it loosened.
    const found = workflow !== undefined && workflow.loosened.length > 0 ? workflow.loosened : reasons ?? [];
    const why = found.length > 0 ? `: ${found.join('; ')}` : '';
    return { ...loosening(`judge:${path}`, `judge file ${what}: ${path}${why}`), ...(approvable === undefined ? {} : { approvable }) };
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

// NB-230, NB-232: a type stub or a .gitignore that no judge glob names, judged as a judge file is.
function withShadows(root, base, found) {
  const keys = new Set(found.map((item) => item.key));
  return [...found, ...shadowLoosenings(root, base).filter((item) => !keys.has(item.key)).map(({ key, message }) => loosening(key, message))];
}

// NB-420: a build that leaves files out, unless its configuration is a loosening already.
function withBuild(root, base, found) {
  const keys = new Set(found.map((item) => item.key));
  return [...found, ...buildLoosenings(root, base).filter((item) => !keys.has(item.key))];
}

// NB-476: a workflow that posts a status or a check run under the name of the check, judged as a judge file is.
function withStatusNames(root, base, found) {
  const keys = new Set(found.map((item) => item.key));
  return [...found, ...statusNameLoosenings(root, base).filter((item) => !keys.has(item.key)).map(({ key, message }) => loosening(key, message))];
}

// NB-17
export function detectLoosenings(root, base, working) {
  const fromConfig = base.config ? withShadows(root, base, [
    ...ratchetLoosenings(root, base, working), ...settingLoosenings(root, base, working), ...withStatusNames(root, base, withBuild(root, base, judgeFileLoosenings(root, base))), ...typeTestLoosenings(root, base),
  ]) : [];
  // NB-451, NB-452: what the change says of a file of the base that turns a check off for it, where no
  // loosening already names the path.
  const taken = new Set(fromConfig.map((item) => item.key));
  if (base.config) fromConfig.push(...selfClaims(root, base).filter((item) => !taken.has(item.key)));
  return [...fromConfig, ...alteredRecords(root, base, working)].sort((a, b) => cmp(a.key, b.key));
}

// NB-316: the ratchets of the base whose globs the change edited only to follow the files it moved.
export function followingRatchets(root, base, working) {
  if (!base?.config) return new Map();
  const found = new Map();
  for (const [name, before] of Object.entries(base.config.ratchets)) {
    const after = own(working.config.ratchets, name);
    const moves = after === undefined ? null : followedMoves(root, base, name, before, after);
    if (moves !== null) found.set(name, moves);
  }
  return found;
}

function pickBaseRatchet(name, base, working, covered, followed) {
  const before = base.config.ratchets[name];
  const after = own(working.config.ratchets, name);
  if (after === undefined && covered.has(`ratchet-removed:${name}`)) return null;
  const useWorking = after !== undefined && (covered.has(`ratchet-changed:${name}`) || followed.has(name));
  const def = useWorking ? after : { ...before, why: after?.why ?? before.why, refs: after?.refs ?? before.refs };
  const preferWorking = useWorking || covered.has(`lock:${name}`);
  const fromBase = lockEntry(base.lock, name);
  const fromTree = lockEntry(working.lock, name);
  return { name, def, lockRaw: preferWorking ? (fromTree ?? fromBase) : fromBase };
}

// Which definition and lock judge each ratchet. NB-16: a new ratchet is judged by the working tree.
// NB-316: `followed` names the ratchets whose globs the change edited only to follow the files it moved.
export function judgedRatchets(working, base, loosenings, followed = new Set()) {
  const names = sortedUnique([...Object.keys(working.config.ratchets), ...Object.keys(base?.config?.ratchets ?? {})]);
  const covered = new Set(loosenings.filter((item) => item.covered).map((item) => item.key));
  const picks = names.map((name) => {
    if (base?.config && Object.hasOwn(base.config.ratchets, name)) return pickBaseRatchet(name, base, working, covered, followed);
    return { name, def: working.config.ratchets[name], lockRaw: lockEntry(working.lock, name) };
  });
  return picks.filter((pick) => pick !== null);
}
