// NB-38: the tracked state of the working tree, before and after the measures run.
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { fail } from './errors.mjs';
import { git } from './git.mjs';
import { pathText, splitNul, underRoot } from './paths.mjs';

const MAX_SHOWN = 5;
// Each part is length-prefixed, so two states cannot collide by moving bytes between parts.
const hashOf = (...parts) => createHash('sha256')
  .update(parts.map((part) => `${part.length}:`).join(''))
  .update(Buffer.concat(parts))
  .digest('hex');

// What a tracked path holds in the working tree, in a few bytes: no diff is printed, so no
// text-conversion program of the user runs and a large change cannot overflow a buffer.
function contentOf(root, bytes) {
  const abs = underRoot(root, bytes);
  const stat = lstatSync(abs, { throwIfNoEntry: false });
  if (!stat) return Buffer.from('absent');
  if (stat.isSymbolicLink()) return Buffer.concat([Buffer.from('link:'), readlinkSync(abs, { encoding: 'buffer' })]);
  if (!stat.isFile()) return Buffer.from('other');
  const executable = (stat.mode & 0o111) !== 0 ? 'x:' : 'f:';
  return Buffer.concat([Buffer.from(executable), createHash('sha256').update(readFileSync(abs)).digest()]);
}

// The status of tracked files only (untracked files cannot change what a measure reads from git),
// the whole index with its flags, and the content of every tracked path that differs from HEAD.
export function trackedState(root) {
  const status = git(root, ['status', '--porcelain', '--untracked-files=no', '--no-renames', '--ignore-submodules=none', '-z'], { buffer: true });
  // With the flags of every entry: one that tells git not to look at a file hides its change from the status.
  const index = git(root, ['ls-files', '-s', '-v', '-z'], { buffer: true });
  const changed = splitNul(status).map((entry) => entry.subarray(3));
  return { paths: changed.map(pathText), hash: hashOf(status, index, ...changed.map((bytes) => contentOf(root, bytes))) };
}

const listed = (paths) => `${paths.slice(0, MAX_SHOWN).join(', ')}${paths.length > MAX_SHOWN ? `, and ${paths.length - MAX_SHOWN} more` : ''}`;

// In CI the measures must start from the committed tree, so that nothing the change did to
// a tracked file before the check can shape what the base's measures read.
export function assertCleanStart(state) {
  if (state.paths.length > 0) fail(`CI is set and tracked files differ from HEAD: ${listed(state.paths)}`);
}

// Checked after every measure, not only at the end: a later measure could put the file back.
export function assertUnchanged(before, after, name) {
  if (before.hash === after.hash) return;
  const changed = after.paths.filter((path) => !before.paths.includes(path));
  fail(`the measure of ratchet "${name}" changed tracked files${changed.length > 0 ? `: ${listed(changed)}` : ''}`);
}
