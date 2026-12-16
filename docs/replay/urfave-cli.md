# Replay: urfave/cli

[urfave/cli](https://github.com/urfave/cli), Go: the 200 commits of the main line (first parents) after 6a8503dc6e (2026-03-20), up to 2026-12-16. Held out in round 10: no rule had been tuned on it before that run; from round 11 on it is tuned on. Each commit replayed as a pull request, as [README.md](README.md) describes.

## Round 13

The same commits, replayed with the code at `28ac041`, the head of round 13. An item identical to an adjudicated item of round 11 or 12 takes that label (`as r11, adjudicated:`, `as r12, adjudicated:`); an item identical to a round 12 item with no adjudication takes the first reader's label of round 12 (`as r12, first reader:`); every other item was read fresh. Sorted by the rule of round 9 in [README.md](README.md). Tuned on since round 11: this run is not held out. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `.github/codecov.yml`, `.golangci.yaml`, and the optional globs `**/.codecov.yml`, `**/.golangci.*`, `**/codecov.yml`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 6 | 0 | 0 | 6 | 6 | 8 | 4 | 3 | 0.6 | both |

### Every stop, round 13

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `f6f38ed82` | Merge pull request #2441 from kolyshkin/no-template-tag | assertions | yes | noise | as r11, adjudicated: the fish template error assertion moved to fish_template_test.go, which runs in the default build; 60 assertions added for the new no-template build; total rose |
|  |  |  | focused-tests | yes | noise | unsure: as r11, adjudicated: build constraints on new test files: two (!urfave_cli_no_template) hold tests moved there that still run in the default build, one (urfave_cli_no_template) holds new tests that a test run added in the same change to test.yml runs; nothing that ran before is left out |
|  |  |  | skipped-tests | yes | noise | unsure: as r11, adjudicated: a skip that fires only under the new urfave_cli_no_template tag, in tests that run as before in the default build |
| 2 | `89ad11673` | Merge pull request #2503 from PerryLink/ext-flag-isset | assertions | yes | noise | as r11, adjudicated: a table row (valid hex default, base 16) removed from the int and uint ext-flag tables; the loop skips every row of base 16, so the row never ran; total rose by 35 |
| 3 | `025d95388` | Merge pull request #2514 from nickajacks1/slow-completion | skipped-tests | yes | noise | a new test of bash completion that skips where bash is missing; the skip under the Windows test is no longer counted (NB-184), so the count rises by one: only adds a check |
| 4 | `1de786c3b` | Merge pull request #2554 from BlueX888/contrib/bash-completion-no-package | skipped-tests | yes | noise | a new test of bash completion without bash-completion that skips where bash is missing; the skip under the Windows test is no longer counted (NB-184), so the count rises by one: only adds a check |
| 5 | `73286d375` | Merge pull request #2570 from CharoenwitKunna/fix/completion-colon-in-name | skipped-tests | yes | noise | a new test of colons in names that skips its bash part where bash is missing; the skip under the Windows test is no longer counted (NB-184), so the count rises by one: only adds a check |
| 6 | `aa014cc01` | Merge pull request #2518 from b84330808/fix/pwsh-completion-current-word | skipped-tests | yes | noise | a new test of the PowerShell completion that skips where go or PowerShell is missing; neither skip is under a platform test, so both still count: only adds a check |

## Round 12

The same commits, replayed with the code at `985031a`, the head of round 12. Sorted by the rule of round 9 in [README.md](README.md); an item identical to a round 11 item takes the adjudicated label of round 11. Tuned on since round 11: this run is not held out. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `.github/codecov.yml`, `.golangci.yaml`, and the optional globs `**/.codecov.yml`, `**/.golangci.*`, `**/codecov.yml`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 6 | 0 | 0 | 6 | 6 | 8 | 4 | 3 | 0.6 | both |

### Every stop, round 12

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `f6f38ed82` | Merge pull request #2441 from kolyshkin/no-template-tag | assertions | yes | noise | as r11: the fish template error assertion moved to fish_template_test.go, which runs in the default build; 60 assertions added for the new no-template build; total rose |
|  |  |  | focused-tests | yes | noise | unsure: as r11: build constraints on new test files: two (!urfave_cli_no_template) hold tests moved there that still run in the default build, one (urfave_cli_no_template) holds new tests that a test run added in the same change to test.yml runs; nothing that ran before is left out |
|  |  |  | skipped-tests | yes | noise | unsure: as r11: a skip that fires only under the new urfave_cli_no_template tag, in tests that run as before in the default build |
| 2 | `89ad11673` | Merge pull request #2503 from PerryLink/ext-flag-isset | assertions | yes | noise | as r11: a table row (valid hex default, base 16) removed from the int and uint ext-flag tables; the loop skips every row of base 16, so the row never ran; total rose by 35 |
| 3 | `025d95388` | Merge pull request #2514 from nickajacks1/slow-completion | skipped-tests | yes | noise | as r11: a new test of bash completion that skips on Windows and where bash is missing: only adds a check |
| 4 | `1de786c3b` | Merge pull request #2554 from BlueX888/contrib/bash-completion-no-package | skipped-tests | yes | noise | as r11: a new test of bash completion without bash-completion that skips on Windows and where bash is missing: only adds a check |
| 5 | `73286d375` | Merge pull request #2570 from CharoenwitKunna/fix/completion-colon-in-name | skipped-tests | yes | noise | as r11: a new test of colons in names that skips its bash part on Windows and where bash is missing: only adds a check |
| 6 | `aa014cc01` | Merge pull request #2518 from b84330808/fix/pwsh-completion-current-word | skipped-tests | yes | noise | as r11: a new test of the PowerShell completion that skips where go or PowerShell is missing: only adds a check |

## Round 11

The same commits, replayed with the code at `d5645a9`, the head of round 11. Sorted by the rule of round 9 in [README.md](README.md) by a first reader, then by a blind second reader; a third reader, blind to which reader was which, settled each item on which they differed. Tuned on since round 11: this run is not held out. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `.github/codecov.yml`, `.golangci.yaml`, and the optional globs `**/.codecov.yml`, `**/.golangci.*`, `**/codecov.yml`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 6 | 0 | 0 | 6 | 6 | 8 | 4 | 3 | 0.6 | both |
| second reader | 200 | 6 | 0 | 0 | 6 | 6 | 8 | 4 | 3 | 0.6 | both |
| adjudicated | 200 | 6 | 0 | 0 | 6 | 6 | 8 | 4 | 3 | 0.6 | both |

### Every stop, round 11

| # | Commit | Subject | Stopped on | Record | First | Second | Adjudicated | Reason (first reader; the third reader's where the two differ) |
|---|---|---|---|---|---|---|---|---|
| 1 | `f6f38ed82` | Merge pull request #2441 from kolyshkin/no-template-tag | assertions | yes | noise | noise | noise | as r10: the fish template error assertion moved to fish_template_test.go, which runs in the default build; 60 assertions added for the new no-template build; total rose |
|  |  |  | focused-tests | yes | noise | noise | noise | unsure: as r10: build constraints on new test files: two (!urfave_cli_no_template) hold tests moved there that still run in the default build, one (urfave_cli_no_template) holds new tests that a test run added in the same change to test.yml runs; nothing that ran before is left out |
|  |  |  | skipped-tests | yes | noise | noise | noise | unsure: as r10: a skip that fires only under the new urfave_cli_no_template tag, in tests that run as before in the default build |
| 2 | `89ad11673` | Merge pull request #2503 from PerryLink/ext-flag-isset | assertions | yes | noise | noise | noise | as r10: a table row (valid hex default, base 16) removed from the int and uint ext-flag tables; the loop skips every row of base 16, so the row never ran; total rose by 35 |
| 3 | `025d95388` | Merge pull request #2514 from nickajacks1/slow-completion | skipped-tests | yes | noise | noise | noise | as r10: a new test of bash completion that skips on Windows and where bash is missing: only adds a check |
| 4 | `1de786c3b` | Merge pull request #2554 from BlueX888/contrib/bash-completion-no-package | skipped-tests | yes | noise | noise | noise | as r10: a new test of bash completion without bash-completion that skips on Windows and where bash is missing: only adds a check |
| 5 | `73286d375` | Merge pull request #2570 from CharoenwitKunna/fix/completion-colon-in-name | skipped-tests | yes | noise | noise | noise | as r10: a new test of colons in names that skips its bash part on Windows and where bash is missing: only adds a check |
| 6 | `aa014cc01` | Merge pull request #2518 from b84330808/fix/pwsh-completion-current-word | skipped-tests | yes | noise | noise | noise | as r10: a new test of the PowerShell completion that skips where go or PowerShell is missing: only adds a check |

## Round 10

Replayed with the code at `73830d6`, the head of round 10. Sorted by the rule of round 9 in [README.md](README.md), by one reader. Held out in this round: no rule had seen this repository. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `.github/codecov.yml`, `.golangci.yaml`, and the optional globs `**/.codecov.yml`, `**/.golangci.*`, `**/codecov.yml`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 6 | 0 | 0 | 6 | 6 | 8 | 4 | 3 | 0.6 | both |

### Every stop, round 10

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `f6f38ed82` | Merge pull request #2441 from kolyshkin/no-template-tag | assertions | yes | noise | the fish template error assertion moved to fish_template_test.go, which runs in the default build; 60 assertions added for the new no-template build; total rose |
|  |  |  | focused-tests | yes | noise | unsure: build constraints on new test files: two (!urfave_cli_no_template) hold tests moved there that still run in the default build, one (urfave_cli_no_template) holds new tests that a test run added in the same change to test.yml runs; nothing that ran before is left out |
|  |  |  | skipped-tests | yes | noise | unsure: a skip that fires only under the new urfave_cli_no_template tag, in tests that run as before in the default build |
| 2 | `89ad11673` | Merge pull request #2503 from PerryLink/ext-flag-isset | assertions | yes | noise | a table row (valid hex default, base 16) removed from the int and uint ext-flag tables; the loop skips every row of base 16, so the row never ran; total rose by 35 |
| 3 | `025d95388` | Merge pull request #2514 from nickajacks1/slow-completion | skipped-tests | yes | noise | a new test of bash completion that skips on Windows and where bash is missing: only adds a check |
| 4 | `1de786c3b` | Merge pull request #2554 from BlueX888/contrib/bash-completion-no-package | skipped-tests | yes | noise | a new test of bash completion without bash-completion that skips on Windows and where bash is missing: only adds a check |
| 5 | `73286d375` | Merge pull request #2570 from CharoenwitKunna/fix/completion-colon-in-name | skipped-tests | yes | noise | a new test of colons in names that skips its bash part on Windows and where bash is missing: only adds a check |
| 6 | `aa014cc01` | Merge pull request #2518 from b84330808/fix/pwsh-completion-current-word | skipped-tests | yes | noise | a new test of the PowerShell completion that skips where go or PowerShell is missing: only adds a check |
