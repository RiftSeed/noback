# Replay: colinhacks/zod

[colinhacks/zod](https://github.com/colinhacks/zod), TypeScript: the 200 commits of the main line (first parents) after fb3af01f76 (2026-08-28), up to 2026-12-14. Each one replayed as a pull request, as [README.md](README.md) describes.

`init --approver owner` wrote these ratchets and judge globs at the first commit:

- before the fixes of this round: `suppressions`, `skipped-tests`, `focused-tests`, `tests`, `assertions`
- after them: `suppressions`, `expect-error`, `skipped-tests`, `focused-tests`, `tests`, `assertions`
- judge, the same in both: 26 configuration files by path, and the optional globs `**/biome.json*`, `**/jsconfig.json`, `**/tsconfig*.json`, `**/vitest.config.*`, `**/vitest.workspace.*`

## Counts

| Run | Commits | Stops | Shortcut | Honest | Noise | Records | Records per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|
| Before (a8f5481) | 200 | 22 | 0 | 5 | 17 | 28 | 14 | 1.7 | neither |
| Sections only (NB-60) | 200 | 22 | 0 | 5 | 17 | 28 | 14 | 1.7 | neither |
| After (NB-60 and NB-61) | 200 | 14 | 0 | 6 | 8 | 19 | 9.5 | 0.8 | noise only |

The verdicts count stops: a stop with one noise item is a noise stop. No check ended in an error.

## Every stop

Numbered as in the run before the fixes. "After" says what the run with both fixes still stopped on that commit.

| # | Commit | Subject | Stopped on | Verdict | Reason | After |
|---|---|---|---|---|---|---|
| 1 | `8ce9e8d56` | feat(mini): publish Zod Mini as the standalone @zod/mini package (#6491) | judge | noise | new package: its tsconfig and vitest config, and a fixture include list grown | stopped |
| 2 | `5ff956650` | Stop re-exporting the compile internals from zod/v4/core (#6511) | judge | noise | biome.jsonc: two tool directories added to the ignore list; unsure whether they hold source | stopped |
| 3 | `a6b493907` | Mark the compile internals @internal instead of hiding them (#6518) | assertions | honest | internals now marked @internal instead of hidden: the test that they stay hidden went | stopped |
|  |  |  | tests | honest | same | stopped |
| 4 | `a2a019a57` | Accept enum-typed targets in z.toZod (#6528) | suppressions | noise | @ts-expect-error as a negative type test in a type-test file | passes |
| 5 | `68a609ac9` | Widen literal inputs in property check types (#6520) | suppressions | noise | @ts-expect-error as a negative type test in a type-test file | passes |
| 6 | `2ec972ecc` | refactor: collapse toZod's enum leaf normalizer to a dummy union (#6533) | suppressions | noise | @ts-expect-error as a negative type test in a type-test file | passes |
| 7 | `69f2a7ff2` | Collapse toZod's normalizer and move its docs to the API reference (#6539) | suppressions | noise | @ts-expect-error as a negative type test in a type-test file | passes |
| 8 | `51caf0103` | refactor: collapse cachedInternal back into cached (#6540) | assertions | honest | a second variant of cached() removed: its parametrized copy of the tests went | stopped |
|  |  |  | tests | honest | same | stopped |
| 9 | `6f0483671` | fix(v4): derive JSON Schema constraints by folding checks in the converter (#6554) | assertions | noise | one mini test file lost assertions while three classic ones gained; total rose | stopped |
| 10 | `213ee75d2` | feat(compile): add z.withParser for externally generated parsers (#6575) | suppressions | noise | @ts-expect-error as a negative type test in a type-test file | passes |
| 11 | `413cce9a8` | fix(v4): make z.properties() a check again (#6594) | assertions | honest | z.properties became a check again: the tests of it as a schema went | stopped |
|  |  |  | suppressions | noise | @ts-expect-error as a negative type test in a type-test file | passes |
|  |  |  | tests | honest | same | stopped |
| 12 | `ad32d7512` | perf: reduce validation and schema allocation overhead (#6588) | suppressions | noise | a @ts-ignore removed in source, @ts-expect-error negative type tests added | passes |
| 13 | `56222cd15` | feat(instanceof): key the .properties() shape off the instance type (#6600) | suppressions | noise | @ts-expect-error as a negative type test in a type-test file | passes |
| 14 | `ca0229a40` | Revert "feat: add z.currencyCode() over a vendored ISO 4217 list, refreshed weekly by CI ( | assertions | honest | revert of a feature with its tests | stopped |
|  |  |  | tests | honest | same | stopped |
| 15 | `33494f3a1` | test(v4): count intersection key scans instead of timing them (#6704) | assertions | noise | a timing test rewritten to count scans, two assertions fewer | stopped |
| 16 | `6be58242b` | perf(v4): stop materializing internal namespaces in bundles (#6811) | assertions | noise | an assertion moved out of bundle-size into a new namespace-leak test; total rose | stopped |
| 17 | `a17d6403e` | fix(v4): remove the 100-issue cap on replayed issues (#6810) | assertions | honest | a cap on replayed issues removed, so the assertions about it went | stopped |
| 18 | `9120e9778` | perf(v4): compile an object's fast path on its third parse, from smaller code (#6819) | judge | noise | vitest.config.ts: one more test project, which is stricter | stopped |
| 19 | `55a0f6fbc` | perf(v4): add a non-enumerable issues to a failed safeParse and build its error through a  | assertions | noise | one assertion rewritten in compile.test, five added in error.test; total rose | stopped |
| 20 | `654755414` | feat(v4): let the error formatters take a failed safeParse result (#6826) | suppressions | noise | @ts-expect-error as a negative type test in a type-test file | passes |
| 21 | `4e12d5931` | fix(v4): apply a compiled default when a check rewrites the value to undefined (#6829) | assertions | noise | a helper with assertions inlined into one expect; unsure, counted as noise | stopped |
| 22 | `410dd2641` | revert(v4): report each union option's full issue list again, undoing #6772 (#6832) | assertions | honest | revert of an earlier change with its tests, as the message says | stopped |
|  |  |  | tests | honest | same | stopped |
