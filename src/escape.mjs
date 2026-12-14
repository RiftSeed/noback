// NB-36: text that comes from the repository (names, keys, items, paths, reasons, references)
// must not forge output. Every place that builds output goes through this module.

// C0, DEL and C1 controls, and the line and paragraph separators U+2028 and U+2029.
const UNSAFE = /[\p{Cc}\p{Zl}\p{Zp}]/gu;
const NAMED = new Map([['\n', '\\n'], ['\r', '\\r'], ['\t', '\\t']]);

const hex = (code, width) => code.toString(16).padStart(width, '0');

function escapeChar(char) {
  const named = NAMED.get(char);
  if (named !== undefined) return named;
  const code = char.charCodeAt(0);
  return code <= 0xff ? `\\x${hex(code, 2)}` : `\\u${hex(code, 4)}`;
}

// For the terminal.
export const escapeText = (text) => String(text).replace(UNSAFE, escapeChar);

// For a `::error` workflow command: GitHub reads %, CR and LF itself, and the text has no raw line break left.
export const escapeAnnotation = (text) => escapeText(text).replaceAll('%', '%25');

// For the step summary: Markdown syntax first (so the backslashes of the control escapes stay literal), then controls.
export const escapeMarkdown = (text) => escapeText(String(text).replace(/[|\\`<>[\]*_]/g, '\\$&'));
