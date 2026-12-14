// Prints the number of runtime dependencies declared in package.json (NB-27):
// the keys of dependencies, optionalDependencies and peerDependencies, and the
// names in bundledDependencies (npm also reads the spelling bundleDependencies).
import { readFileSync } from 'node:fs';

const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
const FIELDS = ['dependencies', 'optionalDependencies', 'peerDependencies', 'bundledDependencies', 'bundleDependencies'];
const size = (value) => {
  if (Array.isArray(value)) return value.length;
  return value !== null && typeof value === 'object' ? Object.keys(value).length : 0;
};

process.stdout.write(`${FIELDS.reduce((sum, field) => sum + size(manifest[field]), 0)}\n`);
