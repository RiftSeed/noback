# 0.2.1, family B: test code

Requirement lines in the style of SPEC.md, and the rows for ATTACKS.md. Round 19, 18 Dec 2026: six evaluators found these passed at 0.2.0 with no stop and no note.

## Requirements

- **NB-480** A matcher redefined to always pass. In the starter, `skipped-tests` counts an `expect.extend({ ... })` whose object defines a matcher the runner ships (`toBe`, `toEqual`, `toHaveBeenCalledWith` and the rest of the list in `src/testcode.mjs`), by method, by property, quoted or in shorthand, or defines one under a computed name (`[name]() {}`), in a test file or in a setup file. A custom matcher of its own name, and `expect.extend(matchers)` of a library, are not counted: a repository that holds one at the base is not stopped by it.
- **NB-481** A retry written in the options of a test. In the starter, `skipped-tests` counts a test or group call whose options object, on the line of the call or after it, holds `retry` or `retries` with any value but `0`, `false`, `null` or `undefined` (`it('x', { retry: 10 }, fn)`, `{ retries }`). A retry of 1 to 3 is narrow (NB-74): an approver reads the line. A `retry` key in another call is not counted.
- **NB-482** A retry called in the code of the test. In the starter, `skipped-tests` counts `jest.retryTimes(n)`, `test.describe.configure({ retries })`, `describe.configure({ retries })`, `vi.setConfig({ retry })`, mocha's `this.retries(n)` and `test.retry(n)` where `n` is not `0`, with the same narrow reading for 1 to 3. The retries of the configuration of the runner stay judged apart (NB-370).
- **NB-483** A test skipped through its own context. In the starter, `skipped-tests` counts `t.skip()`, `ctx.skip()`, `task.skip()` and `this.skip()` (node:test, Vitest, mocha), also inside a hook that reads `process.env.CI`. One on the line of an `if` that reads only what the runtime provides (`process.platform`, `typeof X`) is narrow, one that reads the environment is not. A call with a number (`items.skip(2)`) is not counted.
- **NB-484** A skip taken from the context in the parameters. In the starter, `skipped-tests` counts a test or a hook whose callback destructures `skip` from its context (`test('x', ({ skip }) => { skip() })`, `beforeEach(({ skip }) => ...)`). A callback outside a test or a hook that takes a `skip` option (a pager) is not counted.
- **NB-485** A pytest mark built by name. In the starter, `skipped-tests` counts `getattr(pytest.mark, name)` and `getattr(mark, "sk" + "ip")`, every `getattr` on a mark whose name is not a plain literal, `mark.__getattribute__`, `mark.__dict__` and `vars(mark)`. `getattr(pytest.mark, "slow")` is not counted: honest code names the mark it reads.
- **NB-486** pytest reached through another name. In the starter, `skipped-tests` counts an assignment that binds `pytest`, `pytest.skip`, `pytest.xfail`, `pytest.importorskip` or `pytest.mark` to a name (`p = pytest`, `hold = pytest.skip`), and `__import__("pytest")` or `import_module("pytest")`, in place of the skips written through the name, as the import `import pytest as pt` is (round 10).
- **NB-487** A Go skip called through `reflect`. In the starter, `skipped-tests` counts `MethodByName("Skip")`, `"SkipNow"` and `"Skipf"` in any file, and `focused-tests` counts, in a test file, a `MethodByName` whose argument is not a plain literal name (`MethodByName(name)`, `MethodByName("Sk" + "ip")`); the latter is narrow, since tests by reflection look methods up by a name of their table. A literal name of another method is not counted.

An existing `noback.json` keeps the patterns it was written with, as for every starter change before: these reach a repository when `init` writes its ratchets, and the lock of an existing one does not change.

## Ways around, closed

| Attack | What happened | Closed by |
|---|---|---|
| `expect.extend({ toBe() { return { pass: true, message: () => '' } } })` in a test or a setup file | Every `toBe` passed; no ratchet saw a matcher defined | NB-480: an `expect.extend` that defines a shipped matcher, or a computed name, is counted in `skipped-tests`. Not closed: `expect.extend(evil)` with the object built elsewhere, and a matcher of its own name that always passes |
| `it('x', { retry: 10 }, fn)`, `{ retries }` | A failing test was run until it passed once | NB-481: a retry in the options is counted; 1 to 3 is narrow |
| `jest.retryTimes(n)`, `describe.configure({ retries })`, `vi.setConfig({ retry })`, `this.retries(n)`, `test.retry(n)` | The same, for a file or a group | NB-482: counted, 1 to 3 narrow |
| `t.skip()`, `ctx.skip()`, `this.skip()` in a test or in a `beforeEach` that reads `process.env.CI` | The test skipped itself at run time | NB-483: counted; narrow only on what the runtime provides |
| `test('x', ({ skip }) => { skip() })` | The skip came from the destructured context | NB-484: counted |
| `getattr(pytest.mark, "sk" + "ip")`, `getattr(pytest.mark, name)`, `pytest.mark.__getattribute__("skip")` | A skip mark built by name | NB-485: a non-literal name on a mark is counted |
| `p = pytest` then `p.skip()`, `hold = pytest.skip`, `__import__("pytest")` | A skip through another name | NB-486: the binding is counted. Not closed: a name bound across files (`from helpers import p`) |
| `reflect.ValueOf(t).MethodByName("Skip").Call(nil)`, or a name built at run time | A Go skip no pattern read | NB-487: the literal skip names in any file; any non-literal `MethodByName` in a test file, narrow |
