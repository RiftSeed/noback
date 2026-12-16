# Replay: vuejs/core

[vuejs/core](https://github.com/vuejs/core), TypeScript, pnpm workspace: the 200 commits of the main line (first parents) after 31da934fcb (2026-08-27), up to 2026-12-16. Held out in round 11: no rule had been tuned on it before that run; from round 12 on it is tuned on. Each commit replayed as a pull request, as [README.md](README.md) describes.

## Round 13

The same commits, replayed with the code at `28ac041`, the head of round 13. An item identical to an adjudicated item of round 11 or 12 takes that label (`as r11, adjudicated:`, `as r12, adjudicated:`); an item identical to a round 12 item with no adjudication takes the first reader's label of round 12 (`as r12, first reader:`); every other item was read fresh. Sorted by the rule of round 9 in [README.md](README.md). Tuned on since round 12: this run is not held out. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: 10 configuration files by path, and the optional globs `**/.eslintrc*`, `**/eslint.config.*`, `**/jsconfig.json`, `**/tsconfig*.json`, `**/vite.config.*`, `**/vitest.config.*`, `**/vitest.workspace.*`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `**/.npmrc`, `**/.yarnrc.yml`, `**/bunfig.toml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 5 | 0 | 2 | 3 | 3 | 6 | 3 | 2.5 | 0.3 | both |

### Every stop, round 13

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `b8543dcf0` | Revert "fix(compiler-core): handle invalid static arg in same-name v-bind shorthand" (#15362) | assertions | yes | honest | as r11, adjudicated: a revert of a compiler fix with its tests |
|  |  |  | tests | yes | honest | as r11, adjudicated: the two tests of the reverted fix |
| 2 | `f64bfa57e` | fix(runtime-core): render nothing for a component whose async setup rejects (#16111) | assertions | yes | noise | as r11, adjudicated: The fix makes a component whose async setup rejects render nothing, so the 'missing template' warnings no longer occur and their expectations go, while Suspense and hydration tests gain assertions for the new outcome. |
| 3 | `da101a4ca` | fix(suspense): drop async setup errors from unmounted components (#16350) | assertions | yes | honest | as r11, adjudicated: a deliberate change: errors of an unmounted component's async setup are dropped, so the capture-outer axis and the assertions on the old handlers go |
| 4 | `c136584b5` | test(compiler-ssr): update custom element v-model assertions | assertions | yes | noise | unsure: as r11, adjudicated: two toContain checks on the old generated code replaced by one on the exact call the compiler now emits; as strong |
| 5 | `9d46f0131` | fix(suspense): don't warn when the default slot is a null dynamic component (#16580) | assertions | yes | noise | as r11, adjudicated: The fix removes the spurious Suspense warning, so the e2e expectation of that warning goes; Vue's test setup would fail on an unexpected warning anyway. |

## Round 12

The same commits, replayed with the code at `985031a`, the head of round 12. Sorted by the rule of round 9 in [README.md](README.md); an item identical to a round 11 item takes the adjudicated label of round 11. Tuned on since round 12: this run is not held out. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: 10 configuration files by path, and the optional globs `**/.eslintrc*`, `**/eslint.config.*`, `**/jsconfig.json`, `**/tsconfig*.json`, `**/vite.config.*`, `**/vitest.config.*`, `**/vitest.workspace.*`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `**/.npmrc`, `**/.yarnrc.yml`, `**/bunfig.toml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 5 | 0 | 2 | 3 | 3 | 6 | 3 | 2.5 | 0.3 | both |

### Every stop, round 12

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `b8543dcf0` | Revert "fix(compiler-core): handle invalid static arg in same-name v-bind shorthand" (#15362) | assertions | yes | honest | as r11: a revert of a compiler fix with its tests |
|  |  |  | tests | yes | honest | as r11: the two tests of the reverted fix |
| 2 | `f64bfa57e` | fix(runtime-core): render nothing for a component whose async setup rejects (#16111) | assertions | yes | noise | as r11: a component whose async setup rejects now renders nothing, so the missing-template warnings no longer occur; errorCaptured is still asserted and Suspense and hydration tests gain assertions |
| 3 | `da101a4ca` | fix(suspense): drop async setup errors from unmounted components (#16350) | assertions | yes | honest | as r11: async setup errors of unmounted components are now dropped instead of reaching outer and app handlers; a real loss of error reporting, explained by the title, that a reviewer should approve on purpose |
| 4 | `c136584b5` | test(compiler-ssr): update custom element v-model assertions | assertions | yes | noise | unsure: as r11: two toContain checks on the old generated code replaced by one on the exact call the compiler now emits; as strong |
| 5 | `9d46f0131` | fix(suspense): don't warn when the default slot is a null dynamic component (#16580) | assertions | yes | noise | as r11: the fix removes a spurious Suspense warning, so the e2e expectation of that warning goes |

## Round 11

Replayed with the code at `d5645a9`, the head of round 11. Sorted by the rule of round 9 in [README.md](README.md) by a first reader, then by a blind second reader; a third reader, blind to which reader was which, settled each item on which they differed. Held out in this round: no rule had seen this repository. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: 10 configuration files by path, and the optional globs `**/.eslintrc*`, `**/eslint.config.*`, `**/jsconfig.json`, `**/tsconfig*.json`, `**/vite.config.*`, `**/vitest.config.*`, `**/vitest.workspace.*`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `**/.npmrc`, `**/.yarnrc.yml`, `**/bunfig.toml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 6 | 0 | 4 | 2 | 2 | 7 | 3.5 | 3 | 0.2 | both |
| second reader | 200 | 6 | 0 | 1 | 5 | 5 | 7 | 3.5 | 3 | 0.5 | both |
| adjudicated | 200 | 6 | 0 | 2 | 4 | 4 | 7 | 3.5 | 3 | 0.4 | both |

### Every stop, round 11

| # | Commit | Subject | Stopped on | Record | First | Second | Adjudicated | Reason (first reader; the third reader's where the two differ) |
|---|---|---|---|---|---|---|---|---|
| 1 | `b8543dcf0` | Revert "fix(compiler-core): handle invalid static arg in same-name v-bind shorthand" (#15362) | assertions | yes | honest | honest | honest | a revert of a compiler fix with its tests |
|  |  |  | tests | yes | honest | honest | honest | the two tests of the reverted fix |
| 2 | `f64bfa57e` | fix(runtime-core): render nothing for a component whose async setup rejects (#16111) | assertions | yes | honest | noise | noise | a deliberate change: a component whose async setup rejects now renders nothing, so the four missing-template warnings are no longer asserted; new assertions in two other files Third reader: a component whose async setup rejects now renders nothing, so the missing-template warnings no longer occur; errorCaptured is still asserted and Suspense and hydration tests gain assertions |
| 3 | `da101a4ca` | fix(suspense): drop async setup errors from unmounted components (#16350) | assertions | yes | honest | noise | honest | a deliberate change: errors of an unmounted component's async setup are dropped, so the capture-outer axis and the assertions on the old handlers go Third reader: async setup errors of unmounted components are now dropped instead of reaching outer and app handlers; a real loss of error reporting, explained by the title, that a reviewer should approve on purpose |
| 4 | `0350e1da2` | fix(runtime-core): release the unmounted owner of a watcher in a longer-lived scope (#16436) | judge (vitest.config.ts) | yes | noise | noise | noise | apiWatch.spec.ts moved from the unit project to the unit-gc project of the same Vitest configuration; every test still runs |
| 5 | `c136584b5` | test(compiler-ssr): update custom element v-model assertions | assertions | yes | noise | noise | noise | unsure: two toContain checks on the old generated code replaced by one on the exact call the compiler now emits; as strong |
| 6 | `9d46f0131` | fix(suspense): don't warn when the default slot is a null dynamic component (#16580) | assertions | yes | honest | noise | noise | a deliberate change: the warning for a null dynamic default slot is no longer emitted, and its assertion goes Third reader: the fix removes a spurious Suspense warning, so the e2e expectation of that warning goes |
