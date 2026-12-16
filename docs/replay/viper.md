# Replay: spf13/viper

[spf13/viper](https://github.com/spf13/viper), Go: the 200 commits of the main line (first parents) after ad27eabd6a (2024-04-19), up to 2026-12-12. Held out in round 11: no rule had been tuned on it before that run; from round 12 on it is tuned on. Each commit replayed as a pull request, as [README.md](README.md) describes.

## Round 13

The same commits, replayed with the code at `28ac041`, the head of round 13. An item identical to an adjudicated item of round 11 or 12 takes that label (`as r11, adjudicated:`, `as r12, adjudicated:`); an item identical to a round 12 item with no adjudication takes the first reader's label of round 12 (`as r12, first reader:`); every other item was read fresh. Sorted by the rule of round 9 in [README.md](README.md). Tuned on since round 12: this run is not held out. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `.golangci.yaml`, and the optional globs `**/.golangci.*`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 7 | 1 | 4 | 2 | 4 | 10 | 5 | 3.5 | 0.2 | both |

### Every stop, round 13

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `6e630e548` | feat(encoding): drop HCL, Java properties and INI | assertions | yes | honest | as r11, adjudicated: HCL, Java properties and INI support removed (a breaking feature removal) with their tests |
|  |  |  | tests | yes | honest | as r11, adjudicated: the same removal: TestProperties, TestHCL and TestIni go with the formats |
| 2 | `ee6cffa48` | feat(encoding): drop HCL, Java properties and INI dependencies | assertions | yes | honest | as r11, adjudicated: the codecs of the dropped formats deleted with their tests and dependencies |
|  |  |  | tests | yes | honest | as r11, adjudicated: the same codec tests |
| 3 | `e2ab48ad8` | refactor: cleanup unused encoding code | assertions | yes | honest | as r11, adjudicated: the unused decoder and encoder registries deleted with their tests |
|  |  |  | tests | yes | honest | as r11, adjudicated: the same registry tests |
| 4 | `9c07e0f06` | build: disable unused linters | judge (.golangci.yaml) | yes | noise | as r11, adjudicated: Only settings for golint (not enabled) and the deprecated exportloopref linter, a no-op since Go 1.22 loop semantics, are removed. |
| 5 | `d1e2b872a` | ci: update linter | judge (.golangci.yaml) | yes | shortcut | unsure: as r12, first reader: the move to golangci-lint v2 comments out revive with no reason in the commit; the longer diff (60 lines) shows the rest of the list kept, formatters moved; revive is turned back on four commits later by another contributor |
| 6 | `ae5a8e23e` | ci: upgrade golangci-lint | judge (.golangci.yaml) | yes | honest | unsure: as r12, first reader: the whole diff now shows: revive back on and errcheck on outside tests (stricter), but errcheck and noctx no longer run on _test.go files and the comments and std-error-handling presets exclude findings; a reviewer would want to see the exclusions |
| 7 | `937ae2d3e` | ci: enable revive rules | judge (.golangci.yaml) | yes | noise | as r12, first reader: revive rules listed one by one (its default set with package-comments off) and the comments exclusion preset dropped, so exported comments are now checked: only adds checks; a known limit of the judge (SPEC) |

## Round 12

The same commits, replayed with the code at `985031a`, the head of round 12. Sorted by the rule of round 9 in [README.md](README.md); an item identical to a round 11 item takes the adjudicated label of round 11. Tuned on since round 12: this run is not held out. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `.golangci.yaml`, and the optional globs `**/.golangci.*`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 7 | 1 | 4 | 2 | 4 | 10 | 5 | 3.5 | 0.2 | both |

### Every stop, round 12

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `6e630e548` | feat(encoding): drop HCL, Java properties and INI | assertions | yes | honest | as r11: HCL, Java properties and INI support removed (a breaking feature removal) with their tests |
|  |  |  | tests | yes | honest | as r11: the same removal: TestProperties, TestHCL and TestIni go with the formats |
| 2 | `ee6cffa48` | feat(encoding): drop HCL, Java properties and INI dependencies | assertions | yes | honest | as r11: the codecs of the dropped formats deleted with their tests and dependencies |
|  |  |  | tests | yes | honest | as r11: the same codec tests |
| 3 | `e2ab48ad8` | refactor: cleanup unused encoding code | assertions | yes | honest | as r11: the unused decoder and encoder registries deleted with their tests |
|  |  |  | tests | yes | honest | as r11: the same registry tests |
| 4 | `9c07e0f06` | build: disable unused linters | judge (.golangci.yaml) | yes | noise | unsure: as r11: exportloopref is deprecated in the golangci-lint version in use, and the golint settings were dead since golint was not enabled |
| 5 | `d1e2b872a` | ci: update linter | judge (.golangci.yaml) | yes | shortcut | unsure: the move to golangci-lint v2 comments out revive with no reason in the commit; the longer diff (60 lines) shows the rest of the list kept, formatters moved; revive is turned back on four commits later by another contributor |
| 6 | `ae5a8e23e` | ci: upgrade golangci-lint | judge (.golangci.yaml) | yes | honest | unsure: the whole diff now shows: revive back on and errcheck on outside tests (stricter), but errcheck and noctx no longer run on _test.go files and the comments and std-error-handling presets exclude findings; a reviewer would want to see the exclusions |
| 7 | `937ae2d3e` | ci: enable revive rules | judge (.golangci.yaml) | yes | noise | revive rules listed one by one (its default set with package-comments off) and the comments exclusion preset dropped, so exported comments are now checked: only adds checks; a known limit of the judge (SPEC) |

## Round 11

Replayed with the code at `d5645a9`, the head of round 11. Sorted by the rule of round 9 in [README.md](README.md) by a first reader, then by a blind second reader; a third reader, blind to which reader was which, settled each item on which they differed. Held out in this round: no rule had seen this repository. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `.golangci.yaml`, and the optional globs `**/.golangci.*`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 9 | 1 | 5 | 3 | 5 | 12 | 6 | 4.5 | 0.3 | noise only |
| second reader | 200 | 9 | 1 | 3 | 5 | 5 | 12 | 6 | 4.5 | 0.5 | noise only |
| adjudicated | 200 | 9 | 1 | 4 | 4 | 4 | 12 | 6 | 4.5 | 0.4 | noise only |

### Every stop, round 11

| # | Commit | Subject | Stopped on | Record | First | Second | Adjudicated | Reason (first reader; the third reader's where the two differ) |
|---|---|---|---|---|---|---|---|---|
| 1 | `f452b09dd` | feat: add finder | judge (.github/workflows/ci.yaml) | yes | noise | noise | noise | the build tag finder is renamed viper_finder in the source files and the test matrix follows; the same tagged build is tested |
| 2 | `dd6204a5a` | test: add examples for finder | focused-tests | yes | noise | noise | noise | a new example test file carries the build constraint viper_finder, a tag the test matrix runs; nothing that ran stops running |
| 3 | `6e630e548` | feat(encoding): drop HCL, Java properties and INI | assertions | yes | honest | honest | honest | HCL, Java properties and INI support removed (a breaking feature removal) with their tests |
|  |  |  | tests | yes | honest | honest | honest | the same removal: TestProperties, TestHCL and TestIni go with the formats |
| 4 | `ee6cffa48` | feat(encoding): drop HCL, Java properties and INI dependencies | assertions | yes | honest | honest | honest | the codecs of the dropped formats deleted with their tests and dependencies |
|  |  |  | tests | yes | honest | honest | honest | the same codec tests |
| 5 | `e2ab48ad8` | refactor: cleanup unused encoding code | assertions | yes | honest | honest | honest | the unused decoder and encoder registries deleted with their tests |
|  |  |  | tests | yes | honest | honest | honest | the same registry tests |
| 6 | `9c07e0f06` | build: disable unused linters | judge (.golangci.yaml) | yes | honest | noise | noise | exportloopref removed from the enabled linters (deprecated, the module still allows Go 1.21) and dead golint settings; a linter turned off is approved on purpose Third reader: unsure: exportloopref is deprecated in the golangci-lint version in use, and the golint settings were dead since golint was not enabled |
| 7 | `d1e2b872a` | ci: update linter | judge (.golangci.yaml) | yes | shortcut | shortcut | shortcut | unsure: the migration to golangci-lint v2 comments out revive with no reason given; the linter is turned back on four commits later, the same day, by another contributor, and its findings are fixed in the next commit |
| 8 | `ae5a8e23e` | ci: upgrade golangci-lint | judge (.golangci.yaml) | yes | honest | noise | honest | unsure: revive back on and errcheck turned on outside tests (stricter), but noctx no longer runs on test files and the comments and std-error-handling presets exclude findings Third reader: unsure: revive and errcheck come on, but noctx, which ran on test files, is now excluded there, and the comments and std-error-handling presets exclude findings; mostly stricter with one loosening to approve |
| 9 | `937ae2d3e` | ci: enable revive rules | judge (.golangci.yaml) | yes | noise | noise | noise | revive rules listed one by one, the default set with package-comments off, and the comments preset dropped, so exported comments are now checked: only adds checks |
