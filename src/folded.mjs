// NB-399, NB-401, NB-402: Round 17, track B. 17 Dec 2026, replay of round 17: assertions folded into a helper of
// the test file, and assertions that repeated another one of the same test, took a record each time the
// change tidied them. testify's own tests moved a check from inside a table loop into a new
// `checkResultAndErrMsg(t, ...)` that holds five; a suite dropped `assert.Equal(suite.T(), x, y)` beside a
// `suite.Equal(x, y)` that stays. Where higher is better, on a `counts` ratchet measured with `match`, the
// fall a test leaves is excused when the base and the change prove its checks still run:
//   - folded: the test (the same declaration line, in the same file) runs at least as many findings in the
//     change as at the base, counting its own and, for each call it makes of a helper defined in the same
//     file, the findings that helper holds (each call weighed by the rows of the table around it, NB-65);
//   - repeated: a finding the test lost reads the same as another finding the test held at the base and
//     still holds, the receiver of the matcher and the handle of the test aside.
// Only text is read. A helper is a function of the file that is no test: a Go `func` (a method too), a
// Python `def`, a JavaScript or TypeScript `function` or arrow function with a block body at column 0. A
// helper of another file, a helper a helper calls, and a test whose declaration changed are not read: the
// fall stays.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { showAt } from './git.mjs';
import { liveSpans } from './live.mjs';
import { bodyEnd, closeOf, logicalEnd, skipJs, weightAt } from './rows.mjs';

const EMPTY = Buffer.alloc(0);
const MAX_FILES = 50;
const MIN_NAME = 3;
const own = (counts, key) => (Object.hasOwn(counts, key) ? counts[key] : 0);

function readNow(root, path) {
  try {
    return readFileSync(join(root, path));
  } catch {
    return null;
  }
}

const lineStarts = (text) => {
  const starts = [0];
  for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) starts.push(at + 1);
  return starts;
};
const lineAt = (starts, offset) => {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (starts[mid] <= offset) low = mid;
    else high = mid - 1;
  }
  return low + 1;
};

// ---------------------------------------------------------------- tests and helpers, as line spans
// gofmt closes a function with `}` at the start of a line. A method of a suite is a test too.
const GO_FUNC = /^func[ \t]+(?:\([^)\n]*\)[ \t]*)?([A-Za-z_]\w*)[ \t]*[[(]/gm;
const GO_RUNNER = /^(?:init|main|TestMain|Test|Benchmark|Example|Fuzz)/;
function goFunctions(text, starts) {
  const out = [];
  for (const match of text.matchAll(GO_FUNC)) {
    const close = /^\}/m.exec(text.slice(match.index));
    if (close === null) continue;
    out.push({ name: match[1], from: lineAt(starts, match.index), to: lineAt(starts, match.index + close.index), test: GO_RUNNER.test(match[1]) });
  }
  return out;
}

const PY_DEF = /^([ \t]*)(?:async[ \t]+)?def[ \t]+([A-Za-z_]\w*)[ \t]*\(/gm;
function pyFunctions(text, starts) {
  const out = [];
  for (const match of text.matchAll(PY_DEF)) {
    const header = logicalEnd(text, match.index);
    if (header === -1) continue;
    out.push({ name: match[2], from: lineAt(starts, match.index), to: lineAt(starts, bodyEnd(text, header, match[1].length)), test: /^test/.test(match[2]) });
  }
  return out;
}

const JS_FUNCTION = /^(?:export[ \t]+)?(?:async[ \t]+)?function[ \t]*\*?[ \t]*([A-Za-z_$][\w$]*)[ \t]*[<(]|^(?:export[ \t]+)?(?:const|let|var)[ \t]+([A-Za-z_$][\w$]*)[ \t]*(?::[^=\n]+)?=[ \t]*(?:async[ \t]+)?(?:function\b|\([^)\n]*\)[ \t]*(?::[^=\n]+)?=>|[A-Za-z_$][\w$]*[ \t]*=>)/gm;
function jsFunctions(path, text, starts) {
  const out = [];
  for (const match of text.matchAll(JS_FUNCTION)) {
    const open = text.indexOf('{', match.index + match[0].length - 1);
    const close = open === -1 ? -1 : closeOf(text, open, skipJs);
    if (close === -1 || text.slice(match.index, open).includes('\n')) continue;
    out.push({ name: match[1] ?? match[2], from: lineAt(starts, match.index), to: lineAt(starts, close), test: false });
  }
  for (const { from, to } of liveSpans(path, text) ?? []) out.push({ name: null, from, to, test: true });
  return out;
}

function functionsOf(path, text) {
  const starts = lineStarts(text);
  if (path.endsWith('.go')) return goFunctions(text, starts);
  if (path.endsWith('.py')) return pyFunctions(text, starts);
  if (/\.(?:js|jsx|ts|tsx|mjs|cjs|mts|cts)$/.test(path)) return jsFunctions(path, text, starts);
  return null;
}

// ---------------------------------------------------------------- what a test runs
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const COMMENT_LINE = /^[ \t]*(?:\/\/|#|\/\*|\*)/;

// The findings of `found` (a list of [identity, line]) on the lines from..to.
const within = (found, from, to) => found.filter(([, line]) => line >= from && line <= to);

// The findings a test runs: its own, and those of each helper of the file it calls, by the rows around the call.
function runs({ lines, starts, weight }, test, helpers, found) {
  let count = within(found, test.from, test.to).length;
  for (const [name, held] of helpers) {
    const call = new RegExp(`(?<![\\w$])${escapeRegex(name)}[ \\t]*\\(`, 'g');
    for (let line = test.from; line <= test.to; line += 1) {
      const body = lines[line - 1] ?? '';
      if (COMMENT_LINE.test(body)) continue;
      for (const match of body.matchAll(call)) count += held * weight(starts[line - 1] + match.index);
    }
  }
  return count;
}

// A helper's name and the findings it holds, the fewest where a name is defined twice. A helper inside a
// test is part of that test.
function helpersOf(functions, found) {
  const tests = functions.filter((item) => item.test);
  const out = new Map();
  for (const item of functions) {
    if (item.test || item.name === null || item.name.length < MIN_NAME) continue;
    if (tests.some((test) => item.from >= test.from && item.to <= test.to)) continue;
    const held = within(found, item.from, item.to).length;
    out.set(item.name, Math.min(out.get(item.name) ?? held, held));
  }
  return out;
}

// What a matcher checks, read without the value it is called on and the handle of the test.
const RECEIVER = /^(?:assert|requ\u0069re|suite|s|self|this|expect)\./;
const HANDLE = /^\((?:t|tb|b|s\.T\(\)|suite\.T\(\)),/;
function checkOf(line) {
  let text = line.replace(/\s+/g, '').replace(/'/g, '"');
  text = text.replace(RECEIVER, '');
  const open = text.indexOf('(');
  if (open === -1) return text;
  return text.slice(0, open) + text.slice(open).replace(HANDLE, '(');
}

// The findings of `test` at the base whose check the same test still makes in the change, beyond one each.
function repeated(baseLines, nowLines, baseFound, nowFound, was, now) {
  // By line: a finding a table counts once per row is one check written once.
  const tally = (lines, found) => {
    const counts = new Map();
    for (const line of new Set(found.map(([, number]) => number))) {
      const key = checkOf(lines[line - 1] ?? '');
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  };
  const before = tally(baseLines, within(baseFound, was.from, was.to));
  const after = tally(nowLines, within(nowFound, now.from, now.to));
  let count = 0;
  for (const [key, held] of before) {
    const kept = after.get(key) ?? 0;
    if (kept >= 1 && held > kept) count += held - kept;
  }
  return count;
}

// NB-430: Round 18, track E2. 17 Dec 2026, replay of round 18: a Go router turned `if matched { t.Errorf("Should
// match.") } else { t.Errorf("Should not match.") }` into one `t.Errorf(...)` that names both values, and the
// file fell by one, though each run of the test made one check before and makes one after. The two branches
// of an `if` and its `else`, each holding one finding and nothing else, run one of the two: at the base they
// count as one check where the change lost both lines. Read on lines: Go and JavaScript as `if <cond> {`,
// the finding, `} else {`, the finding, `}`; Python as `if <cond>:`, the finding, `else:`, the finding, each
// branch indented past its `if`.
const BRACE_IF = /^([ \t]*)if\b[^\n]*\{[ \t]*$/;
const BRACE_ELSE = /^[ \t]*\}[ \t]*else[ \t]*\{[ \t]*$/;
const BRACE_CLOSE = /^[ \t]*\}[ \t]*$/;
const PY_IF = /^([ \t]*)(?:el)?if\b[^\n]*:[ \t]*$/;
const PY_ELSE = /^([ \t]*)else[ \t]*:[ \t]*$/;
const indentOf = (line) => line.length - line.trimStart().length;
function branchPairs(lines, found, test, kept) {
  const held = new Set(within(found, test.from, test.to).map(([, line]) => line));
  let pairs = 0;
  for (let at = test.from; at + 3 <= test.to; at += 1) {
    const [head, first, middle, second] = [lines[at - 1], lines[at], lines[at + 1], lines[at + 2]].map((line) => (line ?? '').replace(/\r$/, ''));
    const braces = BRACE_IF.test(head) && BRACE_ELSE.test(middle) && BRACE_CLOSE.test(lines[at + 3] ?? '');
    const python = PY_IF.test(head) && PY_ELSE.test(middle) && indentOf(middle) === indentOf(head) && indentOf(first) > indentOf(head) && indentOf(second) > indentOf(head)
      && indentOf(lines[at + 3] ?? '') <= indentOf(head);
    if (!braces && !python) continue;
    if (!held.has(at + 1) || !held.has(at + 3)) continue;
    if (kept.has(first.trim()) || kept.has(second.trim())) continue;
    pairs += 1;
    at += 3;
  }
  return pairs;
}

// ---------------------------------------------------------------- the excuse
// The falls of the given files that the tests folded into helpers or that repeated a check, each with its
// file, its count and its note. `found(buffers)` gives, for each buffer, its findings as [identity, line].
export function foldedLines(root, def, commit, value, lock, found) {
  if (def.better !== 'higher' || !commit) return [];
  const falling = Object.keys(lock).filter((key) => own(lock, key) > own(value, key));
  if (falling.length === 0 || falling.length > MAX_FILES) return [];
  const read = falling.map((file) => ({ file, was: showAt(root, commit, file), is: readNow(root, file) }))
    .filter(({ was, is }) => was !== null && is !== null)
    .map((item) => ({ ...item, before: item.was.toString('utf8'), after: item.is.toString('utf8') }))
    .map((item) => ({ ...item, baseFunctions: functionsOf(item.file, item.before), nowFunctions: functionsOf(item.file, item.after) }))
    .filter(({ baseFunctions, nowFunctions }) => baseFunctions !== null && nowFunctions !== null);
  if (read.length === 0) return [];
  const all = found(read.flatMap(({ was, is }) => [was, is ?? EMPTY]), read.flatMap(({ file }) => [file, file])).map((list) => list.map(([identity, line]) => [identity, line]));
  const out = [];
  read.forEach(({ file, before, after, baseFunctions, nowFunctions }, index) => {
    const [baseFound, nowFound] = [all[index * 2], all[index * 2 + 1]];
    const context = (text) => ({ lines: text.split('\n'), starts: lineStarts(text), weight: weightAt(text) });
    const [base, now] = [context(before), context(after)];
    const head = (lines, test) => (lines[test.from - 1] ?? '').trim();
    const nowTests = new Map();
    for (const test of nowFunctions.filter((item) => item.test)) {
      const key = head(now.lines, test);
      nowTests.set(key, nowTests.has(key) ? null : test);
    }
    const [baseHelpers, nowHelpers] = [helpersOf(baseFunctions, baseFound), helpersOf(nowFunctions, nowFound)];
    let folded = 0;
    let doubled = 0;
    let merged = 0;
    for (const test of baseFunctions.filter((item) => item.test)) {
      const kept = nowTests.get(head(base.lines, test));
      if (kept === undefined || kept === null) continue;
      const lost = within(baseFound, test.from, test.to).length - within(nowFound, kept.from, kept.to).length;
      if (lost <= 0) continue;
      const twice = Math.min(lost, repeated(base.lines, now.lines, baseFound, nowFound, test, kept));
      const keptLines = new Set(now.lines.slice(kept.from - 1, kept.to).map((line) => line.trim()));
      const branches = branchPairs(base.lines, baseFound, test, keptLines);
      const [ran, runsNow] = [runs(base, test, baseHelpers, baseFound) - twice, runs(now, kept, nowHelpers, nowFound)];
      if (runsNow >= ran) folded += lost - twice;
      else if (runsNow >= ran - branches) merged += lost - twice;
      doubled += twice;
    }
    const room = own(lock, file) - own(value, file);
    const count = Math.min(folded + doubled + merged, room);
    if (count <= 0) return;
    const parts = [
      ...(doubled > 0 ? [`${Math.min(doubled, room)} that repeated a check the same test still makes`] : []),
      ...(folded > 0 && room > doubled ? [`${Math.min(folded, room - doubled)} folded into a helper of the file the same test calls`] : []),
      ...(merged > 0 && room > doubled + folded ? [`${Math.min(merged, room - doubled - folded)} where the two branches of an if and its else, one check each, became one check`] : []),
    ];
    out.push({ file, count, reason: `findings lost, ${parts.join(', and ')}` });
  });
  return out;
}
