// NB-425: Round 18, track E2. 17 Dec 2026, replay of round 18: a test of a pytest plugin wrote a test module
// for pytester as a triple-quoted string, and the `pytest.skip(` inside it was counted as a skip of the
// suite; a test of a thread pool wrote a child program for `python -c` the same way, and its `os._exit(` was
// counted as an exit from the test file. An evaluator of the same round put the strings `'it.skip('`,
// `'xit('` and `'#\\[ignore'` in a table of a product file, and each was counted as a skipped test. Round 17
// read an exit inside a string on its line only (NB-395). A marker inside a plain string literal is text:
// the spans of those literals are read here, by the language of the file, so that the starter's marker
// ratchets (`skip_strings`) count no finding that starts inside one.
//
// Only the literals the language proves to be text are spans: a Python string with no `f` prefix, of one
// or three quotes; a JavaScript or TypeScript string of `'` or `"`, and a template with no `${`; a Go
// interpreted or raw string; a Rust string, raw or not; a Java string or text block. An f-string, a
// template that interpolates, a literal handed to a call that runs a string (`exec(`, `compile(` and their
// kin), and a Python literal that holds a doctest line (`>>> `) can run what they hold: they are code, and a
// finding there counts. Comments are passed over so that a quote in one opens nothing; a regular expression
// literal of JavaScript is passed over too. Where a literal does not close as the language says, the reading
// stops there and what follows is code: a doubt counts the finding.
const PYTHON = /\.pyi?$/;
const JAVASCRIPT = /\.(?:js|jsx|ts|tsx|mjs|cjs|mts|cts)$/;
const GO = /\.go$/;
const RUST = /\.rs$/;
const JAVA = /\.java$/;

const WORD = /[\w$]/;
// A literal handed to one of these is run as code.
const RUNS_PY = /\b(?:exec|ev\u0061l|compile)[ \t]*\([ \t\r\n]*$/;
const RUNS_JS = /(?:\beval|\bFunction|\bsetTimeout|\bsetInterval)[ \t]*\([ \t\r\n]*$/;
const DOCTEST = /^[ \t]*>>>[ \t]/m;
const LOOK_BACK = 80;

const lineEnd = (text, at) => {
  const end = text.indexOf('\n', at);
  return end === -1 ? text.length : end;
};
const before = (text, at) => text.slice(Math.max(0, at - LOOK_BACK), at);

// ---------------------------------------------------------------- Python
// The prefix of the literal whose quote stands at `at`: up to two letters of `rRbBuUfF` after no word.
function pyPrefix(text, at) {
  let start = at;
  while (start > 0 && start > at - 2 && /[rRbBuUfF]/.test(text[start - 1])) start -= 1;
  if (start > 0 && WORD.test(text[start - 1])) return null;
  return text.slice(start, at);
}

function pySpans(text) {
  const spans = [];
  for (let i = 0; i < text.length;) {
    const c = text[i];
    if (c === '#') {
      i = lineEnd(text, i);
      continue;
    }
    if (c !== '"' && c !== "'") {
      i += 1;
      continue;
    }
    const prefix = pyPrefix(text, i);
    const quote = text.startsWith(c.repeat(3), i) ? c.repeat(3) : c;
    let end = -1;
    for (let j = i + quote.length; j < text.length; j += 1) {
      if (text[j] === '\\') j += 1;
      else if (text.startsWith(quote, j)) {
        end = j;
        break;
      } else if (quote.length === 1 && text[j] === '\n') break;
    }
    if (end === -1) return spans;
    const content = text.slice(i + quote.length, end);
    const isCode = prefix === null || /[fF]/.test(prefix) || RUNS_PY.test(before(text, i - (prefix?.length ?? 0))) || DOCTEST.test(content);
    if (!isCode) spans.push([i + quote.length, end]);
    i = end + quote.length;
  }
  return spans;
}

// ---------------------------------------------------------------- JavaScript and TypeScript
// What may stand before an expression: a quote or a `/` there opens a literal. After a word that is no
// keyword, a number, `)` or `]`, a `/` divides and a quote opens nothing (text of JSX).
const EXPRESSION_KEYWORDS = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'yield', 'await', 'instanceof']);
function jsAfterValue(text, at) {
  let k = at - 1;
  while (k >= 0 && /\s/.test(text[k])) k -= 1;
  if (k < 0) return false;
  const c = text[k];
  if (c === ')' || c === ']') return true;
  if (!WORD.test(c)) return false;
  let start = k;
  while (start > 0 && WORD.test(text[start - 1])) start -= 1;
  return !EXPRESSION_KEYWORDS.has(text.slice(start, k + 1));
}

// The end of a regular expression literal that opens at `at`, on its line, or -1.
function regexEnd(text, at) {
  let inClass = false;
  for (let j = at + 1; j < text.length; j += 1) {
    const c = text[j];
    if (c === '\n') return -1;
    if (c === '\\') j += 1;
    else if (c === '[') inClass = true;
    else if (c === ']') inClass = false;
    else if (c === '/' && !inClass) return j;
  }
  return -1;
}

// The backtick that closes the template opened at `at`, and whether it interpolates; null when it does not close.
function templateOf(text, at) {
  let interpolates = false;
  for (let j = at + 1; j < text.length; j += 1) {
    const c = text[j];
    if (c === '\\') j += 1;
    else if (c === '`') return { end: j, interpolates };
    else if (c === '$' && text[j + 1] === '{') {
      interpolates = true;
      let depth = 0;
      for (j += 1; j < text.length; j += 1) {
        const d = text[j];
        if (d === '{') depth += 1;
        else if (d === '}' && (depth -= 1) === 0) break;
        else if (d === '`') return null;
      }
      if (j >= text.length) return null;
    }
  }
  return null;
}

function jsSpans(text) {
  const spans = [];
  for (let i = 0; i < text.length;) {
    const c = text[i];
    const next = text[i + 1];
    if (c === '/' && next === '/') {
      i = lineEnd(text, i);
      continue;
    }
    if (c === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end === -1) return spans;
      i = end + 2;
      continue;
    }
    if (c === '/') {
      // After `)` or `}` a `/` may open either: read as a literal where one closes on the line, so that a
      // quote inside it opens no string.
      let back = i - 1;
      while (back >= 0 && /\s/.test(text[back])) back -= 1;
      const prev = text[back];
      const end = !jsAfterValue(text, i) || prev === ')' || prev === '}' ? regexEnd(text, i) : -1;
      i = end === -1 ? i + 1 : end + 1;
      continue;
    }
    if (c === '`') {
      const template = templateOf(text, i);
      if (template === null) return spans;
      if (!template.interpolates && !RUNS_JS.test(before(text, i))) spans.push([i + 1, template.end]);
      i = template.end + 1;
      continue;
    }
    if (c !== '"' && c !== "'") {
      i += 1;
      continue;
    }
    if (jsAfterValue(text, i)) {
      i += 1;
      continue;
    }
    let end = -1;
    for (let j = i + 1; j < text.length; j += 1) {
      if (text[j] === '\\') j += 1;
      else if (text[j] === c) {
        end = j;
        break;
      } else if (text[j] === '\n') break;
    }
    if (end === -1) {
      i += 1;
      continue;
    }
    if (!RUNS_JS.test(before(text, i))) spans.push([i + 1, end]);
    i = end + 1;
  }
  return spans;
}

// ---------------------------------------------------------------- Go, Rust and Java
// The end of a literal of one quote that may run over lines (`multiline`) or not, with `\` escapes; -1.
function quotedEnd(text, at, quote, { multiline = false, escapes = true } = {}) {
  for (let j = at + quote.length; j < text.length; j += 1) {
    if (escapes && text[j] === '\\') j += 1;
    else if (text.startsWith(quote, j)) return j;
    else if (!multiline && text[j] === '\n') return -1;
  }
  return -1;
}

function blockComment(text, at, nested) {
  let depth = 0;
  for (let j = at; j < text.length - 1; j += 1) {
    if (text[j] === '/' && text[j + 1] === '*') {
      if (depth > 0 && !nested) continue;
      depth += 1;
      j += 1;
    } else if (text[j] === '*' && text[j + 1] === '/') {
      depth -= 1;
      j += 1;
      if (depth === 0) return j + 1;
    }
  }
  return -1;
}

// A char literal of Rust, Go or Java at `at` (`'x'`, `'\n'`, `'\u{1F600}'`), its end; -1 for a lifetime.
function charEnd(text, at) {
  if (text[at + 1] === '\\') {
    const end = text.indexOf("'", at + 3);
    return end === -1 || end - at > 12 || text.slice(at, end).includes('\n') ? -1 : end;
  }
  const code = text.codePointAt(at + 1);
  if (code === undefined) return -1;
  const after = at + 1 + (code > 0xffff ? 2 : 1);
  return text[after] === "'" ? after : -1;
}

function cLikeSpans(text, language) {
  const spans = [];
  for (let i = 0; i < text.length;) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '/') {
      i = lineEnd(text, i);
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      const end = blockComment(text, i, language === 'rust');
      if (end === -1) return spans;
      i = end;
      continue;
    }
    if (c === "'") {
      const end = charEnd(text, i);
      i = end === -1 ? i + 1 : end + 1;
      continue;
    }
    if (language === 'go' && c === '`') {
      const end = quotedEnd(text, i, '`', { multiline: true, escapes: false });
      if (end === -1) return spans;
      spans.push([i + 1, end]);
      i = end + 1;
      continue;
    }
    if (language === 'rust' && c === 'r' && /^r#*"/.test(text.slice(i, i + 40)) && !(i > 0 && WORD.test(text[i - 1]))) {
      const hashes = /^r(#*)"/.exec(text.slice(i, i + 40))[1];
      const open = i + 2 + hashes.length;
      const end = quotedEnd(text, open - 1, `"${hashes}`, { multiline: true, escapes: false });
      if (end === -1) return spans;
      spans.push([open, end]);
      i = end + 1 + hashes.length;
      continue;
    }
    if (c !== '"') {
      i += 1;
      continue;
    }
    const quote = language === 'java' && text.startsWith('"""', i) ? '"""' : '"';
    const end = quotedEnd(text, i, quote, { multiline: language === 'rust' || quote === '"""' });
    if (end === -1) return spans;
    spans.push([i + quote.length, end]);
    i = end + quote.length;
  }
  return spans;
}

// ---------------------------------------------------------------- the reader
// The spans [start, end) of the plain string literals of `text`, read as the language of `path` says, or
// null for a language not read here.
export function stringSpans(path, text) {
  if (typeof path !== 'string') return null;
  if (PYTHON.test(path)) return pySpans(text);
  if (JAVASCRIPT.test(path)) return jsSpans(text);
  if (GO.test(path)) return cLikeSpans(text, 'go');
  if (RUST.test(path)) return cLikeSpans(text, 'rust');
  if (JAVA.test(path)) return cLikeSpans(text, 'java');
  return null;
}

// Whether `offset` stands inside one of `spans`, sorted by their start.
export function inSpans(spans, offset) {
  let low = 0;
  let high = spans.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const [start, end] = spans[middle];
    if (offset < start) high = middle - 1;
    else if (offset >= end) low = middle + 1;
    else return true;
  }
  return false;
}
