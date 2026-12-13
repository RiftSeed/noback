import { spawnSync } from 'node:child_process';
import { DEFAULT_TIMEOUT_S } from './config.mjs';
import { SafetywireError, fail } from './errors.mjs';
import { matchFiles } from './match.mjs';
import { parseValue } from './values.mjs';

export { DEFAULT_TIMEOUT_S };

const MAX_BUFFER = 256 * 1024 * 1024;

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

export function measureWire(name, wire, root) {
  if (wire.match) return matchFiles(name, wire, root);
  const stdout = runCommand(name, wire, root);
  try {
    return parseValue(wire.type, stdout);
  } catch (error) {
    throw new SafetywireError(`wire "${name}": ${error.message}`, { cause: error });
  }
}
