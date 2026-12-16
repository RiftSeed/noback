// Shared by the measures of this repository: test titles and requirement ids.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHILD = fileURLToPath(new URL('./titles-child.mjs', import.meta.url));
// Round 9, track H: the identifiers reached NB-100, so an id has two or three digits.
const ID = /\bNB-\d{2,3}\b/g;

// NB-29: the titles come from the runner's registrations, not from the text of the files.
// A child process keeps the hooks and the loaded test files out of this one.
export function testTitles(root) {
  const out = execFileSync(process.execPath, [CHILD, root], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(out);
}

export const specIds = (root) => [...new Set(readFileSync(join(root, 'SPEC.md'), 'utf8').match(ID) ?? [])].sort();

export function untracedIds(root) {
  const titles = testTitles(root);
  return specIds(root).filter((id) => !titles.some((title) => title.startsWith(`${id} `)));
}
