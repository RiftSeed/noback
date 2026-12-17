import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { NobackError, fail } from './errors.mjs';
import { pathText, splitNul } from './paths.mjs';
import { cmp } from './util.mjs';

const MAX_BUFFER = 256 * 1024 * 1024;

function reason(error) {
  if (error.code === 'ENOENT') return 'git is not installed';
  const stderr = String(error.stderr ?? '').trim().split('\n')[0];
  return stderr || error.message.split('\n')[0];
}

function runGit(cwd, args, buffer) {
  return execFileSync('git', args, {
    cwd,
    encoding: buffer ? 'buffer' : 'utf8',
    maxBuffer: MAX_BUFFER,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

// Throws on any git failure (NB-09: a git failure is an error).
export function git(cwd, args, { buffer = false } = {}) {
  try {
    return runGit(cwd, args, buffer);
  } catch (error) {
    throw new NobackError(`git ${args[0]} failed: ${reason(error)}`, { cause: error });
  }
}

// Returns null only when git ran and exited non-zero; a missing git still throws.
export function gitOrNull(cwd, args, { buffer = false } = {}) {
  try {
    return runGit(cwd, args, buffer);
  } catch (error) {
    if (typeof error.status === 'number') return null;
    throw new NobackError(`git ${args[0]} failed: ${reason(error)}`, { cause: error });
  }
}

// NB-324: whether a tracked text file of the commit names the word (any case), as git grep reads it.
// NB-373: whether a tracked text file, at `commit` or in the working tree (null), has a line that
// matches the extended regular expression `pattern`.
export function linesMatch(root, commit, pattern) {
  try {
    runGit(root, ['grep', '-q', '-I', '-E', '-e', pattern, ...(commit === null ? [] : [commit]), '--'], false);
    return true;
  } catch (error) {
    if (error.status === 1) return false;
    throw new NobackError(`git grep failed: ${reason(error)}`, { cause: error });
  }
}

// NB-375: `skip` names paths left out of the search (the files of Noback itself, which name every tool).
export function mentionedAt(root, commit, word, skip = []) {
  try {
    runGit(root, ['grep', '-q', '-w', '-I', '-i', '-F', '-e', word, commit, '--', '.', ...skip.map((path) => `:(exclude,literal)${path}`)], false);
    return true;
  } catch (error) {
    if (error.status === 1) return false;
    throw new NobackError(`git grep failed: ${reason(error)}`, { cause: error });
  }
}

const lines = (text) => text.split('\0').filter((entry) => entry !== '');

// NB-40: the commonest first error gets its own words.
export function repoRoot(cwd) {
  try {
    return runGit(cwd, ['rev-parse', '--show-toplevel'], false).trim();
  } catch (error) {
    if (/not a git repository/i.test(String(error.stderr ?? ''))) fail('this directory is not inside a git repository (run git init, or move into one)');
    throw new NobackError(`git rev-parse failed: ${reason(error)}`, { cause: error });
  }
}

// A path from git: its bytes, and the text used for globs, keys and display (NB-07).
const pathEntry = (bytes) => ({ bytes, path: pathText(bytes) });

// "<mode> <sha> <stage>\t<path>" (ls-files -s) or "<mode> <type> <sha>\t<path>" (ls-tree): the fields, then the path as bytes.
function splitRecord(record) {
  const tab = record.indexOf(0x09);
  return { fields: record.subarray(0, tab).toString('latin1').split(' '), ...pathEntry(record.subarray(tab + 1)) };
}

// NB-245: Round 14, track S. 16 Dec 2026, the team lead evaluator: "init took 91 s and one check took
// 93 s" on about 11k tracked files. The listing of the index is read once while the index file stays
// the same file: git writes a new index through a lock file it renames, so any change to what git
// tracks changes its inode, size or times. With GIT_DIR or GIT_INDEX_FILE set, or a .git that is not a
// folder, git may read another index, and the listing is read each time as before.
const trackedCache = new Map();
function indexStamp(root) {
  if (process.env.GIT_DIR || process.env.GIT_INDEX_FILE) return null;
  try {
    const stat = statSync(join(root, '.git', 'index'), { bigint: true, throwIfNoEntry: false });
    return stat?.isFile() ? `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}` : null;
  } catch {
    return null;
  }
}

const entriesOf = (records) => Object.freeze(records.map((record) => {
  const { fields, ...entry } = splitRecord(record);
  return Object.freeze({ mode: fields[0], sha: fields[1], ...entry });
}));

// The stamp is taken before git reads the index: a change in between makes the next call read again.
function remember(root, stamp, entries) {
  if (stamp === null) trackedCache.delete(root);
  else trackedCache.set(root, { stamp, entries });
  return entries;
}

// Tracked entries with their index mode. The list is shared: callers copy before they change it.
export function listTrackedEntries(root) {
  const stamp = indexStamp(root);
  const cached = trackedCache.get(root);
  if (stamp !== null && cached?.stamp === stamp) return cached.entries;
  return remember(root, stamp, entriesOf(splitNul(git(root, ['ls-files', '-s', '-z'], { buffer: true }))));
}

// NB-38: the index with the flag of each entry, as `ls-files -s -v` prints it. The same records follow
// a tag of one letter and a space, so this read also serves as the listing of the tracked files.
export function indexWithFlags(root) {
  const stamp = indexStamp(root);
  const out = git(root, ['ls-files', '-s', '-v', '-z'], { buffer: true });
  remember(root, stamp, entriesOf(splitNul(out).map((record) => record.subarray(2))));
  return out;
}

export const trackedPaths = (root) => listTrackedEntries(root).map((entry) => entry.path);

export function headCommit(root) {
  const out = gitOrNull(root, ['rev-parse', '--verify', '-q', 'HEAD^{commit}']);
  return out === null ? null : out.trim();
}

export const isDirty = (root) => git(root, ['status', '--porcelain', '--ignore-submodules=none']).trim() !== '';

// A clone made with a depth: the commits before its oldest one are not here.
export const isShallow = (root) => git(root, ['rev-parse', '--is-shallow-repository']).trim() === 'true';

const refExists = (root, full) => gitOrNull(root, ['show-ref', '--verify', '--quiet', full]) !== null;
const NAMESPACES = ['refs/heads/', 'refs/remotes/', 'refs/tags/'];

const FULL_SHA = /^[0-9a-f]{40}$|^[0-9a-f]{64}$/;
const HEX = /^[0-9a-f]{4,}$/;

// NB-15: a full SHA is that commit and a name under refs/ is that ref, whatever else is named
// like them. A name that is a branch, a remote branch or a tag names that ref; more than one is
// ambiguous (git would quietly pick one), and so is a short SHA that a ref is named after.
// Anything else is a revision such as HEAD~1.
function refOf(root, name) {
  if (FULL_SHA.test(name)) return name;
  if (name.startsWith('refs/')) {
    if (!refExists(root, name)) fail(`the base ref ${name} does not exist`);
    return name;
  }
  const found = NAMESPACES.map((space) => `${space}${name}`).filter((full) => refExists(root, full));
  if (found.length > 1) fail(`the base "${name}" is ambiguous: it is ${found.join(' and ')}; name one of them in full`);
  // Refused even when no commit starts with these characters today: in a shallow clone the commit
  // a short SHA names can be missing, and a tag pushed under that name would then answer for it.
  if (found.length === 1 && HEX.test(name)) {
    fail(`the base "${name}" is ambiguous: it is ${found[0]}, and a name of hexadecimal characters could also be a short commit id; pass ${found[0]} or the full SHA`);
  }
  return found[0] ?? name;
}

// NB-15: the commit a ref names. The judge is read from this commit, never from a merge base.
// With `exact` the ref is a full ref name and nothing else may answer to it.
export function resolveCommit(root, ref, { exact = false } = {}) {
  if (ref.startsWith('-')) fail(`invalid base ref "${ref}"`);
  if (exact && !refExists(root, ref)) fail(`the base ref ${ref} does not exist`);
  const target = exact ? ref : refOf(root, ref);
  const commit = gitOrNull(root, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${target}^{commit}`]);
  // NB-40: a shallow clone is the usual reason in CI.
  if (commit === null) fail(`the base "${ref}" is not a commit, a branch or a tag of this repository (in CI a shallow clone does not have it: clone the full history)`);
  return commit.trim();
}

// `merge-base --is-ancestor` answers with its exit status: 0 yes, 1 no, anything else is a failure.
export function isAncestorOfHead(root, commit) {
  try {
    runGit(root, ['merge-base', '--is-ancestor', commit, 'HEAD']);
    return true;
  } catch (error) {
    if (error.status === 1) return false;
    throw new NobackError(`git merge-base failed: ${reason(error)}`, { cause: error });
  }
}

// NB-62: where the branch left `ref`, for `tighten --base`: what a move left, read there.
export function mergeBaseWithHead(root, ref) {
  const commit = resolveCommit(root, ref);
  const found = gitOrNull(root, ['merge-base', commit, 'HEAD']);
  if (found === null || found.trim() === '') fail(`the base "${ref}" and HEAD have no commit in common`);
  return found.trim();
}

// NB-245: a commit named by its full id never changes, so its tree is listed once per run and the
// blobs read from it are kept: one listing serves every file read at that commit.
const trees = new Map();
const blobs = new Map();
const verified = new Set();
export function forgetTrees() {
  trees.clear();
  blobs.clear();
  verified.clear();
}

function treeRecords(root, commit) {
  const key = `${root}\0${commit}`;
  if (!trees.has(key)) trees.set(key, splitNul(git(root, ['ls-tree', '-r', '-z', commit], { buffer: true })).map(splitRecord));
  return trees.get(key);
}

// The blobs of a commit by path, as `ls-tree <commit> -- <path>` names them: the path read as UTF-8.
function blobsByName(root, commit) {
  const key = `${root}\0${commit}\0names`;
  if (!trees.has(key)) {
    const names = new Map();
    for (const { fields, bytes } of treeRecords(root, commit)) {
      const name = bytes.toString('utf8');
      if (fields[1] === 'blob' && !names.has(name)) names.set(name, fields[2]);
    }
    trees.set(key, names);
  }
  return trees.get(key);
}

function blobOnce(root, sha) {
  const key = `${root}\0${sha}`;
  if (!blobs.has(key)) blobs.set(key, git(root, ['cat-file', 'blob', sha], { buffer: true }));
  return blobs.get(key);
}

// NB-15: file content at a commit as a Buffer, or null only when the path does not
// exist there. An unreadable commit or tree, or any other git failure, throws.
export function showAt(root, commit, path) {
  if (FULL_SHA.test(commit)) {
    if (!verified.has(`${root}\0${commit}`)) {
      git(root, ['cat-file', '-e', `${commit}^{commit}`]);
      verified.add(`${root}\0${commit}`);
    }
    const sha = blobsByName(root, commit).get(path);
    return sha === undefined ? null : blobOnce(root, sha);
  }
  git(root, ['cat-file', '-e', `${commit}^{commit}`]);
  const entries = lines(git(root, ['ls-tree', '-z', commit, '--', path])).map((entry) => {
    const tab = entry.indexOf('\t');
    const [, type, sha] = entry.slice(0, tab).split(' ');
    return { type, sha, name: entry.slice(tab + 1) };
  });
  const found = entries.find((entry) => entry.name === path && entry.type === 'blob');
  if (found === undefined) return null;
  return git(root, ['cat-file', 'blob', found.sha], { buffer: true });
}

// The files (blobs) of a commit under `dir`, or of the whole tree when no dir is given.
// With `links`, submodules too: each is an entry with `link: true` and the id of its commit.
export function listAt(root, commit, dir, { links = false } = {}) {
  const where = dir === undefined ? [] : ['--', dir];
  const records = dir === undefined && FULL_SHA.test(commit) ? treeRecords(root, commit) : splitNul(git(root, ['ls-tree', '-r', '-z', commit, ...where], { buffer: true })).map(splitRecord);
  return records
    .filter(({ fields }) => fields[1] === 'blob' || (links && fields[1] === 'commit'))
    .map(({ fields, ...entry }) => ({ sha: fields[2], link: fields[1] === 'commit', mode: fields[0], ...entry }));
}

// NB-52: the contents of many blobs in one process, in the order of `shas`.
export function blobsOf(root, shas) {
  if (shas.length === 0) return [];
  let out;
  try {
    out = execFileSync('git', ['cat-file', '--batch'], { cwd: root, input: `${shas.join('\n')}\n`, maxBuffer: MAX_BUFFER, stdio: ['pipe', 'pipe', 'pipe'] });
  } catch (error) {
    throw new NobackError(`git cat-file failed: ${reason(error)}`, { cause: error });
  }
  const found = [];
  for (let at = 0; found.length < shas.length;) {
    const end = out.indexOf(0x0a, at);
    const [, type, size] = out.subarray(at, end).toString('latin1').split(' ');
    if (type !== 'blob' || end === -1) fail(`git cat-file: ${shas[found.length]} is not a blob`);
    found.push(out.subarray(end + 1, end + 1 + Number(size)));
    at = end + 1 + Number(size) + 1;
  }
  return found;
}

// NB-58: the paths a merge left unmerged, each with its stages: 1 the ancestor, 2 this side, 3 the other.
export function unmergedEntries(root) {
  return splitNul(git(root, ['ls-files', '-u', '-z'], { buffer: true })).map((record) => {
    const { fields, ...entry } = splitRecord(record);
    return { mode: fields[0], sha: fields[1], stage: Number(fields[2]), ...entry };
  });
}

// NB-58: stages exactly these paths, a removed one included.
export function stagePaths(root, paths) {
  trackedCache.delete(root);
  if (paths.length > 0) git(root, ['add', '-A', '--', ...paths]);
}

export const blobAt = (root, sha) => git(root, ['cat-file', 'blob', sha], { buffer: true });

// Tracked changes against the commit plus untracked files, once each, sorted by name. A submodule
// counts whatever `.gitmodules` says to ignore: that file is part of the change.
export function changedSince(root, commit) {
  const changed = splitNul(git(root, ['diff', '--name-only', '-z', '--no-renames', '--ignore-submodules=none', commit], { buffer: true }));
  const untracked = splitNul(git(root, ['ls-files', '--others', '--exclude-standard', '-z'], { buffer: true }));
  const unique = new Map([...changed, ...untracked].map((bytes) => [bytes.toString('latin1'), pathEntry(bytes)]));
  return [...unique.values()].sort((a, b) => cmp(a.path, b.path));
}

// NB-95: the files git does not track and does not ignore, by path.
export const untrackedPaths = (root) => splitNul(git(root, ['ls-files', '--others', '--exclude-standard', '-z'], { buffer: true })).map((bytes) => pathEntry(bytes).path);

// NB-35: the first commits of the history that ends at `commit`. A shallow clone cuts the history,
// so its first commit is unknown: that is an error, never a guess.
export function repoRoots(root, commit) {
  if (git(root, ['rev-parse', '--is-shallow-repository']).trim() === 'true') {
    fail('this is a shallow clone: the identifier of the repository is unknown (clone again without --depth)');
  }
  const roots = git(root, ['rev-list', '--max-parents=0', commit]).split('\n').map((sha) => sha.trim()).filter((sha) => sha !== '');
  if (roots.length === 0) fail('the repository has no commit, so it has no identifier');
  return roots.sort();
}

// What `deviate` writes as `repo`: the lowest first commit of HEAD.
export function repoIdentifier(root) {
  if (gitOrNull(root, ['rev-parse', '--verify', '--quiet', 'HEAD']) === null) fail('this repository has no commit yet: commit first, then record the decision');
  return repoRoots(root, 'HEAD')[0];
}

export function identity(root) {
  const email = (gitOrNull(root, ['config', 'user.email']) ?? '').trim();
  const name = (gitOrNull(root, ['config', 'user.name']) ?? '').trim();
  if (email === '') fail('git identity missing: set user.email (and user.name)');
  return name === '' ? `<${email}>` : `${name} <${email}>`;
}
