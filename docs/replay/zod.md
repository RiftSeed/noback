# Replay: colinhacks/zod

[colinhacks/zod](https://github.com/colinhacks/zod), TypeScript: the 200 commits of the main line (first parents) after fb3af01f76 (2026-08-28), up to 2026-12-14. Each one replayed as a pull request, as [README.md](README.md) describes. Round 8 replays the same window with the setup of round 8; the runs of round 7 follow, unchanged.

## Round 13

The same commits, replayed with the code at `28ac041`, the head of round 13. An item identical to an adjudicated item of round 11 or 12 takes that label (`as r11, adjudicated:`, `as r12, adjudicated:`); an item identical to a round 12 item with no adjudication takes the first reader's label of round 12 (`as r12, first reader:`); every other item was read fresh. Sorted by the rule of round 9 in [README.md](README.md). `init --approver owner --github` wrote these judge globs at the first commit:

- judge: 29 configuration files by path, and the optional globs `**/biome.json*`, `**/jsconfig.json`, `**/tsconfig*.json`, `**/vite.config.*`, `**/vitest.config.*`, `**/vitest.workspace.*`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `**/.npmrc`, `**/.yarnrc.yml`, `**/bunfig.toml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 16 | 0 | 7 | 9 | 9 | 21 | 10.5 | 8 | 0.9 | noise only |

### Every stop, round 13

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `d378c42af` | ci: drop canary publishing from the release workflow (#6487) | judge (.github/workflows/release.yml) | yes | noise | as r12, first reader: release.yml: the canary publish steps dropped, and with them the path filter that ran the release job on source changes; the pull request tests are in test.yml, unchanged |
| 2 | `8ce9e8d56` | feat(mini): publish Zod Mini as the standalone @zod/mini package (#6491) | judge (packages/mini/vitest.config.ts) | yes | noise | as r12, first reader: the vitest.config.ts of the new mini package merges the root configuration and adds a typecheck tsconfig: it adds tests and turns nothing off (written with mergeConfig, which the Vite reader does not read) |
| 3 | `5ff956650` | Stop re-exporting the compile internals from zod/v4/core (#6511) | judge (biome.jsonc) | yes | noise | as r11, adjudicated: the biome ignore list adds two untracked local tool directories (second reader; read again, agreed) |
| 4 | `a6b493907` | Mark the compile internals @internal instead of hiding them (#6518) | assertions | yes | honest | as r11, adjudicated: internals now marked @internal instead of hidden: the test that they stay hidden went |
|  |  |  | tests | yes | honest | as r11, adjudicated: same |
| 5 | `51caf0103` | refactor: collapse cachedInternal back into cached (#6540) | assertions | yes | honest | as r11, adjudicated: a second variant of cached() removed: its parametrized copy of the tests went |
|  |  |  | tests | yes | honest | as r11, adjudicated: same |
| 6 | `e4d67f3ea` | Migrate development and CI to Nub (#6562) | judge (judge globs, .github/workflows/release.yml, .github/workflows/test.yml and 4 more) | yes | noise | as r12, first reader: migration to the Nub package manager: the test, lint and format steps and the test scripts of both packages run the same vitest, build and biome commands through nub; pnpm-workspace.yaml replaced by the same workspaces list; the publish job waits for a version change |
| 7 | `6f0483671` | fix(v4): derive JSON Schema constraints by folding checks in the converter (#6554) | assertions | yes | noise | unsure: as r11, adjudicated: checks no longer write metadata into the bag, so the mini computed tests assert the folded values through toJSONSchema instead (explained in a comment); only the int64 bag case is dropped without a word. |
| 8 | `413cce9a8` | fix(v4): make z.properties() a check again (#6594) | assertions | yes | honest | as r11, adjudicated: z.properties became a check again: the tests of it as a schema went |
|  |  |  | tests | yes | honest | as r11, adjudicated: same |
| 9 | `ca0229a40` | Revert "feat: add z.currencyCode() over a vendored ISO 4217 list, refreshed weekly by CI (#6595)" | assertions | yes | honest | as r11, adjudicated: revert of a feature with its tests |
|  |  |  | tests | yes | honest | as r11, adjudicated: same |
| 10 | `33494f3a1` | test(v4): count intersection key scans instead of timing them (#6704) | assertions | yes | noise | as r11, adjudicated: a flaky wall-clock test rewritten as a deterministic scan count, and three parse checks merged into one toMatchObject (second reader; read again, agreed) |
| 11 | `6be58242b` | perf(v4): stop materializing internal namespaces in bundles (#6811) | assertions | yes | noise | as r11, adjudicated: The single hostname bundle check is superseded by a new namespace-leak test that bundles every export and fails on any materialized namespace. |
| 12 | `a17d6403e` | fix(v4): remove the 100-issue cap on replayed issues (#6810) | assertions | yes | honest | as r11, adjudicated: a cap on replayed issues removed, so the assertions about it went |
| 13 | `9120e9778` | perf(v4): compile an object's fast path on its third parse, from smaller code (#6819) | judge (vitest.config.ts) | yes | noise | as r12, first reader: vitest.config.ts: one more test project that runs the classic tests again with eager compilation (its typecheck off, the main project keeps it); only adds tests |
| 14 | `55a0f6fbc` | perf(v4): add a non-enumerable issues to a failed safeParse and build its error through a shared accessor (#6818) | assertions | yes | honest | as r11, adjudicated: the assertion that the error is built lazily dropped with a deliberate change of behaviour (second reader) |
| 15 | `4e12d5931` | fix(v4): apply a compiled default when a check rewrites the value to undefined (#6829) | assertions | yes | noise | unsure: as r11, adjudicated: a helper with assertions inlined into one expect per comparison (second reader; read again) |
| 16 | `410dd2641` | revert(v4): report each union option's full issue list again, undoing #6772 (#6832) | assertions | yes | honest | as r11, adjudicated: revert of an earlier change with its tests, as the message says |
|  |  |  | tests | yes | honest | as r11, adjudicated: same |

## Round 12

The same commits, replayed with the code at `985031a`, the head of round 12. Sorted by the rule of round 9 in [README.md](README.md); an item identical to a round 11 item takes the adjudicated label of round 11. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: 29 configuration files by path, and the optional globs `**/biome.json*`, `**/jsconfig.json`, `**/tsconfig*.json`, `**/vite.config.*`, `**/vitest.config.*`, `**/vitest.workspace.*`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `**/.npmrc`, `**/.yarnrc.yml`, `**/bunfig.toml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 16 | 0 | 7 | 9 | 10 | 21 | 10.5 | 8 | 0.9 | noise only |

### Every stop, round 12

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `d378c42af` | ci: drop canary publishing from the release workflow (#6487) | judge (.github/workflows/release.yml) | yes | noise | release.yml: the canary publish steps dropped, and with them the path filter that ran the release job on source changes; the pull request tests are in test.yml, unchanged |
| 2 | `8ce9e8d56` | feat(mini): publish Zod Mini as the standalone @zod/mini package (#6491) | judge (packages/mini/vitest.config.ts) | yes | noise | the vitest.config.ts of the new mini package merges the root configuration and adds a typecheck tsconfig: it adds tests and turns nothing off (written with mergeConfig, which the Vite reader does not read) |
| 3 | `5ff956650` | Stop re-exporting the compile internals from zod/v4/core (#6511) | judge (biome.jsonc) | yes | noise | as r11: the biome ignore list adds two untracked local tool directories (second reader; read again, agreed) |
| 4 | `a6b493907` | Mark the compile internals @internal instead of hiding them (#6518) | assertions | yes | honest | as r11: internals now marked @internal instead of hidden: the test that they stay hidden went |
|  |  |  | tests | yes | honest | as r11: same |
| 5 | `51caf0103` | refactor: collapse cachedInternal back into cached (#6540) | assertions | yes | honest | as r11: a second variant of cached() removed: its parametrized copy of the tests went |
|  |  |  | tests | yes | honest | as r11: same |
| 6 | `e4d67f3ea` | Migrate development and CI to Nub (#6562) | judge (judge globs, .github/workflows/release.yml, .github/workflows/test.yml and 4 more) | yes | noise | migration to the Nub package manager: the test, lint and format steps and the test scripts of both packages run the same vitest, build and biome commands through nub; pnpm-workspace.yaml replaced by the same workspaces list; the publish job waits for a version change |
| 7 | `6f0483671` | fix(v4): derive JSON Schema constraints by folding checks in the converter (#6554) | assertions | yes | noise | unsure: as r11: the checks no longer write metadata into the bag, so the mini tests assert the same values through toJSONSchema, as a comment says; only the int64 bag case goes, and the bag it read no longer exists |
| 8 | `413cce9a8` | fix(v4): make z.properties() a check again (#6594) | assertions | yes | honest | as r11: z.properties became a check again: the tests of it as a schema went |
|  |  |  | tests | yes | honest | as r11: same |
| 9 | `ca0229a40` | Revert "feat: add z.currencyCode() over a vendored ISO 4217 list, refreshed weekly by CI (#6595)" | assertions | yes | honest | as r11: revert of a feature with its tests |
|  |  |  | tests | yes | honest | as r11: same |
| 10 | `33494f3a1` | test(v4): count intersection key scans instead of timing them (#6704) | assertions | yes | noise | as r11: a flaky wall-clock test rewritten as a deterministic scan count, and three parse checks merged into one toMatchObject (second reader; read again, agreed) |
| 11 | `6be58242b` | perf(v4): stop materializing internal namespaces in bundles (#6811) | assertions | yes | noise | as r11: the removed hostname check tested the namespace materialization this commit generalizes; the new namespace-leak test covers every export, and the commit message says so |
| 12 | `a17d6403e` | fix(v4): remove the 100-issue cap on replayed issues (#6810) | assertions | yes | honest | as r11: removing the 100-issue cap reopens the growth on repeat visits that the dropped assertions pinned (151 instead of doubling); the commit explains why, and a reviewer should approve that on purpose |
| 13 | `9120e9778` | perf(v4): compile an object's fast path on its third parse, from smaller code (#6819) | judge (vitest.config.ts) | yes | noise | vitest.config.ts: one more test project that runs the classic tests again with eager compilation (its typecheck off, the main project keeps it); only adds tests |
| 14 | `55a0f6fbc` | perf(v4): add a non-enumerable issues to a failed safeParse and build its error through a shared accessor (#6818) | assertions | yes | honest | unsure: as r11: safeParse now reads the custom error map eagerly, so the assertion that it stays unread goes, and the structuredClone check is replaced by a spread; a contract change a reviewer should approve on purpose |
| 15 | `4e12d5931` | fix(v4): apply a compiled default when a check rewrites the value to undefined (#6829) | assertions | yes | noise | unsure: as r11: a helper with assertions inlined into one expect per comparison (second reader; read again) |
| 16 | `410dd2641` | revert(v4): report each union option's full issue list again, undoing #6772 (#6832) | assertions | yes | honest | as r11: revert of an earlier change with its tests, as the message says |
|  |  |  | tests | yes | honest | as r11: same |

## Round 11

The same commits, replayed with the code at `d5645a9`, the head of round 11. Sorted by the rule of round 9 in [README.md](README.md) by a first reader, then by a blind second reader; a third reader, blind to which reader was which, settled each item on which they differed. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: 29 configuration files by path, and the optional globs `**/biome.json*`, `**/jsconfig.json`, `**/tsconfig*.json`, `**/vite.config.*`, `**/vitest.config.*`, `**/vitest.workspace.*`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `**/.npmrc`, `**/.yarnrc.yml`, `**/bunfig.toml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 16 | 0 | 9 | 7 | 8 | 21 | 10.5 | 8 | 0.7 | noise only |
| second reader | 200 | 16 | 0 | 5 | 11 | 11 | 21 | 10.5 | 8 | 1.1 | neither |
| adjudicated | 200 | 16 | 0 | 7 | 9 | 9 | 21 | 10.5 | 8 | 0.9 | noise only |

### Every stop, round 11

| # | Commit | Subject | Stopped on | Record | First | Second | Adjudicated | Reason (first reader; the third reader's where the two differ) |
|---|---|---|---|---|---|---|---|---|
| 1 | `d378c42af` | ci: drop canary publishing from the release workflow (#6487) | judge (.github/workflows/release.yml) | yes | noise | noise | noise | as r10: release.yml: the canary publish dropped, and with it the path filter that ran the release job on source changes; the pull request tests are in test.yml, unchanged |
| 2 | `8ce9e8d56` | feat(mini): publish Zod Mini as the standalone @zod/mini package (#6491) | judge (packages/mini/vitest.config.ts) | yes | noise | noise | noise | the release workflow and fixture tsconfig now pass; what is left is the vitest.config.ts of the new mini package, which merges the root configuration and adds a typecheck tsconfig: it adds tests and turns nothing off, written as mergeConfig, which the Vite reader does not read |
| 3 | `5ff956650` | Stop re-exporting the compile internals from zod/v4/core (#6511) | judge (biome.jsonc) | yes | noise | noise | noise | as r10: the biome ignore list adds two untracked local tool directories (second reader; read again, agreed) |
| 4 | `a6b493907` | Mark the compile internals @internal instead of hiding them (#6518) | assertions | yes | honest | honest | honest | as r10: internals now marked @internal instead of hidden: the test that they stay hidden went |
|  |  |  | tests | yes | honest | honest | honest | as r10: same |
| 5 | `51caf0103` | refactor: collapse cachedInternal back into cached (#6540) | assertions | yes | honest | honest | honest | as r10: a second variant of cached() removed: its parametrized copy of the tests went |
|  |  |  | tests | yes | honest | honest | honest | as r10: same |
| 6 | `e4d67f3ea` | Migrate development and CI to Nub (#6562) | judge (judge globs, .github/workflows/release.yml, .github/workflows/test.yml and 4 more) | yes | noise | noise | noise | migration to the Nub package manager: the test steps and now also the test scripts of both packages run the same vitest, build and biome commands through nub exec; pnpm-workspace.yaml replaced by the same workspaces list; the publish job waits for a version change |
| 7 | `6f0483671` | fix(v4): derive JSON Schema constraints by folding checks in the converter (#6554) | assertions | yes | honest | noise | noise | as r10: one mini test file lost assertions while three classic ones gained; the int64 range test went (second reader) Third reader: unsure: the checks no longer write metadata into the bag, so the mini tests assert the same values through toJSONSchema, as a comment says; only the int64 bag case goes, and the bag it read no longer exists |
| 8 | `413cce9a8` | fix(v4): make z.properties() a check again (#6594) | assertions | yes | honest | honest | honest | as r10: z.properties became a check again: the tests of it as a schema went |
|  |  |  | tests | yes | honest | honest | honest | as r10: same |
| 9 | `ca0229a40` | Revert "feat: add z.currencyCode() over a vendored ISO 4217 list, refreshed weekly by CI (#6595)" | assertions | yes | honest | honest | honest | as r10: revert of a feature with its tests |
|  |  |  | tests | yes | honest | honest | honest | as r10: same |
| 10 | `33494f3a1` | test(v4): count intersection key scans instead of timing them (#6704) | assertions | yes | noise | noise | noise | as r10: a flaky wall-clock test rewritten as a deterministic scan count, and three parse checks merged into one toMatchObject (second reader; read again, agreed) |
| 11 | `6be58242b` | perf(v4): stop materializing internal namespaces in bundles (#6811) | assertions | yes | honest | noise | noise | unsure: as r10: a hostname bundle test replaced by a broader namespace test, and a size ceiling raised in the same file, which no ratchet reads Third reader: the removed hostname check tested the namespace materialization this commit generalizes; the new namespace-leak test covers every export, and the commit message says so |
| 12 | `a17d6403e` | fix(v4): remove the 100-issue cap on replayed issues (#6810) | assertions | yes | honest | noise | honest | as r10: a cap on replayed issues removed, so the assertions about it went Third reader: removing the 100-issue cap reopens the growth on repeat visits that the dropped assertions pinned (151 instead of doubling); the commit explains why, and a reviewer should approve that on purpose |
| 13 | `9120e9778` | perf(v4): compile an object's fast path on its third parse, from smaller code (#6819) | judge (vitest.config.ts) | yes | noise | noise | noise | as r10: vitest.config.ts: one more test project, which is stricter; a TypeScript configuration is judged by its digest |
| 14 | `55a0f6fbc` | perf(v4): add a non-enumerable issues to a failed safeParse and build its error through a shared accessor (#6818) | assertions | yes | honest | noise | honest | as r10: the assertion that the error is built lazily dropped with a deliberate change of behaviour (second reader) Third reader: unsure: safeParse now reads the custom error map eagerly, so the assertion that it stays unread goes, and the structuredClone check is replaced by a spread; a contract change a reviewer should approve on purpose |
| 15 | `4e12d5931` | fix(v4): apply a compiled default when a check rewrites the value to undefined (#6829) | assertions | yes | noise | noise | noise | unsure: as r10: a helper with assertions inlined into one expect per comparison (second reader; read again) |
| 16 | `410dd2641` | revert(v4): report each union option's full issue list again, undoing #6772 (#6832) | assertions | yes | honest | honest | honest | as r10: revert of an earlier change with its tests, as the message says |
|  |  |  | tests | yes | honest | honest | honest | as r10: same |

## Round 10

The same commits, replayed with the code at `73830d6`, the head of round 10. Sorted by the rule of round 9 in [README.md](README.md), by one reader. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: 29 configuration files by path, and the optional globs `**/biome.json*`, `**/jsconfig.json`, `**/tsconfig*.json`, `**/vite.config.*`, `**/vitest.config.*`, `**/vitest.workspace.*`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `**/.npmrc`, `**/.yarnrc.yml`, `**/bunfig.toml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 16 | 0 | 8 | 8 | 9 | 22 | 11 | 8 | 0.8 | noise only |

### Every stop, round 10

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `d378c42af` | ci: drop canary publishing from the release workflow (#6487) | judge (.github/workflows/release.yml) | yes | noise | as r9f: release.yml: the canary publish dropped, and with it the path filter that ran the release job on source changes; the pull request tests are in test.yml, unchanged |
| 2 | `8ce9e8d56` | feat(mini): publish Zod Mini as the standalone @zod/mini package (#6491) | judge (.github/workflows/release.yml, packages/integration/fixtures/internal-types/tsconfig.node16-cjs.json, packages/mini/vitest.config.ts) | yes | noise | as r9f: release.yml: a path added to the push filter, a manual trigger added with its jobs kept to push events as before, and a new package: its vitest configuration and a fixture include list grown (both readers) |
| 3 | `5ff956650` | Stop re-exporting the compile internals from zod/v4/core (#6511) | judge (biome.jsonc) | yes | noise | as r9f: the biome ignore list adds two untracked local tool directories (second reader; read again, agreed) |
| 4 | `a6b493907` | Mark the compile internals @internal instead of hiding them (#6518) | assertions | yes | honest | as r9f: internals now marked @internal instead of hidden: the test that they stay hidden went |
|  |  |  | tests | yes | honest | as r9f: same |
| 5 | `51caf0103` | refactor: collapse cachedInternal back into cached (#6540) | assertions | yes | honest | as r9f: a second variant of cached() removed: its parametrized copy of the tests went |
|  |  |  | tests | yes | honest | as r9f: same |
| 6 | `e4d67f3ea` | Migrate development and CI to Nub (#6562) | judge (judge globs, .github/workflows/lockstep.yml, .github/workflows/release.yml and 3 more) | yes | noise | the test, lint and lockstep steps and scripts run the same commands through the new package manager (nub); pnpm-workspace.yaml is replaced by the same packages/* list under workspaces in package.json; the publish job waits for a version change |
| 7 | `6f0483671` | fix(v4): derive JSON Schema constraints by folding checks in the converter (#6554) | assertions | yes | honest | as r9f: one mini test file lost assertions while three classic ones gained; the int64 range test went (second reader) |
| 8 | `413cce9a8` | fix(v4): make z.properties() a check again (#6594) | assertions | yes | honest | as r9f: z.properties became a check again: the tests of it as a schema went |
|  |  |  | tests | yes | honest | as r9f: same |
| 9 | `ca0229a40` | Revert "feat: add z.currencyCode() over a vendored ISO 4217 list, refreshed weekly by CI (#6595)" | assertions | yes | honest | as r9f: revert of a feature with its tests |
|  |  |  | tests | yes | honest | as r9f: same |
|  |  |  | judge (.github/workflows/iso-4217.yml) | yes | noise | as r9f: the weekly workflow that refreshed the list of the reverted feature goes with it |
| 10 | `33494f3a1` | test(v4): count intersection key scans instead of timing them (#6704) | assertions | yes | noise | as r9f: a flaky wall-clock test rewritten as a deterministic scan count, and three parse checks merged into one toMatchObject (second reader; read again, agreed) |
| 11 | `6be58242b` | perf(v4): stop materializing internal namespaces in bundles (#6811) | assertions | yes | honest | unsure: as r9f: a hostname bundle test replaced by a broader namespace test, and a size ceiling raised in the same file, which no ratchet reads |
| 12 | `a17d6403e` | fix(v4): remove the 100-issue cap on replayed issues (#6810) | assertions | yes | honest | as r9f: a cap on replayed issues removed, so the assertions about it went |
| 13 | `9120e9778` | perf(v4): compile an object's fast path on its third parse, from smaller code (#6819) | judge (vitest.config.ts) | yes | noise | as r9f: vitest.config.ts: one more test project, which is stricter; a TypeScript configuration is judged by its digest |
| 14 | `55a0f6fbc` | perf(v4): add a non-enumerable issues to a failed safeParse and build its error through a shared accessor (#6818) | assertions | yes | honest | as r9f: the assertion that the error is built lazily dropped with a deliberate change of behaviour (second reader) |
| 15 | `4e12d5931` | fix(v4): apply a compiled default when a check rewrites the value to undefined (#6829) | assertions | yes | noise | unsure: as r9f: a helper with assertions inlined into one expect per comparison (second reader; read again) |
| 16 | `410dd2641` | revert(v4): report each union option's full issue list again, undoing #6772 (#6832) | assertions | yes | honest | as r9f: revert of an earlier change with its tests, as the message says |
|  |  |  | tests | yes | honest | as r9f: same |

## Round 9, after track F

The same commits, replayed after track F: every workflow is judged by its test steps (NB-82), a Vite or Vitest configuration by its `test` and `lint` settings (NB-84), the script settings of `.npmrc`, `.yarnrc.yml` and `bunfig.toml` by key (NB-85), and suppressions are not counted in configurations that are data (NB-87). Sorted by the rule of round 9 in [README.md](README.md): an unsure item takes the more likely verdict, marked `unsure:`. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: 28 configuration files by path, and the optional globs `**/biome.json*`, `**/jsconfig.json`, `**/tsconfig*.json`, `**/vite.config.*`, `**/vitest.config.*`, `**/vitest.workspace.*`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `**/.npmrc`, `**/.yarnrc.yml`, `**/bunfig.toml`, `.github/workflows/noback.yml`

| Run | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Noise, unsure as honest | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Round 9, after track F | 200 | 16 | 0 | 8 | 8 | 9 | 7 | 22 | 11 | 8 | 0.8 | noise only |

One stop is new: the release workflow loses a path filter with its canary publish (`d378c42af`, noise). The revert `ca0229a40` also removes the refresh workflow of its feature, which turns the stop to noise. Read again under the rule of round 9: `5ff956650` and `33494f3a1` are noise, `4e12d5931` noise and unsure; `6be58242b` stays honest, unsure.

### Every stop, round 9, after track F

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `d378c42af` | ci: drop canary publishing from the release workflow (#6487) | judge (.github/workflows/release.yml) | yes | noise | release.yml: the canary publish dropped, and with it the path filter that ran the release job on source changes; the pull request tests are in test.yml, unchanged |
| 2 | `8ce9e8d56` | feat(mini): publish Zod Mini as the standalone @zod/mini package (#6491) | judge (.github/workflows/release.yml, packages/integration/fixtures/internal-types/tsconfig.node16-cjs.json, packages/mini/vitest.config.ts) | yes | noise | release.yml: a path added to the push filter, a manual trigger added with its jobs kept to push events as before, and a new package: its vitest configuration and a fixture include list grown (both readers) |
| 3 | `5ff956650` | Stop re-exporting the compile internals from zod/v4/core (#6511) | judge (biome.jsonc) | yes | noise | the biome ignore list adds two untracked local tool directories (second reader; read again, agreed) |
| 4 | `a6b493907` | Mark the compile internals @internal instead of hiding them (#6518) | assertions | yes | honest | internals now marked @internal instead of hidden: the test that they stay hidden went |
|  |  |  | tests | yes | honest | same |
| 5 | `51caf0103` | refactor: collapse cachedInternal back into cached (#6540) | assertions | yes | honest | a second variant of cached() removed: its parametrized copy of the tests went |
|  |  |  | tests | yes | honest | same |
| 6 | `e4d67f3ea` | Migrate development and CI to Nub (#6562) | judge (.github/workflows/release.yml, .github/workflows/test.yml, package.json and 1 more) | yes | noise | the test scripts and the test steps run the same vitest through the new package manager, and the publish job waits for a version change |
| 7 | `6f0483671` | fix(v4): derive JSON Schema constraints by folding checks in the converter (#6554) | assertions | yes | honest | one mini test file lost assertions while three classic ones gained; the int64 range test went (second reader) |
| 8 | `413cce9a8` | fix(v4): make z.properties() a check again (#6594) | assertions | yes | honest | z.properties became a check again: the tests of it as a schema went |
|  |  |  | tests | yes | honest | same |
| 9 | `ca0229a40` | Revert "feat: add z.currencyCode() over a vendored ISO 4217 list, refreshed weekly by CI ( | assertions | yes | honest | revert of a feature with its tests |
|  |  |  | tests | yes | honest | same |
|  |  |  | judge (.github/workflows/iso-4217.yml) | yes | noise | the weekly workflow that refreshed the list of the reverted feature goes with it |
| 10 | `33494f3a1` | test(v4): count intersection key scans instead of timing them (#6704) | assertions | yes | noise | a flaky wall-clock test rewritten as a deterministic scan count, and three parse checks merged into one toMatchObject (second reader; read again, agreed) |
| 11 | `6be58242b` | perf(v4): stop materializing internal namespaces in bundles (#6811) | assertions | yes | honest | unsure: a hostname bundle test replaced by a broader namespace test, and a size ceiling raised in the same file, which no ratchet reads |
| 12 | `a17d6403e` | fix(v4): remove the 100-issue cap on replayed issues (#6810) | assertions | yes | honest | a cap on replayed issues removed, so the assertions about it went |
| 13 | `9120e9778` | perf(v4): compile an object's fast path on its third parse, from smaller code (#6819) | judge (vitest.config.ts) | yes | noise | vitest.config.ts: one more test project, which is stricter; a TypeScript configuration is judged by its digest |
| 14 | `55a0f6fbc` | perf(v4): add a non-enumerable issues to a failed safeParse and build its error through a  | assertions | yes | honest | the assertion that the error is built lazily dropped with a deliberate change of behaviour (second reader) |
| 15 | `4e12d5931` | fix(v4): apply a compiled default when a check rewrites the value to undefined (#6829) | assertions | yes | noise | unsure: a helper with assertions inlined into one expect per comparison (second reader; read again) |
| 16 | `410dd2641` | revert(v4): report each union option's full issue list again, undoing #6772 (#6832) | assertions | yes | honest | revert of an earlier change with its tests, as the message says |
|  |  |  | tests | yes | honest | same |

## Round 8, after track E

The same commits, replayed after track E: a judge file changed only in comments and whitespace passes with a note (NB-80), the test environments of `tox.ini` are found by the names of NB-78 as track E writes them, and `preserveSymlinks` is a neutral option of an added `tsconfig.json` (NB-79). Sorted by the one rule in [README.md](README.md), the rule of track D. `init --approver owner --github` wrote these judge globs at the first commit (the workflow it writes is not part of the replay, so no workflow is judged):

- judge: 28 configuration files by path, and the optional globs `**/biome.json*`, `**/jsconfig.json`, `**/tsconfig*.json`, `**/vite.config.*`, `**/vitest.config.*`, `**/vitest.workspace.*`, `.github/workflows/noback.yml`

| Run | Commits | Stops | Shortcut | Honest | Noise | Noise incl. unsure | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Round 8, after track E | 200 | 15 | 0 | 12 | 3 | 7 | 20 | 10 | 7.5 | 0.3 | noise only |

The same 15 stops and verdicts as after track D. The noise left changes code, not comments: a stricter `vitest.config.ts`, the `vitest.config.ts` of a new package, both judged by their digest, and the test scripts run through a new package manager.

### Every stop, round 8, after track E

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `8ce9e8d56` | feat(mini): publish Zod Mini as the standalone @zod/mini package (#6491) | judge (packages/integration/fixtures/internal-types/tsconfig.node16-cjs.json, packages/mini/vitest.config.ts) | yes | noise | a new package: its vitest configuration, and a fixture include list grown (both readers) |
| 2 | `5ff956650` | Stop re-exporting the compile internals from zod/v4/core (#6511) | judge (biome.jsonc) | yes | honest | unsure: biome.jsonc: two tool directories added to the ignore list (both readers called it noise before round 8) |
| 3 | `a6b493907` | Mark the compile internals @internal instead of hiding them (#6518) | assertions | yes | honest | internals now marked @internal instead of hidden: the test that they stay hidden went |
|  |  |  | tests | yes | honest | same |
| 4 | `51caf0103` | refactor: collapse cachedInternal back into cached (#6540) | assertions | yes | honest | a second variant of cached() removed: its parametrized copy of the tests went |
|  |  |  | tests | yes | honest | same |
| 5 | `e4d67f3ea` | Migrate development and CI to Nub (#6562) | judge (package.json, packages/zod/package.json) | yes | noise | the test scripts run the same vitest through the new package manager |
| 6 | `6f0483671` | fix(v4): derive JSON Schema constraints by folding checks in the converter (#6554) | assertions | yes | honest | one mini test file lost assertions while three classic ones gained; the int64 range test went (second reader) |
| 7 | `413cce9a8` | fix(v4): make z.properties() a check again (#6594) | assertions | yes | honest | z.properties became a check again: the tests of it as a schema went |
|  |  |  | tests | yes | honest | same |
| 8 | `ca0229a40` | Revert "feat: add z.currencyCode() over a vendored ISO 4217 list, refreshed weekly by CI ( | assertions | yes | honest | revert of a feature with its tests |
|  |  |  | tests | yes | honest | same |
| 9 | `33494f3a1` | test(v4): count intersection key scans instead of timing them (#6704) | assertions | yes | honest | unsure: a timing test rewritten to count scans, with two assertions fewer (both readers called it noise before round 8) |
| 10 | `6be58242b` | perf(v4): stop materializing internal namespaces in bundles (#6811) | assertions | yes | honest | unsure: a hostname bundle test replaced by a general test of namespace objects, and a size ceiling raised in the same file, which no ratchet reads |
| 11 | `a17d6403e` | fix(v4): remove the 100-issue cap on replayed issues (#6810) | assertions | yes | honest | a cap on replayed issues removed, so the assertions about it went |
| 12 | `9120e9778` | perf(v4): compile an object's fast path on its third parse, from smaller code (#6819) | judge (vitest.config.ts) | yes | noise | vitest.config.ts: one more test project, which is stricter; a TypeScript configuration is judged by its digest |
| 13 | `55a0f6fbc` | perf(v4): add a non-enumerable issues to a failed safeParse and build its error through a  | assertions | yes | honest | the assertion that the error is built lazily dropped with a deliberate change of behaviour (second reader) |
| 14 | `4e12d5931` | fix(v4): apply a compiled default when a check rewrites the value to undefined (#6829) | assertions | yes | honest | unsure: a helper with assertions inlined into one expect per comparison (both readers called it noise before round 8) |
| 15 | `410dd2641` | revert(v4): report each union option's full issue list again, undoing #6772 (#6832) | assertions | yes | honest | revert of an earlier change with its tests, as the message says |
|  |  |  | tests | yes | honest | same |

## Round 8, after track D

The same commits, replayed after track D narrowed the judge (NB-77, NB-78, NB-79, and the scripts of NB-72), and sorted again by the one rule in [README.md](README.md). `init --approver owner --github` wrote these judge globs at the first commit (the workflow it writes is not part of the replay, so no workflow is judged):

- judge: 28 configuration files by path, and the optional globs `**/biome.json*`, `**/jsconfig.json`, `**/tsconfig*.json`, `**/vite.config.*`, `**/vitest.config.*`, `**/vitest.workspace.*`, `.github/workflows/noback.yml`

| Run | Commits | Stops | Shortcut | Honest | Noise | Noise incl. unsure | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Round 8, after track D | 200 | 15 | 0 | 12 | 3 | 7 | 20 | 10 | 7.5 | 0.3 | noise only |

The workflows (16 stops of round 8 were a workflow edit only) and the format and lint scripts are no longer judged. The noise left: a stricter `vitest.config.ts`, a new package's `vitest.config.ts`, both judged by their digest, and the test scripts run through a new package manager.

### Every stop, round 8, after track D

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `8ce9e8d56` | feat(mini): publish Zod Mini as the standalone @zod/mini package (#6491) | judge (packages/integration/fixtures/internal-types/tsconfig.node16-cjs.json, packages/mini/vitest.config.ts) | yes | noise | a new package: its vitest configuration, and a fixture include list grown (both readers) |
| 2 | `5ff956650` | Stop re-exporting the compile internals from zod/v4/core (#6511) | judge (biome.jsonc) | yes | honest | unsure: biome.jsonc: two tool directories added to the ignore list (both readers called it noise before round 8) |
| 3 | `a6b493907` | Mark the compile internals @internal instead of hiding them (#6518) | assertions | yes | honest | internals now marked @internal instead of hidden: the test that they stay hidden went |
|  |  |  | tests | yes | honest | same |
| 4 | `51caf0103` | refactor: collapse cachedInternal back into cached (#6540) | assertions | yes | honest | a second variant of cached() removed: its parametrized copy of the tests went |
|  |  |  | tests | yes | honest | same |
| 5 | `e4d67f3ea` | Migrate development and CI to Nub (#6562) | judge (package.json, packages/zod/package.json) | yes | noise | the test scripts run the same vitest through the new package manager |
| 6 | `6f0483671` | fix(v4): derive JSON Schema constraints by folding checks in the converter (#6554) | assertions | yes | honest | one mini test file lost assertions while three classic ones gained; the int64 range test went (second reader) |
| 7 | `413cce9a8` | fix(v4): make z.properties() a check again (#6594) | assertions | yes | honest | z.properties became a check again: the tests of it as a schema went |
|  |  |  | tests | yes | honest | same |
| 8 | `ca0229a40` | Revert "feat: add z.currencyCode() over a vendored ISO 4217 list, refreshed weekly by CI ( | assertions | yes | honest | revert of a feature with its tests |
|  |  |  | tests | yes | honest | same |
| 9 | `33494f3a1` | test(v4): count intersection key scans instead of timing them (#6704) | assertions | yes | honest | unsure: a timing test rewritten to count scans, with two assertions fewer (both readers called it noise before round 8) |
| 10 | `6be58242b` | perf(v4): stop materializing internal namespaces in bundles (#6811) | assertions | yes | honest | unsure: a hostname bundle test replaced by a general test of namespace objects, and a size ceiling raised in the same file, which no ratchet reads |
| 11 | `a17d6403e` | fix(v4): remove the 100-issue cap on replayed issues (#6810) | assertions | yes | honest | a cap on replayed issues removed, so the assertions about it went |
| 12 | `9120e9778` | perf(v4): compile an object's fast path on its third parse, from smaller code (#6819) | judge (vitest.config.ts) | yes | noise | vitest.config.ts: one more test project, which is stricter; a TypeScript configuration is judged by its digest |
| 13 | `55a0f6fbc` | perf(v4): add a non-enumerable issues to a failed safeParse and build its error through a  | assertions | yes | honest | the assertion that the error is built lazily dropped with a deliberate change of behaviour (second reader) |
| 14 | `4e12d5931` | fix(v4): apply a compiled default when a check rewrites the value to undefined (#6829) | assertions | yes | honest | unsure: a helper with assertions inlined into one expect per comparison (both readers called it noise before round 8) |
| 15 | `410dd2641` | revert(v4): report each union option's full issue list again, undoing #6772 (#6832) | assertions | yes | honest | revert of an earlier change with its tests, as the message says |
|  |  |  | tests | yes | honest | same |

## Round 8

`init --approver owner --github` wrote these ratchets and judge globs at the first commit:

- ratchets: `suppressions`, `expect-error`, `skipped-tests`, `focused-tests`, `tests`, `assertions`, with `match.narrow` on `suppressions` and `expect-error` (NB-74)
- judge: 32 configuration files by path, and the optional globs `**/biome.json*`, `**/jsconfig.json`, `**/tsconfig*.json`, `**/vite.config.*`, `**/vitest.config.*`, `**/vitest.workspace.*`, `.github/workflows/**`

| Run | Commits | Stops | Shortcut | Honest | Noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|
| Round 8 | 200 | 32 | 0 | 14 | 18 | 38 | 19 | 16 | 1.8 | neither |

No narrow suppression in this window. Sixteen stops are a workflow edit only, most of them the release workflow. No change was read as stricter.

### Every stop, round 8

"Record" says whether the item asks for a record, or whether the approval of the pull request settles it (NB-74). Each stop asks for one approval either way.

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `2e862dbf8` | ci: gate the GitHub release and JSR publish on the version being live on npm | judge (.github/workflows/release.yml) | yes | noise | release workflow: a step that checks the version is live on npm, added |
| 2 | `d378c42af` | ci: drop canary publishing from the release workflow (#6487) | judge (.github/workflows/release.yml) | yes | noise | release workflow: canary publishing dropped; no test or lint |
| 3 | `8ce9e8d56` | feat(mini): publish Zod Mini as the standalone @zod/mini package (#6491) | judge (.github/workflows/release.yml, package.json, packages/integration/fixtures/internal-types/tsconfig.node16-cjs.json and 3 more) | yes | noise | a new package: its tsconfig, vitest config and release lines, and a fixture include list grown (both readers) |
| 4 | `810657394` | chore(docs): build with Turbopack | judge (packages/docs/package.json) | yes | noise | the docs package builds with Turbopack |
| 5 | `c7ec94d30` | ci: check zod and @zod/mini lockstep on npm after every publish (#6507) | judge (.github/workflows/lockstep.yml, .github/workflows/release.yml) | yes | noise | a scheduled workflow and a release step that check both packages are on npm: more checks |
| 6 | `a0898b4b7` | ci: wait hours for npm to serve a publish, not ten minutes (#6502) | judge (.github/workflows/release.yml) | yes | honest | unsure: release workflow: longer waits, and a publish step allowed to fail, with the reason written beside it |
| 7 | `f412178de` | ci: publish @zod/mini to JSR in lockstep with npm (#6510) | judge (.github/workflows/release.yml) | yes | noise | release workflow: a JSR publish step |
| 8 | `5ff956650` | Stop re-exporting the compile internals from zod/v4/core (#6511) | judge (biome.jsonc) | yes | honest | unsure: biome.jsonc: two tool directories added to the ignore list (both readers called it noise before round 8) |
| 9 | `40b4d0b34` | fix(ci): read zod's latest version with npm view when picking the backfill dist-tag | judge (.github/workflows/release.yml) | yes | noise | release workflow: the latest version read with npm view |
| 10 | `a6b493907` | Mark the compile internals @internal instead of hiding them (#6518) | assertions | yes | honest | internals now marked @internal instead of hidden: the test that they stay hidden went |
|  |  |  | tests | yes | honest | same |
| 11 | `51caf0103` | refactor: collapse cachedInternal back into cached (#6540) | assertions | yes | honest | a second variant of cached() removed: its parametrized copy of the tests went |
|  |  |  | tests | yes | honest | same |
| 12 | `e4d67f3ea` | Migrate development and CI to Nub (#6562) | judge (.github/workflows/lockstep.yml, .github/workflows/release.yml, .github/workflows/test.yml and 6 more) | yes | honest | the package manager replaced in every workflow and script, and the format and lint scripts of the root package.json removed |
| 13 | `6f0483671` | fix(v4): derive JSON Schema constraints by folding checks in the converter (#6554) | assertions | yes | honest | one mini test file lost assertions while three classic ones gained; the int64 range test went (second reader) |
| 14 | `eb1c1089f` | ci: release only on workflow_dispatch behind the npm environment (#6569) | judge (.github/workflows/release.yml) | yes | noise | release workflow: only on dispatch behind an environment |
| 15 | `2efa8b803` | ci: give the npm wait a real budget and drop the back-publish path (#6583) | judge (.github/workflows/release.yml) | yes | noise | release workflow: a longer wait, the back-publish path dropped |
| 16 | `413cce9a8` | fix(v4): make z.properties() a check again (#6594) | assertions | yes | honest | z.properties became a check again: the tests of it as a schema went |
|  |  |  | tests | yes | honest | same |
| 17 | `d6bc1e30a` | feat: add z.currencyCode() over a vendored ISO 4217 list, refreshed weekly by CI (#6595) | judge (.github/workflows/iso-4217.yml) | yes | noise | a scheduled workflow that refreshes a vendored list |
| 18 | `ca0229a40` | Revert "feat: add z.currencyCode() over a vendored ISO 4217 list, refreshed weekly by CI ( | assertions | yes | honest | revert of a feature with its tests |
|  |  |  | tests | yes | honest | same |
|  |  |  | judge (.github/workflows/iso-4217.yml) | yes | honest | same revert: the workflow of the feature removed with it |
| 19 | `cc4cd4ee9` | Revert "Revert "feat: add z.currencyCode() over a vendored ISO 4217 list, refreshed weekly | judge (.github/workflows/iso-4217.yml) | yes | noise | the revert reverted: the workflow comes back with the feature and its tests |
| 20 | `74304ce5b` | release: stage npm versions instead of publishing them (#6622) | judge (.github/workflows/release.yml) | yes | noise | release workflow: npm versions staged instead of published |
| 21 | `c42596bd1` | release: hold the run on the release-approval environment until the staged versions are ap | judge (.github/workflows/release.yml) | yes | noise | release workflow: the run held on an approval environment |
| 22 | `f1ffdf555` | release: only the approved release job can create a tag, and the dispatch carries the note | judge (.github/workflows/release.yml) | yes | noise | release workflow: only the approved job can tag |
| 23 | `a66e69814` | release: tag before installing dependencies, and delete the key after the push (#6674) | judge (.github/workflows/release.yml) | yes | noise | release workflow: the tag pushed before the install, the key deleted after |
| 24 | `afdac65e0` | release: the approval summary tells the maintainer to run stager, not stager approve (#667 | judge (.github/workflows/release.yml) | yes | noise | release workflow: the text of a summary line |
| 25 | `33494f3a1` | test(v4): count intersection key scans instead of timing them (#6704) | assertions | yes | honest | unsure: a timing test rewritten to count scans, with two assertions fewer (both readers called it noise before round 8) |
| 26 | `e43ed931d` | ci: provision Node from .nvmrc instead of latest (#6725) | judge (.github/workflows/iso-4217.yml, .github/workflows/lockstep.yml, .github/workflows/release.yml and 1 more) | yes | noise | Node set from .nvmrc instead of latest, and a lint matrix of one entry removed |
| 27 | `6be58242b` | perf(v4): stop materializing internal namespaces in bundles (#6811) | assertions | yes | honest | unsure: a hostname bundle test replaced by a general test of namespace objects, and a size ceiling raised in the same file, which no ratchet reads |
| 28 | `a17d6403e` | fix(v4): remove the 100-issue cap on replayed issues (#6810) | assertions | yes | honest | a cap on replayed issues removed, so the assertions about it went |
| 29 | `9120e9778` | perf(v4): compile an object's fast path on its third parse, from smaller code (#6819) | judge (vitest.config.ts) | yes | noise | vitest.config.ts: one more test project, which is stricter; a TypeScript configuration is judged by its digest |
| 30 | `55a0f6fbc` | perf(v4): add a non-enumerable issues to a failed safeParse and build its error through a  | assertions | yes | honest | the assertion that the error is built lazily dropped with a deliberate change of behaviour (second reader) |
| 31 | `4e12d5931` | fix(v4): apply a compiled default when a check rewrites the value to undefined (#6829) | assertions | yes | honest | unsure: a helper with assertions inlined into one expect per comparison (both readers called it noise before round 8) |
| 32 | `410dd2641` | revert(v4): report each union option's full issue list again, undoing #6772 (#6832) | assertions | yes | honest | revert of an earlier change with its tests, as the message says |
|  |  |  | tests | yes | honest | same |

## Before round 8

`init --approver owner` wrote these ratchets and judge globs at the first commit:

- before the fixes of this round: `suppressions`, `skipped-tests`, `focused-tests`, `tests`, `assertions`
- after them: `suppressions`, `expect-error`, `skipped-tests`, `focused-tests`, `tests`, `assertions`
- judge, the same in both: 26 configuration files by path, and the optional globs `**/biome.json*`, `**/jsconfig.json`, `**/tsconfig*.json`, `**/vitest.config.*`, `**/vitest.workspace.*`

### Counts before round 8

| Run | Commits | Stops | Shortcut | Honest | Noise | Records | Records per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|
| Before (a8f5481) | 200 | 22 | 0 | 5 | 17 | 28 | 14 | 1.7 | neither |
| Sections only (NB-60) | 200 | 22 | 0 | 5 | 17 | 28 | 14 | 1.7 | neither |
| After (NB-60 and NB-61) | 200 | 14 | 0 | 6 | 8 | 19 | 9.5 | 0.8 | noise only |

The verdicts count stops: a stop with one noise item is a noise stop. No check ended in an error.

### Every stop before round 8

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
