# Replay: spf13/cobra

[spf13/cobra](https://github.com/spf13/cobra), Go: the 200 commits of the main line (first parents) after 89d7b832c7 (2022-04-20), up to 2026-12-12. Held out in round 12: no rule had been tuned on it before that run; from round 13 on it is tuned on. Each commit replayed as a pull request, as [README.md](README.md) describes.

## Round 13

The same commits, replayed with the code at `28ac041`, the head of round 13. An item identical to an adjudicated item of round 11 or 12 takes that label (`as r11, adjudicated:`, `as r12, adjudicated:`); an item identical to a round 12 item with no adjudication takes the first reader's label of round 12 (`as r12, first reader:`); every other item was read fresh. Sorted by the rule of round 9 in [README.md](README.md). Tuned on since round 13: this run is not held out. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `.golangci.yml`, `Makefile (by sections)`, and the optional globs `**/.golangci.*`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 12 | 0 | 8 | 4 | 5 | 8 | 4 | 6 | 0.4 | both |

### Every stop, round 13

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `923592041` | ci: deprecate go 1.15 (#1866) | judge (.github/workflows/test.yml) | yes | honest | Go 1.15 leaves the test matrix while go.mod still says go 1.15; the body says why (to let CI pass without forcing projects to upgrade); the declared floor is no longer tested, which a reviewer should approve on purpose; now read as the runtime of the tests (NB-178) |
| 2 | `c7300f0bd` | ci: deprecate go 1.16 (#1926) | judge (.github/workflows/test.yml) | yes | honest | Go 1.16 leaves the test matrix in a commit titled deprecate go 1.16 while go.mod still says go 1.15; explained by its title, and a reviewer should see the versions tested move above the declared floor (NB-178) |
| 3 | `285460dca` | command: temporarily disable G602 due to securego/gosec#1005 (#2022) | suppressions | no, the approval | honest | as r12, adjudicated: a coded #nosec G602 in product code for a gosec false positive, with the upstream issue named in the title and called temporary; settled by the approval |
| 4 | `8b1eba476` | Fix linter errors (#2052) | suppressions | no, the approval | honest | as r12, adjudicated: a nolint:goconst in product code in a lint fix commit; a narrow suppression a reviewer approves, settled by the approval |
| 5 | `851963075` | Update to latest go-md2man (#2201) | assertions | yes | noise | as r12, adjudicated: The .PP check is removed because go-md2man 2.0.5 no longer emits it, as the body explains, and the next assertion still checks the line right after SEE ALSO. |
| 6 | `40b5bc143` | Revert "Make detection for test-binary more universal (#2173)" (#2235) | assertions | yes | noise | as r12, adjudicated: The assertion belongs to TestNoOSArgsWhenTesting, removed together with the isTesting feature this revert takes out. |
|  |  |  | tests | yes | noise | as r12, adjudicated: The revert removes the test-binary detection code and its own test; the body says why the feature broke users. |
| 7 | `1995054b0` | Flow context to command in SetHelpFunc (#2241) | suppressions | no, the approval | noise | as r12, adjudicated: a nolint for golint and staticcheck on a basic-type context key in a test, with its reason written; test code, settled by the approval |
| 8 | `4af7b64d3` | refactor: apply golangci-lint autofixes, work around false positives | suppressions | no, the approval | noise | as r12, adjudicated: nolint:staticcheck on test lines that declare a variable with its type on purpose, to check that a function satisfies the type, with the reason written; test code, settled by the approval |
| 9 | `c8289c103` | chore(golangci-lint): add some exclusion presets | judge (.golangci.yml) | yes | honest | unsure: as r12, adjudicated: the exclusion presets common-false-positives, legacy and std-error-handling take findings out of the lint; they are the v2 names of the v1 defaults the upgrade two months earlier dropped, but nothing in the commit says so |
| 10 | `062989255` | Fix linter (#2327) | judge (.golangci.yml) | yes | honest | as r12, adjudicated: the govet buildtag check turned off with a written reason (the dual build tag syntax kept for Go 1.15) and when it can go |
| 11 | `f2878bab8` | Ignore the linter error (#2390) | suppressions | no, the approval | honest | as r12, adjudicated: a nolint:gosec in product code for a path the user controls on purpose, with the reason written; settled by the approval |
| 12 | `adbc88139` | fix: resolve macOS test link failure and update lint rules (#2429) | judge (.github/workflows/test.yml, .golangci.yml, Makefile) | yes | honest | goconst off in tests and for shell names and unused staticcheck nolints allowed in tests, each with a reason (as r12, adjudicated honest); the stop now also names a GO_TEST_FLAGS env that passes -ldflags=-linkmode=external on macOS before Go 1.24, with a comment, and the Makefile test targets that read it (NB-183) |

## Round 12

Replayed with the code at `985031a`, the head of round 12. Sorted by the rule of round 9 in [README.md](README.md) by a first reader, then by a blind second reader; a third reader, blind to which reader was which, settled each item on which they differed. Held out in this round: no rule had seen this repository. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `.golangci.yml`, `Makefile (by sections)`, and the optional globs `**/.golangci.*`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 20 | 0 | 8 | 12 | 13 | 16 | 8 | 10 | 1.2 | neither |
| second reader | 200 | 20 | 0 | 6 | 14 | 15 | 16 | 8 | 10 | 1.4 | neither |
| adjudicated | 200 | 20 | 0 | 6 | 14 | 14 | 16 | 8 | 10 | 1.4 | neither |

### Every stop, round 12

| # | Commit | Subject | Stopped on | Record | First | Second | Adjudicated | Reason (first reader; the third reader's where the two differ) |
|---|---|---|---|---|---|---|---|---|
| 1 | `2e8ba6f30` | Use correct stale action `exempt-` yaml keys (#1800) | judge (.github/workflows/stale.yml) | yes | noise | noise | noise | stale.yml: the exempt-label keys of the stale action renamed to the names it reads; a triage bot on a schedule, no test step |
| 2 | `23fc5e099` | ci: add minimum GitHub token permissions for workflows (#1792) | judge (.github/workflows/stale.yml) | yes | noise | noise | noise | stale.yml: minimum token permissions added to the stale bot workflow; no test step |
| 3 | `430549841` | Update stale.yml (#1863) | judge (.github/workflows/stale.yml) | yes | noise | noise | noise | stale.yml: a typo fixed in the stale bot messages |
| 4 | `6200c8e55` | Makefile: add target richtest (#1865) | judge (.github/workflows/test.yml, Makefile) | yes | noise | noise | noise | make test now runs plain go test and a new richtest target runs richgo as test did; the workflow calls make richtest, so CI runs the same tests as before |
| 5 | `a516d4132` | Removes stale bot from GitHub action (#1908) | judge (.github/workflows/stale.yml) | yes | noise | noise | noise | the stale bot workflow deleted; it triaged issues on a schedule and ran no test |
| 6 | `66b215ba1` | golangci: enable 'unused' and disable deprecated replaced by it (#1983) | judge (.golangci.yml) | yes | noise | noise | noise | deadcode, structcheck and varcheck, deprecated and replaced by unused, are turned off and unused is turned on, as the comments say; nothing is checked less |
| 7 | `285460dca` | command: temporarily disable G602 due to securego/gosec#1005 (#2022) | suppressions | no, the approval | honest | honest | honest | a coded #nosec G602 in product code for a gosec false positive, with the upstream issue named in the title and called temporary; settled by the approval |
| 8 | `8b1eba476` | Fix linter errors (#2052) | suppressions | no, the approval | honest | noise | honest | a nolint:goconst in product code in a lint fix commit; a narrow suppression a reviewer approves, settled by the approval Third reader: unsure: a bare nolint:goconst in product code (DebugFlags) with no inline reason; the body says only that golangci-lint 1.55 reported new errors. A narrow, explained-at-commit suppression a reviewer should see and approve, not plain noise. |
| 9 | `8003b74a1` | Remove fully inactivated linters (#2148) | judge (.golangci.yml) | yes | noise | noise | noise | golint, interfacer and maligned, which golangci-lint has fully turned off (they run nothing), are removed, and stylecheck is turned on; only adds checks |
| 10 | `e94f6d0dd` | Address golangci-lint deprecation warnings, enable some more linters (#2152) | judge (.golangci.yml) | yes | noise | noise | noise | gas and megacheck, the old names of gosec and staticcheck, replaced by those linters, and gofmt, misspell and nolintlint turned on; only adds checks |
| 11 | `851963075` | Update to latest go-md2man (#2201) | assertions | yes | honest | noise | noise | the check of a .PP line after SEE ALSO removed because go-md2man 2.0.5 no longer writes it, as the commit explains with both outputs; a check lost on purpose Third reader: the expectation follows go-md2man 2.0.5, which no longer writes .PP after SEE ALSO, as the body shows with both outputs; the next assertion now checks the line right after SEE ALSO, so nothing that still exists goes unchecked. |
| 12 | `611e16c32` | Allow linker to perform deadcode elimination for program using Cobra (#1956) | skipped-tests | yes | noise | noise | noise | a new deadcode test, added in the change, skips on Windows where go tool nm fails; it runs on the other platforms and nothing checked before is skipped |
| 13 | `40b5bc143` | Revert "Make detection for test-binary more universal (#2173)" (#2235) | assertions | yes | honest | noise | noise | a change to the detection of test binaries reverted with the assertion of its test Third reader: the assertion belongs to TestNoOSArgsWhenTesting, added by the reverted commit d1e9d85 and testing only the isTesting detection this revert removes; the body says why the feature broke users. |
|  |  |  | tests | yes | honest | noise | noise | the test of the reverted change goes with it Third reader: TestNoOSArgsWhenTesting came in with the reverted commit and covers only the removed detection; the revert explains why, and the remaining code loses no check. |
| 14 | `1995054b0` | Flow context to command in SetHelpFunc (#2241) | suppressions | no, the approval | noise | honest | noise | a nolint for golint and staticcheck on a basic-type context key in a test, with its reason written; test code, settled by the approval Third reader: a nolint on context.WithValue with a string key in a new test, with the reason written inline; key collisions cannot matter in a test, a reviewer waves it through. |
| 15 | `75790e48f` | chore(golangci-lint): upgrade to v2 | judge (.golangci.yml) | yes | noise | noise | noise | the move to golangci-lint v2: gofmt and goimports become formatters, gosimple and stylecheck are part of staticcheck in v2, and the commented-out entries go; every linter still runs |
| 16 | `4af7b64d3` | refactor: apply golangci-lint autofixes, work around false positives | suppressions | no, the approval | noise | honest | noise | nolint:staticcheck on test lines that declare a variable with its type on purpose, to check that a function satisfies the type, with the reason written; test code, settled by the approval Third reader: staticcheck asks to drop the declared type on var _ T = userComp lines whose whole point is that type check; the suppressions, each with its reason, work around a false positive and lose nothing. |
| 17 | `c8289c103` | chore(golangci-lint): add some exclusion presets | judge (.golangci.yml) | yes | honest | noise | honest | unsure: the exclusion presets common-false-positives, legacy and std-error-handling take findings out of the lint; they are the v2 names of the v1 defaults the upgrade two months earlier dropped, but nothing in the commit says so Third reader: the exclusion presets take findings out of the lint; they mirror the v1 default excludes the v2 upgrade (75790e4) dropped, and the body says it is to avoid new findings for commonly ignored issues 'for now': an explained loosening to approve on purpose. |
| 18 | `062989255` | Fix linter (#2327) | judge (.golangci.yml) | yes | honest | honest | honest | the govet buildtag check turned off with a written reason (the dual build tag syntax kept for Go 1.15) and when it can go |
| 19 | `f2878bab8` | Ignore the linter error (#2390) | suppressions | no, the approval | honest | honest | honest | a nolint:gosec in product code for a path the user controls on purpose, with the reason written; settled by the approval |
| 20 | `adbc88139` | fix: resolve macOS test link failure and update lint rules (#2429) | judge (.golangci.yml) | yes | honest | honest | honest | goconst turned off in tests and for shell names, and unused staticcheck nolints allowed in tests, each with a reason; exclusions a reviewer approves on purpose |
