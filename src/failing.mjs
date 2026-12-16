// NB-212: Round 14, track P. 16 Dec 2026, the replay of trpc: three commits wrote new tests as `it.fails`
// to document bugs the project knew of, and each took a record. The coordinator: "A NEW test written as
// `it.fails` documents a known bug, and should not cost a record." A finding of `skipped-tests` that
// marks a test to fail (`.fails` of Vitest, `.failing` of Jest, `@pytest.mark.xfail` on a function) is a
// claim of the change when no file of the base holds the title of that test: the approval of the pull
// request settles it (NB-190). Put on a test the base held, it turns a passing test into an expected
// failure, and takes a record as before. A title that cannot be read as a literal is no claim.
import { closeOf, skipBlank, skipJs, templateEnd } from './rows.mjs';

// NB-259: the whole chain of modifiers around the mark (`test.serial.failing`).
const CHAIN = '(?:\\.(?:concurrent|sequential|serial|each|for|cb|retries|only))*';
const JS_FAILS = new RegExp(`(?:\\b(?:it|test|describe)|(?<![\\w$.])(?:specify|context|suite))(${CHAIN}\\.(?:fails|failing)${CHAIN})\\b`);
const PY_XFAIL = /^@[\w.]*\bmark\.xfail\b/;
const PY_DEF = /^[ \t]*(?:async[ \t]+)?def[ \t]+(test\w*)[ \t]*\(/;
// How many lines a decorator may stand above the function it marks.
const DECORATOR_REACH = 20;

// The text of a string literal of JavaScript that starts at `at`, or null.
function literalAt(text, at) {
  const quote = text[at];
  if (quote === '`') {
    const end = templateEnd(text, at);
    return end === -1 ? null : text.slice(at + 1, end);
  }
  if (quote !== "'" && quote !== '"') return null;
  let out = '';
  for (let i = at + 1; i < text.length; i += 1) {
    const c = text[i];
    if (c === '\\') {
      out += text[i + 1] ?? '';
      i += 1;
    } else if (c === quote) return out;
    else if (c === '\n') return null;
    else out += c;
  }
  return null;
}

// The title of the test declared by `it.fails(...)` or `it.fails.each(table)(...)` at `at`.
function jsTitle(text, at, chain) {
  let i = at;
  if (/\beach\b/.test(chain)) {
    if (text[i] === '`') {
      const end = templateEnd(text, i);
      if (end === -1) return null;
      i = end + 1;
    } else {
      if (text[i] !== '(') return null;
      const close = closeOf(text, i, skipJs);
      if (close === -1) return null;
      i = close + 1;
    }
    i = skipBlank(text, i, skipJs);
  }
  if (text[i] !== '(') return null;
  return literalAt(text, skipBlank(text, i + 1, skipJs));
}

// The function an xfail decorator on line `index` marks: the first `def` below it, past other decorators
// and the lines of a decorator written on several lines; null when a class or a statement comes first.
function pyTitle(lines, index) {
  let depth = 0;
  for (let i = index; i < Math.min(lines.length, index + DECORATOR_REACH); i += 1) {
    const line = lines[i];
    if (depth === 0 && i > index) {
      const found = PY_DEF.exec(line);
      if (found !== null) return found[1];
      if (!/^[ \t]*(?:@|#|$)/.test(line)) return null;
    }
    for (const c of line) depth += c === '(' || c === '[' ? 1 : c === ')' || c === ']' ? -1 : 0;
  }
  return null;
}

// The title of the test that the finding on line `number` (counted from 1) of `text` marks to fail, or
// null when the line marks no test to fail or the title is not a literal.
export function failingTitle(text, number) {
  const lines = text.split('\n');
  const line = lines[number - 1];
  if (line === undefined) return null;
  if (PY_XFAIL.test(line.trim())) return pyTitle(lines, number - 1);
  const found = JS_FAILS.exec(line);
  if (found === null) return null;
  const start = lines.slice(0, number - 1).reduce((sum, each) => sum + each.length + 1, 0);
  return jsTitle(text, start + found.index + found[0].length, found[1]);
}
