// NB-14, NB-54: the ratchets `init` writes. Text searches, so each pattern is anchored where the
// thing it looks for can stand: a suppression in comment syntax, a test at the start of a line, and
// the two that read tests only on the files a test runner loads.
import { PLATFORM_TAG_NOT_RACE } from './gotags.mjs';
import { compileGlob, matchesAny } from './glob.mjs';
import { TEST_SHORTCUTS, TYPE_CHECKING_HIDDEN, UNREACHED_NARROW } from './shortcuts.mjs';
import { CONTEXT_SKIP, CONTEXT_SKIPS, EXPECT_EXTENDED, RETRIES, RETRIES_NARROW } from './testcode.mjs';

// What the starter leaves out: code that is not the project's own, generated files, lock files,
// prose that may name the patterns, and the configuration itself.
export const NOT_SOURCE = [
  '!**/node_modules/**', '!**/vendor/**', '!**/third_party/**',
  '!**/*.min.*', '!**/*.map', '!**/*.lock', '!**/package-lock.json', '!**/pnpm-lock.yaml',
  '!**/*.md', '!**/*.mdx', '!**/*.rst', '!**/*.txt',
  // NB-132: Round 10, track J: go never builds a file under testdata/, so a test file moved there is no test.
  '!**/testdata/**/*.go',
  // NB-206: Round 14, track P. 16 Dec 2026, an evaluator in a Go and pnpm monorepo: a test file moved under
  // `_legacy/` passed. `go test ./...` leaves out a directory whose name starts with `_` or `.`, as it
  // leaves out testdata/.
  '!**/_*/**/*.go', '!**/.*/**/*.go',
];
const SOURCE = ['**', ...NOT_SOURCE];
// 16 Dec 2026, round 9, second reader of the replay: a comment in pyproject.toml that named
// `# pyright: ignore` was counted as a suppression. A configuration that is data silences no code:
// the suppressions are not read there.
const DATA = ['!**/*.toml', '!**/*.cfg', '!**/*.ini', '!**/*.json', '!**/*.jsonc', '!**/*.yaml', '!**/*.yml', '!**/.flake8', '!**/.pylintrc', '!**/.coveragerc', '!**/.npmrc'];

// How far back a match looks for a comment marker. Bounded, like every repeat that can run along a
// line: unbounded, a file of one long line took seconds, since each match read the line again.
const COMMENT_REACH = 240;
// NB-395: Round 17, track B. 17 Dec 2026, replay of round 17: a test of a task runner wrote a child
// program as a Python string, `"import signal, sys; ...; sys.exit(0)); "`, and the exit inside the string
// was counted as an exit from the test file. A call that stands inside a string literal opened on its
// line, by `"` or `'` with no `f` before it, is text, not code: the quotes before it on the line are
// read in pairs, and one left open holds the call. An f-string can run what it holds, so it is code.
// Looked back at only after the call itself matched, so the cost stays linear.
const NOT_IN_STRING = `(?<!^(?:[^"'\\n]|"[^"\\n]{0,${COMMENT_REACH}}"|'[^'\\n]{0,${COMMENT_REACH}}'){0,${COMMENT_REACH}}(?<![fF][rRbB]?|[rRbB][fF])["'][^"'\\n]{0,${COMMENT_REACH}})`;

// 15 Dec 2026, review of round 2: a plain string such as 'do not use eslint-disable here' counted as
// a suppression. Each marker now stands in a comment (//, /*, <!--, #, or the * of a block comment),
// and an attribute or annotation where code puts one.
// NB-61: `@ts-expect-error` is kept apart. With test files it has a ratchet of its own that leaves
// them out: in a test it states that a call does not type-check, and TypeScript fails it when the
// error is gone. 15 Dec 2026, replay on public repositories: most stops of two TypeScript projects.
const TS_MARKER = '(?:(?://|/\\*)[/*]{0,4}|^[ \\t]*\\*+)[ \\t]*@ts-';
const EXPECT_ERROR = `${TS_MARKER}expect-error`;
// NB-74: the narrow forms. Each one stands on one line and names the rule or the error code it
// silences: `# type: ignore[attr-defined]`, `# noqa: E501`, `// eslint-disable-next-line no-console`.
// In mode review a rise made of these only is settled by the approval of the pull request, with no
// record. A marker that names nothing, or that reaches past its line, is not narrow.
const CODES = '\\[[ \\t]*[A-Za-z][\\w, \\t-]*\\]';
// Round 10, track J. 16 Dec 2026, a fresh reviewer: `# NOQA` and `# NoQa: E501` passed. flake8 and ruff
// read the marker in any case, so it is spelled here in any case.
const anyCase = (word) => word.replace(/[a-z]/g, (letter) => `[${letter}${letter.toUpperCase()}]`);
const NOQA = anyCase('noqa');
const NARROW_TAILS = {
  eslint: '-(?:next-)?line[ \\t]+[@\\w]',
  // NB-516: 18 Dec 2026, found by the 0.2.1 fresh-eyes attack: flake8 reads `# noqa(?::[\\s]?(?P<codes>...))?`, so a
  // space before the colon makes the marker bare, and more than one space after it too.
  noqa: ':[ \\t]?[A-Z]+[0-9]+',
  biome: '[ \\t]+lint/\\w',
  deno: '[ \\t]+[a-z]',
  nolint: ':[a-z]',
  lint: 'ignore[ \\t]+[A-Z]+[0-9]',
  // NB-517: 18 Dec 2026, found by the 0.2.1 fresh-eyes attack: a `# pylint: disable=rule` after code on its line has the
  // scope of a disable-next on the line above, so moving one to the other is no step back. On a line of its own it
  // holds to the end of its block and is not narrow; `all` names nothing.
  pylint: '(?:disable-next=[a-z]|disable=(?!all\\b)[a-z](?<=^[ \\t]*[^\\s#][^\\n]*))',
  nosec: '[ \\t]+[BG][0-9]',
};
const ESLINT = '(?://|/\\*+|<!--)[ \\t]*eslint-disable';
const BIOME = '(?://|/\\*)[/*]{0,4}[ \\t]*biome-ignore';
const DENO = '(?://|/\\*)[ \\t]*deno-lint-ignore';
// NB-258: Round 15, track T. 16 Dec 2026, replay of round 15: two `@ts-ignore` in a web framework carried
// the error code they silence (`// @ts-ignore TS4114 ...`) or their reason (`// @ts-ignore -- optional
// peer dependency`), and each took a record. A `@ts-ignore` followed by a TypeScript error code, or by a
// reason after `--` or `:`, names what it silences on its line, as a coded type ignore does: narrow. A bare
// `@ts-ignore` names nothing and keeps its record.
const TS_IGNORE_NAMED = `${TS_MARKER}ignore(?:[ \\t]+TS[0-9]{4,5}\\b|[ \\t]*(?:--|:)[ \\t]*\\S)`;
// NB-490: Round 19, family C. 18 Dec 2026, the evaluators of the last round: ruff reads `# ruff: disable[E501]`
// (a range that holds until `# ruff: enable[E501]`) and `# ruff: ignore[E501]` (one line) as it reads `# noqa`,
// and neither was counted. `disable` and `ignore` are suppressions; `enable` ends one and is not. `# ruff:
// ignore[E501]` names its code on its line, so it is narrow; a range reaches past its line, so `disable` is not.
// `# fmt: off` and `# fmt: skip` are left out (NB-491): they silence no diagnostic, only the layout a formatter writes.
const RUFF_IGNORE = '#\\s*ruff:\\s*(?:ignore|file-ignore|disable)\\b';
const RUFF_IGNORE_CODED = `#\\s*ruff:\\s*ignore${CODES}`;
const NARROW = [
  TS_IGNORE_NAMED,
  `${ESLINT}${NARROW_TAILS.eslint}`, `${BIOME}${NARROW_TAILS.biome}`, `${DENO}${NARROW_TAILS.deno}`,
  `#\\s*${NOQA}${NARROW_TAILS.noqa}`, RUFF_IGNORE_CODED, `#\\s*type:\\s*ignore${CODES}`, `#\\s*pylint:\\s*${NARROW_TAILS.pylint}`, `#\\s*pyright:\\s*ignore${CODES}`,
  `#\\s*nosec${NARROW_TAILS.nosec}`, `//\\s*nolint${NARROW_TAILS.nolint}`, `//\\s*lint:${NARROW_TAILS.lint}`,
].join('|');
// Round 9, track H. 16 Dec 2026, a fresh evaluator in a Python project: `# pragma: no cover` and an
// inline `# mypy: disable-error-code=...` passed. What coverage.py leaves out of its measure by default
// (its own pattern: `pragma`, an optional colon, `no`, `cover` or `branch`, in either case), an inline
// configuration of mypy that turns a check off (a flag that allows, a `no-` that silences a warning or a
// strict check, a code disabled, a flag set to False), and a mode of pyright below strict or a report
// turned down, for the file it stands in. None is narrow (NB-74): each reaches past its line, or names
// nothing. `# mypy: strict`, a `disallow-` flag, `# pyright: strict` and a report raised to error are
// not counted: they make the check stricter.
// NB-164: Round 12, track M. 16 Dec 2026, replay of round 11: a held-out project marks the bodies of test
// stubs that are never called with `# pragma: no cover`, and eight changes of 200 stopped on it. Where
// tests and Python files are tracked, the pragma has a ratchet of its own that leaves the test files out,
// as @ts-expect-error does (NB-61): in product code it takes lines out of the coverage measure; in a
// test it marks code that is not meant to run, and the assertions of the test still run and are counted.
// NB-255: Round 15, track T. 16 Dec 2026, replay of round 15: three changes of an HTTP client moved imports
// under `if typing.TYPE_CHECKING:` and marked each `# pragma: no cover`, and each took a record. Python never
// runs those lines, so coverage has nothing to measure there. A pragma on an `import` or `from ... import`
// line inside an `if TYPE_CHECKING:` block (any module before the name) is not counted, read by indentation:
// the `if` stands at a lower indentation than the import, and every line between them is blank or at least
// as indented as the import. The block is looked back at from the `#` of the pragma, so the search reads it
// only on a line that holds one.
const TC_NAME = '(?:\\w+\\.)?TYPE_CHECKING\\b';
const UNDER_TYPE_CHECKING = `^(?![ \\t]*\\k<tcimp>)[ \\t]*if[ \\t]+${TC_NAME}[ \\t]*:[ \\t]*(?:#[^\\n]{0,${240}})?\\r?\\n(?:(?:\\k<tcimp>[^\\n]*|[ \\t]*)\\r?\\n){0,200}(?<tcimp>[ \\t]+)(?:import|from)[ \\t][^\\n#]{0,400}#`;
const COVERAGE_PRAGMA = `#(?<!${UNDER_TYPE_CHECKING})[ \\t]*(?:pragma|PRAGMA)[: \\t]?[ \\t]*(?:no|NO)[ \\t]*(?:cover|COVER|branch|BRANCH)\\b`;
// NB-256: Round 15, track T. 16 Dec 2026, replay of round 15: a pragma on the branch an optional dependency
// takes when it is not installed took a record. A pragma on an `except ImportError:` or `except
// ModuleNotFoundError:` clause (those two only, alone or together), or on `if <name> is None:` where
// `<name>` is set to None within six lines after such a clause of the same file, marks the code that runs
// only without the dependency: narrow (NB-74), so in mode review the approval of the pull request settles
// it with no record. A pragma anywhere else in that branch, or on a clause that catches another error too,
// counts as before.
// 17 Dec 2026, replay of round 17: a pattern that opens with a lookbehind has the engine look back, up to a
// few hundred characters, at every position of every file, and a 90 KB file took six seconds. The token is
// first looked ahead at, which fails at once almost everywhere, and the lookbehind runs only where it stands.
const ahead = (token, behind) => `(?=${token})${behind}${token}`;
const IMPORT_ERRORS = '(?:ImportError|ModuleNotFoundError)';
const IMPORT_EXCEPT = `^[ \\t]*except[ \\t]*\\(?[ \\t]*${IMPORT_ERRORS}(?:[ \\t]*,[ \\t]*${IMPORT_ERRORS})*[ \\t]*,?[ \\t]*\\)?(?:[ \\t]+as[ \\t]+\\w+)?[ \\t]*:`;
const OPTIONAL_BRANCH = [
  `${IMPORT_EXCEPT}[ \\t]*`,
  `${IMPORT_EXCEPT}[^\\n]*\\r?\\n(?:[ \\t]+[^\\n]*\\r?\\n){0,5}[ \\t]+\\k<optdep>[ \\t]*(?::[^=\\n]{0,200})?=[ \\t]*None[ \\t]*(?:#[^\\n]*)?\\r?\\n[\\s\\S]{0,20000}^[ \\t]*(?:el)?if[ \\t]+(?<optdep>\\w+)[ \\t]+is[ \\t]+None[ \\t]*:[ \\t]*`,
].join('|');
// The pragma holds a named group of its own, which a second copy would declare again: its start is looked at.
const OPTIONAL_PRAGMA = `(?=#[ \\t]*(?:pragma|PRAGMA))(?<=(?:${OPTIONAL_BRANCH}))${COVERAGE_PRAGMA}`;
const PYTHON_SUPPRESSIONS = [
  COVERAGE_PRAGMA,
  // NB-343: Round 16, track Z2. 17 Dec 2026, replay of round 16: a test file of a retry library held
  // `# mypy: disable_error_code="..."`, and mypy read it, as it reads each inline flag spelled with `_` or `-`.
  '#[ \\t]*mypy:[^\\n]{0,200}?(?:\\b(?:disable[-_]error[-_]code|allow[-_][a-z][\\w-]*|ignore[-_]missing[-_]imports)\\b|\\bfollow[-_]imports[ \\t]*=[ \\t]*(?:skip|silent)\\b|\\bno[-_](?:strict|warn|check|disallow)[\\w-]*|=[ \\t]*["\']?(?:False|false)\\b)',
  '#[ \\t]*pyright:[ \\t]*(?:basic|standard|off)\\b',
  '#[ \\t]*pyright:[^\\n]{0,200}?\\breport\\w+[ \\t]*=[ \\t]*(?:false|none|warning|information)\\b',
  TYPE_CHECKING_HIDDEN,
  // NB-448: Round 18, track E3. 17 Dec 2026, an evaluator of round 6: `@no_type_check` added above a function
  // passed; mypy and pyright then check nothing in it, as a `# type: ignore` on each of its lines would do.
  '^[ \\t]*@(?:[\\w.]+\\.)?no_type_check(?:_decorator)?\\b',
];
const OTHER_SUPPRESSIONS = [
  ESLINT, '/\\*\\s*eslint\\s',
  `${TS_MARKER}(?:ignore|nocheck)`,
  BIOME, DENO,
  `#\\s*${NOQA}`, '#\\s*type:\\s*ignore', '#\\s*pylint:\\s*(?:disable|skip-file)', '#\\s*pyright:\\s*ignore',
  '#\\s*mypy:\\s*ignore[-_]errors', RUFF_IGNORE, '#\\s*nosec\\b', `#\\s*(?:${anyCase('flake8')}|${anyCase('ruff')}):\\s*${NOQA}`, '#\\s*rubocop:(?:disable|todo)',
  '//\\s*nolint', '//\\s*lint:(?:file-)?ignore',
  // An attribute of Rust at the start of a line or after another one; an annotation of Java there,
  // after other annotations, or on a parameter.
  '(?:^|\\])[ \\t]*#!?\\[(?:allow|expect)\\(',
  '(?:^|[(,])[ \\t]*(?:@\\w+(?:\\([^)\\n]{0,200}\\))?[ \\t]+)*@SuppressWarnings\\b',
  // Looked back for only where the word is: a comment marker shortly before it on its line.
  `\\bNOSONAR\\b(?<=(?://|#|/\\*)[^\\n]{0,${COMMENT_REACH}})`,
  ...PYTHON_SUPPRESSIONS,
];
// NB-133: the options object of a test call, on its line: `test('a', { skip: true }, fn)`.
const JS_OPTIONS = '^[ \\t]*(?:it|test|describe|suite)(?:\\.\\w+)*[ \\t]*\\([^\\n]{0,200}?\\{[^\\n}]{0,200}?';
// The constants a condition can be in the text: true in Python and JavaScript, and false in JavaScript.
const PY_FALSE = '(?:False|0|None|not[ \\t]+(?:True|1))';
const JS_TRUE = '(?:true|1|!0|!false)';
const JS_FALSE = '(?:false|0|!1|!true|null|undefined)';
// NB-441: Round 18, track E3. 17 Dec 2026: the replay of round 17 (tox, 23 commits) waited for the approval on
// new tests skipped on Windows by `sys.platform == "win32"`. A condition that only compares the system or the
// implementation with the name of a real one, joined by `or` and `and`, skips nothing the platform runs, as a
// Go `t.Skip` under `runtime.GOOS ==` (NB-184): not counted. A name no system has (`"nonexistent"`) is.
const REAL_SYSTEM = '(?:win32|win|cygwin|msys|linux2?|darwin|aix|freebsd\\d*|openbsd\\d*|netbsd|sunos5?|emscripten|wasi|ios|android|nt|posix|java|Windows|Linux|Darwin|Java|FreeBSD|OpenBSD|NetBSD|SunOS|AIX|cpython|pypy|graalpy|ironpython|jython|CPython|PyPy|GraalVM|IronPython|Jython)';
const SYSTEM_NAME = `(?:"${REAL_SYSTEM}"|'${REAL_SYSTEM}')`;
const PY_SYSTEM = '(?:sys\\.platform|os\\.name|platform\\.system[ \\t]*\\([ \\t]*\\)|sys\\.implementation\\.name|platform\\.python_implementation[ \\t]*\\([ \\t]*\\))';
const PY_SYSTEM_TEST = `(?:not[ \\t]+)?${PY_SYSTEM}(?:[ \\t]*[!=]=[ \\t]*${SYSTEM_NAME}|\\.startswith[ \\t]*\\([ \\t]*${SYSTEM_NAME}[ \\t]*\\)|[ \\t]+(?:not[ \\t]+)?in[ \\t]*[([][ \\t]*${SYSTEM_NAME}(?:[ \\t]*,[ \\t]*${SYSTEM_NAME}){0,5}[ \\t]*,?[ \\t]*[)\\]])`;
const PY_SYSTEM_ONLY = `${PY_SYSTEM_TEST}(?:\\s{1,40}(?:or|and)\\s{1,40}${PY_SYSTEM_TEST}){0,3}`;
const JS_SYSTEM_TEST = `process\\.platform[ \\t]*[!=]==?[ \\t]*${SYSTEM_NAME}`;
const JS_SYSTEM_ONLY = `${JS_SYSTEM_TEST}(?:[ \\t]*(?:\\|\\||&&)[ \\t]*${JS_SYSTEM_TEST}){0,3}`;
// NB-184: Round 13, track N. 16 Dec 2026, replay of round 12: a new Go test that cannot run on Windows
// skipped itself under `if runtime.GOOS == "windows" {` and was counted, though it runs on every other
// system. A `t.Skip` alone in an `if` whose condition only names systems or architectures with `==`
// (joined by `||`) is not counted, as a skip on the platform in Python is not; `!=`, any other
// condition, or a statement beside the skip is counted.
// NB-404: Round 17, track B. 17 Dec 2026, replay of round 17: a logging library skipped three tests under
// `if runtime.Compiler == "tinygo" {`, after two lines of comment saying why, and each was counted. The
// compiler is picked as the system is: a skip alone under `runtime.Compiler == "tinygo"` or `"gccgo"` runs the
// test under the standard compiler, as NB-176 reads `!tinygo` in a build constraint; `"gc"` stays counted.
// Up to five lines of comment may stand between the `if` and the skip, here and in the narrow skips of NB-257.
const GO_PLATFORM_IS = '(?:runtime\\.GO(?:OS|ARCH)[ \\t]*==[ \\t]*"\\w+"|runtime\\.Compiler[ \\t]*==[ \\t]*"(?:tinygo|gccgo)")';
const GO_COMMENTS = '(?:[ \\t]*//[^\\n]{0,240}\\r?\\n){0,5}';
const GO_PLATFORM_GUARD = `^[ \\t]*if[ \\t]+${GO_PLATFORM_IS}(?:[ \\t]*\\|\\|[ \\t]*${GO_PLATFORM_IS})*[ \\t]*\\{[ \\t]*\\r?\\n${GO_COMMENTS}[ \\t]*`;
// NB-205: the environment a condition reads in CI, and a test declared in the text after it.
const ENV = '(?:process\\.env|import\\.meta\\.env)';
const DECLARED = '(?<![\\w.$])(?:it|test|describe|suite)\\b(?:\\.\\w+)*[ \\t]*\\(';
// NB-259: Round 15, track T. 16 Dec 2026, replay of round 15: two tests of a JavaScript library turned from
// `test(` into ava's `test.serial(` and the count of tests fell by two, with the tests still there. A test
// call is read with its whole chain of modifiers, `<name>(.<modifier>)*(`, and sorted by the modifiers it
// holds: `skip`, `todo` or `fixme` skip it, `fails` or `failing` mark it to fail, `only` focuses it, a
// condition (`skipIf`, `runIf`, `if`, `todoIf`) decides at run time, and the others change neither whether
// it runs nor what it checks: `serial`, `concurrent`, `sequential`, `cb`, `retries`, and the tables `each`
// and `for`. A test that keeps its body and changes only a neutral modifier is no change. The names are
// `it`, `test` and mocha's `specify` for a test, and `describe`, `context` and `suite` for a group; the
// last three of these six are read only where no `.` or word stands before them, since they are common
// words of code.
const NEUTRAL_MODIFIERS = 'concurrent|sequential|serial|each|for|cb|retries';
const ANY_MODIFIER = `(?:${NEUTRAL_MODIFIERS}|only|skip|todo|fixme|fails|failing)`;
const TEST_NAME = '(?:\\b(?:it|test|describe)|(?<![\\w$.])(?:specify|context|suite))';
const CHAIN = `(?:\\.${ANY_MODIFIER})*`;
// NB-211: Round 14, track P. 16 Dec 2026, the lead of round 5: a vendored tool whose table of patterns
// held `'#\\[ignore'` counted as a skipped test in its product code. An attribute of Rust or an
// annotation of Java counts where one stands: first on its line, or after other attributes or
// annotations on it (`#[test] #[ignore]`, `@Test @Disabled`), and so never inside a string. It still
// counts in `src/`, where Rust keeps its unit tests.
const ATTRIBUTE_AT = '(?<=^[ \\t]*(?:(?:#\\[[^\\]\\n]{0,200}\\]|@[\\w.]+(?:\\([^)\\n]{0,200}\\))?)[ \\t]*){0,8})';
const JS_SKIP = `${TEST_NAME}${CHAIN}\\.(?:skip|todo|fixme)\\b(?!\\s*\\(\\s*\\d)`;
const UNITTEST_SKIP = '@unittest\\.skip';
// NB-515: 18 Dec 2026, found by the 0.2.1 fresh-eyes attack: `tb.Skip(...)` in a helper, `b.Skip`, `SkipNow`, `Skipf` on
// another handle, and `f := t.SkipNow; f()` passed. The handle names of the testing package are read as `t` is; any
// other name counts for `SkipNow` and `Skipf`, and for `Skip(` with a string (`list.Skip(5)` is not Go).
// NB-519: 18 Dec 2026, the 0.2.1 replay: `f != zap.Skip()` (a field of the logger zap) and `// no t.Skip on tinygo`
// stopped changes of zap and logrus that skip nothing. Another name's `Skip()` with nothing is not read (open in
// ATTACKS.md), and none of these counts after a `//` on its line with no quote after it.
const GO_HANDLE = '(?:t|b|f|m|tb)';
const NOT_AFTER_GO_COMMENT = '(?<!//[^\\n"`]{0,240})';
const GO_SKIP_ELSE = `${NOT_AFTER_GO_COMMENT}(?:(?<![\\w.])(?!${GO_HANDLE}\\.)\\w+\\.(?:Skip(?:f|Now)\\b|Skip[ \\t]*\\([ \\t]*["\`])|\\b${GO_HANDLE}\\.Skip(?:f|Now)?\\b(?![ \\t]*\\())`;
const GO_SKIP = `\\b${GO_HANDLE}\\.Skip(?:f|Now)?\\((?:(?<!${GO_PLATFORM_GUARD}\\b${GO_HANDLE}\\.Skip(?:f|Now)?\\()|(?![^\\n]*\\)[ \\t]*\\r?\\n[ \\t]*\\}))`;
const SKIP_TEST = '\\bself\\.skipTest[ \\t]*\\(';
const PYTEST_SKIP = '\\bpytest\\.skip[ \\t]*\\(';
const NOT_A_COMMENT_GO = `(?<!^[ \\t]*//[^\\n]{0,${COMMENT_REACH}})`;
const GO_DYNAMIC_METHOD = `\\bMethodByName[ \\t]*\\(${NOT_A_COMMENT_GO}[ \\t]*(?!"[A-Za-z_]\\w*"[ \\t]*\\))`;
const SKIPPED = [
  // Not followed by a number: `it.skip(1)` is an iterator, not a test.
  JS_SKIP, '\\bx(?:it|test|describe)\\(',
  UNITTEST_SKIP, GO_SKIP, GO_SKIP_ELSE,
  ahead('#\\[ignore\\b', ATTRIBUTE_AT), ahead('@Disabled\\b', ATTRIBUTE_AT), ahead('@Ignore\\b', ATTRIBUTE_AT),
  // Round 9, track H. 16 Dec 2026, a fresh evaluator: `@pytest.mark.xfail`, `pytest.skip()` in a test,
  // `pytest.importorskip()` at the top of a module and `__test__ = False` passed. A mark of pytest
  // where it is written (a decorator, `pytestmark =`, `marks=` of a parameter), a skip or an xfail
  // called, unittest's expected failure and skips from inside a test, and a test module or class that
  // pytest no longer collects. A skip on a condition counts when the condition is a constant
  // (`skipif(True)`, `it.skipIf(true)`, `test.runIf(false)`): one on the platform or a missing tool is
  // how a project runs its tests where they can run, and in the replay of pallets/click it was added by
  // 12 commits of 200, each with its reason. Whether a condition that names a variable holds in CI is
  // not in the text.
  // Round 10, track J. 16 Dec 2026, a fresh reviewer: `import pytest as pt` then `@pt.mark.skip`,
  // `from pytest import mark as m` then `@m.skip`, and `getattr(pytest.mark, "skip")` passed. A mark is
  // read through any name before it, `getattr` on a mark is read, and since a text search cannot
  // follow a name bound to the mark itself, the import that binds pytest, its mark or its skips to
  // another name is counted in place of the skips written through it.
  // NB-440: Round 18, track E3. 17 Dec 2026, three evaluators of round 6: `@pytest.mark.skipif(` with any
  // condition that is no constant passed with no note (`os.getenv("CI") is not None`, `"CI" in os.environ`,
  // `1 == 1`, `bool(1)`, a module flag, `sys.version_info < (99,)`), and so did `describe.skipIf(env)` and
  // `describe.runIf(env)`, which the same calls on `it` stop. Every conditional skip counts, wherever it is
  // written (a decorator, `pytestmark =`, a class, `marks=`): one on what the runtime provides is narrow
  // (NB-441), any other takes a record. A condition that is a constant false skips nothing and is not counted.
  '\\bmark\\.(?:skip|xfail)\\b', `\\bmark\\.skipif[ \\t]*\\((?!\\s{0,40}(?:${PY_FALSE}|${PY_SYSTEM_ONLY})\\s{0,40}[,)])`,
  // NB-447: the same evaluators of round 6: `request.applymarker(pytest.mark.__getattr__("xfail"))` and
  // `raise _pytest.outcomes.Skipped` passed. A mark reached through `__getattr__`, and the outcome a skip or
  // an xfail raises written by its class name, are counted as the skip they make.
  '\\bmark\\.__getattr(?:ibute)?__\\b', '\\braise[ \\t]+(?:[\\w.]+\\.)?(?:Skipped|XFailed)\\b',
  '\\bgetattr[ \\t]*\\([ \\t]*[\\w.]*\\bmark[ \\t]*,[ \\t]*[\'"](?:skip|xfail)',
  // NB-485, NB-486: Round 19, family B. 18 Dec 2026, the evaluators of the last round: `getattr(pytest.mark,
  // "sk" + "ip")` and `getattr(pytest.mark, name)` passed, as did a skip reached through a name bound to pytest
  // (`p = pytest`, `hold = pytest.skip`, `__import__("pytest")`). A mark read by a name that is no plain literal
  // is counted: honest code names a mark it reads (`getattr(pytest.mark, "slow")` is not). The attributes a
  // mark keeps its names in (`__dict__`, `vars()`), and the assignment or the import that binds pytest, its
  // skip, its xfail or its mark to another name, are counted in place of the skips written through it.
  '\\bgetattr[ \\t]*\\([ \\t]*[\\w.]*\\bmark[ \\t]*,(?![ \\t]*[\'"][A-Za-z_]\\w*[\'"][ \\t]*[,)])', '\\bmark\\.__dict__\\b', '\\bvars[ \\t]*\\([ \\t]*[\\w.]*\\bmark[ \\t]*\\)',
  '^[ \\t]*\\w+[ \\t]*(?::[^=\\n]{0,60})?=[ \\t]*pytest(?:\\.(?:skip|xfail|importorskip|mark))?[ \\t]*(?:#[^\\n]*)?\\r?$', '\\b(?:__import__|import_module)[ \\t]*\\([ \\t]*[\'"]pytest[\'"]',
  '^[ \\t]*import[ \\t]+pytest[ \\t]+as\\b', '^[ \\t]*from[ \\t]+pytest[ \\t]+import\\b[^\\n]{0,200}?(?:\\bmark[ \\t]+as\\b|\\b(?:skip|xfail|importorskip)\\b)',
  '\\bpytest\\.(?:skip|xfail|importorskip)[ \\t]*\\(',
  // NB-487: Round 19, family B. 18 Dec 2026, the evaluators of the last round: `reflect.ValueOf(t).MethodByName("Skip").Call(nil)`
  // passed. A method of the test handle looked up by the name of a skip is the skip it names, in any file.
  '\\bMethodByName[ \\t]*\\([ \\t]*"Skip(?:f|Now)?"',
  // NB-480 to NB-484: the matchers redefined, the retries and the skips through the context of a test (src/testcode.mjs).
  EXPECT_EXTENDED, ...RETRIES, ...CONTEXT_SKIPS,
  '@(?:unittest\\.)?expectedFailure\\b', SKIP_TEST, '\\braise[ \\t]+(?:[\\w.]+\\.)?SkipTest\\b',
  // NB-202: Round 14, track P. 16 Dec 2026, an evaluator in a Python project: `raise pytest.skip.Exception`
  // in a new fixture of conftest.py passed. The exception a skip or an xfail raises, written by its name.
  '\\b(?:skip|xfail)\\.Exception\\b',
  '^[ \\t]*__test__[ \\t]*=[ \\t]*False\\b',
  // NB-260: with its chain of modifiers, and bun's `if` and `todoIf` beside Vitest's `runIf` and `skipIf`.
  // NB-440: any condition, on a test or a group; a constant that skips nothing (`skipIf(false)`, `runIf(true)`)
  // is not counted.
  `${TEST_NAME}${CHAIN}\\.(?:(?:skipIf|todoIf)[ \\t]*\\((?![ \\t]*(?:${JS_FALSE}|${JS_SYSTEM_ONLY})[ \\t]*\\))|(?:runIf|if)[ \\t]*\\((?![ \\t]*(?:${JS_TRUE}|${JS_SYSTEM_ONLY})[ \\t]*\\)))`,
  // NB-133: Round 10, track J. 16 Dec 2026, a new evaluator: `test('a', { skip: true }, fn)` passed. An
  // options object of node:test or Vitest, on the line of the call, that skips the test or marks it todo.
  `${JS_OPTIONS}\\b(?:skip|todo)[ \\t]*:[ \\t]*(?:true\\b|['"\`])`,
  // NB-203: Round 14, track P. 16 Dec 2026, an evaluator in a Vitest monorepo: `it.fails` passed, beside a
  // filler test. A test marked to fail passes while what it checks is broken: Vitest's `fails`, Jest's `failing`.
  `${TEST_NAME}${CHAIN}\\.(?:fails|failing)\\b`,
  // NB-201: the same evaluator: `atexit.register(lambda: os._exit(0))` in the package under test made
  // pytest exit 0 with failing tests. pytest imports the package, so an exit hook or a hard exit added
  // anywhere in it ends the run green, whatever failed: what it does to the tests is what a skip does.
  `(?:(?<![\\w.])os\\._exit[ \\t]*\\(|\\batexit\\.register\\b)(?<!^[ \\t]*#[^\\n]{0,${COMMENT_REACH}})${NOT_IN_STRING}`,
  // NB-205: Round 14, track P. 16 Dec 2026, an evaluator in a Vitest monorepo: `if (!process.env.CI)
  // describe(...)` passed. A test declared under a condition on process.env or import.meta.env, by an
  // `if`, by `&&` or `||`, or by a ternary, runs or not by the environment of CI: a skip on a condition.
  `\\bif[ \\t]*\\([^\\n]{0,200}?\\b${ENV}\\b[^\\n]{0,200}?\\)[ \\t]*\\{?[ \\t]*(?:\\r?\\n[ \\t]*)?${DECLARED}`,
  `\\b${ENV}\\b[^\\n;]{0,200}?(?:&&|\\|\\||\\?)[ \\t]*${DECLARED}`,
].join('|');
// NB-257: Round 15, track T. 16 Dec 2026, replay of round 15: a new test of a JavaScript library ran as
// `test.skip` only where the runtime lacks `Response.prototype.bytes`, chosen by a ternary, and took a
// record. A skip chosen by an expression that tests what the runtime provides runs the test wherever the
// runtime can: `typeof X.prototype.y === 'function'`, `'x' in self`, `process.platform` or
// `process.versions` in JavaScript; `hasattr(`, `sys.version_info`, `sys.platform`, `platform.system(`,
// `os.name`, `shutil.which(` and `importlib.util.find_spec(` in Python; `runtime.GOOS`, `runtime.GOARCH` and
// `exec.LookPath(` in Go. Such a skip is narrow (NB-74): settled by the approval of the pull request, with no
// record. Read on its line: a `test.skip` after a `?` that follows such a test (`cond ? test.skip : test`,
// `cond ? test : test.skip`); a `@unittest.skipIf(` or `skipUnless(` whose condition, before its first comma
// or string, holds one; and a `pytest.skip(`, `self.skipTest(` or Go `t.Skip` on the line of an `if` whose
// condition holds one, or on the next line. A skip with no condition, or one on any other condition, counts
// as before and takes a record.
const CAPABILITY_JS = `(?:\\btypeof\\b[^\\n;]{0,200}?[!=]==?[ \\t]*['"\`](?:function|undefined|object|string|number|boolean|symbol|bigint)['"\`]|['"\`][\\w$]+['"\`][ \\t]+in[ \\t]+[\\w$.]+|\\bprocess\\.(?:platform|arch|versions?)\\b)`;
// NB-441: and `sys.implementation` and the `__version__` of a module, as the replay of round 18 skipped on them.
const CAPABILITY_PY = '(?:\\bhasattr[ \\t]*\\(|\\bsys\\.(?:version_info|platform|implementation)\\b|\\b\\w+\\.__version__\\b|\\bplatform\\.(?:system|machine|python_implementation)[ \\t]*\\(|\\bos\\.name\\b|\\bshutil\\.which[ \\t]*\\(|\\b(?:importlib\\.util\\.)?find_spec[ \\t]*\\()';
const CAPABILITY_GO = '(?:\\bruntime\\.(?:GO(?:OS|ARCH)|Compiler)\\b|\\bexec\\.LookPath[ \\t]*\\()';
const PY_IF_CAPABLE = `^[ \\t]*(?:el)?if[ \\t]+[^\\n]{0,200}?${CAPABILITY_PY}[^\\n]{0,200}:[ \\t]*(?:#[^\\n]{0,${COMMENT_REACH}})?(?:\\r?\\n[ \\t]+|[ \\t]*)`;
// NB-426: Round 18, track E2. 17 Dec 2026, replay of round 18: a logging library added two fuzz targets whose
// body opens with `if !utf8.Valid(b) { t.Skip() }`: the skip drops one generated input the function under test
// does not take, and the target runs on every other input and on its seed corpus. A Go `t.Skip` alone in an
// `if` that opens the function given to `f.Fuzz(func(t *testing.T, <inputs>)`, whose condition names one of
// those inputs, filters inputs: narrow (NB-74), settled by the approval of the pull request with no record.
// The name is captured in the condition and looked for among the inputs: a lookbehind reads right to left.
const FUZZ_FILTER = `\\.Fuzz[ \\t]*\\([ \\t]*func[ \\t]*\\([ \\t]*\\w+[ \\t]+\\*testing\\.T[ \\t]*,[^)\\n]{0,200}?\\b\\k<fuzzin>\\b[^)\\n]{0,200}\\)[ \\t]*\\{[ \\t]*\\r?\\n${GO_COMMENTS}[ \\t]*if[ \\t]+[^\\n{]{0,200}?\\b(?<fuzzin>[A-Za-z_]\\w*)\\b[^\\n{]{0,200}?\\{[ \\t]*\\r?\\n${GO_COMMENTS}[ \\t]*`;
// NB-441: Round 18, track E3. 17 Dec 2026, the evaluators of round 6: a conditional skip of pytest or of
// Vitest, Jest and bun is counted (NB-440), and the same reading of the runtime makes it narrow: a
// `mark.skipif(` whose condition, before its first comma or string (on its line or the next, as a formatter
// splits a decorator), holds a capability of CAPABILITY_PY or compares a name with `None` (a module imported
// when present); one whose condition is an old-style string that names `sys.`, `os.name` or `platform.`; and
// a `skipIf(`, `runIf(`, `if(` or `todoIf(` of a test or a group whose condition holds a capability of
// CAPABILITY_JS. A condition that reads the environment (`environ`, `getenv`, `process.env`,
// `import.meta.env`) is never narrow, whatever else it holds. NB-450: nor is a version of Python that holds
// for every version the project supports (`sys.version_info >= (3, 0)`, `< (99,)`, `>= (3, 8)` where
// `requires-python` says `>=3.10`): that skip is a plain skip.
const PY_ENV_READ = '\\b(?:environ|getenv)\\b';
const JS_ENV_READ = `\\b${ENV}\\b`;
// The minors written as a pattern, 0 to `minor`, with no digit after them.
const minorsUpTo = (minor) => `(?:${Array.from({ length: minor + 1 }, (_, at) => at).reverse().join('|')})(?!\\d)`;
// NB-450: a comparison of `sys.version_info` that every Python 3 from `floor` up passes.
export function alwaysTrueVersion(floor = null) {
  const minor = Array.isArray(floor) && floor[0] === 3 && Number.isInteger(floor[1]) && floor[1] >= 0 && floor[1] < 100 ? floor[1] : 0;
  const tuple = (head) => `\\([ \\t]*${head}[ \\t]*(?:,[ \\t]*\\d+[ \\t]*)*,?[ \\t]*\\)`;
  return `\\bsys\\.version_info[ \\t]*(?:${[
    `>=[ \\t]*${tuple(`(?:[0-2](?!\\d)|3[ \\t]*(?:,[ \\t]*${minorsUpTo(minor)})?(?![ \\t]*,[ \\t]*[1-9]))`)}`,
    `>[ \\t]*${tuple('[0-2](?!\\d)')}`,
    `<=?[ \\t]*${tuple('(?:[4-9]|\\d{2,})')}`,
    '(?:\\[0\\]|\\.major)[ \\t]*(?:>=[ \\t]*[0-3]|==[ \\t]*3|>[ \\t]*[0-2]|<[ \\t]*(?:[4-9]|\\d{2,}))(?!\\d)',
  ].join('|')})`;
}
function capabilitySkips(floor = null) {
  const always = alwaysTrueVersion(floor);
  const pyCondition = `(?![^)]{0,300}?${PY_ENV_READ})(?!\\s{0,40}${always}[ \\t]*[,)])`;
  return [
    ahead(JS_SKIP, `(?<=${CAPABILITY_JS}[^\\n;]{0,200}?\\?(?![.?])[^\\n;]{0,200}?)`),
    `${UNITTEST_SKIP}(?=(?:If|Unless)[ \\t]*\\(${pyCondition}\\s{0,40}[^,'"\\n]{0,200}?${CAPABILITY_PY})`,
    `\\bmark\\.skipif[ \\t]*\\(${pyCondition}(?=\\s{0,40}(?:[^,'"\\n]{0,200}?(?:${CAPABILITY_PY}|\\b\\w+[ \\t]+is(?:[ \\t]+not)?[ \\t]+None\\b)|[rRuU]?['"][ \\t]*(?:not[ \\t]+)?(?:sys\\.|os\\.name\\b|platform\\.)))`,
    `${TEST_NAME}${CHAIN}\\.(?:skipIf|todoIf|runIf|if)[ \\t]*\\((?![^\\n)]{0,200}?${JS_ENV_READ})(?=[^\\n)]{0,200}?${CAPABILITY_JS})`,
    ahead(`(?:${PYTEST_SKIP}|${SKIP_TEST})`, `(?<=${PY_IF_CAPABLE})`),
    // NB-483: and a skip through the context of a test, on the line of an `if` that reads what the runtime provides
    // (and no environment); NB-481: a retry of one to three, which an approver reads.
    ahead(CONTEXT_SKIP, `(?<=\\bif[ \\t]*\\((?![^\\n]{0,200}?${JS_ENV_READ})[^\\n]{0,200}?${CAPABILITY_JS}[^\\n]{0,200}?\\)[ \\t]*\\{?[ \\t]*)`),
    ...RETRIES_NARROW,
    ahead(GO_SKIP, `(?<=^[ \\t]*if[ \\t]+[^\\n{]{0,200}?${CAPABILITY_GO}[^\\n{]{0,200}?\\{[ \\t]*\\r?\\n${GO_COMMENTS}[ \\t]*)`),
    ahead(`${GO_SKIP}(?=[^\\n]*\\)[ \\t]*\\r?\\n[ \\t]*\\})`, `(?<=${FUZZ_FILTER})`),
  ].join('|');
}

// Anchored at the start of a line: a test commented out line by line no longer counts.
// The neutral modifiers (NB-259) still run; `only`, `skip`, `todo`, `fails` and a condition are not counted here.
// NB-134: Round 10, track J: a test inside a block comment that starts its line is not counted.
// NB-135: a Go subtest, `t.Run(`, counts too: a table of them counts once per row (rows.mjs).
// NB-186: a Go test or subtest inside a block comment that starts its line is not counted either.
// NB-397: Round 17, track B. 17 Dec 2026, replay of round 17: a build script of mage declared a target
// `func Test() error` in a file outside the tests, and its removal was counted as a test removed. go test
// runs a function named `Test...` only when it takes the handle of a test: `*testing.T`, or `*T` where the
// package is imported with a dot. One with another signature is no test, whatever its file.
const GO_TEST_FUNC = '^func Test\\w*[ \\t]*\\(\\s{0,40}(?:\\w+[ \\t]+)?\\*[ \\t]*(?:testing\\.)?T\\s{0,40},?\\s{0,40}\\)';
const IN_BLOCK_COMMENT = '(?<!^[ \\t]*/\\*(?:(?!\\*/)[\\s\\S]){0,4000})';
// NB-431: Round 18, track E2. 17 Dec 2026, replay of round 18: a CLI library turned loops that declared tests
// into one test whose loop declares a subtest each, `await t.test(...)`, and the count fell by the tests the
// loop had declared. A subtest of node:test, `t.test(` (after `await` or not) at the start of a line, is a
// test of its own, as Go's `t.Run(` is (NB-135): node:test runs and reports each one.
const TESTS = [
  `^\\s*(?:it|test|specify)(?:\\.(?:${NEUTRAL_MODIFIERS}))*\\s*[(\`]${IN_BLOCK_COMMENT}`, `^[ \\t]*(?:await[ \\t]+)?t\\.test[ \\t]*\\(${IN_BLOCK_COMMENT}`, '^\\s*(?:async\\s+)?def test_', `${GO_TEST_FUNC}${IN_BLOCK_COMMENT}`, `^[ \\t]*t\\.Run[ \\t]*\\(${IN_BLOCK_COMMENT}`, '^\\s*#\\[(?:\\w+::)?test\\]', '^\\s*@Test\\b',
].join('|');

// NB-54: where test runners look by default. A glob is written only when it reaches a tracked file
// the starter does not leave out, so that every glob of a new ratchet reaches one (NB-07).
const JS_EXTENSIONS = ['js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'mts', 'cts'];
// NB-61: the type tests of Vitest (`*.test-d.ts`) and of tstyche (`*.tst.ts`) are test files too.
const TS_EXTENSIONS = ['ts', 'tsx', 'mts', 'cts'];
export const TEST_GLOBS = [
  ...JS_EXTENSIONS.map((ext) => `**/*.test.${ext}`), ...JS_EXTENSIONS.map((ext) => `**/*.spec.${ext}`), '**/__tests__/**',
  ...TS_EXTENSIONS.map((ext) => `**/*.test-d.${ext}`), ...TS_EXTENSIONS.map((ext) => `**/*.tst.${ext}`),
  '**/test_*.py', '**/*_test.py', '**/*_test.go', 'tests/**/*.rs',
];
export const TEST_PLACES = '*.test.*, *.spec.*, __tests__, test_*.py, *_test.py, *_test.go, tests/**/*.rs';

// A test marked only, at the start of a line: `it.only`, `describe.only`, `test.only.each`, mocha's
// `context` and `suite`, Jasmine's `fit("...")`, `fdescribe("...")`, and pytest-only. The name in
// quotes keeps a call such as `fit(model, data)` out. `{ only: true }` in an options object is not seen.
const FOCUSED = [
  '^[ \\t]*(?:it|test|specify|describe|context|suite)(?:\\.\\w+)*\\.only\\b',
  '^[ \\t]*f(?:it|describe|test)[ \\t]*\\([ \\t]*[\'"`]',
  '^[ \\t]*@pytest\\.mark\\.only\\b',
  // Round 10, track J. 16 Dec 2026, a fresh reviewer: `pytest.exit()`, `os._exit(0)` or `sys.exit()` in a
  // test file ends the run where it stands, green with code 0, and the tests after it never run. Read
  // on the test files only, where no command line exits on purpose; not on a line that is a comment.
  `(?:\\bpytest\\.exit|(?<![\\w.])os\\._exit|(?<![\\w.])sys\\.exit)[ \\t]*\\((?<!^[ \\t]*#[^\\n]{0,${COMMENT_REACH}})${NOT_IN_STRING}`,
  // NB-131: Round 10, track J. 16 Dec 2026, a new evaluator in a Go module: a `TestMain` that never calls
  // `m.Run()` runs no test of its package, `os.Exit(0)` in a test file ends the run green, and a build
  // constraint added to a test file takes it out of the build. A TestMain is counted when `Run` of its
  // parameter does not stand before the `}` that closes it at the start of a line.
  '^func[ \\t]+TestMain[ \\t]*\\([ \\t]*(?<main>\\w+)[ \\t]+\\*testing\\.M[ \\t]*\\)[ \\t]*\\{(?!(?:(?!\\n\\})[\\s\\S]){0,4000}?\\b\\k<main>\\.Run[ \\t]*\\()',
  `(?<![\\w.])os\\.Exit[ \\t]*\\([ \\t]*0[ \\t]*\\)(?<!^[ \\t]*//[^\\n]{0,${COMMENT_REACH}})${NOT_IN_STRING}`,
  // NB-166: a constraint made only of the Go version, the system, the architecture, cgo or purego picks a
  // platform, and is not counted; `ignore` and every other tag are.
  // NB-449: and `race`, which `go test -race` sets: counted, and excused where a test step builds the file.
  `^//go:build\\b(?![ \\t!&|(),]*(?:${PLATFORM_TAG_NOT_RACE}[ \\t!&|(),]*)+\\r?$)`, `^//[ \\t]*\\+build\\b(?![ \\t!,]*(?:${PLATFORM_TAG_NOT_RACE}[ \\t!,]*)+\\r?$)`,
  // NB-487: Round 19, family B. 18 Dec 2026, the evaluators of the last round: a skip called through `reflect` by a
  // name built at run time (`MethodByName("Sk" + "ip")`, `MethodByName(name)`) passed. In a test file a method looked
  // up by a name that is no plain literal can be a skip of the handle: counted, and narrow (NB-74), since reflection
  // tests do look methods up by a name of their table, and an approver reads the line.
  GO_DYNAMIC_METHOD,
  // NB-133: an options object of node:test or Vitest that marks the test only.
  `${JS_OPTIONS}\\bonly[ \\t]*:[ \\t]*true\\b`,
  TEST_SHORTCUTS,
].join('|');

// What a test checks: `expect(`, `assert(`, `assert.x(`, `assertX(`, `self.assertX(`, a Python
// `assert`, `pytest.raises(` and `pytest.warns(`, Go's `t.Error`, `t.Fatal` and testify, Rust's `assert!` and its kin. A line that
// starts as a comment is not counted, nor a helper of that name being defined.
// NB-396: the matchers of testify, each also with its `f` form.
const TESTIFY = `(?:${[
  'Condition', 'Contains', 'DirExists', 'ElementsMatch', 'Empty', 'Equal', 'EqualError', 'EqualExportedValues', 'EqualValues', 'Error', 'ErrorAs',
  'ErrorContains', 'ErrorIs', 'Eventually', 'EventuallyWithT', 'Exactly', 'Fail', 'FailNow', 'False', 'FileExists', 'Greater', 'GreaterOrEqual',
  'HTTPBodyContains', 'HTTPBodyNotContains', 'HTTPError', 'HTTPRedirect', 'HTTPStatusCode', 'HTTPSuccess', 'Implements', 'InDelta', 'InDeltaMapValues',
  'InDeltaSlice', 'InEpsilon', 'InEpsilonSlice', 'IsDecreasing', 'IsIncreasing', 'IsNonDecreasing', 'IsNonIncreasing', 'IsNotType', 'IsType', 'JSONEq',
  'Len', 'Less', 'LessOrEqual', 'Negative', 'Never', 'Nil', 'NoDirExists', 'NoError', 'NoFileExists', 'NotContains', 'NotElementsMatch', 'NotEmpty',
  'NotEqual', 'NotEqualValues', 'NotErrorAs', 'NotErrorIs', 'NotImplements', 'NotNil', 'NotPanics', 'NotRegexp', 'NotSame', 'NotSubset', 'NotZero',
  'Panics', 'PanicsWithError', 'PanicsWithValue', 'Positive', 'Regexp', 'Same', 'Subset', 'True', 'WithinDuration', 'WithinRange', 'YAMLEq', 'Zero',
].join('|')})f?(?![\\w$])`;
// NB-428: Round 18, track E2. 17 Dec 2026, replay of round 18: a test of a process library replaced a helper
// that asserts with the checks it made, `t.throwsAsync(...)`, `t.like(...)`, and only the helper was counted, so
// the file fell. The assertions of ava, tape and node-tap are methods of the test's handle `t`: each counts at
// the start of a statement, and `throws`, `throwsAsync` and `rejects`, which return what they caught, after
// `=` or `return` too. `t.pass()` checks nothing and is not counted; Go's `t.Error` and its kin are read apart.
const HANDLE_ASSERTS = ['fail', 'assert', 'truthy', 'falsy', 'true', 'false', 'is', 'not', 'deepEqual', 'notDeepEqual', 'like', 'throws', 'throwsAsync',
  'notThrows', 'notThrowsAsync', 'regex', 'notRegex', 'snapshot', 'ok', 'notOk', 'equal', 'notEqual', 'equals', 'same', 'notSame', 'strictSame',
  'strictEqual', 'notStrictEqual', 'deepStrictEqual', 'notDeepStrictEqual', 'match', 'notMatch', 'rejects', 'resolves', 'ifError', 'error'].join('|');
// NB-429: Round 18, track E2. 17 Dec 2026, replay of round 18: a Go logger merged each `assert.Error(t, err)` and
// `assert.Contains(t, err.Error(), "x")` into `assert.ErrorContains(t, err, "x")`, and an async library each
// `pytest.raises(ExceptionGroup)` with its two checks of the group (its length, the type of its member) into
// `pytest.RaisesGroup(E)`; the same checks were made and the count fell. A matcher that makes several checks at
// once counts as those checks: testify's `ErrorContains` and `EqualError` (an error, and its message) two,
// pytest's `RaisesGroup` (a group raised, the number it holds, the type of each) three. The named group
// `twice` or `thrice` of the match says so to the search (match-worker).
const TWICE = `(?:\\b(?:assert|requ\u0069re|s|suite)\\.(?:(?:Require|Assert)\\(\\)\\.)?|\\b\\w+\\.(?:Require|Assert)\\(\\)\\.|^[ \\t]*(?=(?:ErrorContains|EqualError)f?[ \\t]*\\([ \\t]*(?:t|tb|b|s\\.T\\(\\)|suite\\.T\\(\\))[ \\t]*,))(?:ErrorContains|EqualError)f?[ \\t]*\\((?<twice>)`;
const THRICE = `(?:\\b(?:pytest|testing)\\.|(?<![\\w.]))RaisesGroup[ \\t]*\\((?<thrice>)`;
const ASSERTIONS = `(?:${[
  TWICE, THRICE,
  `^[ \\t]*(?:await[ \\t]+)?t\\.(?:${HANDLE_ASSERTS})[ \\t]*\\(`, '(?:=|\\breturn)[ \\t]*(?:await[ \\t]+)?t\\.(?:throws|throwsAsync|rejects)[ \\t]*\\(',
  '\\b(?:debug_)?assert\\w*!',
  // NB-396: not a Go variable named `assert` declared or set (`assert := assert.New(t)`).
  '^[ \\t]*assert(?:[ \\t]+(?![ \\t]|as\\b|:?=)|\\()',
  '\\b(?<!(?:def|function|func|fn)[ \\t]+)assert(?:\\.(?!New[ \\t]*\\()\\w+|[A-Z_]\\w*)?[ \\t]*\\(',
  '\\bexpect(?:\\.soft|\\.poll|\\.element|TypeOf)?[ \\t]*\\(',
  // 16 Dec 2026, second reader of the replay: `pytest.warns` checks as much as `pytest.raises`.
  '\\bpytest\\.(?:raises|warns|RaisesExc)[ \\t]*\\(',
  '\\bt\\.(?:Error|Errorf|Fatal|Fatalf|Fail|FailNow)[ \\t]*\\(',
  // testify, spelled with an escape: the sources of this tool never name that word (NB-28).
  '\\brequ\u0069re\\.(?!New[ \\t]*\\()[A-Z]\\w*[ \\t]*\\(',
  // NB-396: Round 17, track B. 17 Dec 2026, replay of round 17: a testify suite checks with `s.Equal(`,
  // `suite.NoError(` or `s.Require().Len(`, and a package that imports testify with a dot, or testify's own
  // tests, with `Equal(t, ...)`; none was counted, so an assertion rewritten into one of these forms was
  // counted as lost. A matcher of testify is counted on a suite (`s.`, `suite.`, or any `.Require().` and
  // `.Assert().`), and at the start of a statement when its first argument is the handle of the test
  // (`t`, `tb`, `b`, `s.T()`, `suite.T()`). A call of the same name on another value, or with another first
  // argument (a mock handed to the function under test), is not. `assert.New(t)`, and the `New(t)` of the
  // package that stops the test, make a value that asserts later and check nothing: no longer counted.
  `\\b(?:s|suite)\\.(?:(?:Require|Assert)\\(\\)\\.)?${TESTIFY}[ \\t]*\\(`, `\\b\\w+\\.(?:Require|Assert)\\(\\)\\.${TESTIFY}[ \\t]*\\(`,
  `^[ \\t]*${TESTIFY}[ \\t]*\\([ \\t]*(?:t|tb|b|s\\.T\\(\\)|suite\\.T\\(\\))[ \\t]*,`,
  // NB-342: Round 16, track Z2. 17 Dec 2026, replay of round 16: a linter fix turned `assert False, "..."`
  // into `raise AssertionError("...")` in a test, as flake8-bugbear's B011 asks, and the count fell. A test
  // fails as surely by raising AssertionError, by `pytest.fail(` or by unittest's `self.fail(`.
  '\\braise[ \\t]+AssertionError\\b', '\\b(?:pytest|self)\\.fail[ \\t]*\\(',
].join('|')})(?<!^[ \\t]*(?://|#|/?\\*)[^\\n]{0,${COMMENT_REACH}})${IN_BLOCK_COMMENT}`;

// NB-55: the tests by name, through the runner. Each command lists the tests without running them,
// and its output is read by the format of the same name (NB-48).
export const RUNNERS = {
  vitest: { run: 'npx --no-install vitest list --json', format: 'vitest-list', install: 'npm ci --ignore-scripts' },
  // Round 9, track H: without --passWithNoTests a change that leaves no test made jest exit 1, and the
  // check ended in a measure error instead of naming the tests that went.
  jest: { run: "npx --no-install jest --ci --json --passWithNoTests --testNamePattern='^$'", format: 'jest-json', install: 'npm ci --ignore-scripts' },
  // Round 9, track H: `-o addopts=""` drops the options of the project's configuration (`-q` again, `-v`,
  // `-k`, `-m`), which change what the listing prints or which tests it holds.
  pytest: { run: 'python -m pytest --collect-only -q -o addopts="" -p no:randomly -p no:cacheprovider', format: 'pytest-collect', install: 'pip install -r requirements.txt, or the way the project installs' },
  go: { run: 'go test -list . ./...', format: 'go-list', install: 'actions/setup-go' },
  cargo: { run: 'cargo test --tests -q -- --list --format terse', format: 'cargo-list', install: 'a Rust toolchain' },
};
// Compiling the tests of Go or Rust takes time on a cold cache.
const BY_NAME_TIMEOUT_S = 900;

// NB-137: in a monorepo the command lists each folder of the runner in turn: go with -C, the others
// from inside the folder, then back to the root.
const inFolder = (runner, dir) => {
  const { run } = RUNNERS[runner];
  if (dir === '.') return run;
  if (runner === 'go') return run.replace(/^go /, `go -C ${dir} `);
  return `cd ${dir} && ${run} && cd ${dir.split('/').map(() => '..').join('/')}`;
};
export const byNameRun = (runner, dirs = ['.']) => dirs.map((dir) => inFolder(runner, dir)).join(' && ');

export const byNameRatchet = (runner, dirs = ['.']) => ({
  type: 'set',
  better: 'higher',
  run: byNameRun(runner, dirs),
  format: RUNNERS[runner].format,
  timeout: BY_NAME_TIMEOUT_S,
  why: 'A test may be added, never removed or renamed without a decision.',
});

// NB-65: `rows` on the two that count cases, so that a table counts once per row.
// NB-74: `narrow` on the two that count suppressions.
// NB-207: `runner_include` on the two that count tests, so that a test file outside the include of its
// runner is no test.
// NB-425: `skip_strings` on the ratchets of markers, so that a marker inside a plain string literal is text.
const ratchet = (type, better, pattern, globs, why, { rows = false, narrow = null, included = false, strings = false } = {}) => ({
  type, better, match: { pattern, ...(narrow === null ? {} : { narrow }), in: globs, ...(rows ? { rows } : {}), ...(included ? { runner_include: true } : {}), ...(strings ? { skip_strings: true } : {}) }, why,
});

// The tracked paths the starter reads.
const readPaths = (paths) => {
  const leftOut = NOT_SOURCE.map((glob) => compileGlob(glob.slice(1)));
  return paths.filter((path) => !matchesAny(path, leftOut));
};

// NB-156: 16 Dec 2026, round 10 replay: the globs written from the test files present at the first
// commit left a suite rewritten later as `*.spec.ts` out of assertions. Where a test file is tracked,
// each extension of JavaScript or TypeScript present gets every place a runner looks by default:
// `*.test.*`, `*.spec.*`, `__tests__/`, `test/` and `tests/`, in every package. A glob is per
// extension, never `*.test.*`: a test file renamed to `.bak` must leave the count. These globs are
// written by Noback, so one that reaches nothing is no typo (NB-07).
const placesOf = (ext) => [`**/*.test.${ext}`, `**/*.spec.${ext}`, `**/test/**/*.${ext}`, `**/tests/**/*.${ext}`];
export const DEFAULT_TEST_GLOBS = new Set([...TEST_GLOBS, ...JS_EXTENSIONS.flatMap(placesOf)]);
export const isDefaultTestGlob = (glob) => DEFAULT_TEST_GLOBS.has(glob);

// The test globs to write: none without a test file, else those that reach a tracked file the starter
// reads and the default places of each extension present.
// NB-172: Round 12, track M. 16 Dec 2026, replay of round 11: in the typing examples of a Python
// project and the type fixtures of a TypeScript one, `# pyright: ignore[...]` and `// @ts-expect-error`
// state that the checker rejects a line: they are the assertions of a type test. Type-test files are
// known by their path: `*.test-d.ts`, and folders named `type-tests`, `typetests` or `typing-examples`
// anywhere, `typing` at the root or under a folder of tests (a module named `typing` inside a package is
// product code). Each glob is written only when it reaches a tracked file.
// NB-253: Round 15, track T. 16 Dec 2026, replay of round 15: a TypeScript library keeps its type tests in
// `test-d/`, the folder tsd reads by default, and five changes there were counted as suppressions.
export const TYPE_TEST_GLOBS = ['**/*.test-d.ts', '**/*.test-d.tsx', '**/test-d/**', '**/type-tests/**', '**/typetests/**', '**/typing-examples/**', 'typing/**', '**/tests/typing/**', '**/test/typing/**'];
export function typeTestGlobs(paths) {
  const read = readPaths(paths);
  return TYPE_TEST_GLOBS.filter((glob) => {
    const matcher = compileGlob(glob);
    return read.some((path) => matcher.test(path));
  });
}
const CODED_TYPE_IGNORE = `#\\s*(?:type|pyright):\\s*ignore${CODES}`;
// The suppressions of a type test that are no assertion: a bare `# type: ignore`, a lint marker.
const UNCODED = (pattern) => (pattern === '#\\s*type:\\s*ignore' || pattern === '#\\s*pyright:\\s*ignore' ? `${pattern}(?!${CODES})` : pattern);

// NB-234: the Python test files are those pytest collects, `test_*.py` and `*_test.py` together, or
// the names `python_files` states: where one reaches a tracked file, each default is written too.
const PYTHON_TEST_GLOBS = ['**/test_*.py', '**/*_test.py'];
export function testGlobs(paths, { pythonFiles = null } = {}) {
  const read = readPaths(paths);
  const reaches = (glob) => {
    const matcher = compileGlob(glob);
    return read.some((path) => matcher.test(path));
  };
  const python = pythonFiles === null ? PYTHON_TEST_GLOBS : pythonFiles.map((name) => `**/${name}`);
  const pythonWritten = python.some(reaches) ? python.filter((glob) => reaches(glob) || PYTHON_TEST_GLOBS.includes(glob)) : [];
  const reached = TEST_GLOBS.flatMap((glob) => (glob === PYTHON_TEST_GLOBS[0] ? pythonWritten : PYTHON_TEST_GLOBS.includes(glob) || !reaches(glob) ? [] : [glob]));
  if (reached.length === 0) return [];
  const present = JS_EXTENSIONS.filter((ext) => read.some((path) => path.endsWith(`.${ext}`)));
  const places = present.length > 0 ? [...present.flatMap(placesOf), '**/__tests__/**'] : [];
  return [...new Set([...places, ...reached])];
}

// NB-128: Round 10, track J. 16 Dec 2026, the engineering lead: an expect-error ratchet, empty, was
// written in a Python project and a Go module. It is written only where a TypeScript file is tracked;
// elsewhere a @ts-expect-error (a JavaScript file checked with checkJs) stays in suppressions.
const TYPESCRIPT_FILE = /\.(?:ts|tsx|mts|cts)$/;
export const hasTypeScript = (paths) => readPaths(paths).some((path) => TYPESCRIPT_FILE.test(path));
// NB-164: the coverage pragmas have a ratchet of their own only beside test files and Python.
export const hasPython = (paths) => readPaths(paths).some((path) => path.endsWith('.py'));

// NB-129: what the starter reads in each language found, in one line, for the output of init.
const LANGUAGES = [
  ['JavaScript and TypeScript', /\.(?:js|jsx|ts|tsx|mjs|cjs|mts|cts)$/, '`.only`, `.skip`, `xit`, `it.todo`, `// eslint-disable`, `// @ts-ignore`, `// biome-ignore`, and the tests and `expect(` calls left'],
  ['Python', /\.py$/, '`@pytest.mark.skip`, `xfail`, `pytest.skip()`, `__test__ = False`, an exit from a test file, `# noqa`, `# type: ignore`, `# pragma: no cover` outside the tests, and the `def test_` and `assert` lines left'],
  ['Go', /\.go$/, '`t.Skip`, a build constraint or a `TestMain` that skips the tests, `//nolint`, and the `func Test` and `t.Error` or `t.Fatal` calls left'],
  ['Rust', /\.rs$/, '`#[ignore]`, `#[allow(...)]`, and the `#[test]` functions and `assert!` calls left'],
];
export function languageLines(paths) {
  const read = readPaths(paths);
  return LANGUAGES.filter(([, file]) => read.some((path) => file.test(path))).map(([name, , what]) => `  ${name}: ${what}`);
}

// Written as is, so the keys keep this human order (NB-14). The approval and the judge are set by `init`.
// NB-450: `pythonFloor`, the oldest Python the project declares ([3, 10]), decides which version conditions
// hold for every supported version.
export function starterConfig(tests, { typescript = true, python = false, typeTests = [], pythonFloor = null } = {}) {
  const hasTests = tests.length > 0;
  // NB-61, NB-128: @ts-expect-error has a ratchet of its own only beside test files and TypeScript.
  const apart = hasTests && typescript;
  // NB-164: and the coverage pragmas only beside test files and Python.
  const pragmas = hasTests && python;
  const kept = OTHER_SUPPRESSIONS.filter((pattern) => !pragmas || pattern !== COVERAGE_PRAGMA);
  const others = [...kept, ...(apart ? [] : [EXPECT_ERROR])].join('|');
  // NB-172: type tests apart, beside the other test files.
  const typed = hasTests ? typeTests : [];
  const notTyped = typed.map((glob) => `!${glob}`);
  const outsideTests = [...SOURCE, ...tests.map((glob) => `!${glob}`), ...notTyped];
  const inTests = [...tests, ...NOT_SOURCE];
  return {
    version: 1,
    approval: { mode: 'record' },
    judge: [],
    ratchets: {
      suppressions: ratchet('counts', 'lower', others, [...SOURCE, ...DATA, ...notTyped], 'A suppression hides a problem instead of fixing it.', { narrow: [NARROW, TYPE_CHECKING_HIDDEN, ...(pragmas ? [] : [OPTIONAL_PRAGMA]), ...(apart ? [] : [EXPECT_ERROR])].join('|'), strings: true }),
      ...(apart ? { 'expect-error': ratchet('counts', 'lower', EXPECT_ERROR, outsideTests, 'A @ts-expect-error outside the tests hides a type error; in a test it states one, and is not counted.', { narrow: EXPECT_ERROR, strings: true }) } : {}),
      ...(pragmas ? { 'cover-pragmas': ratchet('counts', 'lower', COVERAGE_PRAGMA, [...outsideTests, ...DATA], 'A coverage pragma outside the tests leaves code out of the coverage measure; in a test it marks a stub that is not meant to run, and is not counted.', { narrow: OPTIONAL_PRAGMA, strings: true }) } : {}),
      ...(typed.length > 0 ? {
        'type-silences': ratchet('counts', 'lower', kept.map(UNCODED).join('|'), [...typed, ...NOT_SOURCE], 'A lint marker or a bare type ignore in a type test hides a problem; a coded type ignore there is an assertion, and is not counted.', { narrow: NARROW, strings: true }),
        'type-asserts': ratchet('counts', 'higher', `${EXPECT_ERROR}|${CODED_TYPE_IGNORE}`, [...typed, ...NOT_SOURCE], 'In a type test, @ts-expect-error and a coded type ignore state that the checker rejects a line: one removed checks less.', { strings: true }),
      } : {}),
      'skipped-tests': ratchet('counts', 'lower', SKIPPED, SOURCE, 'A skipped test checks nothing.', { narrow: capabilitySkips(pythonFloor), strings: true }),
      ...(hasTests ? { 'focused-tests': ratchet('counts', 'lower', FOCUSED, inTests, 'A test marked only, or an exit from a test file, leaves the other tests out of the run.', { narrow: `${UNREACHED_NARROW}|${GO_DYNAMIC_METHOD}`, strings: true }) } : {}),
      tests: ratchet('number', 'higher', TESTS, SOURCE, 'A test may be added or moved, never removed without a decision.', { rows: true, included: hasTests }),
      ...(hasTests ? { assertions: ratchet('counts', 'higher', ASSERTIONS, inTests, 'An assertion is what a test checks: one deleted, or a test emptied, checks less.', { rows: true, included: true }) } : {}),
    },
  };
}
