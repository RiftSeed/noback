// Shared by the measures of this repository: test titles and requirement ids.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const TITLE = /^\s*(?:test|it)\(\s*(['"])((?:\\.|(?!\1)[^\\\n])*)\1\s*,/gm;
const ID = /\bSW-\d{2}\b/g;

export function testTitles(root) {
  const dir = join(root, 'test');
  const files = readdirSync(dir).filter((name) => name.endsWith('.mjs')).sort();
  return files.flatMap((name) => {
    const source = readFileSync(join(dir, name), 'utf8');
    return [...source.matchAll(TITLE)].map((found) => found[2]);
  });
}

export const specIds = (root) => [...new Set(readFileSync(join(root, 'SPEC.md'), 'utf8').match(ID) ?? [])].sort();

export function untracedIds(root) {
  const titles = testTitles(root);
  return specIds(root).filter((id) => !titles.some((title) => title.startsWith(`${id} `) || title.includes(`${id} `)));
}
