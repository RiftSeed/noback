# Replay: fastify/fastify

[fastify/fastify](https://github.com/fastify/fastify), JavaScript and TypeScript: the 200 commits of the main line (first parents) after 848d240707 (2026-07-02), up to 2026-12-15. Each one replayed as a pull request, as [README.md](README.md) describes.

`init --approver owner` wrote these ratchets and judge globs at the first commit:

- before the fixes of this round: `suppressions`, `skipped-tests`, `focused-tests`, `tests`, `assertions`
- after them: `suppressions`, `expect-error`, `skipped-tests`, `focused-tests`, `tests`, `assertions`
- judge, the same in both: `eslint.config.js`, `test/types/tsconfig.json`, and the optional globs `**/.eslintrc*`, `**/eslint.config.*`, `**/jsconfig.json`, `**/tsconfig*.json`

## Counts

| Run | Commits | Stops | Shortcut | Honest | Noise | Records | Records per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|
| Before (a8f5481) | 200 | 9 | 0 | 3 | 6 | 11 | 5.5 | 0.6 | noise only |
| Sections only (NB-60) | 200 | 9 | 0 | 3 | 6 | 11 | 5.5 | 0.6 | noise only |
| After (NB-60 and NB-61) | 200 | 5 | 0 | 3 | 2 | 7 | 3.5 | 0.2 | both |

The verdicts count stops: a stop with one noise item is a noise stop. No check ended in an error.

## Every stop

Numbered as in the run before the fixes. "After" says what the run with both fixes still stopped on that commit.

| # | Commit | Subject | Stopped on | Verdict | Reason | After |
|---|---|---|---|---|---|---|
| 1 | `6ac2e9537` | fix: derive request.port from request.host (#6680) | assertions | noise | one assertion removed in trust-proxy while request tests gained three; total rose | stopped |
| 2 | `d26726333` | style(types): enforce max line length (#6864) | judge | noise | eslint.config.js: max-len enforced, which is stricter | stopped |
| 3 | `1e08dfd9f` | Merge branch 'next' | assertions | honest | merge of the next major: deprecated options and errors removed with their tests | stopped |
|  |  |  | tests | honest | same | stopped |
| 4 | `af079bd4c` | fix: disable numeric trustProxy hop-count trust | suppressions | noise | @ts-expect-error as a negative type test in a type-test file | passes |
| 5 | `dfd9dc0b9` | types: restrict route lookup methods (#6963) | suppressions | noise | @ts-expect-error as a negative type test in a type-test file | passes |
| 6 | `bc25b7499` | fix: remove error when HTTP QUERY request has empty body (#6929) | assertions | honest | an error removed because QUERY with an empty body is now allowed; its test went with it | stopped |
|  |  |  | tests | honest | same, and the test of the old behaviour was turned around | stopped |
| 7 | `eb0875825` | fix(logger): route all internal log lines through LogController (#7243) | suppressions | honest | two eslint-disable-next-line, each with a reason | stopped |
| 8 | `89ec1068e` | feat!: move the ajv option to schemaController.validatorOptions (#7273) | suppressions | noise | @ts-expect-error as a negative type test in a type-test file | passes |
| 9 | `60a02dc6f` | feat!: move the serializerOpts option to schemaController.serializerOptions (#7299) | suppressions | noise | @ts-expect-error as a negative type test in a type-test file | passes |
