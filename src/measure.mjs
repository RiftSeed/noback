import { spawnSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_TIMEOUT_S } from './config.mjs';
import { SafetywireError, fail } from './errors.mjs';
import { globToRegex, matchesAny } from './glob.mjs';
import { listTracked } from './git.mjs';
import { countsFromEntries, parseValue } from './values.mjs';

export { DEFAULT_TIMEOUT_S };

const MAX_BUFFER = 256 * 1024 * 1024;
const BINARY_PROBE = 8000;

function firstLine(text) {
  return String(text ?? '').trim().split('\n')[0];
}

// SW-06: a shell command from the repository root.
function runCommand(name, wire, root) {
  const seconds = wire.timeout ?? DEFAULT_TIMEOUT_S;
  const result = spawnSync(wire.run, {
    shell: true,
    cwd: root,
    encoding: 'utf8',
    timeout: seconds * 1000,
    maxBuffer: MAX_BUFFER,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.error?.code === 'ETIMEDOUT') fail(`wire "${name}": measure timed out after ${seconds}s`);
  if (result.error) fail(`wire "${name}": cannot run the measure (${result.error.message})`);
  if (result.status !== 0) {
    const detail = firstLine(result.stderr);
    fail(`wire "${name}": measure exited with status ${result.status ?? result.signal}${detail ? `: ${detail}` : ''}`);
  }
  return result.stdout;
}

function countInFile(root, rel, pattern) {
  const stat = lstatSync(join(root, rel), { throwIfNoEntry: false });
  if (!stat || !stat.isFile()) return 0;
  const buffer = readFileSync(join(root, rel));
  if (buffer.subarray(0, BINARY_PROBE).includes(0)) return 0;
  return [...buffer.toString('utf8').matchAll(pattern)].length;
}

// SW-07: matches in tracked files, no shell.
function matchFiles(wire, root) {
  const globs = wire.match.in.map(globToRegex);
  const pattern = new RegExp(wire.match.pattern, 'g');
  const files = listTracked(root).filter((rel) => matchesAny(rel, globs));
  const entries = files.map((rel) => [rel, countInFile(root, rel, pattern)]);
  if (wire.type === 'number') return entries.reduce((sum, [, count]) => sum + count, 0);
  return countsFromEntries(entries);
}

export function measureWire(name, wire, root) {
  if (wire.match) return matchFiles(wire, root);
  const stdout = runCommand(name, wire, root);
  try {
    return parseValue(wire.type, stdout);
  } catch (error) {
    throw new SafetywireError(`wire "${name}": ${error.message}`, { cause: error });
  }
}
