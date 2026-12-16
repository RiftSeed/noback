// NB-250 to NB-253: what a line of a test file says, read by itself. Round 15, track T. 16 Dec 2026, replay of
// round 15 on six projects Noback had never seen: 31 of 88 noise items were a lint disable that names its
// rules, added in a test file for a construct the test needs (an await in a loop that runs requests in
// order, an empty callback, a non-Error thrown on purpose), and 12 more were a `@ts-expect-error` in a test.
// A test file ships no code: a style or async rule silenced there hides nothing a user runs. What a rule of a
// test-quality plugin guards (a focused or skipped test, an assertion that checks nothing) is what the
// ratchets protect, so such a disable keeps its stop.
import { posix } from 'node:path';
import { compileGlob } from './glob.mjs';
import { DEFAULT_TEST_GLOBS, TYPE_TEST_GLOBS } from './starter.mjs';

// NB-250: a test file is one the starter's test globs reach (NB-54, NB-156), or a type test (NB-172).
const TEST_MATCHERS = [...DEFAULT_TEST_GLOBS, ...TYPE_TEST_GLOBS].map(compileGlob);
export const isTestFile = (path) => TEST_MATCHERS.some((matcher) => matcher.test(path));

// NB-251: the plugins whose rules guard the tests themselves. ESLint rules by their plugin; ruff and flake8
// codes of flake8-pytest-style (`PT`), `assert False` (B011), a comparison that does nothing (B015), an
// assertion on a tuple or a string (F631, PLW0129); pylint messages on assertions, unittest or pytest; Biome's
// rules of tests; golangci-lint's linters of tests.
const TEST_PLUGINS = /^@?(?:jest|vitest|mocha|ava|playwright|testing-library|jest-dom|jest-extended|jest-formatting|no-only-tests|chai-friendly|chai-expect|cypress|jasmine|qunit)(?:\/|$)/;
const TEST_CODES = /^(?:PT\d+|B011|B015|F631|PLW0129)$/;
const TEST_PYLINT = /assert|unittest|pytest|^(?:W0199|W0129|W1503|[CEFRW]64\d\d)$/;
const TEST_BIOME = /\/(?:noFocusedTests|noSkippedTests|noDoneCallback|noExportsInTest|noDuplicateTestHooks|noExcessiveNestedTestSuites|noMisplacedAssertion)$/;
const TEST_GOLANGCI = /^(?:testifylint|thelper|tparallel|paralleltest|testpackage|usetesting|ginkgolinter)$/;

// A type-checker marker on the line: not a lint disable, and not read here.
const TYPE_MARKER = /@ts-|#\s*type:\s*ignore|#\s*(?:pyright|mypy):|#[ \t]*pragma\b/i;
const CODE_BEFORE = /^[ \t]*[^\s#/*]/;
// How many lines a disable and enable pair of ESLint may span.
export const BLOCK_REACH = 10;

const split = (text) => text.split(/[\s,]+/).map((rule) => rule.trim()).filter((rule) => rule !== '');
const named = (rules, isTestRule) => rules.length > 0 && rules.every((rule) => /^[@\w][\w@/.-]*$/.test(rule)) && !rules.some(isTestRule);
// The rules an ESLint directive names, before its `--` description and the end of its comment.
const eslintRules = (text) => split(text.replace(/(?:^|\s)--(?:\s[\s\S]*)?$/, '').replace(/\*\/[\s\S]*$|-->[\s\S]*$/, ''));

// The directives a line may hold, each a reader that returns true (narrow, no test rule), false (a test rule
// or a wide form), or null (not this directive).
const READERS = [
  (line, after) => {
    const found = /(?:\/\/|\/\*+|<!--)[ \t]*eslint-disable(-next-line|-line)?(?![\w-])([^\n]*)$/.exec(line);
    if (found === null) return null;
    const rules = eslintRules(found[2]);
    if (!named(rules, (rule) => TEST_PLUGINS.test(rule))) return false;
    if (found[1] !== undefined) return true;
    // NB-252: a block disable that names its rules, closed by an enable within BLOCK_REACH lines.
    return after.slice(0, BLOCK_REACH).some((next) => {
      const enable = /(?:\/\/|\/\*+)[ \t]*eslint-enable(?![\w-])([^\n]*)$/.exec(next);
      if (enable === null) return false;
      const closed = eslintRules(enable[1]);
      return closed.length === 0 || rules.every((rule) => closed.includes(rule));
    });
  },
  (line) => {
    const found = /(?:\/\/|\/\*)[/*]{0,4}[ \t]*biome-ignore(?:-all|-start|-end)?([ \t]+[^:\n]*)?/.exec(line);
    if (found === null) return null;
    const rules = split(found[1] ?? '');
    return /biome-ignore[ \t]/.test(found[0]) && rules.every((rule) => /^lint\/\w+\/\w+$/.test(rule)) && named(rules, (rule) => TEST_BIOME.test(rule));
  },
  (line) => {
    const found = /(?:\/\/|\/\*)[ \t]*deno-lint-ignore(-file)?([ \t]+[^\n*]*)?/.exec(line);
    if (found === null) return null;
    return found[1] === undefined && named(split(found[2] ?? ''), () => false);
  },
  (line) => {
    const found = /#\s*(?:(?:flake8|ruff)\s*:\s*)?noqa\b\s*(:?)\s*([A-Za-z]+[0-9]+(?:[\s,]+[A-Za-z]+[0-9]+)*)?/i.exec(line);
    if (found === null) return null;
    return /^#\s*noqa/i.test(found[0]) && found[1] === ':' && named(split(found[2] ?? ''), (code) => TEST_CODES.test(code.toUpperCase()));
  },
  (line) => {
    const found = /#\s*pylint:\s*(disable-next|disable|skip-file)\b\s*=?\s*([\w-]+(?:\s*,\s*[\w-]+)*)?/.exec(line);
    if (found === null) return null;
    const scoped = found[1] === 'disable-next' || (found[1] === 'disable' && CODE_BEFORE.test(line.slice(0, found.index)));
    return scoped && named(split(found[2] ?? ''), (name) => TEST_PYLINT.test(name));
  },
  (line) => {
    const found = /\/\/\s*nolint(:[\w,-]+)?/.exec(line);
    if (found === null) return null;
    return found[1] !== undefined && CODE_BEFORE.test(line.slice(0, found.index)) && named(split(found[1].slice(1)), (linter) => TEST_GOLANGCI.test(linter));
  },
  (line) => {
    const found = /\/\/\s*lint:(file-)?ignore\s+(\w+)/.exec(line);
    if (found === null) return null;
    return found[1] === undefined;
  },
];

// NB-250: whether `line` (with the lines `after` it) is one lint disable that names its rules, scoped to one
// line or to a block closed within reach, none of them a rule of a test-quality plugin, with no
// type-checker marker beside it.
export function isNarrowTestLint(line, after = []) {
  if (TYPE_MARKER.test(line)) return false;
  const verdicts = READERS.map((read) => read(line, after)).filter((verdict) => verdict !== null);
  return verdicts.length === 1 && verdicts[0] === true;
}

// NB-253: a type test, by the globs of NB-172 (and tsd's `test-d/`), or by the `typecheck.include` of a
// Vitest configuration that the base holds. `folder` is the folder a folder glob reaches, or null.
const FOLDER_GLOBS = TYPE_TEST_GLOBS.filter((glob) => glob.endsWith('/**')).map(compileGlob);
const FILE_GLOBS = TYPE_TEST_GLOBS.filter((glob) => !glob.endsWith('/**')).map(compileGlob);
export function typeTestOf(path, typecheck = () => false) {
  const dirs = path.split('/').slice(0, -1).map((_, index, parts) => parts.slice(0, index + 1).join('/'));
  for (const matcher of FOLDER_GLOBS) {
    if (!matcher.test(path)) continue;
    // The folder is the shortest one under which the glob reaches every file.
    return { folder: dirs.find((dir) => matcher.test(`${dir}/-`)) ?? posix.dirname(path) };
  }
  if (FILE_GLOBS.some((matcher) => matcher.test(path)) || typecheck(path)) return { folder: null };
  return null;
}

// NB-253: a line whose only marker is `@ts-expect-error`.
const EXPECT_ERROR_ONLY = /(?:\/\/|\/\*)[/*]{0,4}[ \t]*@ts-expect-error\b/;
export const isExpectErrorOnly = (line, findings) => findings === 1 && EXPECT_ERROR_ONLY.test(line) && !/@ts-(?!expect-error)/.test(line);
