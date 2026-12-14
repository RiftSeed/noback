// NB-07: git does not promise that a path is UTF-8, so a tracked path is a byte string.
// Files are opened by their bytes. The text form serves globs, keys and display.
import { isUtf8 } from 'node:buffer';

const hex = (byte) => `\\x${byte.toString(16).padStart(2, '0')}`;

// The length a lead byte announces, or 0 when it cannot lead a sequence.
function announced(lead) {
  if (lead < 0x80) return 1;
  if (lead >= 0xc2 && lead <= 0xdf) return 2;
  if (lead >= 0xe0 && lead <= 0xef) return 3;
  if (lead >= 0xf0 && lead <= 0xf4) return 4;
  return 0;
}

// A backslash that would read as one of our own escapes is written \x5c, so the text names one path only.
const guard = (text) => text.replace(/\\(?=x[0-9a-f]{2})/g, '\\x5c');

// Valid UTF-8 decodes as it is; every byte that is not part of a valid sequence is written \xNN.
export function pathText(bytes) {
  if (isUtf8(bytes)) return guard(bytes.toString('utf8'));
  const parts = [];
  let at = 0;
  let valid = at;
  const flush = () => { if (at > valid) parts.push(guard(bytes.subarray(valid, at).toString('utf8'))); };
  while (at < bytes.length) {
    const size = announced(bytes[at]);
    const chunk = size > 0 ? bytes.subarray(at, at + size) : null;
    if (chunk !== null && chunk.length === size && isUtf8(chunk)) {
      at += size;
    } else {
      flush();
      parts.push(hex(bytes[at]));
      at += 1;
      valid = at;
    }
  }
  flush();
  return parts.join('');
}

// The inverse, for a key that was built from a path: \xNN is one byte, the rest is UTF-8.
export function pathBytes(text) {
  const pieces = text.split(/(\\x[0-9a-f]{2})/);
  return Buffer.concat(pieces.map((piece, index) => (
    index % 2 === 1 ? Buffer.from([Number.parseInt(piece.slice(2), 16)]) : Buffer.from(piece, 'utf8')
  )));
}

// An absolute path made of the root and a relative path in bytes.
export const underRoot = (root, bytes) => Buffer.concat([Buffer.from(`${root}/`), bytes]);

export const splitNul = (buffer) => {
  const out = [];
  let start = 0;
  for (let at = buffer.indexOf(0); at !== -1; at = buffer.indexOf(0, start)) {
    if (at > start) out.push(buffer.subarray(start, at));
    start = at + 1;
  }
  if (start < buffer.length) out.push(buffer.subarray(start));
  return out;
};
