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
import { argumentsOf, bodyEnd, closeOf, isInComment, logicalEnd, skipBlank, skipJs, skipPy, templateEnd } from './rows.mjs';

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

// NB-435: Round 18, track E2. 17 Dec 2026, an evaluator of round 18: two pytest tests folded into one test
// with a `parametrize` and no ids came back under new names, `test_f[1-2]` and `test_f[3-4]`, and took a record,
// though each case still ran. A test that went pairs with a row of a parametrized test of the same file when
// the body of that test, each of its argnames replaced by the value the row gives it (outside strings), reads
// the same as the body of the test that went (NB-127, lines and indentation kept); the two take the same
// other parameters and carry the same other decorators. Each row pairs once. A row given by `pytest.param`,
// a table that is no literal, or a body that differs by any token pairs with nothing.
const PARAMETRIZE = /@(?:pytest\.)?mark\.parametrize[ \t]*\(/g;

// The items of the list or tuple opened at `open`, as their texts, or null.
function itemsOf(text, open) {
  const close = closeOf(text, open, skipPy);
  if (close === -1) return null;
  const items = [];
  let from = open + 1;
  for (let at = open + 1; at <= close;) {
    const next = skipPy(text, at);
    if (next === -1) return null;
    if (next !== at) {
      at = next;
      continue;
    }
    if ('([{'.includes(text[at]) && at !== close) {
      const end = closeOf(text, at, skipPy);
      if (end === -1) return null;
      at = end + 1;
      continue;
    }
    if (text[at] === ',' || at === close) {
      if (text.slice(from, at).trim() !== '') items.push(text.slice(from, at).trim());
      from = at + 1;
    }
    at += 1;
  }
  return items;
}

const stringValue = (item) => (/^(?:"[^"\\\n]*"|'[^'\\\n]*')$/.test(item) ? item.slice(1, -1) : null);

// The argnames and the rows of the one parametrize among `decorators`, and the decorators left; null otherwise.
function parametrizeOf(decorators) {
  const found = [...decorators.matchAll(PARAMETRIZE)];
  if (found.length !== 1) return null;
  const open = found[0].index + found[0][0].length - 1;
  const call = argumentsOf(decorators, open);
  if (call === null || call.args.length < 2) return null;
  const [names, values] = call.args.slice(0, 2).map(([start, end]) => decorators.slice(start, end).trim());
  if (/^\w+[ \t]*=/.test(names) || /^\w+[ \t]*=/.test(values)) return null;
  const listed = /^[[(]/.test(names) ? itemsOf(names, 0)?.map(stringValue) : [stringValue(names)];
  if (!listed || listed.some((item) => item === null)) return null;
  const argnames = listed.flatMap((item) => item.split(',')).map((item) => item.trim()).filter(Boolean);
  if (argnames.length === 0 || !argnames.every((item) => /^[A-Za-z_]\w*$/.test(item)) || !/^[[(]/.test(values)) return null;
  const rows = itemsOf(values, 0);
  if (rows === null) return null;
  const table = [];
  for (const row of rows) {
    if (/^pytest\.param\b|^param\b/.test(row)) return null;
    const cells = argnames.length === 1 ? [row] : /^[[(]/.test(row) ? itemsOf(row, 0) : null;
    if (cells === null || cells.length !== argnames.length) return null;
    table.push(cells);
  }
  const rest = `${decorators.slice(0, found[0].index)}${decorators.slice(call.close + 1)}`;
  return { argnames, table, rest };
}

// Each word `names` holds, outside strings and comments and not after a `.`, replaced by its value.
function substitute(text, values) {
  let out = '';
  for (let at = 0; at < text.length;) {
    const next = skipPy(text, at);
    if (next === -1) return null;
    if (next !== at) {
      out += text.slice(at, next);
      at = next;
      continue;
    }
    const word = /^[A-Za-z_]\w*/.exec(text.slice(at, at + 200));
    if (word !== null && (at === 0 || !/[\w.]/.test(text[at - 1]))) {
      out += values.has(word[0]) ? values.get(word[0]) : word[0];
      at += word[0].length;
      continue;
    }
    out += text[at];
    at += 1;
  }
  return out;
}

const decoratorLines = (text) => normalizePython(text.replace(/^[ \t]+/gm, '')).split('\n').filter(Boolean).sort().join('\n');

// The parts of the test `titles` names: its parameters, its body (from the line after its header) and its decorators.
function pyParts(text, titles) {
  const span = pySpan(text, titles);
  if (span === null) return null;
  const header = logicalEnd(text, span.def);
  if (header === -1) return null;
  const head = text.slice(span.def, header);
  const open = head.indexOf('(');
  const close = open === -1 ? -1 : closeOf(head, open, skipPy);
  if (close === -1) return null;
  const params = (itemsOf(head.slice(0, close + 1), open) ?? []).map((item) => /^\**([A-Za-z_]\w*)/.exec(item)?.[1]).filter(Boolean);
  const body = text.slice(header + 1, span.end);
  return { params, body, decorators: text.slice(span.start, span.def) };
}

// The bodies of the rows of the parametrized test `titles`, each read with its values in place.
function rowBodies(text, titles) {
  const parts = pyParts(text, titles);
  if (parts === null) return null;
  const table = parametrizeOf(parts.decorators);
  if (table === null || !table.argnames.every((name) => parts.params.includes(name))) return null;
  const others = parts.params.filter((name) => !table.argnames.includes(name)).sort().join(',');
  const rows = table.table.map((cells) => {
    const body = substitute(parts.body, new Map(table.argnames.map((name, index) => [name, cells[index]])));
    return body === null ? null : normalizePython(body);
  });
  return { rows, others, decorators: decoratorLines(table.rest) };
}

// The body of the plain test `titles`, with its other parameters and decorators, read as rowBodies reads a row.
function plainBody(text, titles) {
  const parts = pyParts(text, titles);
  if (parts === null || /@(?:pytest\.)?mark\.parametrize\b/.test(parts.decorators)) return null;
  return { body: normalizePython(parts.body), others: [...parts.params].sort().join(','), decorators: decoratorLines(parts.decorators) };
}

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
  // NB-435: the bodies of a parametrized test's rows, and of a plain test, in pytest's format only.
  const rows = (parsed) => {
    const text = format === 'pytest-collect' ? side.read(parsed.file) : null;
    return text === null ? null : rowBodies(text, parsed.titles);
  };
  const plain = (parsed) => {
    const text = format === 'pytest-collect' ? side.read(parsed.file) : null;
    return text === null ? null : plainBody(text, parsed.titles);
  };
  return { body, covers, rows, plain };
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
  if (def.format === 'pytest-collect') foldedRows({ gone, came, paired, moves, parsed, was, is });
  return moves.length === 0 ? null : { excuse: paired, moves };
}

// NB-435: the tests that went, each paired with a row of a parametrized test of the same file whose body,
// its values in place, reads as theirs.
function foldedRows({ gone, came, paired, moves, parsed, was, is }) {
  const used = new Set(moves.map((move) => move.to));
  const groups = new Map();
  for (const id of came) {
    const item = parsed(id);
    if (item === null || item.params === '' || used.has(id)) continue;
    const key = `${item.file}\u0000${item.titles.join('\u0000')}`;
    if (!groups.has(key)) groups.set(key, { item, ids: [], table: undefined, taken: new Set() });
    groups.get(key).ids.push(id);
  }
  if (groups.size === 0) return;
  for (const id of gone.filter((candidate) => !paired.has(candidate))) {
    const item = parsed(id);
    if (item === null || item.params !== '') continue;
    const mine = [...groups.values()].filter((group) => group.item.file === item.file && group.ids.length > 0);
    if (mine.length === 0) continue;
    const old = was.plain(item);
    if (old === null) continue;
    for (const group of mine) {
      group.table ??= is.rows(group.item);
      const { table } = group;
      if (table === null || table.others !== old.others || table.decorators !== old.decorators) continue;
      const row = table.rows.findIndex((body, index) => body !== null && !group.taken.has(index) && body === old.body);
      if (row === -1) continue;
      group.taken.add(row);
      paired.add(id);
      moves.push({ from: id, to: group.ids.shift(), count: 1, kind: 'table-row' });
      break;
    }
  }
}
