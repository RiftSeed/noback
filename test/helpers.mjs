import { after } from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const BIN = join(ROOT, 'bin', 'safetywire.mjs');

const created = [];
after(() => {
  for (const dir of created) rmSync(dir, { recursive: true, force: true });
});

export function tmp(prefix = 'sw-') {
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
  delete env.SAFETYWIRE_TODAY;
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

export const wire = (fields) => ({ why: 'because it matters', ...fields });
export const config = (wires, extra = {}) => ({ version: 1, ...extra, wires });
export const lockOf = (wires) => ({ version: 1, wires });

// A repo with one number wire read from value.txt and locked at `lock`.
export function numberRepo({ value = 3, lock = 3, better = 'lower', extra = {} } = {}) {
  return makeRepo({
    'value.txt': `${value}\n`,
    'safetywire.json': config({ n: wire({ type: 'number', better, run: 'cat value.txt' }) }, extra),
    'safetywire.lock.json': lockOf({ n: lock }),
  });
}

export const matchWire = (pattern, globs, fields = {}) =>
  wire({ type: 'number', better: 'lower', match: { pattern, in: globs }, ...fields });

// A repo on main with one match wire locked at `lock`, then a feature branch checked out.
export function matchRepo(files, pattern, globs, lock, fields = {}) {
  const repo = makeRepo({
    ...files,
    'safetywire.json': config({ t: matchWire(pattern, globs, fields) }),
    'safetywire.lock.json': lockOf({ t: lock }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  return repo;
}
