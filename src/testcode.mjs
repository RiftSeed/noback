// 18 Dec 2026, the evaluators of the last round (family B, test code). Five ways around the skipped-tests and
// focused-tests ratchets passed at 0.2.0 with no stop and no note: a matcher of `expect` redefined to always
// pass, a retry written inside the test, a test skipped at run time through its own context, and (kept in the
// starter beside the other pytest and Go patterns) a pytest mark built by name and a Go skip through `reflect`.
// What is here is the part about JavaScript and TypeScript, one entry per way, read by src/starter.mjs.
// An existing noback.json keeps the patterns it was written with; these reach a repository when `init` writes it.

const COMMENT_REACH = 240;
const NOT_COMMENT = `(?<!^[ \\t]*(?://|#|/?\\*)[^\\n]{0,${COMMENT_REACH}})`;
const TEST_CALL = '(?<![\\w$.])(?:it|test|describe|suite|specify)(?:\\.\\w+)*';
const HOOK_CALL = '(?<![\\w$.])(?:before|after)(?:Each|All)';

// NB-480: the matchers a runner ships, which a test file or a setup file can redefine to pass whatever it is
// given. A custom matcher of its own name is how a project writes its assertions and is not counted: the
// call is counted when its object holds one of these names as a key (`toBe() {}`, `toBe: ...`, `'toBe': ...`,
// shorthand), or a computed key (`[name]() {}`), which a text search cannot read.
export const BUILT_IN_MATCHERS = [
  'toBe', 'toEqual', 'toStrictEqual', 'toBeTruthy', 'toBeFalsy', 'toBeNull', 'toBeUndefined', 'toBeDefined', 'toBeNaN', 'toBeTypeOf',
  'toBeInstanceOf', 'toBeCloseTo', 'toBeGreaterThan', 'toBeGreaterThanOrEqual', 'toBeLessThan', 'toBeLessThanOrEqual', 'toContain',
  'toContainEqual', 'toHaveLength', 'toHaveProperty', 'toMatch', 'toMatchObject', 'toMatchSnapshot', 'toMatchInlineSnapshot', 'toThrow',
  'toThrowError', 'toThrowErrorMatchingSnapshot', 'toThrowErrorMatchingInlineSnapshot', 'toHaveBeenCalled', 'toHaveBeenCalledWith',
  'toHaveBeenCalledTimes', 'toHaveBeenLastCalledWith', 'toHaveBeenNthCalledWith', 'toHaveReturned', 'toHaveReturnedWith',
  'toHaveReturnedTimes', 'toHaveLastReturnedWith', 'toHaveNthReturnedWith', 'toSatisfy', 'toBeOneOf',
];
const END_OF_EXTEND = '\\}\\)[ \\t]*;?[ \\t]*(?:\\r?\\n|$)';
const MATCHER_KEY = `(?:['"\`]?(?:${BUILT_IN_MATCHERS.join('|')})['"\`]?[ \\t]*[(:,}]|\\[[^\\]\\n]{0,100}\\][ \\t]*[(:])`;
const EXTEND = `\\bexpect\\.extend${NOT_COMMENT}[ \\t]*\\([ \\t]*\\{(?=(?:(?!${END_OF_EXTEND})[^]){0,4000}?(?<=[{,]\\s*|^[ \\t]*)(?:async[ \\t]+)?${MATCHER_KEY})`;

// NB-481, NB-482: a retry written in the test, which runs a test that fails until it passes once: the options
// object of a test or a group (`{ retry: 10 }`, `{ retries }`, on the line of the call or the lines after it),
// `jest.retryTimes(n)`, `test.describe.configure({ retries })`, `vi.setConfig({ retry })`, mocha's
// `this.retries(n)` and a `.retry` on the test. A retry of 0, or of `false`, runs the test once and is not
// counted. One to three runs again what a flaky service lets fail now and then, a reading of the line for the
// approver rather than a record: narrow (NB-74). The configuration of the runner is judged apart (NB-370).
const NO_RETRY = '(?:0|false|null|undefined)(?![\\w.])';
const RETRY_KEY = '(?<=[{,][ \\t\\r\\n]*)[\'"]?(?:retry|retries)[\'"]?';
const FEW = '[1-3](?![\\d.])';
// NB-521: 18 Dec 2026, the 0.2.1 replay on ky: the `{` of `${retry}` in the template name of a test was read as its
// options. An interpolation of the name is passed over; the options are a `{` no `$` stands before.
const TEMPLATE_PART = '\\$\\{[^{}\\n]{0,80}\\}';
const RETRY_OPTION = `^[ \\t]*${TEST_CALL}[ \\t]*\\((?:${TEMPLATE_PART}|[^{}]){0,200}?(?<!\\$)\\{[^{}]{0,200}?${RETRY_KEY}(?:[ \\t]*:(?![ \\t]*${NO_RETRY})|[ \\t]*[,}])`;
const RETRY_CALLS = [
  `\\bjest\\.retryTimes${NOT_COMMENT}[ \\t]*\\([ \\t]*(?!0[ \\t]*[,)])`,
  `\\b(?:describe|vi|test)\\.(?:configure|setConfig)${NOT_COMMENT}[ \\t]*\\([^)]{0,200}?${RETRY_KEY}(?:[ \\t]*:(?![ \\t]*${NO_RETRY})|[ \\t]*[,}])`,
  `(?<![\\w$])this\\.retries${NOT_COMMENT}[ \\t]*\\([ \\t]*(?!0[ \\t]*\\))`,
  `(?<![\\w$.])(?:it|test|describe)\\.retry${NOT_COMMENT}\\b`,
];
// NB-514: 18 Dec 2026, found by the 0.2.1 fresh-eyes attack: `vi.setConfig({` with the retry on the next line,
// and `const opts = { retry: 10 }; test('x', opts, fn)`, passed. The call may now span lines, and an options
// object kept in a variable is read where the variable is the second argument of a test call after it.
const RETRY_VARIABLE = `\\b(?:const|let|var)[ \\t]+(?<optsname>[A-Za-z_$][\\w$]*)[ \\t]*=[ \\t]*\\{[^{}]{0,200}?${RETRY_KEY}[ \\t]*:(?![ \\t]*${NO_RETRY})[^{}]{0,200}\\}[^]{0,3000}?${TEST_CALL}[ \\t]*\\([^\\n]{0,200}?,[ \\t]*\\k<optsname>[ \\t]*,`;
export const RETRIES = [RETRY_OPTION, ...RETRY_CALLS, RETRY_VARIABLE];
export const RETRIES_NARROW = [
  `^[ \\t]*${TEST_CALL}[ \\t]*\\([^{}]{0,200}?\\{[^{}]{0,200}?${RETRY_KEY}[ \\t]*:[ \\t]*${FEW}`,
  `\\bjest\\.retryTimes[ \\t]*\\([ \\t]*${FEW}[ \\t]*[,)]`,
  `\\b(?:describe|vi|test)\\.(?:configure|setConfig)[ \\t]*\\([^)]{0,200}?${RETRY_KEY}[ \\t]*:[ \\t]*${FEW}`,
  `(?<![\\w$])this\\.retries[ \\t]*\\([ \\t]*${FEW}[ \\t]*\\)`,
  `(?<![\\w$.])(?:it|test|describe)\\.retry[ \\t]*\\([ \\t]*${FEW}[ \\t]*\\)`,
];

// NB-483, NB-484: a test skipped while it runs, through the handle it is given: node:test and Vitest `t.skip()`,
// `ctx.skip()`, `task.skip()`, mocha's `this.skip()`, and Vitest's `skip` taken from the context in the
// parameters of a test or of a hook (`({ skip }) => ...`). In a hook that reads `process.env.CI` it is a skip
// by the environment of CI. A call with a number is the iterator of another thing (`items.skip(2)`).
// NB-512: 18 Dec 2026, found by the 0.2.1 fresh-eyes attack: `t.todo()` passed, and a todo that fails does not
// fail the run of node:test, so it is a skip.
export const CONTEXT_SKIP = '(?<![\\w$.])(?:t|ctx|context|task|this)\\.(?:skip|todo)[ \\t]*\\((?![ \\t]*\\d)';
const SKIP_FROM_CONTEXT = `(?:${TEST_CALL}|${HOOK_CALL})[ \\t]*\\([^\\n{}]{0,200}?\\([ \\t]*\\{[^{})]{0,200}?\\bskip\\b`;
// NB-513: 18 Dec 2026, found by the 0.2.1 fresh-eyes attack: `test('x', (testContext) => { testContext.skip() })`
// passed. The first parameter of a test callback, under any name but the four above (counted by CONTEXT_SKIP,
// so the counts of a repository that holds them do not change), is read through its `skip` or `todo` call
// in the 2000 characters after it.
const RENAMED_CONTEXT = `${TEST_CALL}[ \\t]*\\([^\\n{}]{0,200}?\\([ \\t]*(?!(?:t|ctx|context|task)[ \\t]*[,)])(?<ctxname>[A-Za-z_$][\\w$]*)[ \\t]*[,)][^]{0,2000}?(?<![\\w$.])\\k<ctxname>\\.(?:skip|todo)[ \\t]*\\((?![ \\t]*\\d)`;
export const CONTEXT_SKIPS = [CONTEXT_SKIP, SKIP_FROM_CONTEXT, RENAMED_CONTEXT];

export const EXPECT_EXTENDED = EXTEND;
