// Prints the number of runtime dependencies declared in package.json (SW-27).
import { readFileSync } from 'node:fs';

const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
process.stdout.write(`${Object.keys(manifest.dependencies ?? {}).length}\n`);
