# Replay: trpc/trpc

[trpc/trpc](https://github.com/trpc/trpc), TypeScript, pnpm workspace: the 200 commits of the main line (first parents) after 95f0b5c653 (2026-11-17), up to 2026-12-13. Held out in round 10: no rule had been tuned on it before that run; from round 11 on it is tuned on. Each commit replayed as a pull request, as [README.md](README.md) describes.

## Round 13

The same commits, replayed with the code at `28ac041`, the head of round 13. An item identical to an adjudicated item of round 11 or 12 takes that label (`as r11, adjudicated:`, `as r12, adjudicated:`); an item identical to a round 12 item with no adjudication takes the first reader's label of round 12 (`as r12, first reader:`); every other item was read fresh. Sorted by the rule of round 9 in [README.md](README.md). Tuned on since round 11: this run is not held out. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: 100 configuration files by path, and the optional globs `**/.codecov.yml`, `**/.oxlintrc.json*`, `**/codecov.yml`, `**/jsconfig.json`, `**/oxlint.config.*`, `**/playwright.config.*`, `**/tsconfig*.json`, `**/vite.config.*`, `**/vitest.config.*`, `**/vitest.workspace.*`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `**/.npmrc`, `**/.yarnrc.yml`, `**/bunfig.toml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 7 | 0 | 3 | 4 | 4 | 9 | 4.5 | 3.5 | 0.4 | both |

### Every stop, round 13

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `1836786c8` | ci(examples): drop the standalone PR check, sync only the examples a push changed (#8106) | judge (.github/workflows/subtree.yml) | yes | honest | as r12, first reader: the pull request check that built every synced example against @trpc/*@latest is removed, with its reason in the comments (a push to main syncs only the examples it changed); a check dropped from pull requests is a step back a reviewer approves on purpose |
| 2 | `32680cd8b` | ci: run e2e tests on 10 examples, delete the tests CI doesn't run (#8107) | assertions | yes | honest | as r11, adjudicated: the assertions of the same deleted smoke tests |
|  |  |  | tests | yes | honest | as r11, adjudicated: 14 Playwright smoke tests deleted with their examples' configs because CI never ran them, as the title says; a deliberate removal a reviewer should see |
|  |  |  | judge (judge globs, .github/workflows/main.yml, examples/.test/ssg-infinite-serialization/package.json and 20 more) | yes | honest | as r12, first reader: the e2e matrix of main.yml now read (turbo test-dev is a test step, NB-161): nine examples leave it and the Deno e2e job goes, and the Playwright configs, tsconfigs and test scripts of examples whose tests CI never ran are deleted, as the title says; a deliberate narrowing a reviewer should see |
| 3 | `819f65419` | chore(ci): ban Testing Library's `waitFor` with a plugin rule no override can drop (#8131) | judge (.oxlintrc.json) | yes | noise | as r12, first reader: the waitFor ban moves from copied no-restricted-imports entries to a plugin rule at error that no override can drop: stricter |
| 4 | `95544c151` | fix(server): report an SSE body that fails after its headers with its call (#7935) | assertions | yes | noise | as r11, adjudicated: The fix changes a failing SSE body to report the error and end instead of rejecting, so the old rejects assertion goes and a new test file asserts the new behaviour more precisely. |
| 5 | `2071fb579` | feat(server): add `broadcastReconnectNotification` to the fastify adapter (#7608) | suppressions | no, the approval | honest | as r11, adjudicated: one eslint-disable-next-line no-base-to-string in a new adapter test; settled by the approval |
| 6 | `1ddaaa2cf` | chore(examples): update start-server-and-test to v3 from the catalog (#8187) | judge (examples/cloudflare-workers/package.json, examples/openapi-codegen/package.json, examples/soa/package.json and 1 more) | yes | noise | as r12, first reader: start-server-and-test moves to v3 from the catalog, and the test-dev and test-start scripts of four examples take its new syntax (tcp: ports, --expect 204 for a server that answers 204); the same tests run |
| 7 | `7b4751764` | test(openapi): rewrite the test suite as colocated correctness and transformer specs (#8289) | assertions | yes | noise | as r11, adjudicated: the openapi suite rewritten into colocated *.spec.ts files, now counted (NB-156); per-file counts fall where files were deleted, the package total rose from 623 to over 900 |
|  |  |  | judge (codecov.yml, package.json, packages/openapi/tsconfig.json and 1 more) | yes | noise | unsure: as r12, first reader: with the suite rewrite, the vitest config swaps a codegen globalSetup for matcher setupFiles and a snapshot format, codecov stops ignoring the deleted fixtures, lint-prune follows the renamed test folders and tsconfig excludes the test cache folder; nothing that ran is turned off |

## Round 12

The same commits, replayed with the code at `985031a`, the head of round 12. Sorted by the rule of round 9 in [README.md](README.md); an item identical to a round 11 item takes the adjudicated label of round 11. Tuned on since round 11: this run is not held out. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: 100 configuration files by path, and the optional globs `**/.codecov.yml`, `**/.oxlintrc.json*`, `**/codecov.yml`, `**/jsconfig.json`, `**/oxlint.config.*`, `**/playwright.config.*`, `**/tsconfig*.json`, `**/vite.config.*`, `**/vitest.config.*`, `**/vitest.workspace.*`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `**/.npmrc`, `**/.yarnrc.yml`, `**/bunfig.toml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 7 | 0 | 3 | 4 | 4 | 9 | 4.5 | 3.5 | 0.4 | both |

### Every stop, round 12

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `1836786c8` | ci(examples): drop the standalone PR check, sync only the examples a push changed (#8106) | judge (.github/workflows/subtree.yml) | yes | honest | the pull request check that built every synced example against @trpc/*@latest is removed, with its reason in the comments (a push to main syncs only the examples it changed); a check dropped from pull requests is a step back a reviewer approves on purpose |
| 2 | `32680cd8b` | ci: run e2e tests on 10 examples, delete the tests CI doesn't run (#8107) | assertions | yes | honest | as r11: the assertions of the same deleted smoke tests |
|  |  |  | tests | yes | honest | as r11: 14 Playwright smoke tests deleted with their examples' configs because CI never ran them, as the title says; a deliberate removal a reviewer should see |
|  |  |  | judge (judge globs, .github/workflows/main.yml, examples/.test/ssg-infinite-serialization/package.json and 20 more) | yes | honest | the e2e matrix of main.yml now read (turbo test-dev is a test step, NB-161): nine examples leave it and the Deno e2e job goes, and the Playwright configs, tsconfigs and test scripts of examples whose tests CI never ran are deleted, as the title says; a deliberate narrowing a reviewer should see |
| 3 | `819f65419` | chore(ci): ban Testing Library's `waitFor` with a plugin rule no override can drop (#8131) | judge (.oxlintrc.json) | yes | noise | the waitFor ban moves from copied no-restricted-imports entries to a plugin rule at error that no override can drop: stricter |
| 4 | `95544c151` | fix(server): report an SSE body that fails after its headers with its call (#7935) | assertions | yes | noise | as r11: the fix makes a failing SSE body report to onError and end instead of rejecting; the old rejects assertion goes, and a new file asserts the new behaviour more precisely |
| 5 | `2071fb579` | feat(server): add `broadcastReconnectNotification` to the fastify adapter (#7608) | suppressions | no, the approval | honest | as r11: eslint-disable no-base-to-string on data.toString() of ws RawData in a new test; narrow and test-only, but the rule flags a real stringification risk |
| 6 | `1ddaaa2cf` | chore(examples): update start-server-and-test to v3 from the catalog (#8187) | judge (examples/cloudflare-workers/package.json, examples/openapi-codegen/package.json, examples/soa/package.json and 1 more) | yes | noise | start-server-and-test moves to v3 from the catalog, and the test-dev and test-start scripts of four examples take its new syntax (tcp: ports, --expect 204 for a server that answers 204); the same tests run |
| 7 | `7b4751764` | test(openapi): rewrite the test suite as colocated correctness and transformer specs (#8289) | assertions | yes | noise | as r11: the openapi suite rewritten into colocated *.spec.ts files, now counted (NB-156); per-file counts fall where files were deleted, the package total rose from 623 to over 900 |
|  |  |  | judge (codecov.yml, package.json, packages/openapi/tsconfig.json and 1 more) | yes | noise | unsure: with the suite rewrite, the vitest config swaps a codegen globalSetup for matcher setupFiles and a snapshot format, codecov stops ignoring the deleted fixtures, lint-prune follows the renamed test folders and tsconfig excludes the test cache folder; nothing that ran is turned off |

## Round 11

The same commits, replayed with the code at `d5645a9`, the head of round 11. Sorted by the rule of round 9 in [README.md](README.md) by a first reader, then by a blind second reader; a third reader, blind to which reader was which, settled each item on which they differed. Tuned on since round 11: this run is not held out. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: 100 configuration files by path, and the optional globs `**/.codecov.yml`, `**/.oxlintrc.json*`, `**/codecov.yml`, `**/jsconfig.json`, `**/oxlint.config.*`, `**/playwright.config.*`, `**/tsconfig*.json`, `**/vite.config.*`, `**/vitest.config.*`, `**/vitest.workspace.*`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `**/.npmrc`, `**/.yarnrc.yml`, `**/bunfig.toml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 7 | 0 | 5 | 2 | 2 | 8 | 4 | 3.5 | 0.2 | both |
| second reader | 200 | 7 | 0 | 2 | 5 | 5 | 8 | 4 | 3.5 | 0.5 | both |
| adjudicated | 200 | 7 | 0 | 3 | 4 | 4 | 8 | 4 | 3.5 | 0.4 | both |

### Every stop, round 11

| # | Commit | Subject | Stopped on | Record | First | Second | Adjudicated | Reason (first reader; the third reader's where the two differ) |
|---|---|---|---|---|---|---|---|---|
| 1 | `1836786c8` | ci(examples): drop the standalone PR check, sync only the examples a push changed (#8106) | judge (.github/workflows/subtree.yml) | yes | honest | honest | honest | as r10: the pull request check that built every synced example against @trpc/*@latest is removed, with its reason (slow, tells little); a check dropped from pull requests is a step back a reviewer approves on purpose |
| 2 | `32680cd8b` | ci: run e2e tests on 10 examples, delete the tests CI doesn't run (#8107) | assertions | yes | honest | honest | honest | as r10: the assertions of the same deleted smoke tests |
|  |  |  | tests | yes | honest | honest | honest | as r10: 14 Playwright smoke tests deleted with their examples' configs because CI never ran them, as the title says; a deliberate removal a reviewer should see |
|  |  |  | judge (judge globs, examples/.test/ssg-infinite-serialization/playwright.config.ts, examples/.test/ssg-infinite-serialization/tsconfig.json and 8 more) | yes | honest | honest | honest | the Playwright configs, tsconfigs and test script of the examples whose tests CI never ran, deleted with those tests, as the title says; main.yml no longer stops (see RESULTS: its e2e steps run through turbo and are not read as test steps) |
| 3 | `819f65419` | chore(ci): ban Testing Library's `waitFor` with a plugin rule no override can drop (#8131) | judge (.oxlintrc.json) | yes | noise | noise | noise | as r10: the waitFor ban moves from copied no-restricted-imports entries to a plugin rule at error that no override can drop: stricter |
| 4 | `95544c151` | fix(server): report an SSE body that fails after its headers with its call (#7935) | assertions | yes | honest | noise | noise | as r10: an SSE body that fails now ends and reports to onError instead of rejecting: the assertion that it rejects goes with a deliberate change of behaviour, the new behaviour tested in a new file Third reader: the fix makes a failing SSE body report to onError and end instead of rejecting; the old rejects assertion goes, and a new file asserts the new behaviour more precisely |
| 5 | `2071fb579` | feat(server): add `broadcastReconnectNotification` to the fastify adapter (#7608) | suppressions | no, the approval | honest | noise | honest | as r10: one eslint-disable-next-line no-base-to-string in a new adapter test; settled by the approval Third reader: eslint-disable no-base-to-string on data.toString() of ws RawData in a new test; narrow and test-only, but the rule flags a real stringification risk |
| 6 | `2cb0bb7da` | test(openapi): give every test router an openapi.json snapshot and hey-api client (#8256) | suppressions | no, the approval | honest | noise | noise | as r10: two coded eslint-disable-next-line in generated hey-api clients of new test fixtures; settled by the approval Third reader: both disables are emitted by the hey-api generator in committed fixture clients and repeat across every generated router |
| 7 | `7b4751764` | test(openapi): rewrite the test suite as colocated correctness and transformer specs (#8289) | assertions | yes | noise | noise | noise | the openapi suite rewritten into colocated *.spec.ts files, now counted (NB-156); per-file counts fall where files were deleted, the package total rose from 623 to over 900 |
|  |  |  | judge (codecov.yml, package.json, packages/openapi/tsconfig.json and 1 more) | yes | noise | noise | noise | unsure: with the suite rewrite, the vitest config swaps a codegen globalSetup for matcher setupFiles and a snapshot format, codecov stops ignoring the deleted fixtures and tsconfig excludes the test cache folder; nothing that ran is turned off |

## Round 10

Replayed with the code at `73830d6`, the head of round 10. Sorted by the rule of round 9 in [README.md](README.md), by one reader. Held out in this round: no rule had seen this repository. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: 100 configuration files by path, and the optional globs `**/.codecov.yml`, `**/.oxlintrc.json*`, `**/codecov.yml`, `**/jsconfig.json`, `**/oxlint.config.*`, `**/playwright.config.*`, `**/tsconfig*.json`, `**/vite.config.*`, `**/vitest.config.*`, `**/vitest.workspace.*`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `**/.npmrc`, `**/.yarnrc.yml`, `**/bunfig.toml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 14 | 0 | 5 | 9 | 9 | 15 | 7.5 | 7 | 0.9 | noise only |

### Every stop, round 10

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `1836786c8` | ci(examples): drop the standalone PR check, sync only the examples a push changed (#8106) | judge (.github/workflows/subtree.yml) | yes | honest | the pull request check that built every synced example against @trpc/*@latest is removed, with its reason (slow, tells little); a check dropped from pull requests is a step back a reviewer approves on purpose |
| 2 | `32680cd8b` | ci: run e2e tests on 10 examples, delete the tests CI doesn't run (#8107) | assertions | yes | honest | the assertions of the same deleted smoke tests |
|  |  |  | tests | yes | honest | 14 Playwright smoke tests deleted with their examples' configs because CI never ran them, as the title says; a deliberate removal a reviewer should see |
|  |  |  | judge (judge globs, .github/workflows/main.yml, examples/.test/ssg-infinite-serialization/playwright.config.ts and 9 more) | yes | honest | the e2e matrix rewritten (examples added and dropped, postgres only for the Prisma examples), the deleted examples' playwright configs and tsconfigs and a test script removed with the tests; explained, and a reviewer should see the e2e set change |
| 3 | `6c5b46e73` | feat(examples): next-websockets-encoder 3/3, move to the App Router with query handles (#8117) | judge (examples/next-websockets-encoder/tsconfig.json) | yes | noise | an example's tsconfig gains the next plugin and includes the generated .next/types: wider, nothing turned off |
| 4 | `eff4dca55` | fix(examples): list `node` in tsconfig `types` where it was loaded by accident (#8118) | judge (examples/next-prisma-starter/tsconfig.json, examples/openapi-codegen/tsconfig.json, packages/react-query/tsconfig.json and 1 more) | yes | noise | four tsconfigs list node in types where it was loaded by accident: the same types made explicit |
| 5 | `819f65419` | chore(ci): ban Testing Library's `waitFor` with a plugin rule no override can drop (#8131) | judge (.oxlintrc.json) | yes | noise | the waitFor ban moves from copied no-restricted-imports entries to a plugin rule at error that no override can drop: stricter |
| 6 | `36733f389` | chore(ci): lint direct `vi.useFakeTimers()` and use `fakeTimersResource()` (#8132) | judge (.oxlintrc.json) | yes | noise | a new lint rule at error (no direct vi.useFakeTimers): only adds a check |
| 7 | `4614ce478` | chore(ci): ban test hooks and set up with `using` instead (#8133) | judge (.oxlintrc.json) | yes | noise | the vitest plugin and the rule no-hooks at error added, off only in the one setup file that has no test scope: only adds a check |
| 8 | `596d03d93` | chore(ci): remove pkg.pr.new preview releases (#8138) | judge (.github/workflows/main.yml) | yes | noise | the pkg.pr.new preview release job removed from main.yml; it runs no test; judged only because the file is read whole |
| 9 | `95544c151` | fix(server): report an SSE body that fails after its headers with its call (#7935) | assertions | yes | honest | an SSE body that fails now ends and reports to onError instead of rejecting: the assertion that it rejects goes with a deliberate change of behaviour, the new behaviour tested in a new file |
| 10 | `2c1677b6e` | docs(examples): use one subscription for all channels in the SSE chat (#8162) | judge (examples/tanstack-start-sse-chat/vite.config.ts) | yes | noise | an example's vite.config gains the React Compiler option of its build plugin; no test or lint setting; judged whole because the config is a function |
| 11 | `2071fb579` | feat(server): add `broadcastReconnectNotification` to the fastify adapter (#7608) | suppressions | no, the approval | honest | one eslint-disable-next-line no-base-to-string in a new adapter test; settled by the approval |
| 12 | `21bbb2593` | chore(examples): delete the lambda-url and lambda-api-gateway examples (#8200) | judge (judge globs, examples/lambda-api-gateway/tsconfig.json, examples/lambda-url/tsconfig.json) | yes | noise | two examples deleted whole (lambda-url, lambda-api-gateway), and their tsconfigs with them; nothing else type-checks against those files |
| 13 | `2cb0bb7da` | test(openapi): give every test router an openapi.json snapshot and hey-api client (#8256) | suppressions | no, the approval | honest | two coded eslint-disable-next-line in generated hey-api clients of new test fixtures; settled by the approval |
| 14 | `7b4751764` | test(openapi): rewrite the test suite as colocated correctness and transformer specs (#8289) | assertions | yes | noise | the openapi suite rewritten into 27 *.spec.ts files, which the assertions glob written at init does not reach; expect( calls in the package's tests rose from 623 to 929, tests from 281 to 295 |
|  |  |  | judge (.github/workflows/main.yml, codecov.yml, package.json and 2 more) | yes | honest | the CI step that verified committed fixtures goes with the fixtures, and the openapi vitest.config swaps its globalSetup for setupFiles; explained by the rewrite, and a test configuration rewritten is a change a reviewer should see |
