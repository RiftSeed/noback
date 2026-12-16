import { spawnSync } from 'node:child_process';
import { DEFAULT_TIMEOUT_S } from './config.mjs';
import { NobackError, fail } from './errors.mjs';
import { realpathSync } from 'node:fs';
import { parseFormat } from './formats.mjs';
import { listedOutput } from './listings.mjs';
import { matchFiles } from './match.mjs';
import { parseValue } from './values.mjs';

export { DEFAULT_TIMEOUT_S };

const MAX_BUFFER = 256 * 1024 * 1024;

function firstLine(text) {
  return String(text ?? '').trim().split('\n')[0];
}

// NB-06: a shell command from the repository root.
function runCommand(name, ratchet, root) {
  const seconds = ratchet.timeout ?? DEFAULT_TIMEOUT_S;
  const result = spawnSync(ratchet.run, {
    shell: true,
    cwd: root,
    encoding: 'utf8',
    timeout: seconds * 1000,
    maxBuffer: MAX_BUFFER,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.error?.code === 'ETIMEDOUT') fail(`ratchet "${name}": measure timed out after ${seconds}s`);
  if (result.error) fail(`ratchet "${name}": cannot run the measure (${result.error.message})`);
  if (result.status !== 0) {
    const detail = firstLine(result.stderr);
    fail(`ratchet "${name}": measure exited with status ${result.status ?? result.signal}${detail ? `: ${detail}` : ''}`);
  }
  return result.stdout;
}

// A runner may print paths through the real path of the root.
function realRoots(root) {
  try {
    return [realpathSync.native(root)];
  } catch {
    return [];
  }
}

// The value, and what a `match` reached and did not search: submodules (NB-07) and links to directories (NB-31).
// `held` is the lock entry and the commit before the change, for a match whose files all left (NB-07).
export function measureDetailed(name, ratchet, root, settled = [], held = {}) {
  if (ratchet.match) return matchFiles(name, ratchet, root, settled, held);
  // NB-221: a listing of the tests by name, read from the job that ran it, when the check was given one.
  const stdout = listedOutput(name, ratchet) ?? runCommand(name, ratchet, root);
  try {
    const value = ratchet.format ? parseFormat(ratchet.format, stdout, root, realRoots(root)) : parseValue(ratchet.type, stdout);
    return { value, notSearched: [], linkedDirectories: [], idleGlobs: [] };
  } catch (error) {
    throw new NobackError(`ratchet "${name}": ${error.message}`, { cause: error });
  }
}

export const measureRatchet = (name, ratchet, root, settled = []) => measureDetailed(name, ratchet, root, settled).value;

// The globs of a `match` ratchet, as the ones a lock or a base already accepted.
export const globsOf = (ratchet) => ratchet?.match?.in ?? [];
