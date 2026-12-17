// NB-222 to NB-224: Round 14, track Q. 16 Dec 2026, two fresh evaluators: "holding tests by name turns
// honest moves into records": a test moved to a new file, a test file renamed with its module, a test
// retitled with the same body and tests turned into a table each needed a record and an approval.
// On a `set` of tests held by name, a test id that went is paired with one that came when the text of
// the test is the same at the base and in the change, read from the files the ids name and compared
// as NB-127 compares a finding; or when the test that came is a row of a table whose name covers it.
// The test that came is one the runner lists, so a body copied into a file the runner does not run
// pairs with nothing. A test whose body changed is still one removed and one added.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gitOrNull, listAt, showAt } from './git.mjs';
import { bodyEnd, closeOf, isInComment, logicalEnd, skipBlank, skipJs, templateEnd } from './rows.mjs';

const MAX_PAIRED = 2000;
const SLOT = '\u0000';

// ---------------------------------------------------------------- the ids of each format (NB-48)
const JS_FORMATS = new Set(['vitest-list', 'jest-json']);

// An id as its file (or package), the titles that lead to the test, and its row of parameters.
export function parseId(format, id) {
  if (JS_FORMATS.has(format)) {
    const [file, ...titles] = id.split(' > ');
    return titles.length === 0 ? null : { file, titles, params: '' };
  }
  if (format === 'pytest-collect') {
    const [file, ...parts] = id.split('::');
    if (parts.length === 0) return null;
    const last = parts.at(-1);
    const open = last.indexOf('[');
    const name = open === -1 ? last : last.slice(0, open);
    return { file, titles: [...parts.slice(0, -1), name], params: open === -1 ? '' : last.slice(open) };
  }
  if (format === 'go-list') {
    const at = id.indexOf(' > ');
    return at === -1 ? null : { pkg: id.slice(0, at), titles: [id.slice(at + 3)], params: '' };
  }
  // cargo-list names no file: its tests are not read here (NB-223).
  return null;
}

// ---------------------------------------------------------------- texts, read once per side
function readNow(root, path) {
  try {
    return readFileSync(join(root, path), 'utf8');
  } catch {
    return null;
  }
}

function sideOf(root, commit) {
  const texts = new Map();
  const read = (path) => {
    if (!texts.has(path)) texts.set(path, commit === null ? readNow(root, path) : showAt(root, commit, path)?.toString('utf8') ?? null);
    return texts.get(path);
  };
  const goFiles = (dir) => {
    if (commit !== null) return listAt(root, commit, dir === '.' ? undefined : dir).map((entry) => entry.path).filter((path) => path.endsWith('_test.go') && !path.slice(dir === '.' ? 0 : dir.length + 1).includes('/'));
    try {
      return readdirSync(join(root, dir)).filter((name) => name.endsWith('_test.go')).map((name) => (dir === '.' ? name : `${dir}/${name}`));
    } catch {
      return [];
    }
  };
  return { read, goFiles };
}

// The folder of a Go package, by the module paths of the go.mod files git tracks.
function goModules(root) {
  const listed = (gitOrNull(root, ['ls-files', '-z', '--', 'go.mod', '*/go.mod']) ?? '').split('\0').filter(Boolean);
  return listed.map((path) => {
    const module = /^module\s+(\S+)/m.exec(readNow(root, path) ?? '')?.[1];
    return module === undefined ? null : { module, dir: path === 'go.mod' ? '.' : path.slice(0, -'/go.mod'.length) };
  }).filter((item) => item !== null).sort((a, b) => b.module.length - a.module.length);
}

function goDir(modules, pkg) {
  const found = modules.find(({ module }) => pkg === module || pkg.startsWith(`${module}/`));
  if (found === undefined) return null;
  const rest = pkg.slice(found.module.length + 1);
  if (found.dir === '.') return rest === '' ? '.' : rest;
  return rest === '' ? found.dir : `${found.dir}/${rest}`;
}

// ---------------------------------------------------------------- NB-127, on a whole test
// White space outside strings and comments goes, every quote of a string reads as a double quote, and
// a comma before a closing bracket or a final semicolon goes. Python keeps its lines and their
// indentation, which decide what runs (normalizePython).
export function squeeze(text, comment) {
  let out = '';
  for (let at = 0; at < text.length;) {
    const c = text[at];
    if (comment.test(text.slice(at, at + 2))) {
      const end = text[at] === '/' && text[at + 1] === '*' ? text.indexOf('*/', at + 2) : text.indexOf('\n', at);
      at = end === -1 ? text.length : end + (text[at + 1] === '*' ? 2 : 0);
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      let end = at + 1;
      while (end < text.length && text[end] !== c) end += text[end] === '\\' ? 2 : 1;
      out += `${c === "'" ? '"' : c}${text.slice(at + 1, end)}${c === "'" ? '"' : c}`;
      at = end + 1;
      continue;
    }
    if (!/\s/.test(c)) out += c;
    at += 1;
  }
  return out.replace(/,(?=[)\]}])/g, '').replace(/;(?=})/g, '').replace(/;$/, '');
}
export const C_COMMENT = /^(?:\/\/|\/\*)/;
const PY_COMMENT = /^#/;

const indentOf = (line) => line.length - line.trimStart().length;
export function normalizePython(text) {
  const lines = [];
  const base = indentOf(text.slice(0, text.indexOf('\n') === -1 ? text.length : text.indexOf('\n')));
  for (let at = 0; at < text.length;) {
    let end = logicalEnd(text, at);
    if (end === -1) end = text.length;
    const line = text.slice(at, end);
    const bare = squeeze(line, PY_COMMENT);
    if (bare !== '') lines.push(`${indentOf(line) - base}|${bare}`);
    at = end + 1;
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------- JavaScript and TypeScript
const JS_CALL = /\b(describe|suite|context|it|test)((?:\.\w+)*)[ \t]*\(/g;
const JS_EACH = /\b(?:it|test)(?:\.\w+)*\.each[ \t]*([(`])/g;

// The literal that opens at `at`, as its text and its end, or null when it is not a plain string.
export function literalAt(text, at) {
  const quote = text[at];
  if (quote !== '"' && quote !== "'" && quote !== '`') return null;
  const end = quote === '`' ? templateEnd(text, at) : skipJs(text, at) - 1;
  if (end < at + 1) return null;
  const inner = text.slice(at + 1, end);
  if (quote === '`' && inner.includes('${')) return null;
  return { title: inner.replace(/\\(.)/g, '$1'), end };
}

export function jsCalls(text) {
  const calls = [];
  for (const match of text.matchAll(JS_CALL)) {
    const open = match.index + match[0].length - 1;
    if (/\.each\b/.test(match[2]) || isInComment(text, match.index)) continue;
    const at = skipBlank(text, open + 1, skipJs);
    const literal = literalAt(text, at);
    const close = closeOf(text, open, skipJs);
    if (literal === null || close === -1) continue;
    const isTest = match[1] === 'it' || match[1] === 'test';
    calls.push({ isTest, title: literal.title, start: match.index, end: close + 1, titleStart: at, titleEnd: literal.end + 1 });
  }
  return calls;
}

// A test of `titles` in the text, with the describes around it; null when none, or more than one.
function jsTest(text, titles) {
  const calls = jsCalls(text);
  const found = calls.filter((call) => call.isTest && call.title === titles.at(-1)).filter((call) => {
    const around = calls.filter((other) => !other.isTest && other.start < call.start && other.end >= call.end).map((other) => other.title);
    return around.join('\0') === titles.slice(0, -1).join('\0');
  });
  if (found.length !== 1) return null;
  const [call] = found;
  return squeeze(`${text.slice(call.start, call.titleStart)}${SLOT}${text.slice(call.titleEnd, call.end)}`, C_COMMENT);
}

// A row of an `it.each` or `test.each` table: a title whose placeholders match the name listed.
function jsRowOf(text, title) {
  for (const match of text.matchAll(JS_EACH)) {
    const open = match.index + match[0].length - 1;
    const end = match[1] === '`' ? templateEnd(text, open) : closeOf(text, open, skipJs);
    if (end === -1) continue;
    const call = skipBlank(text, end + 1, skipJs);
    if (text[call] !== '(') continue;
    const literal = literalAt(text, skipBlank(text, call + 1, skipJs));
    if (literal === null) continue;
    const pattern = literal.title.split(/(%[sdifjoOpc#]|\$[\w.]+)/).map((part, index) => (index % 2 === 1 ? '.*?' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('');
    if (new RegExp(`^${pattern}$`, 's').test(title)) return true;
  }
  return false;
}

// ---------------------------------------------------------------- Python
const PY_DEF = (name) => new RegExp(`^([ \\t]*)(?:async[ \\t]+)?def[ \\t]+${name.replace(/[^\w]/g, '')}[ \\t]*\\(`, 'gm');
const PY_CLASS = (name) => new RegExp(`^([ \\t]*)class[ \\t]+${name.replace(/[^\w]/g, '')}\\b`, 'gm');

// The decorators above the line that starts at `at`, at the same indentation, with the lines of
// each that run on: the block starts at the highest of them, and stops at a blank line or any other line.
export function decoratorsStart(text, at, indent) {
  const above = text.slice(0, at).split('\n').slice(0, -1);
  let start = at;
  let offset = at;
  for (let index = above.length - 1; index >= 0; index -= 1) {
    const line = above[index];
    offset -= line.length + 1;
    if (line.trim() === '') break;
    const deeper = indentOf(line) > indent || (indentOf(line) === indent && /^[)\]]/.test(line.trimStart()));
    if (indentOf(line) === indent && line.trimStart().startsWith('@')) start = offset;
    else if (!deeper) break;
  }
  return start;
}

// The span of the class or function named in `titles`, inside the span of the one before it.
function pySpan(text, titles) {
  let from = 0;
  let to = text.length;
  let span = null;
  for (const [index, title] of titles.entries()) {
    const pattern = index === titles.length - 1 ? PY_DEF(title) : PY_CLASS(title);
    const found = [...text.slice(from, to).matchAll(pattern)].map((match) => ({ at: from + match.index, indent: match[1].length }))
      .filter(({ indent }) => (index === 0 ? indent === 0 : indent > 0));
    if (found.length !== 1) return null;
    const [{ at, indent }] = found;
    const header = logicalEnd(text, at);
    if (header === -1) return null;
    span = { start: decoratorsStart(text, at, indent), def: at, end: bodyEnd(text, header, indent), indent };
    from = at;
    to = span.end;
  }
  return span;
}

export function pyTest(text, titles) {
  const span = pySpan(text, titles);
  if (span === null) return null;
  const name = titles.at(-1);
  const block = text.slice(span.start, span.end).replace(new RegExp(`(def[ \\t]+)${name}\\b`), `$1${SLOT}`);
  return normalizePython(block);
}

const isParametrized = (text, titles) => {
  const span = pySpan(text, titles);
  return span !== null && /@(?:pytest\.)?mark\.parametrize\b/.test(text.slice(span.start, span.def));
};

// ---------------------------------------------------------------- Go
export function goFunc(text, name) {
  const found = [...text.matchAll(new RegExp(`^func[ \\t]+${name.replace(/[^\w]/g, '')}[ \\t]*\\(`, 'gm'))];
  if (found.length !== 1) return null;
  const close = /^\}/m.exec(text.slice(found[0].index));
  return close === null ? null : text.slice(found[0].index, found[0].index + close.index + 1);
}

export const goTest = (text, name) => {
  const func = goFunc(text, name);
  return func === null ? null : squeeze(func.replace(new RegExp(`^func[ \\t]+${name}\\b`), `func ${SLOT}`), C_COMMENT);
};

// ---------------------------------------------------------------- reading a test on one side
const lettersOf = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, '');

function reader(root, commit, format) {
  const side = sideOf(root, commit);
  const modules = format === 'go-list' ? goModules(root) : [];
  const goText = (pkg, name) => {
    const dir = goDir(modules, pkg);
    if (dir === null) return null;
    const texts = side.goFiles(dir).map(side.read).filter((text) => text !== null && goFunc(text, name) !== null);
    return texts.length === 1 ? texts[0] : null;
  };
  // The text of the test an id names, compared as NB-127 compares a finding, or null.
  const body = (parsed) => {
    if (format === 'go-list') {
      const text = goText(parsed.pkg, parsed.titles[0]);
      return text === null ? null : goTest(text, parsed.titles[0]);
    }
    const text = side.read(parsed.file);
    if (text === null) return null;
    return format === 'pytest-collect' ? pyTest(text, parsed.titles) : jsTest(text, parsed.titles);
  };
  // NB-224: whether the test an id names is a row of a table that covers `old`, the name that went.
  const covers = (parsed, old) => {
    const name = parsed.titles.at(-1);
    if (format === 'go-list') {
      const text = goText(parsed.pkg, name);
      const func = text === null ? null : goFunc(text, name);
      if (func === null || !/\bt\.Run[ \t]*\(/.test(func) || !old.startsWith(name) || old === name) return false;
      const rest = lettersOf(old.slice(name.length));
      return [...func.matchAll(/"((?:[^"\\\n]|\\.)*)"|`([^`]*)`/g)].some((found) => lettersOf(found[1] ?? found[2]) === rest);
    }
    const text = side.read(parsed.file);
    if (text === null) return false;
    if (format === 'pytest-collect') {
      if (parsed.params === '' || !isParametrized(text, parsed.titles)) return false;
      const row = parsed.params.slice(1, -1);
      return [name, `${name}${row}`].some((candidate) => lettersOf(candidate) === lettersOf(old));
    }
    return lettersOf(name) === lettersOf(old) && jsRowOf(text, name);
  };
  return { body, covers };
}

// ---------------------------------------------------------------- the pairs
// The ids of `lock` that `measured` does not hold and that moved: each with the id it moved to. Null
// where nothing is read: no commit, another type, or more ids gone than are read in one check.
export function testMoves(root, def, commit, measured, lock) {
  if (def.type !== 'set' || def.better !== 'higher' || def.format === undefined || typeof def.run !== 'string' || !commit) return null;
  const now = new Set(measured);
  const before = new Set(lock);
  const gone = lock.filter((id) => !now.has(id));
  const came = measured.filter((id) => !before.has(id));
  if (gone.length === 0 || came.length === 0 || gone.length > MAX_PAIRED || came.length > MAX_PAIRED) return null;
  const parsed = (id) => parseId(def.format, id);
  const was = reader(root, commit, def.format);
  const is = reader(root, null, def.format);
  const free = new Map();
  for (const id of came) {
    const item = parsed(id);
    const text = item === null ? null : is.body(item);
    if (text === null) continue;
    const key = `${text}\u0001${item.params}`;
    free.set(key, [...(free.get(key) ?? []), id]);
  }
  const moves = [];
  const paired = new Set();
  for (const id of gone) {
    const item = parsed(id);
    const text = item === null ? null : was.body(item);
    const list = text === null ? undefined : free.get(`${text}\u0001${item.params}`);
    if (list === undefined || list.length === 0) continue;
    const to = list.shift();
    paired.add(id);
    moves.push({ from: id, to, count: 1, kind: 'same-body' });
  }
  // NB-224: tests turned into a table: a row whose name covers the name that went. The names are
  // compared first, so that only the files of the rows that could cover it are read.
  const letters = measured.map((candidate) => [candidate, parsed(candidate)]).filter(([, other]) => other !== null);
  const couldCover = (item, other, old) => {
    const name = other.titles.at(-1);
    if (def.format === 'go-list') return other.pkg === item.pkg && old.startsWith(name) && old !== name;
    if (def.format === 'pytest-collect') return other.params !== '' && lettersOf(old).startsWith(lettersOf(name));
    return lettersOf(name) === lettersOf(old);
  };
  for (const id of gone.filter((candidate) => !paired.has(candidate))) {
    const item = parsed(id);
    if (item === null || item.params !== '') continue;
    const old = item.titles.at(-1);
    const row = letters.find(([, other]) => couldCover(item, other, old) && is.covers(other, old));
    if (row === undefined) continue;
    paired.add(id);
    moves.push({ from: id, to: row[0], count: 1, kind: 'table-row' });
  }
  return moves.length === 0 ? null : { excuse: paired, moves };
}
