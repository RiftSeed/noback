import { execFileSync } from 'node:child_process';
import { NobackError, fail } from './errors.mjs';
import { sortedUnique } from './util.mjs';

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

export const repoRoot = (cwd) => git(cwd, ['rev-parse', '--show-toplevel']).trim();

export const listTracked = (root) => lines(git(root, ['ls-files', '-z']));

// Tracked entries with their index mode: `ls-files -s -z` gives "<mode> <sha> <stage>\t<path>".
export function listTrackedEntries(root) {
  return lines(git(root, ['ls-files', '-s', '-z'])).map((entry) => {
    const tab = entry.indexOf('\t');
    return { mode: entry.slice(0, entry.indexOf(' ')), path: entry.slice(tab + 1) };
  });
}

export function headCommit(root) {
  const out = gitOrNull(root, ['rev-parse', '--verify', '-q', 'HEAD^{commit}']);
  return out === null ? null : out.trim();
}

export const isDirty = (root) => git(root, ['status', '--porcelain']).trim() !== '';

// NB-15: the commit a ref names. The judge is read from this commit, never from a merge base.
export function resolveCommit(root, ref) {
  if (ref.startsWith('-')) fail(`invalid base ref "${ref}"`);
  return git(root, ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`]).trim();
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

export const listAt = (root, commit, dir) =>
  lines(git(root, ['ls-tree', '-r', '-z', '--name-only', commit, '--', dir]));

// Tracked changes against the commit plus untracked files, sorted.
export function changedSince(root, commit) {
  const changed = lines(git(root, ['diff', '--name-only', '-z', '--no-renames', commit]));
  const untracked = lines(git(root, ['ls-files', '--others', '--exclude-standard', '-z']));
  return sortedUnique([...changed, ...untracked]);
}

// NB-35: the identifier of this repository, the lowest SHA among its root commits.
// A shallow clone cuts the history, so its first commit is unknown: that is an error, never a guess.
export function repoIdentifier(root) {
  if (git(root, ['rev-parse', '--is-shallow-repository']).trim() === 'true') {
    fail('this is a shallow clone: the identifier of the repository is unknown (clone again without --depth)');
  }
  const roots = git(root, ['rev-list', '--max-parents=0', 'HEAD']).split('\n').map((sha) => sha.trim()).filter((sha) => sha !== '');
  if (roots.length === 0) fail('the repository has no commit, so it has no identifier');
  return roots.sort()[0];
}

export function identity(root) {
  const email = (gitOrNull(root, ['config', 'user.email']) ?? '').trim();
  const name = (gitOrNull(root, ['config', 'user.name']) ?? '').trim();
  if (email === '') fail('git identity missing: set user.email (and user.name)');
  return name === '' ? `<${email}>` : `${name} <${email}>`;
}
