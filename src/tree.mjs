// NB-38: the tracked state of the working tree, before and after the measures run.
import { createHash } from 'node:crypto';
import { fail } from './errors.mjs';
import { git, gitOrNull } from './git.mjs';
import { pathText, splitNul } from './paths.mjs';

const MAX_SHOWN = 5;
// Each part is length-prefixed, so two states cannot collide by moving bytes between parts.
const hashOf = (...parts) => createHash('sha256')
  .update(parts.map((part) => `${part.length}:`).join(''))
  .update(Buffer.concat(parts))
  .digest('hex');

// The status of tracked files only (untracked files cannot change what a measure reads from git),
// and the content of every difference against HEAD. Without a HEAD the index and the tree are hashed.
export function trackedState(root) {
  const status = git(root, ['status', '--porcelain', '--untracked-files=no', '--no-renames', '-z'], { buffer: true });
  const diff = gitOrNull(root, ['diff', '--no-ext-diff', 'HEAD'], { buffer: true })
    ?? Buffer.concat([git(root, ['diff', '--no-ext-diff'], { buffer: true }), git(root, ['diff', '--no-ext-diff', '--cached'], { buffer: true })]);
  const paths = splitNul(status).map((entry) => pathText(entry.subarray(3)));
  return { paths, hash: hashOf(status, diff) };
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
