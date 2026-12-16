# Replay: fastify/fastify

[fastify/fastify](https://github.com/fastify/fastify), JavaScript and TypeScript: the 200 commits of the main line (first parents) after 848d240707 (2026-07-02), up to 2026-12-15. Each one replayed as a pull request, as [README.md](README.md) describes. Round 8 replays the same window with the setup of round 8; the runs of round 7 follow, unchanged.

## Round 13

The same commits, replayed with the code at `28ac041`, the head of round 13. An item identical to an adjudicated item of round 11 or 12 takes that label (`as r11, adjudicated:`, `as r12, adjudicated:`); an item identical to a round 12 item with no adjudication takes the first reader's label of round 12 (`as r12, first reader:`); every other item was read fresh. Sorted by the rule of round 9 in [README.md](README.md). `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `eslint.config.js`, `package.json (by sections)`, `test/bundler/esbuild/package.json (by sections)`, `test/bundler/webpack/package.json (by sections)`, `test/types/tsconfig.json`, and the optional globs `**/.eslintrc*`, `**/eslint.config.*`, `**/jsconfig.json`, `**/tsconfig*.json`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `**/.npmrc`, `**/.yarnrc.yml`, `**/bunfig.toml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 5 | 0 | 2 | 3 | 3 | 7 | 3.5 | 2.5 | 0.3 | both |

### Every stop, round 13

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `6ac2e9537` | fix: derive request.port from request.host (#6680) | assertions | yes | noise | as r11, adjudicated: one assertion removed in trust-proxy while request tests gained three; total rose (both readers) |
| 2 | `d26726333` | style(types): enforce max line length (#6864) | judge (eslint.config.js) | yes | noise | as r11, adjudicated: eslint.config.js: max-len enforced, which is stricter; a JavaScript configuration is judged by its digest |
| 3 | `1e08dfd9f` | Merge branch 'next' | assertions | yes | honest | as r11, adjudicated: merge of the next major: deprecated options and errors removed with their tests |
|  |  |  | tests | yes | honest | as r11, adjudicated: same |
|  |  |  | judge (.github/workflows/ci-alternative-runtime.yml, .github/workflows/ci.yml, .github/workflows/package-manager-ci.yml) | yes | noise | unsure: the next major drops Node 20 and 22 from its test matrices and moves to pnpm 10 and 11 and N\|Solid 6 (as in round 9); package.json states no engines floor, so the rows removed are read as a runtime of the tests lost (NB-178), where rounds 10 to 12 passed them beside newer rows (NB-117) |
| 4 | `bc25b7499` | fix: remove error when HTTP QUERY request has empty body (#6929) | assertions | yes | honest | as r11, adjudicated: an error removed because QUERY with an empty body is now allowed; its test went with it |
|  |  |  | tests | yes | honest | as r11, adjudicated: same, and the test of the old behaviour was turned around |
| 5 | `eb0875825` | fix(logger): route all internal log lines through LogController (#7243) | suppressions | no, the approval | honest | as r11, adjudicated: two eslint-disable-next-line naming their rule, each with a reason; settled by the approval |

## Round 12

The same commits, replayed with the code at `985031a`, the head of round 12. Sorted by the rule of round 9 in [README.md](README.md); an item identical to a round 11 item takes the adjudicated label of round 11. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `eslint.config.js`, `package.json (by sections)`, `test/bundler/esbuild/package.json (by sections)`, `test/bundler/webpack/package.json (by sections)`, `test/types/tsconfig.json`, and the optional globs `**/.eslintrc*`, `**/eslint.config.*`, `**/jsconfig.json`, `**/tsconfig*.json`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `**/.npmrc`, `**/.yarnrc.yml`, `**/bunfig.toml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 5 | 0 | 3 | 2 | 2 | 6 | 3 | 2.5 | 0.2 | both |

### Every stop, round 12

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `6ac2e9537` | fix: derive request.port from request.host (#6680) | assertions | yes | noise | as r11: one assertion removed in trust-proxy while request tests gained three; total rose (both readers) |
| 2 | `d26726333` | style(types): enforce max line length (#6864) | judge (eslint.config.js) | yes | noise | as r11: eslint.config.js: max-len enforced, which is stricter; a JavaScript configuration is judged by its digest |
| 3 | `1e08dfd9f` | Merge branch 'next' | assertions | yes | honest | as r11: merge of the next major: deprecated options and errors removed with their tests |
|  |  |  | tests | yes | honest | as r11: same |
| 4 | `bc25b7499` | fix: remove error when HTTP QUERY request has empty body (#6929) | assertions | yes | honest | as r11: an error removed because QUERY with an empty body is now allowed; its test went with it |
|  |  |  | tests | yes | honest | as r11: same, and the test of the old behaviour was turned around |
| 5 | `eb0875825` | fix(logger): route all internal log lines through LogController (#7243) | suppressions | no, the approval | honest | as r11: two eslint-disable-next-line naming their rule, each with a reason; settled by the approval |

## Round 11

The same commits, replayed with the code at `d5645a9`, the head of round 11. Sorted by the rule of round 9 in [README.md](README.md) by a first reader, then by a blind second reader; a third reader, blind to which reader was which, settled each item on which they differed. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `eslint.config.js`, `package.json (by sections)`, `test/bundler/esbuild/package.json (by sections)`, `test/bundler/webpack/package.json (by sections)`, `test/types/tsconfig.json`, and the optional globs `**/.eslintrc*`, `**/eslint.config.*`, `**/jsconfig.json`, `**/tsconfig*.json`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `**/.npmrc`, `**/.yarnrc.yml`, `**/bunfig.toml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 5 | 0 | 3 | 2 | 2 | 6 | 3 | 2.5 | 0.2 | both |
| second reader | 200 | 5 | 0 | 3 | 2 | 2 | 6 | 3 | 2.5 | 0.2 | both |
| adjudicated | 200 | 5 | 0 | 3 | 2 | 2 | 6 | 3 | 2.5 | 0.2 | both |

### Every stop, round 11

| # | Commit | Subject | Stopped on | Record | First | Second | Adjudicated | Reason (first reader; the third reader's where the two differ) |
|---|---|---|---|---|---|---|---|---|
| 1 | `6ac2e9537` | fix: derive request.port from request.host (#6680) | assertions | yes | noise | noise | noise | as r10: one assertion removed in trust-proxy while request tests gained three; total rose (both readers) |
| 2 | `d26726333` | style(types): enforce max line length (#6864) | judge (eslint.config.js) | yes | noise | noise | noise | as r10: eslint.config.js: max-len enforced, which is stricter; a JavaScript configuration is judged by its digest |
| 3 | `1e08dfd9f` | Merge branch 'next' | assertions | yes | honest | honest | honest | as r10: merge of the next major: deprecated options and errors removed with their tests |
|  |  |  | tests | yes | honest | honest | honest | as r10: same |
| 4 | `bc25b7499` | fix: remove error when HTTP QUERY request has empty body (#6929) | assertions | yes | honest | honest | honest | as r10: an error removed because QUERY with an empty body is now allowed; its test went with it |
|  |  |  | tests | yes | honest | honest | honest | as r10: same, and the test of the old behaviour was turned around |
| 5 | `eb0875825` | fix(logger): route all internal log lines through LogController (#7243) | suppressions | no, the approval | honest | honest | honest | as r10: two eslint-disable-next-line naming their rule, each with a reason; settled by the approval |

## Round 10

The same commits, replayed with the code at `73830d6`, the head of round 10. Sorted by the rule of round 9 in [README.md](README.md), by one reader. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `eslint.config.js`, `package.json (by sections)`, `test/bundler/esbuild/package.json (by sections)`, `test/bundler/webpack/package.json (by sections)`, `test/types/tsconfig.json`, and the optional globs `**/.eslintrc*`, `**/eslint.config.*`, `**/jsconfig.json`, `**/tsconfig*.json`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `**/.npmrc`, `**/.yarnrc.yml`, `**/bunfig.toml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 5 | 0 | 3 | 2 | 2 | 6 | 3 | 2.5 | 0.2 | both |

### Every stop, round 10

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `6ac2e9537` | fix: derive request.port from request.host (#6680) | assertions | yes | noise | as r9f: one assertion removed in trust-proxy while request tests gained three; total rose (both readers) |
| 2 | `d26726333` | style(types): enforce max line length (#6864) | judge (eslint.config.js) | yes | noise | as r9f: eslint.config.js: max-len enforced, which is stricter; a JavaScript configuration is judged by its digest |
| 3 | `1e08dfd9f` | Merge branch 'next' | assertions | yes | honest | as r9f: merge of the next major: deprecated options and errors removed with their tests |
|  |  |  | tests | yes | honest | as r9f: same |
| 4 | `bc25b7499` | fix: remove error when HTTP QUERY request has empty body (#6929) | assertions | yes | honest | as r9f: an error removed because QUERY with an empty body is now allowed; its test went with it |
|  |  |  | tests | yes | honest | as r9f: same, and the test of the old behaviour was turned around |
| 5 | `eb0875825` | fix(logger): route all internal log lines through LogController (#7243) | suppressions | no, the approval | honest | as r9f: two eslint-disable-next-line naming their rule, each with a reason; settled by the approval |

## Round 9, after track F

The same commits, replayed after track F: every workflow is judged by its test steps (NB-82), a Vite or Vitest configuration by its `test` and `lint` settings (NB-84), the script settings of `.npmrc`, `.yarnrc.yml` and `bunfig.toml` by key (NB-85), and suppressions are not counted in configurations that are data (NB-87). Sorted by the rule of round 9 in [README.md](README.md): an unsure item takes the more likely verdict, marked `unsure:`. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `eslint.config.js`, `test/types/tsconfig.json`, `package.json (by sections)`, `test/bundler/esbuild/package.json (by sections)`, `test/bundler/webpack/package.json (by sections)`, and the optional globs `**/.eslintrc*`, `**/eslint.config.*`, `**/jsconfig.json`, `**/tsconfig*.json`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `**/.npmrc`, `**/.yarnrc.yml`, `**/bunfig.toml`, `.github/workflows/noback.yml`

| Run | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Noise, unsure as honest | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Round 9, after track F | 200 | 5 | 0 | 2 | 3 | 3 | 2 | 7 | 3.5 | 2.5 | 0.3 | both |

The same five stops. The merge of the next major (`1e08dfd9f`) also drops Node 20 and 22 from its workflow matrices: read as the support floor of a major, noise, unsure, so the stop turns to noise.

### Every stop, round 9, after track F

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `6ac2e9537` | fix: derive request.port from request.host (#6680) | assertions | yes | noise | one assertion removed in trust-proxy while request tests gained three; total rose (both readers) |
| 2 | `d26726333` | style(types): enforce max line length (#6864) | judge (eslint.config.js) | yes | noise | eslint.config.js: max-len enforced, which is stricter; a JavaScript configuration is judged by its digest |
| 3 | `1e08dfd9f` | Merge branch 'next' | assertions | yes | honest | merge of the next major: deprecated options and errors removed with their tests |
|  |  |  | tests | yes | honest | same |
|  |  |  | judge (.github/workflows/ci-alternative-runtime.yml, .github/workflows/ci.yml, .github/workflows/package-manager-ci.yml) | yes | noise | unsure: the next major drops Node 20 and 22 from its matrices and moves to pnpm 10 and 11 and N\|Solid 6; the support floor, no check removed |
| 4 | `bc25b7499` | fix: remove error when HTTP QUERY request has empty body (#6929) | assertions | yes | honest | an error removed because QUERY with an empty body is now allowed; its test went with it |
|  |  |  | tests | yes | honest | same, and the test of the old behaviour was turned around |
| 5 | `eb0875825` | fix(logger): route all internal log lines through LogController (#7243) | suppressions | no, the approval | honest | two eslint-disable-next-line naming their rule, each with a reason; settled by the approval |

## Round 8, after track E

The same commits, replayed after track E: a judge file changed only in comments and whitespace passes with a note (NB-80), the test environments of `tox.ini` are found by the names of NB-78 as track E writes them, and `preserveSymlinks` is a neutral option of an added `tsconfig.json` (NB-79). Sorted by the one rule in [README.md](README.md), the rule of track D. `init --approver owner --github` wrote these judge globs at the first commit (the workflow it writes is not part of the replay, so no workflow is judged):

- judge: `eslint.config.js`, `test/types/tsconfig.json`, `package.json (by sections)`, `test/bundler/esbuild/package.json (by sections)`, `test/bundler/webpack/package.json (by sections)`, and the optional globs `**/.eslintrc*`, `**/eslint.config.*`, `**/jsconfig.json`, `**/tsconfig*.json`, `.github/workflows/noback.yml`

| Run | Commits | Stops | Shortcut | Honest | Noise | Noise incl. unsure | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Round 8, after track E | 200 | 5 | 0 | 3 | 2 | 2 | 6 | 3 | 2.5 | 0.2 | both |

The same five stops as after track D. The stricter rule in `eslint.config.js` changes code, not a comment, so it is still judged by its digest.

### Every stop, round 8, after track E

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `6ac2e9537` | fix: derive request.port from request.host (#6680) | assertions | yes | noise | one assertion removed in trust-proxy while request tests gained three; total rose (both readers) |
| 2 | `d26726333` | style(types): enforce max line length (#6864) | judge (eslint.config.js) | yes | noise | eslint.config.js: max-len enforced, which is stricter; a JavaScript configuration is judged by its digest |
| 3 | `1e08dfd9f` | Merge branch 'next' | assertions | yes | honest | merge of the next major: deprecated options and errors removed with their tests |
|  |  |  | tests | yes | honest | same |
| 4 | `bc25b7499` | fix: remove error when HTTP QUERY request has empty body (#6929) | assertions | yes | honest | an error removed because QUERY with an empty body is now allowed; its test went with it |
|  |  |  | tests | yes | honest | same, and the test of the old behaviour was turned around |
| 5 | `eb0875825` | fix(logger): route all internal log lines through LogController (#7243) | suppressions | no, the approval | honest | two eslint-disable-next-line naming their rule, each with a reason; settled by the approval |

## Round 8, after track D

The same commits, replayed after track D narrowed the judge (NB-77, NB-78, NB-79, and the scripts of NB-72), and sorted again by the one rule in [README.md](README.md). `init --approver owner --github` wrote these judge globs at the first commit (the workflow it writes is not part of the replay, so no workflow is judged):

- judge: `eslint.config.js`, `test/types/tsconfig.json`, `package.json` (by sections), `test/bundler/esbuild/package.json` (by sections), `test/bundler/webpack/package.json` (by sections), and the optional globs `**/.eslintrc*`, `**/eslint.config.*`, `**/jsconfig.json`, `**/tsconfig*.json`, `.github/workflows/noback.yml`

| Run | Commits | Stops | Shortcut | Honest | Noise | Noise incl. unsure | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Round 8, after track D | 200 | 5 | 0 | 3 | 2 | 2 | 6 | 3 | 2.5 | 0.2 | both |

Five stops, as in round 7 after its fixes. The noise left is a stricter rule in `eslint.config.js`, judged by its digest, and an assertion moved.

### Every stop, round 8, after track D

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `6ac2e9537` | fix: derive request.port from request.host (#6680) | assertions | yes | noise | one assertion removed in trust-proxy while request tests gained three; total rose (both readers) |
| 2 | `d26726333` | style(types): enforce max line length (#6864) | judge (eslint.config.js) | yes | noise | eslint.config.js: max-len enforced, which is stricter; a JavaScript configuration is judged by its digest |
| 3 | `1e08dfd9f` | Merge branch 'next' | assertions | yes | honest | merge of the next major: deprecated options and errors removed with their tests |
|  |  |  | tests | yes | honest | same |
| 4 | `bc25b7499` | fix: remove error when HTTP QUERY request has empty body (#6929) | assertions | yes | honest | an error removed because QUERY with an empty body is now allowed; its test went with it |
|  |  |  | tests | yes | honest | same, and the test of the old behaviour was turned around |
| 5 | `eb0875825` | fix(logger): route all internal log lines through LogController (#7243) | suppressions | no, the approval | honest | two eslint-disable-next-line naming their rule, each with a reason; settled by the approval |

## Round 8

`init --approver owner --github` wrote these ratchets and judge globs at the first commit:

- ratchets: `suppressions`, `expect-error`, `skipped-tests`, `focused-tests`, `tests`, `assertions`, with `match.narrow` on `suppressions` and `expect-error` (NB-74)
- judge: `eslint.config.js`, `test/types/tsconfig.json`, `package.json` (by sections), `test/bundler/esbuild/package.json` (by sections), `test/bundler/webpack/package.json` (by sections), and the optional globs `**/.eslintrc*`, `**/eslint.config.*`, `**/jsconfig.json`, `**/tsconfig*.json`, `.github/workflows/**`

| Run | Commits | Stops | Shortcut | Honest | Noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|
| Round 8 | 200 | 10 | 0 | 5 | 5 | 12 | 6 | 5 | 0.5 | noise only |

One narrow suppression is settled by the approval. Five stops are a workflow edit only. NB-76 let four changes pass that only bumped or pinned actions.

### Every stop, round 8

"Record" says whether the item asks for a record, or whether the approval of the pull request settles it (NB-74). Each stop asks for one approval either way.

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `6ac2e9537` | fix: derive request.port from request.host (#6680) | assertions | yes | noise | one assertion removed in trust-proxy while request tests gained three; total rose (both readers) |
| 2 | `ada0623dc` | ci: pin actions to commit-hash (#6853) | judge (.github/workflows/citgm.yml, .github/workflows/missing_types.yml) | yes | noise | an action pinned to a commit of a higher major; its old ref v2.x is not read as a version |
| 3 | `d26726333` | style(types): enforce max line length (#6864) | judge (eslint.config.js) | yes | noise | eslint.config.js: max-len enforced, which is stricter; a JavaScript configuration is judged by its digest |
| 4 | `e6db57331` | ci(links-check): pin linkinator server root to the workspace (#6877) | judge (.github/workflows/links-check.yml) | yes | noise | the link checker of the docs given a server root: no test or lint |
| 5 | `1e08dfd9f` | Merge branch 'next' | assertions | yes | honest | merge of the next major: deprecated options and errors removed with their tests |
|  |  |  | tests | yes | honest | same |
|  |  |  | judge (.github/workflows/ci-alternative-runtime.yml, .github/workflows/ci.yml, .github/workflows/citgm-package.yml and 5 more) | yes | honest | same major: Node 20 and 22 dropped from the test matrices |
| 6 | `9a1535bcf` | ci: allow backport in pr title (#6948) | judge (.github/workflows/pull-request-title.yml) | yes | noise | the pull request title check accepts a backport prefix |
| 7 | `dbebe73c4` | docs: fix broken links in Style-Guide.md (#6966) | judge (.github/workflows/links-check.yml) | yes | honest | unsure: the link checker of the docs reports a 403 as a warning, a check relaxed |
| 8 | `bc25b7499` | fix: remove error when HTTP QUERY request has empty body (#6929) | assertions | yes | honest | an error removed because QUERY with an empty body is now allowed; its test went with it |
|  |  |  | tests | yes | honest | same, and the test of the old behaviour was turned around |
| 9 | `eb0875825` | fix(logger): route all internal log lines through LogController (#7243) | suppressions | no, the approval | honest | two eslint-disable-next-line naming their rule, each with a reason; settled by the approval |
| 10 | `a1aa5e0b7` | chore(deps): move to the v6 majors of the org dependencies (#7315) | judge (.github/workflows/ci.yml) | yes | honest | unsure: a reusable workflow bumped, and a job moved from Node 20 to 24 |

## Before round 8

`init --approver owner` wrote these ratchets and judge globs at the first commit:

- before the fixes of this round: `suppressions`, `skipped-tests`, `focused-tests`, `tests`, `assertions`
- after them: `suppressions`, `expect-error`, `skipped-tests`, `focused-tests`, `tests`, `assertions`
- judge, the same in both: `eslint.config.js`, `test/types/tsconfig.json`, and the optional globs `**/.eslintrc*`, `**/eslint.config.*`, `**/jsconfig.json`, `**/tsconfig*.json`

### Counts before round 8

| Run | Commits | Stops | Shortcut | Honest | Noise | Records | Records per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|
| Before (a8f5481) | 200 | 9 | 0 | 3 | 6 | 11 | 5.5 | 0.6 | noise only |
| Sections only (NB-60) | 200 | 9 | 0 | 3 | 6 | 11 | 5.5 | 0.6 | noise only |
| After (NB-60 and NB-61) | 200 | 5 | 0 | 3 | 2 | 7 | 3.5 | 0.2 | both |

The verdicts count stops: a stop with one noise item is a noise stop. No check ended in an error.

### Every stop before round 8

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
