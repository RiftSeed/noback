import { readFileSync } from 'node:fs';

const manifest = new URL('../package.json', import.meta.url);

export const { name: PACKAGE, version: VERSION } = JSON.parse(readFileSync(manifest, 'utf8'));

// NB-526: the SHA-512 of this copy as npm wrote it down when it installed it (npx, npm install): npm
// keeps it in node_modules/.package-lock.json, two folders above a scoped package. null for a copy
// that no registry gave, of another version, or installed by a tool that keeps no such file.
const INTEGRITY = /^sha512-[A-Za-z0-9+/]{86}==$/;
export function installedIntegrity(notes = new URL('../../../.package-lock.json', import.meta.url)) {
  let found;
  try {
    found = JSON.parse(readFileSync(notes, 'utf8')).packages?.[`node_modules/${PACKAGE}`];
  } catch {
    return null;
  }
  const known = found?.version === VERSION && /^https?:/.test(String(found.resolved)) && INTEGRITY.test(String(found.integrity));
  return known ? found.integrity : null;
}
