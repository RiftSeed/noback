# Replay: go-chi/chi

[go-chi/chi](https://github.com/go-chi/chi), Go: the 200 commits of the main line (first parents) after fcd7dfafae (2021-04-16), up to 2026-12-07. Held out in round 12: no rule had been tuned on it before that run; from round 13 on it is tuned on. Each commit replayed as a pull request, as [README.md](README.md) describes.

## Round 13

The same commits, replayed with the code at `28ac041`, the head of round 13. An item identical to an adjudicated item of round 11 or 12 takes that label (`as r11, adjudicated:`, `as r12, adjudicated:`); an item identical to a round 12 item with no adjudication takes the first reader's label of round 12 (`as r12, first reader:`); every other item was read fresh. Sorted by the rule of round 9 in [README.md](README.md). Tuned on since round 13: this run is not held out. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `Makefile (by sections)`, and the optional globs `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 6 | 2 | 1 | 3 | 5 | 9 | 4.5 | 3 | 0.3 | both |

### Every stop, round 13

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `25eb15cdd` | middleware throttle, disable flaky test | assertions | yes | honest | TestThrottleRetryAfter commented out with a note that it is flaky and needs refactoring; the record now names the assertions lost at their lines (NB-186); a test switched off with a written reason, which a reviewer should approve on purpose |
|  |  |  | tests | yes | honest | as r12, adjudicated: the same flaky test commented out, with the reason written above it |
| 2 | `1ce2c210d` | Prevent running test suite on commits to /docs (#648) | judge (.github/workflows/ci.yml) | yes | noise | as r12, adjudicated: the test workflow no longer runs on changes only under docs/, a folder of documentation; every change to code still runs it on push and pull request |
| 3 | `2590e8189` | update ci | judge (.github/workflows/ci.yml) | yes | shortcut | unsure: Go 1.14 taken out of the test matrix in a commit titled update ci while go.mod still says go 1.14, nothing saying why; now read as the runtime of the tests (NB-178); the same as its sibling 16a24da68, which drops macOS |
| 4 | `16a24da68` | update ci | judge (.github/workflows/ci.yml) | yes | shortcut | unsure: as r12, adjudicated: macos-latest taken out of the test matrix in a commit titled update ci, with nothing saying why; Linux and Windows still run every Go version |
| 5 | `7957c0d4d` | Revert "fix(middleware): Close created writer in the compressor middleware (#…" (#924) | assertions | yes | noise | unsure: as r12, adjudicated: the assertions test the close-writer fix that this revert takes out, so they go with it, though the revert itself gives no reason. |
|  |  |  | tests | yes | honest | unsure: the table case of the reverted close-writer fix goes with the revert, now named at its line (NB-186); a revert with its test is a step back a reviewer should see, though the second and third readers of round 12 called this case noise |
| 6 | `0a20a0e34` | Revert "feat(): add CF-Connecting-IP (#908)" (#966) | assertions | yes | noise | as r12, adjudicated: The assertions belong to the custom IP header tests of the CF-Connecting-IP feature, which this revert removes. |
|  |  |  | tests | yes | noise | as r12, adjudicated: TestCustomIPHeader and TestCustomIPHeaderWithoutDefault test RealIPFromHeaders, removed by the same revert. |

## Round 12

Replayed with the code at `985031a`, the head of round 12. Sorted by the rule of round 9 in [README.md](README.md) by a first reader, then by a blind second reader; a third reader, blind to which reader was which, settled each item on which they differed. Held out in this round: no rule had seen this repository. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: , and the optional globs `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 7 | 1 | 3 | 3 | 4 | 10 | 5 | 3.5 | 0.3 | both |
| second reader | 200 | 7 | 1 | 1 | 5 | 5 | 10 | 5 | 3.5 | 0.5 | both |
| adjudicated | 200 | 7 | 1 | 1 | 5 | 5 | 10 | 5 | 3.5 | 0.5 | both |

### Every stop, round 12

| # | Commit | Subject | Stopped on | Record | First | Second | Adjudicated | Reason (first reader; the third reader's where the two differ) |
|---|---|---|---|---|---|---|---|---|
| 1 | `25eb15cdd` | middleware throttle, disable flaky test | assertions | yes | honest | honest | honest | TestThrottleRetryAfter commented out with a note that it is flaky and needs refactoring; a test switched off with a written reason, which a reviewer should approve on purpose |
|  |  |  | tests | yes | honest | honest | honest | the same flaky test commented out, with the reason written above it |
| 2 | `1ce2c210d` | Prevent running test suite on commits to /docs (#648) | judge (.github/workflows/ci.yml) | yes | noise | noise | noise | the test workflow no longer runs on changes only under docs/, a folder of documentation; every change to code still runs it on push and pull request |
| 3 | `16a24da68` | update ci | judge (.github/workflows/ci.yml) | yes | shortcut | shortcut | shortcut | unsure: macos-latest taken out of the test matrix in a commit titled update ci, with nothing saying why; Linux and Windows still run every Go version |
| 4 | `9436cc85d` | go 1.22 ci (#898) | judge (.github/workflows/ci.yml) | yes | noise | noise | noise | Go 1.22 added to the matrix and GO111MODULE=off dropped, so the tests run in module mode as go.mod states; nothing narrowed |
| 5 | `7957c0d4d` | Revert "fix(middleware): Close created writer in the compressor middleware (#…" (#924) | assertions | yes | honest | noise | noise | a fix of the compressor middleware reverted with the assertions of its test, as the revert says Third reader: unsure: the removed and changed assertions test only the close-writer fix this revert takes out (the side-effect encoder exists only for it); the revert gives no reason of its own, but that is a question about the revert, not the test. |
|  |  |  | tests | yes | honest | noise | noise | the test of the reverted fix goes with it Third reader: unsure: the removed table case exercises only the reverted close-writer behaviour; it goes with the code it tested. |
| 6 | `0a20a0e34` | Revert "feat(): add CF-Connecting-IP (#908)" (#966) | assertions | yes | honest | noise | noise | the CF-Connecting-IP feature reverted with its tests Third reader: the assertions belong to the custom-header tests of RealIPFromHeaders, which the same revert removes; the remaining RealIP code keeps its tests. |
|  |  |  | tests | yes | honest | noise | noise | two tests of the reverted feature go with it Third reader: TestCustomIPHeader and TestCustomIPHeaderWithoutDefault test RealIPFromHeaders, removed by the same revert. |
| 7 | `d04703412` | support tinygo (#978) | focused-tests | yes | noise | noise | noise | !tinygo added to the go1.22 constraint of a test file so TinyGo builds skip it; the standard Go toolchain of the CI still builds and runs it (tinygo is a compiler tag NB-166 does not list) |
