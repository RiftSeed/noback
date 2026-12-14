// Child process of `match` ratchets (NB-07). Input on stdin as JSON:
// { pattern, files: [absolute path, base64 of its bytes] }. Output on stdout as JSON: one count per file, in order.
// Every file is read as bytes and searched as UTF-8 (lossy, never an error). A file with a
// NUL byte is also searched as UTF-16 in both byte orders, because UTF-16 text is full of NULs
// and a latin1 or UTF-8 reading alone would hide every match in it.
import { readFileSync } from 'node:fs';

const { pattern, files } = JSON.parse(readFileSync(0, 'utf8'));
const regex = new RegExp(pattern, 'g');
const count = (text) => [...text.matchAll(regex)].length;

// swap16 needs an even length: a trailing odd byte is no UTF-16 unit anyway.
const swapped = (bytes) => Buffer.from(bytes.subarray(0, bytes.length - (bytes.length % 2))).swap16();

function countFile(encoded) {
  const bytes = readFileSync(Buffer.from(encoded, 'base64'));
  let total = count(bytes.toString('utf8'));
  if (bytes.includes(0)) total += count(bytes.toString('utf16le')) + count(swapped(bytes).toString('utf16le'));
  return total;
}

process.stdout.write(JSON.stringify(files.map(countFile)));
