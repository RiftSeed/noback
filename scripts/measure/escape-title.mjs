// A test title is repository text: it must stay on one line and carry no control character.
// The same rules as src/escape.mjs, copied here on purpose: this directory is part of the judge,
// and a measure that imported from src/ would change without anyone being asked.
const UNSAFE = /[\p{C}\p{Zl}\p{Zp}]/gu;
const NAMED = new Map([['\n', '\\n'], ['\r', '\\r'], ['\t', '\\t']]);
const hex = (code, width) => code.toString(16).padStart(width, '0');

function escapeChar(char) {
  const named = NAMED.get(char);
  if (named !== undefined) return named;
  const code = char.codePointAt(0);
  if (code <= 0xff) return `\\x${hex(code, 2)}`;
  return code <= 0xffff ? `\\u${hex(code, 4)}` : `\\u{${hex(code, 1)}}`;
}

export const escapeTitle = (title) => String(title).replace(UNSAFE, escapeChar).replace(/^( *):/, '$1\\x3a');
