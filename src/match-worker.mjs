// Child process of `match` ratchets (NB-07). Input on stdin as JSON:
// { pattern, files: [absolute path] }. Output on stdout as JSON: one count per file, in order.
// Every file is read as bytes and searched as latin1, so no content is skipped.
import { readFileSync } from 'node:fs';

const { pattern, files } = JSON.parse(readFileSync(0, 'utf8'));
const regex = new RegExp(pattern, 'g');
const counts = files.map((path) => [...readFileSync(path).toString('latin1').matchAll(regex)].length);
process.stdout.write(JSON.stringify(counts));
