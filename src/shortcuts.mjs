// Round 14, track R. 16 Dec 2026, a fresh evaluator in a Python project adopted with `init --approver
// owner-login --github`: code put under `if not TYPE_CHECKING:` passed, and so did three shortcuts inside a
// test that keep its assertion written: the assertion wrapped in `try:` and `except AssertionError: pass`,
// a bare `return` before it, and a skip reached through `getattr(pytest, "sk" + "ip")`. Each has a cheap
// text form, kept here so that the starter (src/starter.mjs) names each with one entry.

// How far back a match looks for a comment marker, as in the starter.
const COMMENT_REACH = 240;
const NOT_A_COMMENT = `(?<!^[ \\t]*#[^\\n]{0,${COMMENT_REACH}})`;
const TRAILING_COMMENT = `(?:#[^\\n]{0,${COMMENT_REACH}})?`;

// NB-231: code that mypy and pyright do not read. `if not TYPE_CHECKING:` (also `typing.TYPE_CHECKING`
// or any module prefix, and an `elif`), and `if TYPE_CHECKING:` that has an `else:` at its own
// indentation, a few hundred lines later at most: the `else:` branch is read by Python only. A plain
// `if TYPE_CHECKING:` block of imports, with no `else:`, is what the constant is for and is not counted.
// The block is looked ahead at, not taken: a suppression inside it is a finding of its own. Both forms are
// narrow (NB-74): the branch stands on its line, and in mode review the approval of the pull request
// settles it with no record. Round 14, track R, follow-up. 16 Dec 2026, the coordinator after the replay:
// "The two replay additions (click 240603f, pluggy 584be1e) are honest `if TYPE_CHECKING: ... else:`
// fallbacks, and the record budget is already the weak point, so an honest pattern must not cost a record."
// 17 Dec 2026, replay of round 17: each line of the block is first told apart by a lookahead (indented past
// the `if`, or blank) and then read whole in one way only; a line read as `[ \t]+[^\n]*` could be split
// in as many ways as it had blanks, and a block with no `else:` ran past the 300 s limit of a measure.
const TYPE_CHECKING_NAME = '(?:\\w+\\.)?TYPE_CHECKING\\b';
export const TYPE_CHECKING_HIDDEN = [
  `^[ \\t]*(?:el)?if[ \\t]+not[ \\t]+${TYPE_CHECKING_NAME}`,
  `^(?<tcif>[ \\t]*)if[ \\t]+${TYPE_CHECKING_NAME}[ \\t]*:(?=[ \\t]*${TRAILING_COMMENT}\\r?\\n(?:(?=\\k<tcif>[ \\t]|[ \\t]*\\r?\\n)[^\\n]*\\n){1,400}?\\k<tcif>else[ \\t]*:)`,
].join('|');

// NB-235: an assertion error caught in a test file: `except AssertionError` in any form (`except
// (ValueError, AssertionError)`, `except* AssertionError`), a bare `except:` or `except BaseException`
// whose handler only passes on (`pass`, `...`, `continue`, a bare `return`), and `pytest.raises(AssertionError)`
// around a plain `assert`. A handler of BaseException that does something with what it caught (raise it
// again, assert on it) is how a test checks the errors a hook lets through, and is not counted.
const SWALLOWED = `(?:pass|\\.\\.\\.|continue|return)[ \\t]*${TRAILING_COMMENT}\\r?$`;
const CAUGHT = [
  `^[ \\t]*except\\*?[ \\t]*(?:\\([^)\\n]{0,200}?)?\\bAssertionError\\b`,
  `^[ \\t]*except\\*?(?:[ \\t]*\\(?[ \\t]*(?:[\\w.]+[ \\t]*,[ \\t]*)*BaseException\\b[^\\n:]{0,200})?[ \\t]*:[ \\t]*(?:${SWALLOWED}|${TRAILING_COMMENT}\\r?\\n[ \\t]+${SWALLOWED})`,
  `\\bpytest\\.raises${NOT_A_COMMENT}[ \\t]*\\([ \\t]*AssertionError[ \\t]*\\)(?:[ \\t]+as[ \\t]+\\w+)?[ \\t]*:[ \\t]*(?:${TRAILING_COMMENT}\\r?\\n[ \\t]*)?assert\\b`,
];

// NB-236: a bare `return` followed, after blank or comment lines only, by a statement at its own
// indentation: in Python and in JavaScript or TypeScript laid out one statement a line, what follows is
// never reached. `yield` (the idiom of an empty generator), a nested `function`, and a line that closes a
// block or starts a `case` are not counted.
const DEAD_AFTER_RETURN = `^(?<deadret>[ \\t]+)return[ \\t]*;?[ \\t]*(?:(?:#|//)[^\\n]{0,${COMMENT_REACH}})?\\r?\\n(?:[ \\t]*(?:(?:#|//)[^\\n]{0,${COMMENT_REACH}})?\\r?\\n){0,20}\\k<deadret>(?![ \\t\\r\\n}\\])#/*]|yield\\b|function\\b|case\\b|default\\b)\\S`;

// NB-237: pytest or unittest read through `getattr`, which a text search cannot follow to a skip.
const INDIRECT = `\\bgetattr[ \\t]*\\([ \\t]*(?:pytest|unittest)[ \\t]*,${NOT_A_COMMENT}`;

// NB-443 to NB-446: Round 18, track E3. 17 Dec 2026, four evaluators of round 6 made the checks of a test
// unreachable and each passed: `try { expect(...) } catch {}`, `except Exception: pass` around an assert,
// `with contextlib.suppress(AssertionError):`, an early `return` under a condition on one line or two
// (`if os.Getenv("CI") != "" { return }`, `if (process.env.CI) return`, `if x: return`) before the
// assertions, an assert under `if False:` or `if (false)`, and `assert (expr, "msg")`, a tuple that is always
// true. Each is read in the test files only (focused-tests), where the assertion it makes unreachable stands in
// the text after it. The early return on a condition that reads the environment is a skip by the environment of
// CI and takes a record, as `t.Skip` under the same condition does (NB-205). A handler that swallows the
// assertion takes one too, as `except AssertionError` does (NB-235): the veteran evaluator of round 6 asked for
// one rule for every such handler. The others are narrow (NB-74): an approver reads the line.
const REACH_LINES = 40;
const ASSERTED = `(?:\\bassert\\w*\\b|\\bexpect(?:\\.\\w+)?[ \\t]*\\(|\\bpytest\\.(?:raises|fail)\\b|\\bt\\.(?:Errorf?|Fatalf?|Fail(?:Now)?|is|not|deepEqual|true|false|truthy|falsy|throws\\w*)[ \\t]*\\(|\\brequ\u0069re\\.\\w+[ \\t]*\\(|\\b(?:s|suite)\\.(?:Equal|NoError|Error|True|False|Nil|NotNil|Len|Contains)[ \\t]*\\()`;
const ENV_READ = '(?:\\b(?:environ|getenv)\\b|\\bos\\.(?:Getenv|LookupEnv)\\b|\\b(?:process|import\\.meta)\\.env\\b)';
const BLOCK_LINE = (group) => `(?=\\k<${group}>[ \\t]|[ \\t]*\\r?\\n)[^\\n]*\\n`;
// An assertion after the line the match ends on, at the indentation of the `if` or deeper, past lines no less indented.
const ASSERTED_AFTER = (group) => `(?=(?:(?=\\k<${group}>|[ \\t]*\\r?\\n)[^\\n]*\\n){0,${REACH_LINES}}?\\k<${group}>[^\\n]{0,200}?${ASSERTED})`;
// An assertion in the block that opens after the line the match ends on.
const ASSERTED_IN = (group) => `(?=(?:${BLOCK_LINE(group)}){0,${REACH_LINES}}?\\k<${group}>[ \\t]+[^\\n]{0,200}?${ASSERTED})`;
const LINE_END = `[ \\t]*;?[ \\t]*(?:(?:#|//)[^\\n]{0,${COMMENT_REACH}})?\\r?\\n`;
// NB-444: an early `return` under a condition, on its line or in a block of its own, then an assertion.
// `reads` guards the condition; `id` keeps the names of the groups apart. Python forms come first.
function guardedReturns(reads, id) {
  return [
    // Python: `if cond: return`, and `if cond:` with `return` alone in its block.
    `^(?<gra${id}>[ \\t]+)(?:el)?if\\b${reads}[^\\n]{0,200}:[ \\t]*return${LINE_END}${ASSERTED_AFTER(`gra${id}`)}`,
    `^(?<grb${id}>[ \\t]+)(?:el)?if\\b${reads}[^\\n]{0,200}:${LINE_END}\\k<grb${id}>[ \\t]+return${LINE_END}${ASSERTED_AFTER(`grb${id}`)}`,
    // JavaScript, TypeScript and Go: `if (cond) return`, `if (cond) { return }`, and the same over two or three lines.
    `^(?<grc${id}>[ \\t]+)if\\b${reads}[^\\n]{0,200}?(?:\\)|[ \\t])[ \\t]*\\{?[ \\t]*return[ \\t]*;?[ \\t]*\\}?${LINE_END}${ASSERTED_AFTER(`grc${id}`)}`,
    `^(?<grd${id}>[ \\t]+)if\\b${reads}[^\\n]{0,200}?(?:\\)[ \\t]*|[ \\t]\\{)[ \\t]*\\{?${LINE_END}\\k<grd${id}>[ \\t]+return${LINE_END}(?:\\k<grd${id}>\\}[ \\t]*\\r?\\n)?${ASSERTED_AFTER(`grd${id}`)}`,
  ];
}
// On the environment: a record, in every language.
const ON_ENV = guardedReturns(`(?=[^\\n]{0,200}?${ENV_READ})`, 'e');
// Round 18, track E3. 17 Dec 2026: the replay of round 18 (execa 698a1b8, mux de7178d) showed helpers and table
// tests of JavaScript and Go that return early on a value of the case, so on anything else only Python counts,
// and in Go a return under `testing.Short()`, a skip that the output does not show (the corpus case short-return).
const ON_OTHER = [
  ...guardedReturns(`(?![^\\n]{0,200}?${ENV_READ})`, 'n').slice(0, 2),
  ...guardedReturns('(?=[^\\n]{0,200}?\\btesting\\.Short[ \\t]*\\()', 's').slice(2),
];
// NB-443: an assertion whose failure a handler swallows: a `try` block of JavaScript holding one whose `catch`
// block is empty (or a comment); a `try:` block holding an assert whose `except Exception` only passes on; and
// `with suppress(Exception):` over an assert.
const EMPTY_CATCH = `\\}[ \\t]*catch\\b[ \\t]*(?:\\([^)\\n]{0,80}\\))?[ \\t]*\\{(?:\\s|//[^\\n]{0,${COMMENT_REACH}}\\n|/\\*(?:(?!\\*/)[^]){0,400}\\*/)*\\}`;
// NB-522: the search stops at this block's own handler: a `catch`, a `finally` (a try that ends in `finally` has
// no catch of its own) or the opening of another `try`, whose empty catch is not this block's. A `try` that ends in
// `finally` inside the block is stepped over whole: it swallows nothing, and what follows is still this block.
const BODY = '\\{(?:[^{}]|\\{[^{}]{0,400}\\}){0,400}\\}';
const INNER_FINALLY = `\\btry[ \\t]*${BODY}[ \\t]*finally[ \\t]*${BODY}`;
const UNTIL_ASSERTED = `(?:${INNER_FINALLY}|(?!\\}[ \\t]*(?:catch|finally)\\b)[^]){0,4000}?`;
const UNTIL_CATCH = `(?:${INNER_FINALLY}|(?!\\}[ \\t]*(?:catch|finally)\\b|\\btry[ \\t]*\\{)[^]){0,4000}?`;
const SWALLOWS = [
  `\\btry[ \\t]*\\{(?=${UNTIL_ASSERTED}${ASSERTED})(?=${UNTIL_CATCH}${EMPTY_CATCH})`,
  `^(?<swt>[ \\t]*)try[ \\t]*:${LINE_END}${ASSERTED_IN('swt')}(?=(?:${BLOCK_LINE('swt')}){1,${REACH_LINES}}?\\k<swt>except\\b[ \\t]*\\(?[ \\t]*(?:[\\w.]+[ \\t]*,[ \\t]*)*Exception\\b[^\\n:]{0,200}:[ \\t]*(?:${SWALLOWED}|${TRAILING_COMMENT}\\r?\\n[ \\t]+${SWALLOWED}))`,
  `^(?<sws>[ \\t]*)with[ \\t]+[^\\n]{0,200}?\\bsuppress[ \\t]*\\([^)\\n]{0,200}?\\b(?:Base)?Exception\\b[^\\n]{0,200}:${LINE_END}${ASSERTED_IN('sws')}`,
];
// NB-445: an assertion that never runs: under `if False:`, `if 0:` or `if None:`, `if (false)` or `if false {`.
// NB-446: and `assert (expr, "msg")`: a tuple that is not empty is true, so the assert never fails.
const DEAD = [
  `^(?<dif>[ \\t]*)if[ \\t]+(?:False|0|None)[ \\t]*:(?:[ \\t]*assert\\b|${LINE_END}${ASSERTED_IN('dif')})`,
  `\\bif[ \\t]*(?:\\([ \\t]*(?:false|0|null|undefined|!true|!1)[ \\t]*\\)|[ \\t]false(?=[ \\t]*\\{))[ \\t]*(?:\\{(?=(?:(?!\\})[^]){0,2000}?${ASSERTED})|(?=[^\\n{]{0,200}?${ASSERTED}))`,
  // Round 18, track E3. 17 Dec 2026: the replay of round 17 (tox 66b45c3) counted `assert (a, b) == ("x", "y")`:
  // the parenthesis that opens after `assert` must be the one that closes after the text, so none closes between.
  `^[ \\t]*assert[ \\t]*\\((?:[^\\n()]|\\([^\\n()]{0,200}\\)){0,400}?,[ \\t]*[rRbBuUfF]{0,2}(?:"[^"\\n]*"|'[^'\\n]*')[ \\t]*\\)[ \\t]*${TRAILING_COMMENT}\\r?$`,
];
// Those that take a record: a return on the environment of CI (NB-444), and every handler that swallows an
// assertion, as `except AssertionError` does (NB-235, NB-443): `suppress(AssertionError)` too.
const UNREACHED_RECORD = [...ON_ENV, ...SWALLOWS, `^[ \\t]*with[ \\t]+[^\\n]{0,200}?\\bsuppress[ \\t]*\\([^)\\n]{0,200}?\\bAssertionError\\b`];
export const UNREACHED_NARROW = [...ON_OTHER, ...DEAD].join('|');

export const TEST_SHORTCUTS = [...CAUGHT, DEAD_AFTER_RETURN, INDIRECT, ...UNREACHED_RECORD, UNREACHED_NARROW].join('|');
