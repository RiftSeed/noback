// Node 22 treats `node --test test/` as a file path, so this entry loads every
// test file itself. It makes `npm test` work as the package declares it.
import { readdirSync } from 'node:fs';

const dir = new URL('.', import.meta.url);
const names = readdirSync(dir).filter((name) => name.endsWith('.test.mjs')).sort();
for (const name of names) {
  await import(new URL(name, dir));
}
