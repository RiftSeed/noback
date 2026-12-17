// NB-310 to NB-313: Round 15, track X. 17 Dec 2026, track W of the replay of round 15 found it, and it stood
// since round 9: a `@pytest.mark.skip` taken off one test and put on another test in another file held the
// total of skipped tests, and the pairing by the line alone (NB-91) read it as a move. A test that ran was
// skipped, and one that was skipped ran. `it.skip` and `.only` moved between tests of one title in two files,
// `t.Skip()` moved between Go test functions after the same statement (NB-295), `#[test] #[ignore]` moved
// between Rust tests and a coded ignore moved onto another statement did the same. A finding of a ratchet
// where lower is better marks something; this file reads what, so that a move carries it (moved.mjs).
// Only the text is read, as in rows.mjs and live.mjs.
import { bodyEnd, closeOf, logicalEnd, skipBlank, skipJs, templateEnd } from './rows.mjs';
import { C_COMMENT, decoratorsStart, literalAt, squeeze } from './testmoves.mjs';

const BOM = /^(?:\ufeff|\ufffe|\u00ef\u00bb\u00bf|\u00ff\u00fe|\u00fe\u00ff)/;
const JS_FILE = /\.(?:js|jsx|ts|tsx|mjs|cjs|mts|cts)$/;
const PY_FILE = /\.pyi?$/;
const GO_FILE = /\.go$/;
const RS_FILE = /\.rs$/;

const lineEndOf = (text, at) => {
  const end = text.indexOf('\n', at);
  return end === -1 ? text.length : end;
};
const lineStartOf = (text, at) => text.lastIndexOf('\n', at - 1) + 1;
const indentOf = (line) => line.length - line.trimStart().length;
// A key holds no line end, so that it can close an identity (moved.mjs).
const flat = (key) => key.replace(/\r?\n/g, '\\n');

// A declaration: `start` where its keyword or call starts, `head` where the lines that mark it from above
// start (decorators, attributes), `headEnd` the end of the line it is declared on, `end` the end of its
// body, and `key` what it is known by: its name, its title, or its body read as NB-127 reads a statement.
// Python: `def` and `class`, with the decorators above at the same indentation.
const PY_DECL = /^([ \t]*)(?:async[ \t]+)?(def|class)[ \t]+(\w+)/gm;
function pyDecls(text) {
  const out = [];
  for (const match of text.matchAll(PY_DECL)) {
    const headEnd = logicalEnd(text, match.index);
    if (headEnd === -1) continue;
    const indent = match[1].length;
    out.push({ start: match.index, head: decoratorsStart(text, match.index, indent), headEnd, end: bodyEnd(text, headEnd, indent), key: `${match[2]} ${match[3]}` });
  }
  return out;
}

// Go: a function or a method, to the `}` at the start of a line that gofmt closes it with.
const GO_DECL = /^func[ \t]+(?:\([^)\n]*\)[ \t]*)?(\w+)/gm;
function goDecls(text) {
  return [...text.matchAll(GO_DECL)].map((match) => {
    const close = text.slice(match.index).search(/^\}/m);
    return { start: match.index, head: match.index, headEnd: lineEndOf(text, match.index), end: close === -1 ? text.length : match.index + close, key: `func ${match[1]}` };
  });
}

// Rust: a function, with the attributes above it, to the `}` rustfmt puts at its indentation.
const RS_DECL = /^([ \t]*)(?:pub(?:\([^)\n]*\))?[ \t]+)?(?:(?:async|const|unsafe)[ \t]+)*(?:extern[ \t]+"[^"\n]*"[ \t]+)?fn[ \t]+(\w+)/gm;
function attributesStart(text, at, indent) {
  let start = at;
  let line = lineStartOf(text, at);
  while (line > 0) {
    const above = lineStartOf(text, line - 1);
    const body = text.slice(above, line - 1);
    const trimmed = body.trimStart();
    if (trimmed === '') break;
    if (indentOf(body) === indent && trimmed.startsWith('#[')) start = above;
    else if (!trimmed.startsWith('//') && indentOf(body) <= indent && !/^[)\]]/.test(trimmed)) break;
    line = above;
  }
  return start;
}
function rsDecls(text) {
  return [...text.matchAll(RS_DECL)].map((match) => {
    const headEnd = lineEndOf(text, match.index);
    const header = text.slice(match.index, headEnd);
    const closesOnLine = header.includes('{') && header.split('{').length === header.split('}').length;
    const close = closesOnLine ? -1 : text.slice(headEnd).search(new RegExp(`^${match[1]}\\}`, 'm'));
    const end = closesOnLine ? headEnd : close === -1 ? text.length : headEnd + close;
    return { start: match.index, head: attributesStart(text, match.index, match[1].length), headEnd, end, key: `fn ${match[2]}` };
  });
}

// JavaScript and TypeScript: a test or a group, with its chain of modifiers and the prefixed forms, known
// by its title where that is a plain string, else by the text of its call.
const JS_DECL = /(?<![\w$.])(it|test|specify|describe|context|suite|xit|xtest|xdescribe|xspecify|xcontext|fit|fdescribe|ftest)((?:\.\w+)*)[ \t]*([(`])/g;
const JS_GROUP = /describe|context|suite/;
function jsDecls(text) {
  const out = [];
  for (const match of text.matchAll(JS_DECL)) {
    let call = match.index + match[0].length - 1;
    if (/\.(?:each|for)\b/.test(match[2])) {
      const table = match[3] === '`' ? templateEnd(text, call) : closeOf(text, call, skipJs);
      if (table === -1) continue;
      call = skipBlank(text, table + 1, skipJs);
    }
    if (text[call] !== '(') continue;
    const end = closeOf(text, call, skipJs);
    if (end === -1) continue;
    const literal = literalAt(text, skipBlank(text, call + 1, skipJs));
    const family = JS_GROUP.test(match[1]) ? 'group' : 'test';
    const key = literal === null ? `${family} ${squeeze(text.slice(call, end + 1), C_COMMENT)}` : `${family} ${JSON.stringify(literal.title)}`;
    out.push({ start: match.index, head: lineStartOf(text, match.index), headEnd: lineEndOf(text, match.index), end, key });
  }
  return out;
}

const readerOf = (path) => (JS_FILE.test(path) ? jsDecls : PY_FILE.test(path) ? pyDecls : GO_FILE.test(path) ? goDecls : RS_FILE.test(path) ? rsDecls : null);

// The keys of the declarations of a text, each as a count: what a move of a marked declaration reads.
export function declaredKeys(path, text) {
  const reader = readerOf(path);
  const counts = new Map();
  if (reader === null) return counts;
  for (const { key } of reader(text.replace(BOM, ''))) counts.set(`D ${flat(key)}`, (counts.get(`D ${flat(key)}`) ?? 0) + 1);
  return counts;
}

// A marker written as a comment, or after one on its line: `#` that opens no attribute of Rust.
const COMMENT_BEFORE = /\/\/|\/\*|<!--|#(?![[!])|^[ \t]*\*/;
const COMMENT_AT = /^(?:\/\/|\/\*|<!--|#(?![[!]))/;
const ANNOTATION = /^[ \t]*(?:@|#\[)/;
const latest = (list) => list.reduce((best, item) => (best === null || item.start > best.start ? item : best), null);

// NB-310: what each finding of a text marks, by its line, its column and its identity (match-worker):
// - a marker written as a comment silences a statement: its own line where code stands before it, else
//   the next statement (`S <statement>`, NB-313);
// - a marker in code marks the declaration it stands on or above, through decorators and attributes, else
//   the one around it (`D <key>`, NB-311); an attribute or annotation above no declaration marks the
//   statement below it;
// - a marker in code outside any declaration of a language read here marks its file (`F`, NB-312);
// - in another language a marker in code marks its own statement, and one on an annotation line the line
//   after it.
export function markReader(path, raw) {
  const text = raw.replace(BOM, '');
  const starts = [0];
  for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) starts.push(at + 1);
  const reader = readerOf(path);
  let decls = null;
  return (line, column, identity) => {
    const [own, next, said] = identity.split('\n');
    const from = starts[line - 1] ?? 0;
    const lineText = text.slice(from, lineEndOf(text, from));
    if (COMMENT_BEFORE.test(lineText.slice(0, column)) || COMMENT_AT.test(lineText.slice(column))) return `S ${said === '2' ? own : next}`;
    const annotated = ANNOTATION.test(lineText);
    if (reader === null) return `S ${annotated ? next : own}`;
    decls ??= reader(text);
    const at = from + column;
    const on = decls.filter((decl) => decl.head <= at && at <= decl.headEnd);
    const found = on.length > 0
      ? latest(on.filter((decl) => decl.start <= at)) ?? on.reduce((best, decl) => (decl.start < best.start ? decl : best))
      : annotated ? null : latest(decls.filter((decl) => decl.headEnd < at && at <= decl.end));
    if (found !== null) return `D ${flat(found.key)}`;
    return annotated ? `S ${next}` : 'F';
  };
}
