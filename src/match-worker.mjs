// Child process of `match` ratchets (NB-07). Input on stdin as JSON:
// { pattern, files: [path, base64 of its bytes] }. Output on stdout as JSON: one count per file, in order.
// Every file is read as bytes and searched as UTF-8 (lossy, never an error). A file with a NUL byte
// or a UTF-16 byte order mark is also searched as UTF-16 and UTF-32 in both byte orders and, with its
// NUL bytes removed, as single-byte text: UTF-16 and UTF-32 text is full of NULs and a UTF-8 reading
// alone would hide every match in it. The count is the highest among these readings.
// A byte order mark is dropped from each reading, or `^` would never match on the first line.
import { createHash } from 'node:crypto';
import { closeSync, fstatSync, openSync, readFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { inSpans, stringSpans } from './literals.mjs';
import { aliasedTests, isInComment, weightAt } from './rows.mjs';

// NB-50: with `texts` (base64 of contents, not paths) the output is, for each text, the identity of
// each match: its line and the next line that is not empty. UTF-8 reading only. NB-91: each without
// its whitespace, and a third part that says what the line holds besides the match: 2 a letter or a
// digit before it, 1 one only after it, 0 neither. With `positions`, each identity comes with its line number.
// NB-52: with `blobs` (base64 of contents) the output is one count per content, read as a file is.
// NB-65: with `rows`, a match inside a table of cases counts once per row of the table.
// NB-246: with `batch` the output is, for each file, what one read of it gives every pattern that
// reaches it (see `scanFile`). A thread of the batch gets its share of the files as workerData.
const input = isMainThread ? JSON.parse(readFileSync(0, 'utf8')) : workerData;
// NB-425: with `skipStrings`, a match that starts inside a plain string literal of a language read in
// literals.mjs is not counted; `names` gives the path of each text or blob, which says its language.
const { pattern, rows = false, skipStrings = false, names = null, files = [], texts = null, blobs = null, positions = false, batch = null } = input;
// m: `^` and `$` match at every line boundary, as the specification says.
const regex = new RegExp(pattern, 'gm');
const MARK = /^(?:\ufeff|\ufffe|\u00ef\u00bb\u00bf|\u00ff\u00fe|\u00fe\u00ff)/;
// The configuration refuses a pattern that matches the empty text. One that matches no length only
// inside a text (a word boundary, a lookahead) is met here, and stops the measure the same way.
function noLength() {
  process.stderr.write('the pattern matched a text of no length, so it would count positions, not findings\n');
  process.exit(1);
}

// NB-204: Round 14, track P. 16 Dec 2026, an evaluator: a table after a blank line counted once, since a
// pattern that starts with `^\s*` begins its match on the blank line, before the table. A match is weighed
// where its text starts, past the white space it begins with.
const startOf = (found) => found.index + (found[0].length - found[0].trimStart().length);

// NB-429: a match that holds the named group `twice` or `thrice` is a matcher that makes two or three
// checks at once, and counts as many.
const timesOf = (found) => (found.groups?.thrice !== undefined ? 3 : found.groups?.twice !== undefined ? 2 : 1);

// NB-425: whether a match is text, read lazily: the spans of the literals are read at the first match only.
function textReader(path, text, skip) {
  if (!skip || typeof path !== 'string') return () => false;
  let spans;
  return (offset) => {
    spans ??= stringSpans(path, text) ?? [];
    return spans.length > 0 && inSpans(spans, offset);
  };
}

// NB-433: where tests are counted by rows, a call of a name bound to `test` or `it` is read as a call of it.
const prepared = (text, byRows) => (byRows ? aliasedTests(text) : text);

// Counted one by one: a list of every match of a large file would be built only to be measured.
function count(text, search = regex, byRows = rows, path = null, skip = skipStrings) {
  const searched = prepared(text.replace(MARK, ''), byRows);
  const weight = byRows ? weightAt(searched) : () => 1;
  const isText = textReader(path, searched, skip);
  let total = 0;
  for (const found of searched.matchAll(search)) {
    if (found[0] === '') noLength();
    if (isText(startOf(found))) continue;
    total += weight(startOf(found)) * timesOf(found);
  }
  return total;
}

// swap16 needs an even length: a trailing odd byte is no UTF-16 unit anyway.
const swapped = (bytes) => Buffer.from(bytes.subarray(0, bytes.length - (bytes.length % 2))).swap16();
function withoutNul(bytes) {
  const kept = Buffer.allocUnsafe(bytes.length);
  let length = 0;
  for (let at = 0; at < bytes.length; at += 1) {
    if (bytes[at] !== 0) {
      kept[length] = bytes[at];
      length += 1;
    }
  }
  return kept.toString('latin1', 0, length);
}
// UTF-32 has no decoder in Node: four bytes are one code point, and a value that is none becomes U+FFFD.
// The code points are written as UTF-16 units into one buffer: a binary file of many megabytes is
// decoded in one pass, not one string at a time.
function utf32(bytes, littleEndian) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length - (bytes.length % 4));
  const out = Buffer.allocUnsafe(view.byteLength);
  let length = 0;
  const put = (unit) => {
    out[length] = unit & 0xff;
    out[length + 1] = unit >> 8;
    length += 2;
  };
  for (let at = 0; at < view.byteLength; at += 4) {
    const code = view.getUint32(at, littleEndian);
    if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) put(0xfffd);
    else if (code < 0x10000) put(code);
    else {
      put(0xd800 + ((code - 0x10000) >> 10));
      put(0xdc00 + ((code - 0x10000) & 0x3ff));
    }
  }
  return out.toString('utf16le', 0, length);
}
const hasBom = (bytes) => bytes.length >= 2 && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff));

const countFile = (encoded) => countBytes(readFileSync(Buffer.from(encoded, 'base64')), Buffer.from(encoded, 'base64').toString('utf8'));

// The readings of NB-07: UTF-8, and for a file with a NUL byte or a byte order mark five more.
function readingsOf(bytes) {
  const asUtf8 = bytes.toString('utf8');
  if (!bytes.includes(0) && !hasBom(bytes)) return [asUtf8];
  return [asUtf8, bytes.toString('utf16le'), swapped(bytes).toString('utf16le'), utf32(bytes, true), utf32(bytes, false), withoutNul(bytes)];
}

const countReadings = (readings, search = regex, byRows = rows, path = null, skip = skipStrings) => Math.max(...readings.map((text) => count(text, search, byRows, path, skip)));
const countBytes = (bytes, path = null) => countReadings(readingsOf(bytes), regex, rows, path);

// NB-91: indentation, trailing spaces and spacing do not change who a finding is.
const bare = (line) => line.replace(/\s+/gu, '');
const SAYS_MORE = /[\p{L}\p{N}]/u;

// NB-127: Round 10, track J. 16 Dec 2026, the engineering lead: "a test moved and re-wrapped by
// prettier or black no longer counts as moved". A line whose brackets stay open is read with the lines
// that close them, up to MAX_JOINED lines; quotes are read so that a bracket in a string does not count,
// each one ending at its line. Then a trailing comma, a final semicolon, the kind of quote and the
// parentheses black puts around an assertion do not change who a finding is.
const MAX_JOINED = 12;
const OPENERS = '([{';
const CLOSERS = ')]}';
function statementEnd(text, start) {
  const firstEnd = text.indexOf('\n', start);
  let depth = 0;
  let quote = null;
  let lines = 1;
  for (let at = start; at < text.length; at += 1) {
    const c = text[at];
    if (c === '\n') {
      quote = null;
      if (depth <= 0) return at;
      lines += 1;
      if (lines > MAX_JOINED) break;
    } else if (quote !== null) {
      if (c === '\\') at += 1;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === '`') {
      quote = c;
    } else if (OPENERS.includes(c)) {
      depth += 1;
    } else if (CLOSERS.includes(c)) {
      depth -= 1;
    }
  }
  if (depth <= 0) return text.length;
  return firstEnd === -1 ? text.length : firstEnd;
}

function closeAt(text, open) {
  let depth = 0;
  let quote = null;
  for (let at = open; at < text.length; at += 1) {
    const c = text[at];
    if (quote !== null) {
      if (c === '\\') at += 1;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === '`') quote = c;
    else if (OPENERS.includes(c)) depth += 1;
    else if (CLOSERS.includes(c) && (depth -= 1) === 0) return at;
  }
  return -1;
}

function normalised(statement) {
  const plain = bare(statement).replace(/'/g, '"').replace(/[,;]+(?=[)\]}])/g, '').replace(/;+$/, '');
  if (plain.startsWith('assert(') && closeAt(plain, 'assert'.length) === plain.length - 1) return `assert${plain.slice('assert('.length, -1)}`;
  return plain;
}

function nextFilled(text, from) {
  for (let at = from; at < text.length;) {
    const end = text.indexOf('\n', at);
    if (bare(text.slice(at, end === -1 ? text.length : end)) !== '') return normalised(text.slice(at, statementEnd(text, at)));
    if (end === -1) break;
    at = end + 1;
  }
  return '';
}

// NB-225: Round 14, track Q. 16 Dec 2026, the team lead of round 5: "a one-line test, wrapped by
// Prettier as it moves, is not a move". A match that stands directly in a block opened and closed
// on its line, `it('x', () => { expect(a).toBe(1); })`, is read as the statement it starts in
// that block, to its `;` or to the close of the block, and its next line is the statement after it, or
// the brackets that close the block: what the same match reads once a formatter puts each statement on
// a line of its own. Null where the match is not so placed.
function blockStatement(text, start, end, at) {
  const open = [];
  let quote = null;
  for (let index = start; index < at; index += 1) {
    const c = text[index];
    if (quote !== null) {
      if (c === '\\') index += 1;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (OPENERS.includes(c)) open.push([c, index + 1]);
    else if (CLOSERS.includes(c)) open.pop();
    else if (c === ';' && open.length > 0) open[open.length - 1][1] = index + 1;
  }
  if (quote !== null || open.length === 0 || open.at(-1)[0] !== '{') return null;
  const from = open.at(-1)[1];
  const lineEnd = text.indexOf('\n', start);
  const limit = Math.min(end, lineEnd === -1 ? text.length : lineEnd);
  // Where the statement that starts at `index` ends: its `;`, or the bracket that closes the block.
  const stop = (index) => {
    let depth = 0;
    let inside = null;
    for (let scan = index; scan < limit; scan += 1) {
      const c = text[scan];
      if (inside !== null) {
        if (c === '\\') scan += 1;
        else if (c === inside) inside = null;
      } else if (c === '"' || c === "'" || c === '`') inside = c;
      else if (OPENERS.includes(c)) depth += 1;
      else if (CLOSERS.includes(c) && (depth -= 1) < 0) return [scan, true];
      else if (c === ';' && depth === 0) return [scan, false];
    }
    return null;
  };
  // The block must close on the line: the statements from the match on, to the bracket that closes it.
  const ends = [];
  for (let index = at; ends.length === 0 || !ends.at(-1)[1]; index = ends.at(-1)[0] + 1) {
    const found = stop(index);
    if (found === null) return null;
    ends.push(found);
  }
  const [own, second] = ends;
  const close = ends.at(-1)[0];
  let after = own[1] ? own[0] : own[0] + 1;
  while (after < close && /\s/.test(text[after])) after += 1;
  const next = after === close ? text.slice(close, end) : text.slice(after, second[0]);
  return { from, to: own[0], next: normalised(next) };
}

// The number of the line each offset of `text` stands on, counted once for the whole text.
function lineNumbers(text) {
  const starts = [0];
  for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) starts.push(at + 1);
  return (offset) => {
    let [low, high] = [0, starts.length - 1];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (starts[middle] <= offset) low = middle;
      else high = middle - 1;
    }
    return low + 1;
  };
}

// NB-295: Round 15, track W. 16 Dec 2026, replay of round 15: a block of tests moved to the end of another
// test file, and a skip moved into a subtest with its loop variable renamed (`tt` to `tc`), changed the next
// line of their last finding, so the move was a slip while the total held. A finding is also known by the
// statement before it and its own line, read as tokens: the space between them does not count, every quote
// reads as `"`, and a name that both lines use, other than a call or an attribute, reads as its place among
// such names, so a local renamed the same way in both lines is the same finding. Null on a comment line.
const TOKEN = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`|[A-Za-z_$][\w$]*|\d[\w.]*|\S/g;
const WORD = /^[A-Za-z_$][\w$]*$/;
const KEYWORDS = new Set(['if', 'else', 'elif', 'for', 'while', 'return', 'assert', 'not', 'in', 'is', 'and', 'or', 'true', 'false', 'True', 'False', 'None', 'null', 'undefined', 'await', 'async', 'const', 'let', 'var', 'def', 'func', 'function', 'new', 'this', 'self', 'with', 'as', 'range', 'go', 'defer', 'typeof', 'of', 'yield', 'lambda', 'raise', 'throw', 'try', 'catch', 'except', 'finally']);
const tokensOf = (statement) => {
  const tokens = (statement.match(TOKEN) ?? []).map((token) => (token[0] === "'" ? `"${token.slice(1, -1)}"` : token));
  const kept = tokens.filter((token, at) => !(token === ',' && /^[)\]}]$/.test(tokens[at + 1] ?? '')));
  return kept.at(-1) === ';' ? kept.slice(0, -1) : kept;
};
const isRenamable = (tokens, at) => WORD.test(tokens[at]) && !KEYWORDS.has(tokens[at]) && tokens[at - 1] !== '.' && tokens[at + 1] !== '(';
function contextKey(before, own) {
  const sides = [tokensOf(before), tokensOf(own)];
  const names = sides.map((tokens) => new Set(tokens.filter((_, at) => isRenamable(tokens, at))));
  const shared = [...names[0]].filter((name) => names[1].has(name));
  const place = new Map();
  for (const tokens of sides) for (const token of tokens) if (shared.includes(token) && !place.has(token)) place.set(token, place.size);
  return sides.map((tokens) => tokens.map((token, at) => (place.has(token) && isRenamable(tokens, at) ? `\u0002${place.get(token)}` : token)).join(' ')).join('\u0001');
}
const COMMENT_LINE = /^[ \t]*(?:\/\/|#|\/\*|\*)/;
// The statement that ends before `start`, past blank and comment lines, with the lines above it that its
// brackets need, up to MAX_JOINED lines; empty where there is none.
function previousStatement(text, start) {
  const lines = text.slice(0, Math.max(0, start - 1)).split('\n');
  const taken = [];
  let depth = 0;
  for (let at = lines.length - 1; at >= 0 && taken.length < MAX_JOINED; at -= 1) {
    const line = lines[at];
    if (taken.length === 0 && (line.trim() === '' || COMMENT_LINE.test(line))) continue;
    taken.unshift(line);
    for (const token of tokensOf(line)) depth += OPENERS.includes(token) ? 1 : CLOSERS.includes(token) ? -1 : 0;
    if (depth >= 0) return taken.join('\n');
  }
  return taken.length > 0 && depth >= 0 ? taken.join('\n') : '';
}
// A finding that acts where it stands: a call at the start of its statement (`t.Skip(`, `pytest.skip(`).
const CALL_STATEMENT = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\s*\(/;

function identities(encoded, name = null) {
  const text = prepared(Buffer.from(encoded, 'base64').toString('utf8').replace(MARK, ''), rows);
  const weight = rows ? weightAt(text) : () => 1;
  const isText = textReader(name, text, skipStrings);
  const numberOf = positions ? lineNumbers(text) : null;
  const found = [];
  for (const match of text.matchAll(regex)) {
    if (match[0] === '') noLength();
    if (isText(startOf(match))) continue;
    const start = text.lastIndexOf('\n', match.index - 1) + 1;
    const end = Math.max(statementEnd(text, start), Math.min(text.length, match.index + match[0].length));
    const block = blockStatement(text, start, end, match.index);
    const [from, to] = block === null ? [start, end] : [block.from, Math.max(block.to, Math.min(end, match.index + match[0].length))];
    const said = SAYS_MORE.test(text.slice(from, match.index)) ? 2 : SAYS_MORE.test(text.slice(Math.min(match.index + match[0].length, to), to)) ? 1 : 0;
    const next = block !== null ? block.next : end >= text.length ? '' : nextFilled(text, end + 1);
    // A match counted once per row is that many findings of the same identity.
    const identity = `${normalised(text.slice(from, to))}\n${next}\n${said}`;
    const before = block === null && positions && !isInComment(text, match.index) ? previousStatement(text, start) : '';
    const context = before === '' || !SAYS_MORE.test(before) ? null : { key: contextKey(before, text.slice(from, to)), call: CALL_STATEMENT.test(text.slice(from, to).trimStart()) };
    // NB-310: and the column the match starts at on its line, to read what a marker marks (marked.mjs).
    const item = positions ? [identity, numberOf(match.index), context, match.index - start] : identity;
    for (let taken = weight(startOf(match)) * timesOf(match); taken > 0; taken -= 1) found.push(item);
  }
  return found;
}

// NB-246, NB-248: Round 14, track S. 16 Dec 2026, the team lead evaluator: "one check took 93 s" on
// about 11k tracked files, most of it spent decoding the same files again for each ratchet. A file is
// read once and decoded once, and each pattern that reaches it counts on the same readings. With its
// counts go what the parent needs to trust them later: the id git gives these bytes (so that a blob of
// the base with the same id needs no search), and the file's identity and times read before and after
// the read, null when they differ or the file cannot be read: the search of the ratchet alone then
// reads it, and says what it says alone.
const statKey = (stat) => `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
function scanFile([encoded, picks], searches, hash) {
  let fd;
  try {
    fd = openSync(Buffer.from(encoded, 'base64'), 'r');
  } catch {
    return null;
  }
  try {
    const before = statKey(fstatSync(fd, { bigint: true }));
    const bytes = readFileSync(fd);
    if (statKey(fstatSync(fd, { bigint: true })) !== before) return null;
    const id = createHash(hash).update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
    const readings = readingsOf(bytes);
    const path = Buffer.from(encoded, 'base64').toString('utf8');
    return [before, id, picks.map((at) => countReadings(readings, searches[at][0], searches[at][1], path, searches[at][2]))];
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}

const scanAll = (job) => {
  const searches = job.patterns.map(([source, byRows, skip]) => [new RegExp(source, 'gm'), byRows === true, skip === true]);
  return job.files.map((file) => scanFile(file, searches, job.hash));
};

// The files go to the threads by size, the largest first to the least loaded; the answer keeps their order.
function shares(list, threads) {
  const loads = Array.from({ length: threads }, () => ({ bytes: 0, at: [] }));
  const order = list.map((file, at) => at).sort((a, b) => (list[b][2] ?? 0) - (list[a][2] ?? 0) || a - b);
  for (const at of order) {
    const least = loads.reduce((low, load) => (load.bytes < low.bytes ? load : low));
    least.bytes += list[at][2] ?? 0;
    least.at.push(at);
  }
  return loads.filter((load) => load.at.length > 0).map((load) => load.at.sort((a, b) => a - b));
}

function runThread(job) {
  return new Promise((resolve, reject) => {
    const thread = new Worker(new URL(import.meta.url), { workerData: { batch: job } });
    thread.once('message', resolve);
    thread.once('error', reject);
    thread.once('exit', (code) => reject(new Error(`a thread of the search stopped with status ${code}`)));
  });
}

async function scanInThreads(job) {
  const parts = shares(job.files, Math.max(1, Math.min(job.threads ?? 1, job.files.length)));
  if (parts.length <= 1) return scanAll(job);
  const answers = await Promise.all(parts.map((at) => runThread({ ...job, files: at.map((index) => job.files[index]), threads: 1 })));
  const out = new Array(job.files.length);
  parts.forEach((at, part) => at.forEach((index, place) => { out[index] = answers[part][place]; }));
  return out;
}

const nameOf = (index) => (Array.isArray(names) ? names[index] ?? null : null);
const counted = () => (blobs === null ? files.map(countFile) : blobs.map((encoded, index) => countBytes(Buffer.from(encoded, 'base64'), nameOf(index))));
if (!isMainThread) parentPort.postMessage(scanAll(batch));
else if (batch !== null) process.stdout.write(JSON.stringify(await scanInThreads(batch)));
else process.stdout.write(JSON.stringify(texts === null ? counted() : texts.map((encoded, index) => identities(encoded, nameOf(index)))));
