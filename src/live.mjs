// NB-126: the test declarations of a text, as the lines they span. Round 10, track J. 16 Dec 2026, the
// AI expert of round 9: "an assertion deleted in one test file and written in another counts as moved,
// even when it lands in a helper that no test calls". A move where higher is better reaches a file of a
// language read here only inside one of these. Only text is read, as in rows.mjs: a declaration whose
// brackets do not close is no span, so what it holds is not live.
import { bodyEnd, closeOf, isInComment, logicalEnd, skipBlank, skipJs, templateEnd } from './rows.mjs';

const JS_FILE = /\.(?:js|jsx|ts|tsx|mjs|cjs|mts|cts)$/;
const PY_FILE = /\.py$/;
const GO_FILE = /\.go$/;

// `it(`, `test(`, with modifiers (`test.concurrent`, `it.each([...])`), not the ones that do not run.
// NB-259: mocha's `specify` too, and a test marked to fail or run on a condition does not run as written.
const JS_TEST = /^[ \t]*(?:it|test|specify)((?:\.\w+)*)[ \t]*([(`])/gm;
const NOT_RUN = /\.(?:skip|todo|fixme|fails|failing|skipIf|runIf|if|todoIf)\b/;
const PY_TEST = /^([ \t]*)(?:async[ \t]+)?def[ \t]+test\w*[ \t]*\(/gm;
const GO_TEST = /^func[ \t]+(Test\w*)[ \t]*\(/gm;

const lineOfOffset = (text, offset) => {
  let line = 1;
  for (let at = text.indexOf('\n'); at !== -1 && at < offset; at = text.indexOf('\n', at + 1)) line += 1;
  return line;
};

// The offset where the call that starts at `match` ends, or -1.
function jsEnd(text, match) {
  const open = match.index + match[0].length - 1;
  const isTable = /\.(?:each|for)\b/.test(match[1]);
  const end = match[2] === '`' ? templateEnd(text, open) : closeOf(text, open, skipJs);
  if (end === -1 || !isTable) return end;
  const call = skipBlank(text, end + 1, skipJs);
  return text[call] === '(' ? closeOf(text, call, skipJs) : -1;
}

function jsSpans(text) {
  const spans = [];
  for (const match of text.matchAll(JS_TEST)) {
    if (NOT_RUN.test(match[1]) || isInComment(text, match.index + match[0].length - 1)) continue;
    const end = jsEnd(text, match);
    if (end !== -1) spans.push([match.index, end]);
  }
  return spans;
}

function pySpans(text) {
  const spans = [];
  for (const match of text.matchAll(PY_TEST)) {
    const header = logicalEnd(text, match.index);
    if (header !== -1) spans.push([match.index, bodyEnd(text, header, match[1].length)]);
  }
  return spans;
}

// gofmt closes a function with `}` at the start of a line.
function goSpans(text) {
  const spans = [];
  for (const match of text.matchAll(GO_TEST)) {
    if (match[1] === 'TestMain') continue;
    const close = /^\}/m.exec(text.slice(match.index));
    if (close !== null) spans.push([match.index, match.index + close.index]);
  }
  return spans;
}

// The spans of the test declarations in `text`, each as its first and last line, or null when the
// language of `path` is none read here.
export function liveSpans(path, text) {
  const reader = JS_FILE.test(path) ? jsSpans : PY_FILE.test(path) ? pySpans : GO_FILE.test(path) ? goSpans : null;
  if (reader === null) return null;
  return reader(text).map(([start, end]) => ({ from: lineOfOffset(text, start), to: lineOfOffset(text, end) }));
}
