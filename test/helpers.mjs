import { after } from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Some tests need a file name NTFS cannot hold, or a measure written for a POSIX shell.
export const posixOnly = process.platform === 'win32' ? { skip: 'needs a POSIX file system or shell' } : {};

// A name that is not valid UTF-8 exists on Linux only: NTFS and the file system of macOS refuse it.
export const anyByteNames = process.platform === 'linux' ? {} : { skip: 'this file system refuses a file name that is not UTF-8' };
// /dev/full, a device on which every write fails for lack of space, exists on Linux only.
export const linuxOnly = process.platform === 'linux' ? {} : { skip: 'needs /dev/full' };

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const BIN = join(ROOT, 'bin', 'noback.mjs');

const created = [];
after(() => {
  for (const dir of created) rmSync(dir, { recursive: true, force: true });
});

export function tmp(prefix = 'nb-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  created.push(dir);
  return dir;
}

export function git(dir, ...args) {
  return execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
}

export function write(dir, rel, content) {
  const path = join(dir, rel);
  mkdirSync(dirname(path), { recursive: true });
  const text = typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`;
  writeFileSync(path, text);
}

export function commitAll(dir, message = 'change') {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', message);
  return git(dir, 'rev-parse', 'HEAD');
}

export function makeRepo(files = {}) {
  const dir = tmp();
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'Test Dev');
  git(dir, 'config', 'user.email', 'dev@example.com');
  git(dir, 'config', 'commit.gpgsign', 'false');
  for (const [rel, content] of Object.entries(files)) write(dir, rel, content);
  if (Object.keys(files).length > 0) commitAll(dir, 'initial');
  return dir;
}

export function cleanEnv(extra = {}) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith('GITHUB_')) delete env[key];
  }
  delete env.NO_COLOR;
  delete env.NOBACK_TODAY;
  delete env.CI;
  return { ...env, ...extra };
}

export function cli(dir, args, { env = {}, input } = {}) {
  const result = spawnSync(process.execPath, [BIN, ...args], {
    cwd: dir,
    encoding: 'utf8',
    env: cleanEnv(env),
    input,
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

export const ratchet = (fields) => ({ why: 'because it matters', ...fields });
// `approval` is required since 0.2; the tests that are not about it run in mode record, as before.
export const config = (ratchets, extra = {}) => ({ version: 1, approval: { mode: 'record' }, ...extra, ratchets });
export const lockOf = (ratchets) => ({ version: 1, ratchets });

// A repo with one number ratchet read from value.txt and locked at `lock`.
export function numberRepo({ value = 3, lock = 3, better = 'lower', extra = {} } = {}) {
  return makeRepo({
    'value.txt': `${value}\n`,
    'noback.json': config({ n: ratchet({ type: 'number', better, run: 'cat value.txt' }) }, extra),
    'noback.lock.json': lockOf({ n: lock }),
  });
}

export const matchRatchet = (pattern, globs, fields = {}) =>
  ratchet({ type: 'number', better: 'lower', match: { pattern, in: globs }, ...fields });

// A repo on main with one match ratchet locked at `lock`, then a feature branch checked out.
export function matchRepo(files, pattern, globs, lock, fields = {}) {
  const repo = makeRepo({
    ...files,
    'noback.json': config({ t: matchRatchet(pattern, globs, fields) }),
    'noback.lock.json': lockOf({ t: lock }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  return repo;
}

// NB-190: the approvals file the action writes for a pull request at HEAD, approved by `login` (or by
// nobody with null), written outside the tree; its path.
export function approvedBy(repo, login = 'owner') {
  const dir = tmp();
  const head = git(repo, 'rev-parse', 'HEAD');
  const reviews = login === null ? [] : [{ login, type: 'User', state: 'APPROVED', commit_id: head, submitted_at: '2026-12-16T10:00:00Z' }];
  write(dir, 'approvals.json', { schema: 'noback.approvals/1', repository: 'owner/repo', pull_request: 7, head_sha: head, merge_commit_sha: null, author: 'dev', commit_logins: ['dev'], reviews });
  return join(dir, 'approvals.json');
}
