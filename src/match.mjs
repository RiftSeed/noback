import { spawnSync } from 'node:child_process';
import { lstatSync, realpathSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_TIMEOUT_S } from './config.mjs';
import { SafetywireError, fail } from './errors.mjs';
import { globToRegex, matchesAny } from './glob.mjs';
import { listTrackedEntries } from './git.mjs';
import { countsFromEntries } from './values.mjs';

const WORKER = fileURLToPath(new URL('./match-worker.mjs', import.meta.url));
const MAX_BUFFER = 256 * 1024 * 1024;
const LINK_MODE = '120000';

const isInside = (real, realRoot) => real === realRoot || real.startsWith(realRoot + sep);

// SW-31: the real file behind a tracked path, or null when the path is gone from the working tree.
function resolveFile(name, root, realRoot, entry) {
  const abs = join(root, entry.path);
  const stat = lstatSync(abs, { throwIfNoEntry: false });
  if (!stat) return null;
  const isLink = entry.mode === LINK_MODE || stat.isSymbolicLink();
  if (!isLink && !stat.isFile()) return null;
  let real;
  try {
    real = realpathSync(abs);
  } catch (error) {
    throw new SafetywireError(`wire "${name}": ${entry.path} is a broken link (${error.code})`, { cause: error });
  }
  if (!isInside(real, realRoot)) fail(`wire "${name}": ${entry.path} resolves outside the repository`);
  if (!statSync(real).isFile()) fail(`wire "${name}": ${entry.path} is a link to something that is not a file`);
  return real;
}

// SW-07: the search runs in a child process so that the wire's timeout can stop it.
function countAll(name, wire, root, paths) {
  const seconds = wire.timeout ?? DEFAULT_TIMEOUT_S;
  const result = spawnSync(process.execPath, [WORKER], {
    cwd: root,
    input: JSON.stringify({ pattern: wire.match.pattern, files: paths }),
    encoding: 'utf8',
    timeout: seconds * 1000,
    killSignal: 'SIGKILL',
    maxBuffer: MAX_BUFFER,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  if (result.error?.code === 'ETIMEDOUT') fail(`wire "${name}": measure timed out after ${seconds}s`);
  if (result.error) fail(`wire "${name}": cannot run the search (${result.error.message})`);
  if (result.status !== 0) fail(`wire "${name}": the search failed: ${String(result.stderr).trim().split('\n')[0]}`);
  const counts = JSON.parse(result.stdout);
  if (!Array.isArray(counts) || counts.length !== paths.length) fail(`wire "${name}": the search returned an unexpected result`);
  return counts;
}

// SW-07: matches in tracked files, no shell, no file skipped for its content.
export function matchFiles(name, wire, root) {
  const globs = wire.match.in.map(globToRegex);
  const realRoot = realpathSync(root);
  const found = listTrackedEntries(root)
    .filter((entry) => matchesAny(entry.path, globs))
    .map((entry) => ({ rel: entry.path, real: resolveFile(name, root, realRoot, entry) }))
    .filter((file) => file.real !== null);
  const counts = countAll(name, wire, root, found.map((file) => file.real));
  const entries = found.map((file, index) => [file.rel, counts[index]]);
  if (wire.type === 'number') return entries.reduce((sum, [, count]) => sum + count, 0);
  return countsFromEntries(entries);
}
