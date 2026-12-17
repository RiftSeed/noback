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

export const TEST_SHORTCUTS = [...CAUGHT, DEAD_AFTER_RETURN, INDIRECT].join('|');
