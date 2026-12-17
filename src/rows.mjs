// NB-65: a table of cases runs its body once per row. Round 8 of the plan to ten (15 Dec 2026, the
// engineering lead and the veteran: "tests turned into an it.each table still fail"). Where a match
// ratchet sets `rows`, a match inside a table counts once per row: `it.each`, `test.each` and
// `describe.each` (an array literal or a tagged template), and `@pytest.mark.parametrize` (a list or
// a tuple literal). Only text is read. A table the text does not spell out (a variable, a call, a
// literal that does not close) is not a table here, and what it holds counts once, as before.

// NB-261: Round 15, track T. 16 Dec 2026: Vitest's `test.for([...])(name, body)` runs its body once per row,
// as `test.each` does, and mocha's `specify`, `context` and `suite` take a table the same way.
const JS_OPENER = /\b(?:it|test|specify|describe|context|suite)(?:\.\w+)*\.(?:each|for)[ \t]*([(`])/g;
const PY_OPENER = /^[ \t]*@(?:pytest\.)?mark\.parametrize[ \t]*\(/gm;
const PY_TARGET = /^[ \t]*(?:async[ \t]+)?(?:def|class)\b/;
const CLOSE = { '(': ')', '[': ']', '{': '}' };

const lineStart = (text, at) => text.lastIndexOf('\n', at - 1) + 1;

// After a string or a comment of JavaScript that starts at `at`, or `at` itself when none does.
// A regular expression literal is not told apart from a division: a bracket in one can make a table
// unreadable, and then it counts once.
export function skipJs(text, at) {
  const c = text[at];
  if (c === '/' && text[at + 1] === '/') {
    const end = text.indexOf('\n', at);
    return end === -1 ? text.length : end;
  }
  if (c === '/' && text[at + 1] === '*') {
    const end = text.indexOf('*/', at + 2);
    return end === -1 ? -1 : end + 2;
  }
  if (c === "'" || c === '"') {
    for (let i = at + 1; i < text.length; i += 1) {
      if (text[i] === '\\') i += 1;
      else if (text[i] === c) return i + 1;
      else if (text[i] === '\n') return -1;
    }
    return -1;
  }
  if (c === '`') {
    const end = templateEnd(text, at);
    return end === -1 ? -1 : end + 1;
  }
  return at;
}

// The index of the backtick that closes the template opened at `at`, -1 when none does.
export function templateEnd(text, at) {
  for (let i = at + 1; i < text.length; i += 1) {
    if (text[i] === '\\') i += 1;
    else if (text[i] === '`') return i;
    else if (text[i] === '$' && text[i + 1] === '{') {
      const close = closeOf(text, i + 1, skipJs);
      if (close === -1) return -1;
      i = close;
    }
  }
  return -1;
}

// The index of the bracket that closes the one at `open`, -1 when it does not close.
export function closeOf(text, open, skip) {
  const stack = [CLOSE[text[open]]];
  for (let i = open + 1; i < text.length;) {
    const next = skip(text, i);
    if (next === -1) return -1;
    if (next !== i) {
      i = next;
      continue;
    }
    const c = text[i];
    if (CLOSE[c] !== undefined) stack.push(CLOSE[c]);
    else if (c === ')' || c === ']' || c === '}') {
      if (stack.pop() !== c) return -1;
      if (stack.length === 0) return i;
    }
    i += 1;
  }
  return -1;
}

// The elements of the list or tuple literal opened at `open`, and where it closes; null when it
// does not close. A trailing comma adds none.
function elementsOf(text, open, skip) {
  let count = 0;
  let filled = false;
  for (let i = open + 1; i < text.length;) {
    const next = skip(text, i);
    if (next === -1) return null;
    if (next !== i) {
      if (!/^\s*(?:\/\/|\/\*|#)/.test(text.slice(i, next))) filled = true;
      i = next;
      continue;
    }
    const c = text[i];
    if (CLOSE[c] !== undefined) {
      const close = closeOf(text, i, skip);
      if (close === -1) return null;
      filled = true;
      i = close + 1;
      continue;
    }
    if (c === ')' || c === ']' || c === '}') {
      if (c !== CLOSE[text[open]]) return null;
      return { rows: count + (filled ? 1 : 0), close: i };
    }
    if (c === ',') {
      if (filled) count += 1;
      filled = false;
    } else if (!/\s/.test(c)) filled = true;
    i += 1;
  }
  return null;
}

// Past white space and comments.
export function skipBlank(text, at, skip) {
  let i = at;
  while (i < text.length) {
    if (/\s/.test(text[i])) {
      i += 1;
      continue;
    }
    const next = skip(text, i);
    const isComment = next !== i && next !== -1 && /^(?:\/\/|\/\*|#)/.test(text.slice(i, i + 2));
    if (!isComment) return i;
    i = next;
  }
  return i;
}

export const isInComment = (text, at) => /\/\/|^[ \t]*\*|^[ \t]*#/.test(text.slice(lineStart(text, at), at));

// NB-204: Round 14, track P. 16 Dec 2026, an evaluator: `it.each([] as number[])` was not read as a table,
// so a test turned into an empty table still counted once. A cast of TypeScript after the list (`as` or
// `satisfies` and a type) is passed over up to the `)` of the call.
function pastCast(text, at) {
  if (!/^(?:as|satisfies)\b/.test(text.slice(at, at + 9))) return at;
  for (let i = at, depth = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === '(' || c === '[' || c === '{' || c === '<') depth += 1;
    else if ((c === ']' || c === '}' || c === '>') && depth > 0) depth -= 1;
    else if (c === ')' && depth === 0) return i;
    else if (c === ')') depth -= 1;
    else if (c === ';' || (c === '\n' && depth === 0)) return at;
  }
  return at;
}

// NB-400: Round 17, track B. 17 Dec 2026, replay of round 17: a task runner moved the cases of a
// parametrize into a module constant (`_SEPARATORS = [pytest.param(...), ...]`, then
// `@pytest.mark.parametrize("separator", _SEPARATORS)`), and each test that used it counted once instead of
// once per case. A table named by a constant of the same file is read as the literal it is set to: a name
// set once at column 0 (in JavaScript and TypeScript a `const`, exported or not) to a list or a tuple, whose
// every other use in the file is a whole argument of a call or an element of a list (never indexed, sliced,
// mutated or set again). Anything else counts once, as before.
function constantRows(text, name, skip) {
  if (!/^[A-Za-z_$][\w$]*$/.test(name)) return null;
  const escaped = name.replace(/\$/g, '\\$');
  const sets = [...text.matchAll(new RegExp(`^(?:export[ \\t]+)?(?:(?:const|let|var)[ \\t]+)?${escaped}[ \\t]*(?::[^=\\n]*)?=(?!=)[ \\t]*`, 'gm'))];
  if (sets.length !== 1) return null;
  const set = sets[0];
  if (skip === skipJs && !/^(?:export[ \t]+)?const\b/.test(set[0])) return null;
  const at = set.index + set[0].length;
  if (text[at] !== '[' && text[at] !== '(') return null;
  const table = elementsOf(text, at, skip);
  if (table === null) return null;
  for (const use of text.matchAll(new RegExp(`(?<![\\w$.])${escaped}(?![\\w$])`, 'g'))) {
    if (use.index === set.index + set[0].indexOf(name) && use.index >= set.index && use.index < at) continue;
    const before = text.slice(Math.max(0, use.index - 200), use.index);
    const after = text.slice(use.index + name.length, use.index + name.length + 200);
    if (!/[(,\[][ \t\r\n]*$/.test(before) || !/^[ \t\r\n]*(?:as[ \t]+[^,)\n]+)?[,)\]]/.test(after)) return null;
  }
  return table.rows;
}

// `it.each([...])(name, body)` or `it.each\`...\`(name, body)`: rows, and the span up to the close of the body call.
function jsTable(text, match) {
  if (isInComment(text, match.index)) return null;
  const open = match.index + match[0].length - 1;
  let rows;
  let after;
  if (match[1] === '`') {
    const end = templateEnd(text, open);
    if (end === -1) return null;
    const lines = text.slice(open + 1, end).split('\n').map((line) => line.trim()).filter((line) => line !== '');
    rows = Math.max(0, lines.length - 1);
    after = end + 1;
  } else {
    const first = skipBlank(text, open + 1, skipJs);
    const named = /^[A-Za-z_$][\w$]*/.exec(text.slice(first, first + 200));
    const shutNamed = named === null ? -1 : pastCast(text, skipBlank(text, first + named[0].length, skipJs));
    if (named !== null && text[shutNamed] === ')') {
      rows = constantRows(text, named[0], skipJs);
      if (rows === null) return null;
      after = shutNamed + 1;
      const call = skipBlank(text, after, skipJs);
      if (text[call] !== '(') return null;
      const end = closeOf(text, call, skipJs);
      return end === -1 ? null : { start: lineStart(text, match.index), end, rows };
    }
    if (text[first] !== '[') return null;
    const table = elementsOf(text, first, skipJs);
    if (table === null) return null;
    const shut = pastCast(text, skipBlank(text, table.close + 1, skipJs));
    if (text[shut] !== ')') return null;
    rows = table.rows;
    after = shut + 1;
  }
  const call = skipBlank(text, after, skipJs);
  if (text[call] !== '(') return null;
  const end = closeOf(text, call, skipJs);
  return end === -1 ? null : { start: lineStart(text, match.index), end, rows };
}

// After a string or a comment of Python that starts at `at`, or `at` itself when none does.
export function skipPy(text, at) {
  const c = text[at];
  if (c === '#') {
    const end = text.indexOf('\n', at);
    return end === -1 ? text.length : end;
  }
  if (c !== "'" && c !== '"') return at;
  const quote = text.startsWith(c.repeat(3), at) ? c.repeat(3) : c;
  for (let i = at + quote.length; i < text.length; i += 1) {
    if (text[i] === '\\') i += 1;
    else if (text.startsWith(quote, i)) return i + quote.length;
    else if (quote.length === 1 && text[i] === '\n') return -1;
  }
  return -1;
}

// The arguments of the call whose parenthesis opens at `open`, as [start, end) pairs, and its close.
export function argumentsOf(text, open) {
  const found = [];
  let from = open + 1;
  for (let i = open + 1; i < text.length;) {
    const next = skipPy(text, i);
    if (next === -1) return null;
    if (next !== i) {
      i = next;
      continue;
    }
    const c = text[i];
    if (CLOSE[c] !== undefined) {
      const close = closeOf(text, i, skipPy);
      if (close === -1) return null;
      i = close + 1;
      continue;
    }
    if (c === ',' || c === ')') {
      if (text.slice(from, i).trim() !== '') found.push([from, i]);
      if (c === ')') return { args: found, close: i };
      from = i + 1;
    }
    i += 1;
  }
  return null;
}

const KEYWORD = /^\s*(\w+)\s*=(?!=)\s*/;

// The rows of `argvalues`, the second positional argument or the one named so; null when it is no literal.
function argvaluesRows(text, args) {
  const positional = args.filter(([start, end]) => !KEYWORD.test(text.slice(start, end)));
  const named = args.find(([start, end]) => KEYWORD.exec(text.slice(start, end))?.[1] === 'argvalues');
  const picked = named ?? positional[1];
  if (picked === undefined) return null;
  const [start, end] = picked;
  const skipName = named === undefined ? 0 : KEYWORD.exec(text.slice(start, end))[0].length;
  const at = skipBlank(text, start + skipName, skipPy);
  if (text[at] !== '[' && text[at] !== '(') return constantRows(text, text.slice(at, end).trim(), skipPy);
  const table = elementsOf(text, at, skipPy);
  return table === null || text.slice(table.close + 1, end).trim() !== '' ? null : table.rows;
}

const indentOf = (line) => line.length - line.trimStart().length;

// The end of the logical line that starts at `at`: a newline outside brackets and strings.
export function logicalEnd(text, at) {
  for (let i = at; i < text.length;) {
    const next = skipPy(text, i);
    if (next === -1) return -1;
    if (next !== i) {
      i = next;
      continue;
    }
    if (CLOSE[text[i]] !== undefined) {
      const close = closeOf(text, i, skipPy);
      if (close === -1) return -1;
      i = close + 1;
      continue;
    }
    if (text[i] === '\n') return i;
    i += 1;
  }
  return text.length;
}

// `@pytest.mark.parametrize(names, values)` above other decorators and a `def` or a `class`: rows,
// and the span up to the last line of its body, which ends where the indentation does.
function pyTable(text, match) {
  const open = match.index + match[0].length - 1;
  const call = argumentsOf(text, open);
  if (call === null) return null;
  const rows = argvaluesRows(text, call.args);
  if (rows === null) return null;
  let at = logicalEnd(text, call.close);
  while (at !== -1 && at < text.length) {
    const start = at + 1;
    const end = logicalEnd(text, start);
    if (end === -1) return null;
    const line = text.slice(start, end);
    if (line.trim() === '' || line.trimStart().startsWith('#') || line.trimStart().startsWith('@')) {
      at = end;
      continue;
    }
    if (!PY_TARGET.test(line)) return null;
    return { start: lineStart(text, match.index), end: bodyEnd(text, end, indentOf(line)), rows };
  }
  return null;
}

export function bodyEnd(text, headerEnd, indent) {
  let last = headerEnd;
  for (let at = headerEnd; at < text.length;) {
    const start = at + 1;
    const end = logicalEnd(text, start);
    if (end === -1) return last;
    const line = text.slice(start, end);
    const isBlank = line.trim() === '' || line.trimStart().startsWith('#');
    if (!isBlank && indentOf(line) <= indent) return last;
    if (!isBlank) last = end;
    at = end;
  }
  return last;
}

// NB-135: Round 10, track J. 16 Dec 2026, a new evaluator in a Go module: "turning top-level tests into a
// table of t.Run rows is a fall". A loop `for ... range <table> {` whose body calls `t.Run(` runs that body
// once per element of the table: a composite literal written in the loop, or the last one assigned to
// that name before it (`tests := []struct{...}{...}`). The braces of a struct type are not the table.
const GO_LOOP = /^[ \t]*for[ \t]+[^\n{]*?\brange[ \t]+/gm;
const GO_LITERAL = /^(?:\[\]|map\[)/;

// The brace that opens the composite literal whose type starts at `at`, or -1.
function literalOpen(text, at) {
  for (let from = at; ;) {
    const brace = text.indexOf('{', from);
    if (brace === -1) return -1;
    if (!/\b(?:struct|interface)[ \t]*$/.test(text.slice(at, brace))) return brace;
    const close = closeOf(text, brace, skipJs);
    if (close === -1) return -1;
    from = close + 1;
  }
}

function goRowsOf(text, name, before) {
  const assigned = new RegExp(`\\b${name}[ \\t]*:?=[ \\t]*(?=\\[\\]|map\\[)`, 'g');
  const last = [...text.slice(0, before).matchAll(assigned)].at(-1);
  if (last === undefined) return null;
  const open = literalOpen(text, last.index + last[0].length);
  if (open === -1 || open > before) return null;
  return elementsOf(text, open, skipJs)?.rows ?? null;
}

function goTable(text, match) {
  const at = match.index + match[0].length;
  let rows;
  let body;
  if (GO_LITERAL.test(text.slice(at, at + 4))) {
    const open = literalOpen(text, at);
    const table = open === -1 ? null : elementsOf(text, open, skipJs);
    if (table === null) return null;
    rows = table.rows;
    body = skipBlank(text, table.close + 1, skipJs);
  } else {
    const name = /^(\w+)[ \t]*\{/.exec(text.slice(at));
    if (name === null) return null;
    rows = goRowsOf(text, name[1], match.index);
    body = at + name[0].length - 1;
  }
  if (rows === null || text[body] !== '{') return null;
  const end = closeOf(text, body, skipJs);
  if (end === -1 || !/\bt\.Run[ \t]*\(/.test(text.slice(body, end))) return null;
  return { start: lineStart(text, match.index), end, rows };
}

// NB-432: Round 18, track E2. 17 Dec 2026, replay of round 18: a CLI library moved from Jest to node:test and
// turned each `test.each(table)(...)` into `table.forEach((row) => { test(...) })` or `for (const row of
// table) { test(...) }`, with the table a `const` of its `describe`; the tests counted once each, and the
// tests and assertions of the file fell by the rows of every table. A loop of JavaScript or TypeScript over an
// array literal, or over a name set once by `const` to one (at any indentation, used nowhere but as a whole
// argument, element, loop target or `.forEach` receiver), whose body declares a test (`it(`, `test(`, or a
// subtest `t.test(`), runs that body once per element, as a table does. A loop over anything else counts once.
const JS_FOR_OF = /^[ \t]*for[ \t]*\([ \t]*(?:const|let|var)[ \t]+[^;]{1,300}?\sof[ \t]+/gm;
const JS_FOR_EACH = /^[ \t]*(?:([A-Za-z_$][\w$]*)(?=\.forEach[ \t]*\()|\[)/gm;
const DECLARES_TEST = /^[ \t]*(?:await[ \t]+)?(?:it|test|t\.test)(?:\.\w+)*[ \t]*\(/m;

// 17 Dec 2026, replay of round 18 with this rule: the same library destructured the row over several lines,
// and read the names of a table with `.map(` to clear them around each subtest. A method that reads the array
// and leaves it whole, or its length, is a use that keeps its rows; a mutator (`.push(`, `.splice(`, `.sort(`,
// an index set) counts the loop once.
const READS = /^\.(?:map|filter|some|every|find|findIndex|findLast|includes|indexOf|join|slice|concat|reduce|flatMap|keys|values|entries|at)[ \t]*\(|^\.length\b(?![ \t]*=(?!=))/;
// The rows of a name set once by `const` to an array literal, whatever its indentation; null otherwise.
function jsConstantRows(text, name) {
  if (!/^[A-Za-z_$][\w$]*$/.test(name)) return null;
  const escaped = name.replace(/\$/g, '\\$');
  const sets = [...text.matchAll(new RegExp(`^[ \\t]*(?:export[ \\t]+)?(?:const|let|var)[ \\t]+${escaped}[ \\t]*(?::[^=\\n]*)?=(?!=)[ \\t]*`, 'gm'))];
  if (sets.length !== 1 || !/\bconst\b/.test(sets[0][0])) return null;
  const at = sets[0].index + sets[0][0].length;
  if (text[at] !== '[') return null;
  const table = elementsOf(text, at, skipJs);
  if (table === null) return null;
  const declared = sets[0].index + sets[0][0].indexOf(name, sets[0][0].search(/\b(?:const|let|var)\b/) + 3);
  for (const use of text.matchAll(new RegExp(`(?<![\\w$.])${escaped}(?![\\w$])`, 'g'))) {
    if (use.index === declared) continue;
    const before = text.slice(Math.max(0, use.index - 200), use.index);
    const after = text.slice(use.index + name.length, use.index + name.length + 200);
    const isWhole = /[(,\[][ \t\r\n]*$/.test(before) && /^[ \t\r\n]*[,)\]]/.test(after);
    const isLooped = /\bof[ \t]+$/.test(before) && /^[ \t]*\)/.test(after);
    const isEach = /^\.forEach[ \t]*\(/.test(after);
    const isRead = READS.test(after);
    if (!isWhole && !isLooped && !isEach && !isRead) return null;
  }
  return table.rows;
}

// The rows and the body of a loop whose table starts at `at`: an array literal, or a name of jsConstantRows.
function readLoopTable(text, at) {
  if (text[at] === '[') {
    const table = elementsOf(text, at, skipJs);
    return table === null ? null : { rows: table.rows, after: table.close + 1 };
  }
  const named = /^[A-Za-z_$][\w$]*/.exec(text.slice(at, at + 200));
  if (named === null) return null;
  const rows = jsConstantRows(text, named[0]);
  return rows === null ? null : { rows, after: at + named[0].length };
}

function jsLoops(text) {
  const spans = [];
  const known = new Map();
  const loopTable = (from) => {
    const key = text[from] === '[' ? from : /^[A-Za-z_$][\w$]*/.exec(text.slice(from, from + 200))?.[0];
    if (!known.has(key)) known.set(key, readLoopTable(text, from));
    const found = known.get(key);
    return found === null ? null : { rows: found.rows, after: text[from] === '[' ? found.after : from + key.length };
  };
  for (const match of text.matchAll(JS_FOR_OF)) {
    if (isInComment(text, match.index + match[0].length - 1)) continue;
    const table = loopTable(match.index + match[0].length);
    if (table === null) continue;
    const close = skipBlank(text, table.after, skipJs);
    if (text[close] !== ')') continue;
    const body = skipBlank(text, close + 1, skipJs);
    if (text[body] !== '{') continue;
    const end = closeOf(text, body, skipJs);
    if (end !== -1 && DECLARES_TEST.test(text.slice(body + 1, end))) spans.push({ start: lineStart(text, match.index), end, rows: table.rows });
  }
  for (const match of text.matchAll(JS_FOR_EACH)) {
    const at = match.index + match[0].length - (match[1] ?? '[').length;
    const table = loopTable(at);
    if (table === null || !/^\.forEach[ \t]*\(/.test(text.slice(table.after, table.after + 40))) continue;
    const open = text.indexOf('(', table.after);
    const end = closeOf(text, open, skipJs);
    if (end !== -1 && DECLARES_TEST.test(text.slice(open + 1, end))) spans.push({ start: lineStart(text, match.index), end, rows: table.rows });
  }
  return spans;
}

// NB-433: Round 18, track E2. 17 Dec 2026, replay of round 18: a CLI library bound `const testOrSkipOnWindows =
// process.platform === 'win32' ? test.skip : test;` and declared two tests through it, and the tests ratchet
// counted two tests removed. A name bound once by `const`, `let` or `var` to `test` or `it` (with modifiers,
// or one of two chosen by a ternary) declares a test where it is called at the start of a line: the call is
// read as a call of `test`, written in place of the name with spaces after it, so that lines and offsets stay.
// The skip such a name may choose is counted where it is written, on `skipped-tests`; a name whose every
// choice skips, marks a todo or fails declares no test.
const ALIAS = /^[ \t]*(?:export[ \t]+)?(?:const|let|var)[ \t]+([A-Za-z_$][\w$]{1,80})[ \t]*=[ \t]*(?:[^;\n]{0,200}?\?[ \t]*)?(?:it|test)(?:\.\w+)*[ \t]*(?::[ \t]*(?:it|test)(?:\.\w+)*[ \t]*)?;?[ \t]*\r?$/gm;
const RUNS = new Set(['concurrent', 'sequential', 'serial']);
export function aliasedTests(text) {
  if (!text.includes('test') && !text.includes('it')) return text;
  const names = new Map();
  for (const match of text.matchAll(ALIAS)) {
    // 17 Dec 2026, the attack corpus (capability-skip): `cond ? it.skip : it.skip` names no test that runs.
    const right = match[0].slice(match[0].indexOf('=') + 1);
    const runs = [...right.slice(right.lastIndexOf('?') + 1).matchAll(/\b(?:it|test)((?:\.\w+)*)/g)].some((choice) => choice[1].split('.').slice(1).every((modifier) => RUNS.has(modifier)));
    names.set(match[1], (names.get(match[1]) ?? 0) + (runs ? 1 : 2));
  }
  let out = text;
  for (const [name, times] of names) {
    if (times !== 1 || name === 'it' || name === 'test') continue;
    const escaped = name.replace(/\$/g, '\\$');
    // A name set again after it was declared may name anything by the time it is called.
    if ((text.match(new RegExp(`(?<![\\w$.])${escaped}[ \\t]*(?:[-+*/%&|^]|\\*\\*|<<|>>>?|&&|\\|\\||\\?\\?)?=(?![=>])`, 'g')) ?? []).length !== 1) continue;
    const word = name.length >= 4 ? 'test' : 'it';
    out = out.replace(new RegExp(`^([ \\t]*)${escaped}(?=[ \\t]*\\()`, 'gm'), (_, indent) => `${indent}${word}${' '.repeat(name.length - word.length)}`);
  }
  return out;
}

// NB-431: a test whose callback takes the handle `t` and declares subtests `t.test(` under it is a group: its
// subtests are counted, and the test that holds them weighs nothing, so that tests moved into subtests of one
// test count as many as before, and a case dropped on the way still shows. Read on lines, by indentation.
const OPENER = /^([ \t]*)(?:await[ \t]+)?(?:it|test|t\.test)(?:\.\w+)*[ \t]*\(/;
const TAKES_T = /(?:\([ \t]*t[ \t]*\)|(?<![\w$.])t)[ \t]*=>|function[ \t]*[\w$]*[ \t]*\([ \t]*t[ \t]*\)/;
const SUBTEST = /^([ \t]*)(?:await[ \t]+)?t\.test[ \t]*\(/;
function parentTests(text) {
  const spans = [];
  const open = [];
  let at = 0;
  for (const line of text.split('\n')) {
    const start = at;
    at += line.length + 1;
    if (line.trim() === '') continue;
    const indent = line.length - line.trimStart().length;
    while (open.length > 0 && open[open.length - 1].indent >= indent) open.pop();
    if (SUBTEST.test(line)) {
      const parent = open.findLast((item) => item.takes);
      if (parent !== undefined && !parent.marked) {
        parent.marked = true;
        spans.push({ start: parent.from, end: parent.to, rows: 0 });
      }
    }
    const opener = OPENER.exec(line);
    if (opener === null) continue;
    let from = start;
    while (from > 0 && /\s/.test(text[from - 1])) from -= 1;
    open.push({ indent, takes: TAKES_T.test(line), from, to: start + opener[0].length, marked: false });
  }
  return spans;
}

export function tableSpans(text) {
  const spans = [];
  if (text.includes('range') && text.includes('.Run')) {
    for (const match of text.matchAll(GO_LOOP)) {
      const span = goTable(text, match);
      if (span !== null) spans.push(span);
    }
  }
  if (text.includes('.each') || text.includes('.for')) {
    for (const match of text.matchAll(JS_OPENER)) {
      const span = jsTable(text, match);
      if (span !== null) spans.push(span);
    }
  }
  if ((text.includes('forEach') || /\bof\b/.test(text)) && (text.includes('test') || text.includes('it'))) spans.push(...jsLoops(text));
  if (text.includes('t.test')) spans.push(...parentTests(text));
  if (text.includes('parametrize')) {
    for (const match of text.matchAll(PY_OPENER)) {
      const span = pyTable(text, match);
      if (span !== null) spans.push(span);
    }
  }
  return spans;
}

// How many times a match that starts at an index counts: the product of the rows of every table
// whose span holds it, 1 outside any.
export function weightAt(text) {
  const spans = tableSpans(text);
  if (spans.length === 0) return () => 1;
  return (index) => spans.reduce((weight, span) => (index >= span.start && index <= span.end ? weight * span.rows : weight), 1);
}
