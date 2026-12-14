// NB-36: text that comes from the repository (names, keys, items, paths, reasons, references)
// must not forge output. Every place that builds output goes through this module.

// Category C (control, format, surrogate, private use, unassigned) and the line and paragraph separators.
const UNSAFE = /[\p{C}\p{Zl}\p{Zp}]/gu;
const NAMED = new Map([['\n', '\\n'], ['\r', '\\r'], ['\t', '\\t']]);
// A workflow command starts a line with `::`: its first colon is written out, after any kind of space.
const LEADING_COLON = /^(\s*):/u;

const hex = (code, width) => code.toString(16).padStart(width, '0');

function escapeChar(char) {
  const named = NAMED.get(char);
  if (named !== undefined) return named;
  const code = char.codePointAt(0);
  if (code <= 0xff) return `\\x${hex(code, 2)}`;
  return code <= 0xffff ? `\\u${hex(code, 4)}` : `\\u{${hex(code, 1)}}`;
}

// For the terminal.
export const escapeText = (text) => String(text).replace(UNSAFE, escapeChar).replace(LEADING_COLON, '$1\\x3a');

// For a `::error` workflow command: GitHub reads %, CR and LF itself, and the text has no raw line break left.
export const escapeAnnotation = (text) => escapeText(text).replaceAll('%', '%25');

const PLAIN = /^[A-Za-z0-9 ._/-]$/;

// For the step summary: whatever is not a letter, a digit, a space or . _ / - becomes a decimal
// numeric character reference, so that neither Markdown nor a link can come out of repository text.
export const escapeSummary = (text) => Array.from(String(text), (char) => (PLAIN.test(char) ? char : `&#${char.codePointAt(0)};`)).join('');
