// Child process of `match` ratchets (NB-07). Input on stdin as JSON:
// { pattern, files: [path, base64 of its bytes] }. Output on stdout as JSON: one count per file, in order.
// Every file is read as bytes and searched as UTF-8 (lossy, never an error). A file with a NUL byte
// or a UTF-16 byte order mark is also searched as UTF-16 in both byte orders and, with its NUL bytes
// removed, as single-byte text: UTF-16 and UTF-32 text is full of NULs and a UTF-8 reading alone
// would hide every match in it. The counts add up, so the total may be high and is never low.
import { readFileSync } from 'node:fs';

const { pattern, files } = JSON.parse(readFileSync(0, 'utf8'));
// m: `^` and `$` match at every line boundary, as the specification says.
const regex = new RegExp(pattern, 'gm');
const count = (text) => [...text.matchAll(regex)].length;

// swap16 needs an even length: a trailing odd byte is no UTF-16 unit anyway.
const swapped = (bytes) => Buffer.from(bytes.subarray(0, bytes.length - (bytes.length % 2))).swap16();
const withoutNul = (bytes) => Buffer.from(bytes.filter((byte) => byte !== 0)).toString('latin1');
const hasBom = (bytes) => bytes.length >= 2 && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff));

function countFile(encoded) {
  const bytes = readFileSync(Buffer.from(encoded, 'base64'));
  let total = count(bytes.toString('utf8'));
  if (bytes.includes(0) || hasBom(bytes)) {
    total += count(bytes.toString('utf16le')) + count(swapped(bytes).toString('utf16le')) + count(withoutNul(bytes));
  }
  return total;
}

process.stdout.write(JSON.stringify(files.map(countFile)));
