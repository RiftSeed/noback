import { execFileSync } from 'node:child_process';
import { NobackError, fail } from './errors.mjs';
import { isUtf8 } from 'node:buffer';
import { pathBytes, pathText, splitNul } from './paths.mjs';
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

// Tracked entries with their index mode.
export function listTrackedEntries(root) {
  return splitNul(git(root, ['ls-files', '-s', '-z'], { buffer: true })).map((record) => {
    const { fields, ...entry } = splitRecord(record);
    return { mode: fields[0], sha: fields[1], ...entry };
  });
}

export const trackedPaths = (root) => listTrackedEntries(root).map((entry) => entry.path);

export function headCommit(root) {
  const out = gitOrNull(root, ['rev-parse', '--verify', '-q', 'HEAD^{commit}']);
  return out === null ? null : out.trim();
}

export const isDirty = (root) => git(root, ['status', '--porcelain']).trim() !== '';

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

// NB-15: file content at a commit as a Buffer, or null only when the path does not
// exist there. An unreadable commit or tree, or any other git failure, throws.
export function showAt(root, commit, path) {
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
  return splitNul(git(root, ['ls-tree', '-r', '-z', commit, ...where], { buffer: true }))
    .map(splitRecord)
    .filter(({ fields }) => fields[1] === 'blob' || (links && fields[1] === 'commit'))
    .map(({ fields, ...entry }) => ({ sha: fields[2], link: fields[1] === 'commit', ...entry }));
}

export const blobAt = (root, sha) => git(root, ['cat-file', 'blob', sha], { buffer: true });

// Tracked changes against the commit plus untracked files, once each, sorted by name.
export function changedSince(root, commit) {
  const changed = splitNul(git(root, ['diff', '--name-only', '-z', '--no-renames', commit], { buffer: true }));
  const untracked = splitNul(git(root, ['ls-files', '--others', '--exclude-standard', '-z'], { buffer: true }));
  const unique = new Map([...changed, ...untracked].map((bytes) => [bytes.toString('latin1'), pathEntry(bytes)]));
  return [...unique.values()].sort((a, b) => cmp(a.path, b.path));
}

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

const PATHS_PER_CALL = 200;
// A path named to git as it is written, with no pattern in it.
const literal = (path) => `:(literal)${path}`;

// NB-22: whether a commit made after one that added `file` deleted one of `paths` (a rename is a
// deletion). Null when the history cannot tell: a shallow clone, a file no commit added, or a path
// that is not UTF-8 and so cannot be named to git on every system. A merge is compared with each
// of its parents, and a file added by more than one commit is followed from each of them.
export function deletedAfter(root, file, paths) {
  if (isShallow(root)) return null;
  const bytes = paths.map(pathBytes);
  if (!bytes.every((path) => isUtf8(path))) return null;
  const added = gitOrNull(root, ['log', '--full-history', '--diff-filter=A', '--format=%H', '--', literal(file)]);
  const starts = (added ?? '').split('\n').map((sha) => sha.trim()).filter((sha) => sha !== '');
  if (starts.length === 0) return null;
  for (const start of starts) {
    for (let at = 0; at < bytes.length; at += PATHS_PER_CALL) {
      const some = bytes.slice(at, at + PATHS_PER_CALL).map((path) => literal(path.toString('utf8')));
      const found = git(root, ['log', '--full-history', '-m', '--no-renames', '--diff-filter=D', '--format=%H', '-n', '1', `${start}..HEAD`, '--', ...some]);
      if (found.trim() !== '') return true;
    }
  }
  return false;
}
