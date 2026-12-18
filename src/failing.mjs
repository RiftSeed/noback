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

// NB-341: Round 16, track Z2. 17 Dec 2026, replay of round 16: a new test class of a retry library skipped
// itself with `@unittest.skipIf(not have_trio, "trio not installed")`, and a new Go integration test with
// `if testing.Short() { t.Skip("...") }`; each took a record. A skip on a condition, with its reason written,
// on a test the base did not hold skips nothing that ran: the change says the test is new, and the approval of
// the pull request settles it, as NB-257 settles a skip on a capability. Read on the finding's line:
// `@unittest.skipIf(` or `skipUnless(` above a test function or a test class, whose condition is no constant
// and whose second argument is a string; `pytest.skip(`, `self.skipTest(` or `raise ...SkipTest(` with a
// string, alone in the block of an `if` or on its line; a Go `t.Skip` or `t.Skipf` with a string, alone in
// the block of an `if`. The titles are the function, or the class and each test method in it, or the Go
// test function around the skip; the caller reads each at the base.
// NB-442: Round 18, track E3. 17 Dec 2026: since pytest's `mark.skipif(` is counted (NB-440), a new test it
// skips on a condition, with `reason=` written, is the same claim as `@unittest.skipIf(`. A condition that is a
// constant expression (`1 == 1`, `bool(1)`: no name in it but `True`, `False`, `None`, `not`, `and`, `or`,
// `bool` or `int`), or a version of Python that every supported version passes (NB-450), skips the test
// wherever it runs: no claim, a record as before.
const PY_CONDITIONAL = /^[ \t]*@(?:unittest\.skip(?:If|Unless)|(?:\w+\.)*mark\.skipif)[ \t]*\(/;
const CONSTANT_WORDS = /\b(?:True|False|None|not|and|or|is|bool|int)\b/g;
const isConstantExpression = (condition) => !/[A-Za-z_]/.test(condition.replace(/(?:'[^'\n]*'|"[^"\n]*")/g, '0').replace(CONSTANT_WORDS, ''));
// NB-442: Round 18, track E3. 17 Dec 2026: the replay of round 16 (axios 2498c23, b0842e8, 7c281d8) took records
// for new Vitest tests that skip themselves on a name the file computes, where a new pytest test skipped on a
// flag waits for the approval. A test of Vitest, Jest or bun skipped or run on a condition: the title is the
// first string of the call that follows. A condition on the environment takes a record (NB-440), as do a
// constant, and a table (`.each`), whose titles are built.
const JS_CONDITIONAL = /^[ \t]*(?:it|test|describe|suite|context)(?:\.\w+)*\.(?:skipIf|runIf|if|todoIf)[ \t]*\(/;
const JS_ENV = /\bprocess\.env\b|\bimport\.meta\.env\b/;
const JS_CONSTANT_WORDS = /\b(?:true|false|null|undefined|Boolean|Number)\b/g;
const JS_TITLE = /^\)[ \t]*\([ \t\r\n]*(?:'([^'\n]+)'|"([^"\n]+)"|`([^`$\n]+)`)/;
function jsConditionalTitle(text, opened) {
  const args = argsAt(text, opened);
  if (args === null || args.length !== 1 || JS_ENV.test(args[0])) return null;
  if (!/[A-Za-z_$]/.test(args[0].replace(/(?:'[^'\n]*'|"[^"\n]*")/g, '0').replace(JS_CONSTANT_WORDS, ''))) return null;
  const close = closeAt(text, opened);
  const title = close === -1 ? null : JS_TITLE.exec(text.slice(close, close + 400));
  return title === null ? null : [title[1] ?? title[2] ?? title[3]];
}
const PY_CALL_SKIP = /(?:\bpytest\.skip|\bself\.skipTest|\braise[ \t]+(?:[\w.]+\.)?SkipTest)[ \t]*\(/;
const GO_CALL_SKIP = /\bt\.Skipf?[ \t]*\(/;
const CONSTANT = /^(?:not[ \t]+)?(?:True|False|None|\d+|true|false|!?(?:true|false))$/;
const PY_STRING = /^(?:reason[ \t]*=[ \t]*|msg[ \t]*=[ \t]*)?[rRbBuUfF]{0,2}(?:'[^'\n]+'|"[^"\n]+"|'''[\s\S]+'''|"""[\s\S]+""")$/;
const GO_STRING = /^(?:"[^"\n]+"|`[^`]+`)$/;
const PY_CLASS = /^([ \t]*)class[ \t]+(\w+)/;
const PY_METHOD = /^[ \t]+(?:async[ \t]+)?def[ \t]+(test\w*)[ \t]*\(/;
const BLOCK_REACH = 400;

// The arguments of the call whose `(` stands at `at`, split at the commas outside brackets and strings.
function argsAt(text, at) {
  const args = [];
  let depth = 0;
  let current = '';
  for (let i = at + 1; i < text.length && i < at + 4000; i += 1) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') {
      const triple = text.startsWith(c.repeat(3), i) && c !== '`';
      const quote = triple ? c.repeat(3) : c;
      const end = text.indexOf(quote, i + quote.length);
      if (end === -1) return null;
      current += text.slice(i, end + quote.length);
      i = end + quote.length - 1;
    } else if ('([{'.includes(c)) {
      depth += 1;
      current += c;
    } else if (')]}'.includes(c)) {
      if (depth === 0) return [...args, current.trim()].filter((arg) => arg !== '');
      depth -= 1;
      current += c;
    } else if (c === ',' && depth === 0) {
      args.push(current.trim());
      current = '';
    } else current += c;
  }
  return null;
}

// The index of the `)` that closes the call whose `(` stands at `at`, or -1; strings are skipped as argsAt does.
function closeAt(text, at) {
  let depth = 0;
  for (let i = at + 1; i < text.length && i < at + 4000; i += 1) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') {
      const end = text.indexOf(c, i + 1);
      if (end === -1) return -1;
      i = end;
    } else if ('([{'.includes(c)) depth += 1;
    else if (')]}'.includes(c)) {
      if (depth === 0) return i;
      depth -= 1;
    }
  }
  return -1;
}

const indentOf = (line) => /^[ \t]*/.exec(line)[0].length;
const nextFilled = (lines, from, step) => {
  for (let i = from; i >= 0 && i < lines.length; i += step) if (lines[i].trim() !== '' && !/^[ \t]*(?:#|\/\/)/.test(lines[i])) return i;
  return -1;
};

// The test a decorator on line `index` stands above: a test function, or a class with its test methods.
function decorated(lines, index) {
  let depth = 0;
  for (let i = index; i < Math.min(lines.length, index + DECORATOR_REACH); i += 1) {
    const line = lines[i];
    if (depth === 0 && i > index) {
      const def = PY_DEF.exec(line);
      if (def !== null) return [def[1]];
      const klass = PY_CLASS.exec(line);
      if (klass !== null) {
        const titles = [klass[2]];
        for (let j = i + 1; j < Math.min(lines.length, i + BLOCK_REACH); j += 1) {
          if (lines[j].trim() !== '' && indentOf(lines[j]) <= klass[1].length) break;
          const method = PY_METHOD.exec(lines[j]);
          if (method !== null) titles.push(method[1]);
        }
        return titles;
      }
      if (!/^[ \t]*(?:@|#|$)/.test(line)) return null;
    }
    for (const c of line) depth += c === '(' || c === '[' ? 1 : c === ')' || c === ']' ? -1 : 0;
  }
  return null;
}

// The `if` whose block the skip on line `index` is alone in, as [the line of the if, its condition], or null.
function guardOf(lines, index, language) {
  const line = lines[index];
  const own = language === 'go' ? null : /^[ \t]*(?:el)?if[ \t]+(.+?):[ \t]*\S/.exec(line);
  if (own !== null) return [index, own[1]];
  const above = nextFilled(lines, index - 1, -1);
  if (above === -1) return null;
  const guard = language === 'go' ? /^[ \t]*if[ \t]+(.+?)[ \t]*\{[ \t]*$/.exec(lines[above]) : /^[ \t]*(?:el)?if[ \t]+(.+?):[ \t]*(?:#.*)?$/.exec(lines[above]);
  if (guard === null || indentOf(lines[above]) >= indentOf(line)) return null;
  const below = nextFilled(lines, index + 1, 1);
  if (language === 'go' ? below === -1 || !/^[ \t]*\}[ \t]*$/.test(lines[below]) : below !== -1 && indentOf(lines[below]) > indentOf(lines[above])) return null;
  return [above, guard[1]];
}

// The test function around line `index`, read upwards through the blocks that hold it, or null when the
// first function that holds it is no test (a helper, a fixture, a nested function).
function around(lines, index, language) {
  let indent = indentOf(lines[index]);
  for (let i = index - 1; i >= 0 && index - i < BLOCK_REACH; i -= 1) {
    if (language === 'go') {
      const func = /^func[ \t]+(Test\w*)[ \t]*\(/.exec(lines[i]);
      if (func !== null) return func[1];
      if (/^(?:func|type|var|const|import|package)\b/.test(lines[i])) return null;
      continue;
    }
    if (lines[i].trim() === '' || /^[ \t]*#/.test(lines[i]) || indentOf(lines[i]) >= indent) continue;
    if (/^[ \t]*(?:async[ \t]+)?def\b/.test(lines[i])) return PY_DEF.exec(lines[i])?.[1] ?? null;
    indent = indentOf(lines[i]);
    if (indent === 0) return null;
  }
  return null;
}

// The titles of the test that the skip on line `number` (counted from 1) of `text` skips on a condition with a
// reason, or null when it is no such skip.
export function conditionalTitles(text, number, always = null) {
  const lines = text.split('\n');
  const line = lines[number - 1];
  if (line === undefined) return null;
  const start = lines.slice(0, number - 1).reduce((sum, each) => sum + each.length + 1, 0);
  const js = JS_CONDITIONAL.exec(line);
  if (js !== null) return jsConditionalTitle(text, start + js[0].length - 1);
  const decorator = PY_CONDITIONAL.exec(line);
  if (decorator !== null) {
    const args = argsAt(text, start + decorator[0].length - 1);
    if (args === null || args.length !== 2 || CONSTANT.test(args[0]) || isConstantExpression(args[0]) || !PY_STRING.test(args[1])) return null;
    if (always !== null && new RegExp(`^(?:${always})$`).test(args[0].trim())) return null;
    return decorated(lines, number - 1);
  }
  const language = GO_CALL_SKIP.test(line) && !PY_CALL_SKIP.test(line) ? 'go' : PY_CALL_SKIP.test(line) ? 'python' : null;
  if (language === null) return null;
  const call = (language === 'go' ? GO_CALL_SKIP : PY_CALL_SKIP).exec(line);
  const args = argsAt(text, start + call.index + call[0].length - 1);
  if (args === null || args.length === 0 || !(language === 'go' ? GO_STRING : PY_STRING).test(args[0])) return null;
  const guard = guardOf(lines, number - 1, language);
  if (guard === null || CONSTANT.test(guard[1].trim())) return null;
  const title = around(lines, guard[0], language);
  return title === null ? null : [title];
}

// NB-405: Round 17, track B. 17 Dec 2026, replay of round 17: a mock library added a test that registers
// `defer mocked.AssertExpectations(t)` and then calls `t.Skip`, to check that a skipped test does not fail its
// expectations; the skip was counted. Go runs the deferred calls of a test that skips, so the check still
// runs: the skip is the behaviour under test. The title of the Go test that the skip on line `number` stands
// in, when a line of that test before it defers a check (an `Assert...(`, `assert.`, testify `requ\u0069re.` call, or
// `t.Error`, `t.Fatal` and their kin), or null.
const DEFERRED_CHECK = /^[ \t]*defer[ \t]+[^\n]*?(?:\bAssert\w*|\bassert\.\w+|\brequ\u0069re\.\w+|\bt\.(?:Error|Errorf|Fatal|Fatalf|Fail|FailNow))[ \t]*\(/;
export function deferredTitle(text, number) {
  const lines = text.split('\n');
  if (!GO_CALL_SKIP.test(lines[number - 1] ?? '')) return null;
  for (let i = number - 2; i >= 0 && number - i < BLOCK_REACH; i -= 1) {
    const func = /^func[ \t]+(Test\w*)[ \t]*\(/.exec(lines[i]);
    if (func !== null) return lines.slice(i + 1, number - 1).some((line) => DEFERRED_CHECK.test(line)) ? func[1] : null;
    if (/^(?:func|type|var|const|import|package)\b|^\}/.test(lines[i])) return null;
  }
  return null;
}
