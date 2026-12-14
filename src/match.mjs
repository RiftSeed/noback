import { spawnSync } from 'node:child_process';
import { lstatSync, realpathSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_TIMEOUT_S } from './config.mjs';
import { NobackError, fail } from './errors.mjs';
import { compileGlob, matchesAny } from './glob.mjs';
import { listTrackedEntries } from './git.mjs';
import { underRoot } from './paths.mjs';
import { countsFromEntries } from './values.mjs';

const WORKER = fileURLToPath(new URL('./match-worker.mjs', import.meta.url));
const MAX_BUFFER = 256 * 1024 * 1024;
const LINK_MODE = '120000';
const GITLINK_MODE = '160000';

// Both are byte strings: a real path need not be UTF-8 (NB-07).
// On Windows a real path is written with backslashes.
const SEPARATORS = process.platform === 'win32' ? [0x2f, 0x5c] : [0x2f];
const isInside = (real, realRoot) => real.equals(realRoot)
  || (real.length > realRoot.length && real.subarray(0, realRoot.length).equals(realRoot) && SEPARATORS.includes(real[realRoot.length]));

// NB-31: the real file behind a tracked path, or null when the path is gone from the working tree.
function resolveFile(name, root, realRoot, entry) {
  const abs = underRoot(root, entry.bytes);
  const stat = lstatSync(abs, { throwIfNoEntry: false });
  if (!stat) return null;
  const isLink = entry.mode === LINK_MODE || stat.isSymbolicLink();
  if (!isLink && !stat.isFile()) return null;
  let real;
  try {
    real = realpathSync.native(abs, { encoding: 'buffer' });
  } catch (error) {
    throw new NobackError(`ratchet "${name}": ${entry.path} is a broken link (${error.code})`, { cause: error });
  }
  if (!isInside(real, realRoot)) fail(`ratchet "${name}": ${entry.path} resolves outside the repository`);
  if (!statSync(real).isFile()) fail(`ratchet "${name}": ${entry.path} is a link to something that is not a file`);
  return real;
}

// NB-07: the search runs in a child process so that the ratchet's timeout can stop it.
function countAll(name, ratchet, root, paths) {
  const seconds = ratchet.timeout ?? DEFAULT_TIMEOUT_S;
  const result = spawnSync(process.execPath, [WORKER], {
    cwd: root,
    // The paths travel as base64: they are bytes, and JSON text is not.
    input: JSON.stringify({ pattern: ratchet.match.pattern, files: paths.map((path) => path.toString('base64')) }),
    encoding: 'utf8',
    timeout: seconds * 1000,
    killSignal: 'SIGKILL',
    maxBuffer: MAX_BUFFER,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  if (result.error?.code === 'ETIMEDOUT') fail(`ratchet "${name}": measure timed out after ${seconds}s`);
  if (result.error) fail(`ratchet "${name}": cannot run the search (${result.error.message})`);
  if (result.status !== 0) fail(`ratchet "${name}": the search failed: ${String(result.stderr).trim().split('\n')[0]}`);
  const counts = JSON.parse(result.stdout);
  if (!Array.isArray(counts) || counts.length !== paths.length) fail(`ratchet "${name}": the search returned an unexpected result`);
  return counts;
}

// NB-07: matches in tracked files, no shell, no file skipped for its content.
// A submodule is a gitlink, not a file: it is named, not searched, and not counted as a file.
export function matchFiles(name, ratchet, root) {
  const globs = ratchet.match.in.map(compileGlob);
  const realRoot = realpathSync.native(root, { encoding: 'buffer' });
  const reached = listTrackedEntries(root).filter((entry) => matchesAny(entry.path, globs));
  const notSearched = reached.filter((entry) => entry.mode === GITLINK_MODE).map((entry) => entry.path);
  const found = reached
    .filter((entry) => entry.mode !== GITLINK_MODE)
    .map((entry) => ({ rel: entry.path, real: resolveFile(name, root, realRoot, entry) }))
    .filter((file) => file.real !== null);
  // A glob that reaches nothing is a typo or a moved directory: it must not read as "zero matches".
  if (found.length === 0) fail(`ratchet "${name}": its globs reach no file, so nothing was measured`);
  const counts = countAll(name, ratchet, root, found.map((file) => file.real));
  const entries = found.map((file, index) => [file.rel, counts[index]]);
  const value = ratchet.type === 'number' ? entries.reduce((sum, [, count]) => sum + count, 0) : countsFromEntries(entries);
  return { value, notSearched };
}
