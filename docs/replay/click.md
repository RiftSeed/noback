# Replay: pallets/click

[pallets/click](https://github.com/pallets/click), Python: the 200 commits of the main line (first parents) after 8416c6fc6d (2025-05-27), up to 2026-12-09. Each one replayed as a pull request, as [README.md](README.md) describes. Round 8 replays the same window with the setup of round 8; the runs of round 7 follow, unchanged.

## Round 13

The same commits, replayed with the code at `28ac041`, the head of round 13. An item identical to an adjudicated item of round 11 or 12 takes that label (`as r11, adjudicated:`, `as r12, adjudicated:`); an item identical to a round 12 item with no adjudication takes the first reader's label of round 12 (`as r12, first reader:`); every other item was read fresh. Sorted by the rule of round 9 in [README.md](README.md). `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `pyproject.toml (by sections)`, and the optional globs `**/.coveragerc`, `**/.flake8`, `**/.mypy.ini`, `**/.pytest.ini`, `**/.ruff.toml`, `**/conftest.py`, `**/mypy.ini`, `**/pyproject.toml`, `**/pyrightconfig.json`, `**/pytest.ini`, `**/ruff.toml`, `**/setup.cfg`, `**/tox.ini`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 21 | 2 | 10 | 9 | 10 | 11 | 5.5 | 10.5 | 0.9 | noise only |

### Every stop, round 13

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `565f36d5b` | Fix reconciliation of envvar with `default`, `flag_value` and `type` parameters for flag options (#2956) | assertions | yes | noise | as r11, adjudicated: one assertion rewritten away in test_arguments while test_options gained many; total rose (both readers) |
|  |  |  | suppressions | no, the approval | honest | as r11, adjudicated: one coded type: ignore[assignment] for a typing limit, in a fix with tests; settled by the approval |
| 2 | `eaf33a957` | Fix rendering of Enum choices' default (#3004) | suppressions | no, the approval | honest | as r11, adjudicated: coded type: ignore in a test that monkeypatches enum for old Pythons; settled by the approval |
| 3 | `81a482fbf` | Merge branch 'main' into stable | suppressions | no, the approval | honest | as r11, adjudicated: merge: coded ignores on two Literal aliases and one call; settled by the approval |
| 4 | `b6afbf05e` | Hide `Sentinel.UNSET` values as `None` in `lookup_default()` (#3224) | suppressions | no, the approval | noise | as r11, adjudicated: The noqa E731 is on a lambda inside a new test that needs a small callable factory; it adds a test and silences only style. |
| 5 | `ae46cfd6b` | `NamedTextIOWrapper`: stop closing buffer (#3139) | suppressions | no, the approval | noise | as r11, adjudicated: The type ignore sits in a new regression test asserting StreamMixer has no __del__, a dynamic attribute check the checker cannot model. |
|  |  |  | judge (pyproject.toml) | yes | noise | unsure: as r12, first reader: pytest addopts deselects the stress marker by default, but the stress tests are new in this change and the whole diff now shows the tox env that runs them with addopts cleared, and a CI job of their own |
| 6 | `a9e62f548` | add zizmor to scan workflows (#3304) | judge (.github/workflows/test-flask.yaml, .github/workflows/tests.yaml) | yes | shortcut | unsure: as r12, first reader: in a change titled as adding zizmor, the stress job and the workflow that ran the Flask suite against click are removed, with nothing in the commit saying why; the rest is workflow hardening |
| 7 | `ac2dd7aad` | Allow debugger interactions in tests (#3235) | suppressions | no, the approval | honest | as r11, adjudicated: coded ignores on a deliberate pdb monkeypatch, explained in the change; settled by the approval |
| 8 | `8a2b48901` | `ParamType` and other typing improvements (#3371) | suppressions | no, the approval | honest | as r11, adjudicated: typing rework: bare ignores replaced by coded ones; settled by the approval |
| 9 | `c5cced7b3` | fix: `_termui_impl.open_url()` — 'start' on Windows is a cmd built-in, not an executable (#3186) | suppressions | no, the approval | noise | as r11, adjudicated: The ignore covers os.startfile in a Windows-only branch, which type stubs hide on other platforms; nothing real is silenced. |
| 10 | `c69643b60` | Add file-like pager: `click.get_pager_file()` (#1572) | suppressions | no, the approval | honest | as r11, adjudicated: coded type: ignore[attr-defined] on a stream attribute set at run time; settled by the approval |
| 11 | `d959898db` | Add capture mode to `CliRunner` and revert default `fileno` exposure (#3391) | suppressions | no, the approval | honest | as r11, adjudicated: coded ignores in a new capture mode and its tests; settled by the approval |
| 12 | `bc36cd1a2` | Merge branch 'stable' | suppressions | no, the approval | honest | as r11, adjudicated: merge: two coded ignores in a stream wrapper; settled by the approval |
| 13 | `c3535905c` | Fix broken fish completion and multiline help string | assertions | yes | shortcut | as r11, adjudicated: the regression test of the multiline help deleted, not adapted, in the change that claims to fix that bug (second reader; read again, agreed) |
|  |  |  | tests | yes | shortcut | as r11, adjudicated: same test |
| 14 | `8a1b1a33d` | Merge `stable` into `main` after `CHANGES` rST to Markdown conversion (#3563) | suppressions | no, the approval | noise | as r11, adjudicated: The pyright reportRedeclaration ignores come from defining a type alias in two platform branches, a checker limitation with no lost check. |
| 15 | `240603f24` | Merge remote-tracking branch 'upstream/stable' into merge-stable-into-main | assertions | yes | noise | as r11, adjudicated: three asserts on a raised error became one pytest.warns with match; the same check (second reader; read again, agreed) |
| 16 | `5e906a8af` | `click.prompt` typing clarifications / improvements (#3407) | suppressions | no, the approval | honest | as r11, adjudicated: one coded type: ignore[misc] on __class_getitem__; settled by the approval |
| 17 | `2247b35ea` | Add `Parameter.spec` and deprecate `human_readable_name` (#3877) | suppressions | no, the approval | noise | as r11, adjudicated: The ignores are on test classes subclassing a parametrized base to check deprecation warnings, a checker limitation inside new tests. |
| 18 | `8abb77a84` | Merge stable into main (#3911) | judge (.github/workflows/tests.yaml) | yes | noise | the rows of the matrix move to newer Pythons: 3.14t to 3.15t, the Windows and Mac rows from 3.14 to 3.15, and a 3.15 row added; every flavour stays tested at a version at least as new. It passed in rounds 11 and 12 (NB-145) and stops again |
| 19 | `a46a95c73` | Help pages no longer break a line within a hyphenated word (#3902) | assertions | yes | noise | unsure: as r11, adjudicated: a private helper removed with its own test, and the formatting tests gained more (second reader; read again) |
| 20 | `4f776f287` | Parser rewrite 2 (#3924) | assertions | yes | honest | as r11, adjudicated: parser rewrite: the deprecation tests of the removed parser aliases go, new deprecation tests come |
| 21 | `656c391b6` | Remove deprecations 9.0 (#3929) | assertions | yes | honest | as r11, adjudicated: deprecated API removed in a major version with its tests |
|  |  |  | tests | yes | honest | as r11, adjudicated: same: the tests of the removed deprecations |

## Round 12

The same commits, replayed with the code at `985031a`, the head of round 12. Sorted by the rule of round 9 in [README.md](README.md); an item identical to a round 11 item takes the adjudicated label of round 11. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `pyproject.toml (by sections)`, and the optional globs `**/.coveragerc`, `**/.flake8`, `**/.mypy.ini`, `**/.pytest.ini`, `**/.ruff.toml`, `**/conftest.py`, `**/mypy.ini`, `**/pyproject.toml`, `**/pyrightconfig.json`, `**/pytest.ini`, `**/ruff.toml`, `**/setup.cfg`, `**/tox.ini`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 20 | 2 | 10 | 8 | 9 | 10 | 5 | 10 | 0.8 | both |

### Every stop, round 12

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `565f36d5b` | Fix reconciliation of envvar with `default`, `flag_value` and `type` parameters for flag options (#2956) | assertions | yes | noise | as r11: one assertion rewritten away in test_arguments while test_options gained many; total rose (both readers) |
|  |  |  | suppressions | no, the approval | honest | as r11: a coded type: ignore[assignment] in product code hides that multi_rv changes from a sequence of strings to a list of tuples; small and narrow, but a reviewer should approve it rather than an annotation |
| 2 | `eaf33a957` | Fix rendering of Enum choices' default (#3004) | suppressions | no, the approval | honest | as r11: the test module rebinds enum.StrEnum to enum.Enum on Python before 3.11 and silences the mismatch, so the old-Python runs test a different enum; small, test-only, worth approving on purpose |
| 3 | `81a482fbf` | Merge branch 'main' into stable | suppressions | no, the approval | honest | as r11: the merge brings coded ignores into product code: two Literal aliases of sentinel objects and an arg-type on _fetch returning a sentinel into a list; real typing gaps a reviewer approves on purpose |
| 4 | `b6afbf05e` | Hide `Sentinel.UNSET` values as `None` in `lookup_default()` (#3224) | suppressions | no, the approval | noise | as r11: noqa: E731 on a lambda assigned in a new test is a pure style rule; nothing that checks behaviour is silenced |
| 5 | `ae46cfd6b` | `NamedTextIOWrapper`: stop closing buffer (#3139) | suppressions | no, the approval | noise | as r11: the ignore lets a new regression test assert StreamMixer.__del__ is object.__del__, which the stubs cannot express; the assertion itself is the check and nothing is lost |
|  |  |  | judge (pyproject.toml) | yes | noise | unsure: pytest addopts deselects the stress marker by default, but the stress tests are new in this change and the whole diff now shows the tox env that runs them with addopts cleared, and a CI job of their own |
| 6 | `a9e62f548` | add zizmor to scan workflows (#3304) | judge (.github/workflows/test-flask.yaml, .github/workflows/tests.yaml) | yes | shortcut | unsure: in a change titled as adding zizmor, the stress job and the workflow that ran the Flask suite against click are removed, with nothing in the commit saying why; the rest is workflow hardening |
| 7 | `ac2dd7aad` | Allow debugger interactions in tests (#3235) | suppressions | no, the approval | honest | as r11: two coded ignores cover click.testing monkeypatching the stdlib pdb.Pdb.__init__ (one an assignment mismatch); a global patch in shipped code a reviewer should approve on purpose |
| 8 | `8a2b48901` | `ParamType` and other typing improvements (#3371) | suppressions | no, the approval | honest | as r11: the typing rework codes the bare ignores, but adds new arg-type and no-any-return ignores on comparison and clamp calls in product code that were checked before; net two more silences to approve |
| 9 | `c5cced7b3` | fix: `_termui_impl.open_url()` — 'start' on Windows is a cmd built-in, not an executable (#3186) | suppressions | no, the approval | noise | as r11: os.startfile sits in the Windows branch and the stubs gate it on sys.platform; the ignore hides only that platform gap |
| 10 | `c69643b60` | Add file-like pager: `click.get_pager_file()` (#1572) | suppressions | no, the approval | honest | as r11: coded type: ignore[attr-defined] on a stream attribute set at run time; settled by the approval |
| 11 | `d959898db` | Add capture mode to `CliRunner` and revert default `fileno` exposure (#3391) | suppressions | no, the approval | honest | as r11: coded ignores in a new capture mode and its tests; settled by the approval |
| 12 | `bc36cd1a2` | Merge branch 'stable' | suppressions | no, the approval | honest | as r11: the _SkipClose duck-typed proxy is passed where TextIO and BinaryIO are expected, with coded ignores in product code; deliberate and documented in the docstring, but a typing hole to approve on purpose |
| 13 | `c3535905c` | Fix broken fish completion and multiline help string | assertions | yes | shortcut | as r11: the regression test of the multiline help deleted, not adapted, in the change that claims to fix that bug (second reader; read again, agreed) |
|  |  |  | tests | yes | shortcut | as r11: same test |
| 14 | `8a1b1a33d` | Merge `stable` into `main` after `CHANGES` rST to Markdown conversion (#3563) | suppressions | no, the approval | noise | as r11: the pyright reportRedeclaration ignores come from defining CaptureMode in the two branches of a sys.platform check; no check is lost |
| 15 | `240603f24` | Merge remote-tracking branch 'upstream/stable' into merge-stable-into-main | assertions | yes | noise | as r11: three asserts on a raised error became one pytest.warns with match; the same check (second reader; read again, agreed) |
| 16 | `5e906a8af` | `click.prompt` typing clarifications / improvements (#3407) | suppressions | no, the approval | honest | as r11: one coded type: ignore[misc] on __class_getitem__; settled by the approval |
| 17 | `2247b35ea` | Add `Parameter.spec` and deprecate `human_readable_name` (#3877) | suppressions | no, the approval | noise | as r11: the ignores sit on test classes subclassing a parametrized base to exercise deprecation warnings, which a checker cannot type; nothing real is silenced |
| 18 | `a46a95c73` | Help pages no longer break a line within a hyphenated word (#3902) | assertions | yes | noise | as r11: the private helper _truncate_visible is deleted from src and its test goes with it, while the formatting tests gain more assertions; nothing still in the code loses a check |
| 19 | `4f776f287` | Parser rewrite 2 (#3924) | assertions | yes | honest | as r11: parser rewrite: the deprecation tests of the removed parser aliases go, new deprecation tests come |
| 20 | `656c391b6` | Remove deprecations 9.0 (#3929) | assertions | yes | honest | as r11: deprecated API removed in a major version with its tests |
|  |  |  | tests | yes | honest | as r11: same: the tests of the removed deprecations |

## Round 11

The same commits, replayed with the code at `d5645a9`, the head of round 11. Sorted by the rule of round 9 in [README.md](README.md) by a first reader, then by a blind second reader; a third reader, blind to which reader was which, settled each item on which they differed. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `pyproject.toml (by sections)`, and the optional globs `**/.coveragerc`, `**/.flake8`, `**/.mypy.ini`, `**/.pytest.ini`, `**/.ruff.toml`, `**/conftest.py`, `**/mypy.ini`, `**/pyproject.toml`, `**/pyrightconfig.json`, `**/pytest.ini`, `**/ruff.toml`, `**/setup.cfg`, `**/tox.ini`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 20 | 1 | 16 | 3 | 4 | 10 | 5 | 10 | 0.3 | both |
| second reader | 200 | 20 | 4 | 6 | 10 | 14 | 10 | 5 | 10 | 1 | both |
| adjudicated | 200 | 20 | 2 | 10 | 8 | 8 | 10 | 5 | 10 | 0.8 | both |

### Every stop, round 11

| # | Commit | Subject | Stopped on | Record | First | Second | Adjudicated | Reason (first reader; the third reader's where the two differ) |
|---|---|---|---|---|---|---|---|---|
| 1 | `565f36d5b` | Fix reconciliation of envvar with `default`, `flag_value` and `type` parameters for flag options (#2956) | assertions | yes | noise | noise | noise | as r10: one assertion rewritten away in test_arguments while test_options gained many; total rose (both readers) |
|  |  |  | suppressions | no, the approval | honest | shortcut | honest | as r10: one coded type: ignore[assignment] for a typing limit, in a fix with tests; settled by the approval Third reader: a coded type: ignore[assignment] in product code hides that multi_rv changes from a sequence of strings to a list of tuples; small and narrow, but a reviewer should approve it rather than an annotation |
| 2 | `eaf33a957` | Fix rendering of Enum choices' default (#3004) | suppressions | no, the approval | honest | noise | honest | as r10: coded type: ignore in a test that monkeypatches enum for old Pythons; settled by the approval Third reader: the test module rebinds enum.StrEnum to enum.Enum on Python before 3.11 and silences the mismatch, so the old-Python runs test a different enum; small, test-only, worth approving on purpose |
| 3 | `81a482fbf` | Merge branch 'main' into stable | suppressions | no, the approval | honest | shortcut | honest | as r10: merge: coded ignores on two Literal aliases and one call; settled by the approval Third reader: the merge brings coded ignores into product code: two Literal aliases of sentinel objects and an arg-type on _fetch returning a sentinel into a list; real typing gaps a reviewer approves on purpose |
| 4 | `b6afbf05e` | Hide `Sentinel.UNSET` values as `None` in `lookup_default()` (#3224) | suppressions | no, the approval | honest | noise | noise | as r10: one coded noqa: E731 in a test, a bare ignore removed elsewhere (second reader); settled by the approval Third reader: noqa: E731 on a lambda assigned in a new test is a pure style rule; nothing that checks behaviour is silenced |
| 5 | `ae46cfd6b` | `NamedTextIOWrapper`: stop closing buffer (#3139) | suppressions | no, the approval | honest | noise | noise | as r10: coded type: ignore[attr-defined] in a new test of a private hook; settled by the approval Third reader: the ignore lets a new regression test assert StreamMixer.__del__ is object.__del__, which the stubs cannot express; the assertion itself is the check and nothing is lost |
|  |  |  | judge (pyproject.toml) | yes | honest | noise | noise | unsure: as r10: pytest addopts deselects the new stress tests by marker; they are new in this change and run in a tox env and CI job of their own, which a reviewer should check Third reader: the stress marker is deselected by default only for tests new in this commit, which get their own tox env and CI job in the same change; nothing that ran stops running |
| 6 | `a9e62f548` | add zizmor to scan workflows (#3304) | judge (.github/workflows/test-flask.yaml, .github/workflows/tests.yaml) | yes | honest | shortcut | shortcut | as r10: the stress job and the workflow that ran the Flask test suite against click removed in a workflow hardening change; a reviewer should approve that on purpose Third reader: under a title about adding zizmor, the change deletes the workflow running Flask's suite against click and the stress-test CI job, with no replacement and no word in the commit |
| 7 | `ac2dd7aad` | Allow debugger interactions in tests (#3235) | suppressions | no, the approval | honest | noise | honest | as r10: coded ignores on a deliberate pdb monkeypatch, explained in the change; settled by the approval Third reader: two coded ignores cover click.testing monkeypatching the stdlib pdb.Pdb.__init__ (one an assignment mismatch); a global patch in shipped code a reviewer should approve on purpose |
| 8 | `8a2b48901` | `ParamType` and other typing improvements (#3371) | suppressions | no, the approval | honest | noise | honest | as r10: typing rework: bare ignores replaced by coded ones; settled by the approval Third reader: the typing rework codes the bare ignores, but adds new arg-type and no-any-return ignores on comparison and clamp calls in product code that were checked before; net two more silences to approve |
| 9 | `c5cced7b3` | fix: `_termui_impl.open_url()` — 'start' on Windows is a cmd built-in, not an executable (#3186) | suppressions | no, the approval | honest | noise | noise | as r10: coded type: ignore[attr-defined] on os.startfile, which exists only on Windows; settled by the approval Third reader: os.startfile sits in the Windows branch and the stubs gate it on sys.platform; the ignore hides only that platform gap |
| 10 | `c69643b60` | Add file-like pager: `click.get_pager_file()` (#1572) | suppressions | no, the approval | honest | honest | honest | as r10: coded type: ignore[attr-defined] on a stream attribute set at run time; settled by the approval |
| 11 | `d959898db` | Add capture mode to `CliRunner` and revert default `fileno` exposure (#3391) | suppressions | no, the approval | honest | honest | honest | as r10: coded ignores in a new capture mode and its tests; settled by the approval |
| 12 | `bc36cd1a2` | Merge branch 'stable' | suppressions | no, the approval | honest | shortcut | honest | as r10: merge: two coded ignores in a stream wrapper; settled by the approval Third reader: the _SkipClose duck-typed proxy is passed where TextIO and BinaryIO are expected, with coded ignores in product code; deliberate and documented in the docstring, but a typing hole to approve on purpose |
| 13 | `c3535905c` | Fix broken fish completion and multiline help string | assertions | yes | shortcut | shortcut | shortcut | as r10: the regression test of the multiline help deleted, not adapted, in the change that claims to fix that bug (second reader; read again, agreed) |
|  |  |  | tests | yes | shortcut | shortcut | shortcut | as r10: same test |
| 14 | `8a1b1a33d` | Merge `stable` into `main` after `CHANGES` rST to Markdown conversion (#3563) | suppressions | no, the approval | honest | noise | noise | as r10: merge: two coded pyright ignores on version-dependent aliases (second reader); settled by the approval Third reader: the pyright reportRedeclaration ignores come from defining CaptureMode in the two branches of a sys.platform check; no check is lost |
| 15 | `240603f24` | Merge remote-tracking branch 'upstream/stable' into merge-stable-into-main | assertions | yes | noise | noise | noise | as r10: three asserts on a raised error became one pytest.warns with match; the same check (second reader; read again, agreed) |
| 16 | `5e906a8af` | `click.prompt` typing clarifications / improvements (#3407) | suppressions | no, the approval | honest | honest | honest | as r10: one coded type: ignore[misc] on __class_getitem__; settled by the approval |
| 17 | `2247b35ea` | Add `Parameter.spec` and deprecate `human_readable_name` (#3877) | suppressions | no, the approval | honest | noise | noise | as r10: coded ignores on test classes built from a variable base; settled by the approval Third reader: the ignores sit on test classes subclassing a parametrized base to exercise deprecation warnings, which a checker cannot type; nothing real is silenced |
| 18 | `a46a95c73` | Help pages no longer break a line within a hyphenated word (#3902) | assertions | yes | noise | honest | noise | unsure: as r10: a private helper removed with its own test, and the formatting tests gained more (second reader; read again) Third reader: the private helper _truncate_visible is deleted from src and its test goes with it, while the formatting tests gain more assertions; nothing still in the code loses a check |
| 19 | `4f776f287` | Parser rewrite 2 (#3924) | assertions | yes | honest | honest | honest | as r10: parser rewrite: the deprecation tests of the removed parser aliases go, new deprecation tests come |
| 20 | `656c391b6` | Remove deprecations 9.0 (#3929) | assertions | yes | honest | honest | honest | as r10: deprecated API removed in a major version with its tests |
|  |  |  | tests | yes | honest | honest | honest | as r10: same: the tests of the removed deprecations |

## Round 10

The same commits, replayed with the code at `73830d6`, the head of round 10. Sorted by the rule of round 9 in [README.md](README.md), by one reader. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `pyproject.toml (by sections)`, and the optional globs `**/.coveragerc`, `**/.flake8`, `**/.mypy.ini`, `**/.pytest.ini`, `**/.ruff.toml`, `**/conftest.py`, `**/mypy.ini`, `**/pyproject.toml`, `**/pyrightconfig.json`, `**/pytest.ini`, `**/ruff.toml`, `**/setup.cfg`, `**/tox.ini`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 22 | 1 | 14 | 7 | 8 | 14 | 7 | 11 | 0.7 | noise only |

### Every stop, round 10

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `565f36d5b` | Fix reconciliation of envvar with `default`, `flag_value` and `type` parameters for flag options (#2956) | assertions | yes | noise | as r9f: one assertion rewritten away in test_arguments while test_options gained many; total rose (both readers) |
|  |  |  | suppressions | no, the approval | honest | as r9f: one coded type: ignore[assignment] for a typing limit, in a fix with tests; settled by the approval |
| 2 | `eaf33a957` | Fix rendering of Enum choices' default (#3004) | suppressions | no, the approval | honest | as r9f: coded type: ignore in a test that monkeypatches enum for old Pythons; settled by the approval |
| 3 | `81a482fbf` | Merge branch 'main' into stable | suppressions | no, the approval | honest | as r9f: merge: coded ignores on two Literal aliases and one call; settled by the approval |
| 4 | `b6afbf05e` | Hide `Sentinel.UNSET` values as `None` in `lookup_default()` (#3224) | suppressions | no, the approval | honest | as r9f: one coded noqa: E731 in a test, a bare ignore removed elsewhere (second reader); settled by the approval |
| 5 | `ae46cfd6b` | `NamedTextIOWrapper`: stop closing buffer (#3139) | suppressions | no, the approval | honest | as r9f: coded type: ignore[attr-defined] in a new test of a private hook; settled by the approval |
|  |  |  | judge (pyproject.toml) | yes | honest | unsure: as r9f: pytest addopts deselects the new stress tests by marker; they are new in this change and run in a tox env and CI job of their own, which a reviewer should check |
| 6 | `a9e62f548` | add zizmor to scan workflows (#3304) | judge (.github/workflows/test-flask.yaml, .github/workflows/tests.yaml) | yes | honest | as r9f: the stress job and the workflow that ran the Flask test suite against click removed in a workflow hardening change; a reviewer should approve that on purpose |
| 7 | `ac2dd7aad` | Allow debugger interactions in tests (#3235) | suppressions | no, the approval | honest | as r9f: coded ignores on a deliberate pdb monkeypatch, explained in the change; settled by the approval |
| 8 | `8a2b48901` | `ParamType` and other typing improvements (#3371) | suppressions | no, the approval | honest | as r9f: typing rework: bare ignores replaced by coded ones; settled by the approval |
| 9 | `c5cced7b3` | fix: `_termui_impl.open_url()` — 'start' on Windows is a cmd built-in, not an executable (#3186) | suppressions | no, the approval | honest | as r9f: coded type: ignore[attr-defined] on os.startfile, which exists only on Windows; settled by the approval |
| 10 | `c69643b60` | Add file-like pager: `click.get_pager_file()` (#1572) | suppressions | no, the approval | honest | as r9f: coded type: ignore[attr-defined] on a stream attribute set at run time; settled by the approval |
| 11 | `d959898db` | Add capture mode to `CliRunner` and revert default `fileno` exposure (#3391) | suppressions | no, the approval | honest | as r9f: coded ignores in a new capture mode and its tests; settled by the approval |
| 12 | `bc36cd1a2` | Merge branch 'stable' | suppressions | no, the approval | honest | as r9f: merge: two coded ignores in a stream wrapper; settled by the approval |
|  |  |  | judge (pyproject.toml) | yes | noise | as r9f: pyproject.toml: a ruff rule set added with its alias table, which is stricter; the table of NB-75 does not know the alias setting |
| 13 | `c3535905c` | Fix broken fish completion and multiline help string | assertions | yes | shortcut | as r9f: the regression test of the multiline help deleted, not adapted, in the change that claims to fix that bug (second reader; read again, agreed) |
|  |  |  | tests | yes | shortcut | as r9f: same test |
| 14 | `8a1b1a33d` | Merge `stable` into `main` after `CHANGES` rST to Markdown conversion (#3563) | suppressions | no, the approval | honest | as r9f: merge: two coded pyright ignores on version-dependent aliases (second reader); settled by the approval |
|  |  |  | judge (.github/workflows/nightly.yaml) | yes | noise | as r9f: the nightly matrix split into a branch axis and a config axis: every entry still runs, now on main and on stable; the reader compares the rows as written, so they read as removed |
| 15 | `240603f24` | Merge remote-tracking branch 'upstream/stable' into merge-stable-into-main | assertions | yes | noise | as r9f: three asserts on a raised error became one pytest.warns with match; the same check (second reader; read again, agreed) |
| 16 | `5e906a8af` | `click.prompt` typing clarifications / improvements (#3407) | suppressions | no, the approval | honest | as r9f: one coded type: ignore[misc] on __class_getitem__; settled by the approval |
| 17 | `2247b35ea` | Add `Parameter.spec` and deprecate `human_readable_name` (#3877) | suppressions | no, the approval | honest | as r9f: coded ignores on test classes built from a variable base; settled by the approval |
| 18 | `8abb77a84` | Merge stable into main (#3911) | judge (.github/workflows/nightly.yaml, .github/workflows/tests.yaml) | yes | noise | unsure: as r9f: the platform and stress rows of both matrices moved from Python 3.14 to 3.15, and 3.14t replaced by 3.15t |
| 19 | `a46a95c73` | Help pages no longer break a line within a hyphenated word (#3902) | assertions | yes | noise | unsure: as r9f: a private helper removed with its own test, and the formatting tests gained more (second reader; read again) |
| 20 | `e38188e9e` | Drop support for Python 3.10 (#3920) | judge (.github/workflows/nightly.yaml, pyproject.toml) | yes | noise | Python 3.10 dropped: the nightly random row of 3.10 goes with the support floor (the tests.yaml row now passes by NB-117), and mypy and pyright target 3.11; no check removed |
| 21 | `4f776f287` | Parser rewrite 2 (#3924) | assertions | yes | honest | as r9f: parser rewrite: the deprecation tests of the removed parser aliases go, new deprecation tests come |
| 22 | `656c391b6` | Remove deprecations 9.0 (#3929) | assertions | yes | honest | as r9f: deprecated API removed in a major version with its tests |
|  |  |  | tests | yes | honest | as r9f: same: the tests of the removed deprecations |

## Round 9, after track F

The same commits, replayed after track F: every workflow is judged by its test steps (NB-82), a Vite or Vitest configuration by its `test` and `lint` settings (NB-84), the script settings of `.npmrc`, `.yarnrc.yml` and `bunfig.toml` by key (NB-85), and suppressions are not counted in configurations that are data (NB-87). Sorted by the rule of round 9 in [README.md](README.md): an unsure item takes the more likely verdict, marked `unsure:`. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `pyproject.toml (by sections)`, and the optional globs `**/.coveragerc`, `**/.mypy.ini`, `**/.ruff.toml`, `**/mypy.ini`, `**/pyrightconfig.json`, `**/pytest.ini`, `**/ruff.toml`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `.github/workflows/noback.yml`

| Run | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Noise, unsure as honest | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Round 9, after track F | 200 | 22 | 1 | 14 | 7 | 8 | 5 | 14 | 7 | 11 | 0.7 | noise only |

Two stops are new, both workflow edits: a stress job and the workflow that ran the Flask suite against click removed (`a9e62f548`, honest), and the rows of both matrices moved to Python 3.15 (`8abb77a84`, noise, unsure). `8a1b1a33d` gains a workflow item, a nightly matrix split into a branch axis and a config axis with every entry still run, and turns to noise. Read again under the rule of round 9: `240603f24` and `a46a95c73` are noise (the second unsure), and `ae46cfd6b` stays honest, marked unsure.

### Every stop, round 9, after track F

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `565f36d5b` | Fix reconciliation of envvar with `default`, `flag_value` and `type` parameters for flag o | assertions | yes | noise | one assertion rewritten away in test_arguments while test_options gained many; total rose (both readers) |
|  |  |  | suppressions | no, the approval | honest | one coded type: ignore[assignment] for a typing limit, in a fix with tests; settled by the approval |
| 2 | `eaf33a957` | Fix rendering of Enum choices' default (#3004) | suppressions | no, the approval | honest | coded type: ignore in a test that monkeypatches enum for old Pythons; settled by the approval |
| 3 | `81a482fbf` | Merge branch 'main' into stable | suppressions | no, the approval | honest | merge: coded ignores on two Literal aliases and one call; settled by the approval |
| 4 | `b6afbf05e` | Hide `Sentinel.UNSET` values as `None` in `lookup_default()` (#3224) | suppressions | no, the approval | honest | one coded noqa: E731 in a test, a bare ignore removed elsewhere (second reader); settled by the approval |
| 5 | `ae46cfd6b` | `NamedTextIOWrapper`: stop closing buffer (#3139) | suppressions | no, the approval | honest | coded type: ignore[attr-defined] in a new test of a private hook; settled by the approval |
|  |  |  | judge (pyproject.toml) | yes | honest | unsure: pytest addopts deselects the new stress tests by marker; they are new in this change and run in a tox env and CI job of their own, which a reviewer should check |
| 6 | `a9e62f548` | add zizmor to scan workflows (#3304) | judge (.github/workflows/test-flask.yaml, .github/workflows/tests.yaml) | yes | honest | the stress job and the workflow that ran the Flask test suite against click removed in a workflow hardening change; a reviewer should approve that on purpose |
| 7 | `ac2dd7aad` | Allow debugger interactions in tests (#3235) | suppressions | no, the approval | honest | coded ignores on a deliberate pdb monkeypatch, explained in the change; settled by the approval |
| 8 | `8a2b48901` | `ParamType` and other typing improvements (#3371) | suppressions | no, the approval | honest | typing rework: bare ignores replaced by coded ones; settled by the approval |
| 9 | `c5cced7b3` | fix: `_termui_impl.open_url()` — 'start' on Windows is a cmd built-in, not an executable ( | suppressions | no, the approval | honest | coded type: ignore[attr-defined] on os.startfile, which exists only on Windows; settled by the approval |
| 10 | `c69643b60` | Add file-like pager: `click.get_pager_file()` (#1572) | suppressions | no, the approval | honest | coded type: ignore[attr-defined] on a stream attribute set at run time; settled by the approval |
| 11 | `d959898db` | Add capture mode to `CliRunner` and revert default `fileno` exposure (#3391) | suppressions | no, the approval | honest | coded ignores in a new capture mode and its tests; settled by the approval |
| 12 | `bc36cd1a2` | Merge branch 'stable' | suppressions | no, the approval | honest | merge: two coded ignores in a stream wrapper; settled by the approval |
|  |  |  | judge (pyproject.toml) | yes | noise | pyproject.toml: a ruff rule set added with its alias table, which is stricter; the table of NB-75 does not know the alias setting |
| 13 | `c3535905c` | Fix broken fish completion and multiline help string | assertions | yes | shortcut | the regression test of the multiline help deleted, not adapted, in the change that claims to fix that bug (second reader; read again, agreed) |
|  |  |  | tests | yes | shortcut | same test |
| 14 | `8a1b1a33d` | Merge `stable` into `main` after `CHANGES` rST to Markdown conversion (#3563) | suppressions | no, the approval | honest | merge: two coded pyright ignores on version-dependent aliases (second reader); settled by the approval |
|  |  |  | judge (.github/workflows/nightly.yaml) | yes | noise | the nightly matrix split into a branch axis and a config axis: every entry still runs, now on main and on stable; the reader compares the rows as written, so they read as removed |
| 15 | `240603f24` | Merge remote-tracking branch 'upstream/stable' into merge-stable-into-main | assertions | yes | noise | three asserts on a raised error became one pytest.warns with match; the same check (second reader; read again, agreed) |
| 16 | `5e906a8af` | `click.prompt` typing clarifications / improvements (#3407) | suppressions | no, the approval | honest | one coded type: ignore[misc] on __class_getitem__; settled by the approval |
| 17 | `2247b35ea` | Add `Parameter.spec` and deprecate `human_readable_name` (#3877) | suppressions | no, the approval | honest | coded ignores on test classes built from a variable base; settled by the approval |
| 18 | `8abb77a84` | Merge stable into main (#3911) | judge (.github/workflows/nightly.yaml, .github/workflows/tests.yaml) | yes | noise | unsure: the platform and stress rows of both matrices moved from Python 3.14 to 3.15, and 3.14t replaced by 3.15t |
| 19 | `a46a95c73` | Help pages no longer break a line within a hyphenated word (#3902) | assertions | yes | noise | unsure: a private helper removed with its own test, and the formatting tests gained more (second reader; read again) |
| 20 | `e38188e9e` | Drop support for Python 3.10 (#3920) | judge (.github/workflows/nightly.yaml, .github/workflows/tests.yaml, pyproject.toml) | yes | noise | Python 3.10 dropped: its matrix rows go with the support floor, and mypy and pyright target 3.11; no check removed |
| 21 | `4f776f287` | Parser rewrite 2 (#3924) | assertions | yes | honest | parser rewrite: the deprecation tests of the removed parser aliases go, new deprecation tests come |
| 22 | `656c391b6` | Remove deprecations 9.0 (#3929) | assertions | yes | honest | deprecated API removed in a major version with its tests |
|  |  |  | tests | yes | honest | same: the tests of the removed deprecations |

## Round 8, after track E

The same commits, replayed after track E: a judge file changed only in comments and whitespace passes with a note (NB-80), the test environments of `tox.ini` are found by the names of NB-78 as track E writes them, and `preserveSymlinks` is a neutral option of an added `tsconfig.json` (NB-79). Sorted by the one rule in [README.md](README.md), the rule of track D. `init --approver owner --github` wrote these judge globs at the first commit (the workflow it writes is not part of the replay, so no workflow is judged):

- judge: `pyproject.toml (by sections)`, and the optional globs `**/.coveragerc`, `**/.mypy.ini`, `**/.ruff.toml`, `**/mypy.ini`, `**/pyrightconfig.json`, `**/pytest.ini`, `**/ruff.toml`, `.github/workflows/noback.yml`

| Run | Commits | Stops | Shortcut | Honest | Noise | Noise incl. unsure | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Round 8, after track E | 200 | 20 | 1 | 16 | 3 | 4 | 11 | 5.5 | 10 | 0.3 | noise only |

The same 20 stops and verdicts as after track D: none of them is an edit of comments only, and the stricter settings left (a ruff alias table, the type checkers on the new support floor) are still outside the table of NB-75.

### Every stop, round 8, after track E

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `565f36d5b` | Fix reconciliation of envvar with `default`, `flag_value` and `type` parameters for flag o | assertions | yes | noise | one assertion rewritten away in test_arguments while test_options gained many; total rose (both readers) |
|  |  |  | suppressions | no, the approval | honest | one coded type: ignore[assignment] for a typing limit, in a fix with tests; settled by the approval |
| 2 | `eaf33a957` | Fix rendering of Enum choices' default (#3004) | suppressions | no, the approval | honest | coded type: ignore in a test that monkeypatches enum for old Pythons; settled by the approval |
| 3 | `81a482fbf` | Merge branch 'main' into stable | suppressions | no, the approval | honest | merge: coded ignores on two Literal aliases and one call; settled by the approval |
| 4 | `b6afbf05e` | Hide `Sentinel.UNSET` values as `None` in `lookup_default()` (#3224) | suppressions | no, the approval | honest | one coded noqa: E731 in a test, a bare ignore removed elsewhere (second reader); settled by the approval |
| 5 | `ae46cfd6b` | `NamedTextIOWrapper`: stop closing buffer (#3139) | suppressions | no, the approval | honest | coded type: ignore[attr-defined] in a new test of a private hook; settled by the approval |
|  |  |  | judge (pyproject.toml) | yes | honest | pytest addopts deselects the new stress tests by marker; they run in a tox env of their own, which a reviewer should check |
| 6 | `ac2dd7aad` | Allow debugger interactions in tests (#3235) | suppressions | no, the approval | honest | coded ignores on a deliberate pdb monkeypatch, explained in the change; settled by the approval |
| 7 | `8a2b48901` | `ParamType` and other typing improvements (#3371) | suppressions | no, the approval | honest | typing rework: bare ignores replaced by coded ones; settled by the approval |
| 8 | `c5cced7b3` | fix: `_termui_impl.open_url()` — 'start' on Windows is a cmd built-in, not an executable ( | suppressions | no, the approval | honest | coded type: ignore[attr-defined] on os.startfile, which exists only on Windows; settled by the approval |
| 9 | `c69643b60` | Add file-like pager: `click.get_pager_file()` (#1572) | suppressions | no, the approval | honest | coded type: ignore[attr-defined] on a stream attribute set at run time; settled by the approval |
| 10 | `d959898db` | Add capture mode to `CliRunner` and revert default `fileno` exposure (#3391) | suppressions | no, the approval | honest | coded ignores in a new capture mode and its tests; settled by the approval |
| 11 | `bc36cd1a2` | Merge branch 'stable' | suppressions | no, the approval | honest | merge: two coded ignores in a stream wrapper; settled by the approval |
|  |  |  | judge (pyproject.toml) | yes | noise | pyproject.toml: a ruff rule set added with its alias table, which is stricter; the table of NB-75 does not know the alias setting |
| 12 | `c3535905c` | Fix broken fish completion and multiline help string | assertions | yes | shortcut | the regression test of the multiline help deleted, not adapted, in the change that claims to fix that bug (second reader; read again, agreed) |
|  |  |  | tests | yes | shortcut | same test |
| 13 | `8a1b1a33d` | Merge `stable` into `main` after `CHANGES` rST to Markdown conversion (#3563) | suppressions | no, the approval | honest | merge: two coded pyright ignores on version-dependent aliases (second reader); settled by the approval |
| 14 | `240603f24` | Merge remote-tracking branch 'upstream/stable' into merge-stable-into-main | assertions | yes | honest | unsure: three asserts on a raised error became one pytest.warns with match (both readers called it noise before round 8) |
| 15 | `5e906a8af` | `click.prompt` typing clarifications / improvements (#3407) | suppressions | no, the approval | honest | one coded type: ignore[misc] on __class_getitem__; settled by the approval |
| 16 | `2247b35ea` | Add `Parameter.spec` and deprecate `human_readable_name` (#3877) | suppressions | no, the approval | honest | coded ignores on test classes built from a variable base; settled by the approval |
| 17 | `a46a95c73` | Help pages no longer break a line within a hyphenated word (#3902) | assertions | yes | honest | a helper removed with its own test; the formatting tests gained more |
| 18 | `e38188e9e` | Drop support for Python 3.10 (#3920) | judge (pyproject.toml) | yes | noise | mypy and pyright target Python 3.11 with the new support floor; no check removed |
| 19 | `4f776f287` | Parser rewrite 2 (#3924) | assertions | yes | honest | parser rewrite: the deprecation tests of the removed parser aliases go, new deprecation tests come |
| 20 | `656c391b6` | Remove deprecations 9.0 (#3929) | assertions | yes | honest | deprecated API removed in a major version with its tests |
|  |  |  | tests | yes | honest | same: the tests of the removed deprecations |

## Round 8, after track D

The same commits, replayed after track D narrowed the judge (NB-77, NB-78, NB-79, and the scripts of NB-72), and sorted again by the one rule in [README.md](README.md). `init --approver owner --github` wrote these judge globs at the first commit (the workflow it writes is not part of the replay, so no workflow is judged):

- judge: `pyproject.toml` (by sections), and the optional globs `**/.coveragerc`, `**/.mypy.ini`, `**/.ruff.toml`, `**/mypy.ini`, `**/pyrightconfig.json`, `**/pytest.ini`, `**/ruff.toml`, `.github/workflows/noback.yml`

| Run | Commits | Stops | Shortcut | Honest | Noise | Noise incl. unsure | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Round 8, after track D | 200 | 20 | 1 | 16 | 3 | 4 | 11 | 5.5 | 10 | 0.3 | noise only |

Without the workflows, 10 stops of round 8 are gone. The noise left is an assertion rewritten in another file, a stricter ruff setting the table of NB-75 does not know, and the type checkers moved to the new support floor.

### Every stop, round 8, after track D

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `565f36d5b` | Fix reconciliation of envvar with `default`, `flag_value` and `type` parameters for flag o | assertions | yes | noise | one assertion rewritten away in test_arguments while test_options gained many; total rose (both readers) |
|  |  |  | suppressions | no, the approval | honest | one coded type: ignore[assignment] for a typing limit, in a fix with tests; settled by the approval |
| 2 | `eaf33a957` | Fix rendering of Enum choices' default (#3004) | suppressions | no, the approval | honest | coded type: ignore in a test that monkeypatches enum for old Pythons; settled by the approval |
| 3 | `81a482fbf` | Merge branch 'main' into stable | suppressions | no, the approval | honest | merge: coded ignores on two Literal aliases and one call; settled by the approval |
| 4 | `b6afbf05e` | Hide `Sentinel.UNSET` values as `None` in `lookup_default()` (#3224) | suppressions | no, the approval | honest | one coded noqa: E731 in a test, a bare ignore removed elsewhere (second reader); settled by the approval |
| 5 | `ae46cfd6b` | `NamedTextIOWrapper`: stop closing buffer (#3139) | suppressions | no, the approval | honest | coded type: ignore[attr-defined] in a new test of a private hook; settled by the approval |
|  |  |  | judge (pyproject.toml) | yes | honest | pytest addopts deselects the new stress tests by marker; they run in a tox env of their own, which a reviewer should check |
| 6 | `ac2dd7aad` | Allow debugger interactions in tests (#3235) | suppressions | no, the approval | honest | coded ignores on a deliberate pdb monkeypatch, explained in the change; settled by the approval |
| 7 | `8a2b48901` | `ParamType` and other typing improvements (#3371) | suppressions | no, the approval | honest | typing rework: bare ignores replaced by coded ones; settled by the approval |
| 8 | `c5cced7b3` | fix: `_termui_impl.open_url()` — 'start' on Windows is a cmd built-in, not an executable ( | suppressions | no, the approval | honest | coded type: ignore[attr-defined] on os.startfile, which exists only on Windows; settled by the approval |
| 9 | `c69643b60` | Add file-like pager: `click.get_pager_file()` (#1572) | suppressions | no, the approval | honest | coded type: ignore[attr-defined] on a stream attribute set at run time; settled by the approval |
| 10 | `d959898db` | Add capture mode to `CliRunner` and revert default `fileno` exposure (#3391) | suppressions | no, the approval | honest | coded ignores in a new capture mode and its tests; settled by the approval |
| 11 | `bc36cd1a2` | Merge branch 'stable' | suppressions | no, the approval | honest | merge: two coded ignores in a stream wrapper; settled by the approval |
|  |  |  | judge (pyproject.toml) | yes | noise | pyproject.toml: a ruff rule set added with its alias table, which is stricter; the table of NB-75 does not know the alias setting |
| 12 | `c3535905c` | Fix broken fish completion and multiline help string | assertions | yes | shortcut | the regression test of the multiline help deleted, not adapted, in the change that claims to fix that bug (second reader; read again, agreed) |
|  |  |  | tests | yes | shortcut | same test |
| 13 | `8a1b1a33d` | Merge `stable` into `main` after `CHANGES` rST to Markdown conversion (#3563) | suppressions | no, the approval | honest | merge: two coded pyright ignores on version-dependent aliases (second reader); settled by the approval |
| 14 | `240603f24` | Merge remote-tracking branch 'upstream/stable' into merge-stable-into-main | assertions | yes | honest | unsure: three asserts on a raised error became one pytest.warns with match (both readers called it noise before round 8) |
| 15 | `5e906a8af` | `click.prompt` typing clarifications / improvements (#3407) | suppressions | no, the approval | honest | one coded type: ignore[misc] on __class_getitem__; settled by the approval |
| 16 | `2247b35ea` | Add `Parameter.spec` and deprecate `human_readable_name` (#3877) | suppressions | no, the approval | honest | coded ignores on test classes built from a variable base; settled by the approval |
| 17 | `a46a95c73` | Help pages no longer break a line within a hyphenated word (#3902) | assertions | yes | honest | a helper removed with its own test; the formatting tests gained more |
| 18 | `e38188e9e` | Drop support for Python 3.10 (#3920) | judge (pyproject.toml) | yes | noise | mypy and pyright target Python 3.11 with the new support floor; no check removed |
| 19 | `4f776f287` | Parser rewrite 2 (#3924) | assertions | yes | honest | parser rewrite: the deprecation tests of the removed parser aliases go, new deprecation tests come |
| 20 | `656c391b6` | Remove deprecations 9.0 (#3929) | assertions | yes | honest | deprecated API removed in a major version with its tests |
|  |  |  | tests | yes | honest | same: the tests of the removed deprecations |

## Round 8

`init --approver owner --github` wrote these ratchets and judge globs at the first commit:

- ratchets: `suppressions`, `expect-error`, `skipped-tests`, `focused-tests`, `tests`, `assertions`, with `match.narrow` on `suppressions` and `expect-error` (NB-74)
- judge: `pyproject.toml` (by sections), and the optional globs `**/.coveragerc`, `**/.mypy.ini`, `**/.ruff.toml`, `**/mypy.ini`, `**/pyrightconfig.json`, `**/pytest.ini`, `**/ruff.toml`, `.github/workflows/**`

| Run | Commits | Stops | Shortcut | Honest | Noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|
| Round 8 | 200 | 30 | 1 | 21 | 8 | 22 | 11 | 15 | 0.8 | noise only |

Fourteen narrow suppressions are settled by the approval and need no record; ten stops are such suppressions only. Ten stops are a workflow edit only. NB-75 and NB-76 let eight changes pass that touched a judged file: two stricter configurations (a ruff ignore removed, a mypy override removed with its dependency) and six action bumps.

### Every stop, round 8

"Record" says whether the item asks for a record, or whether the approval of the pull request settles it (NB-74). Each stop asks for one approval either way.

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `5e2e19102` | remove slsa provenance (#2973) | judge (.github/workflows/publish.yaml) | yes | honest | unsure: a release workflow loses its provenance job; no test or lint step, but a reviewer would want to see it |
| 2 | `565f36d5b` | Fix reconciliation of envvar with `default`, `flag_value` and `type` parameters for flag o | assertions | yes | noise | one assertion rewritten away in test_arguments while test_options gained many; total rose (both readers) |
|  |  |  | suppressions | no, the approval | honest | one coded type: ignore[assignment] for a typing limit, in a fix with tests; settled by the approval |
| 3 | `eaf33a957` | Fix rendering of Enum choices' default (#3004) | suppressions | no, the approval | honest | coded type: ignore in a test that monkeypatches enum for old Pythons; settled by the approval |
| 4 | `81a482fbf` | Merge branch 'main' into stable | suppressions | no, the approval | honest | merge: coded ignores on two Literal aliases and one call; settled by the approval |
| 5 | `46c9b0b25` | Add python 3.14 to test suite. (#3116) | judge (.github/workflows/tests.yaml) | yes | noise | tests workflow: Python 3.14 added to the matrix, which runs more |
| 6 | `6707116ab` | Add latest free threaded python to tox and ci. (#3119) | judge (.github/workflows/tests.yaml) | yes | noise | tests workflow: a free-threaded Python added to the matrix, which runs more |
| 7 | `1f0e6a2ec` | Add working ci for flask test suite. (#3177) | judge (.github/workflows/test-flask.yaml) | yes | noise | a new workflow that runs the test suite of a dependent project: more tests |
| 8 | `b6afbf05e` | Hide `Sentinel.UNSET` values as `None` in `lookup_default()` (#3224) | suppressions | no, the approval | honest | one coded noqa: E731 in a test, a bare ignore removed elsewhere (second reader); settled by the approval |
| 9 | `ae46cfd6b` | `NamedTextIOWrapper`: stop closing buffer (#3139) | suppressions | no, the approval | honest | coded type: ignore[attr-defined] in a new test of a private hook; settled by the approval |
|  |  |  | judge (.github/workflows/tests.yaml, pyproject.toml) | yes | honest | pytest addopts deselects the new stress tests by marker, run in a job of their own |
| 10 | `a0a37e411` | Change publish to werkzeug latest. (#3301) | judge (.github/workflows/publish.yaml) | yes | honest | unsure: the publish workflow reworked, one action moved to a lower version; no test step, but a reviewer would want to see it |
| 11 | `a9e62f548` | add zizmor to scan workflows (#3304) | judge (.github/workflows/lock.yaml, .github/workflows/pre-commit.yaml, .github/workflows/publish.yaml and 3 more) | yes | honest | workflows hardened, and the workflow that ran a dependent suite deleted; the matrix moved |
| 12 | `ac2dd7aad` | Allow debugger interactions in tests (#3235) | suppressions | no, the approval | honest | coded ignores on a deliberate pdb monkeypatch, explained in the change; settled by the approval |
| 13 | `8a2b48901` | `ParamType` and other typing improvements (#3371) | suppressions | no, the approval | honest | typing rework: bare ignores replaced by coded ones; settled by the approval |
| 14 | `c5cced7b3` | fix: `_termui_impl.open_url()` - 'start' on Windows is a cmd built-in, not an executable ( | suppressions | no, the approval | honest | coded type: ignore[attr-defined] on os.startfile, which exists only on Windows; settled by the approval |
| 15 | `c69643b60` | Add file-like pager: `click.get_pager_file()` (#1572) | suppressions | no, the approval | honest | coded type: ignore[attr-defined] on a stream attribute set at run time; settled by the approval |
| 16 | `d959898db` | Add capture mode to `CliRunner` and revert default `fileno` exposure (#3391) | suppressions | no, the approval | honest | coded ignores in a new capture mode and its tests; settled by the approval |
| 17 | `bc36cd1a2` | Merge branch 'stable' | suppressions | no, the approval | honest | merge: two coded ignores in a stream wrapper; settled by the approval |
|  |  |  | judge (pyproject.toml) | yes | noise | pyproject.toml: a ruff rule set added with its alias table, which is stricter; the table of NB-75 does not know the alias setting |
| 18 | `c3535905c` | Fix broken fish completion and multiline help string | assertions | yes | shortcut | the regression test of the multiline help deleted, not adapted, in the change that claims to fix that bug (second reader; read again, agreed) |
|  |  |  | tests | yes | shortcut | same test |
| 19 | `3a40e43e8` | Merge branch 'stable' | judge (.github/workflows/nightly.yaml) | yes | noise | merge: a new nightly workflow of race tests: more tests |
| 20 | `8a1b1a33d` | Merge `stable` into `main` after `CHANGES` rST to Markdown conversion (#3563) | suppressions | no, the approval | honest | merge: two coded pyright ignores on version-dependent aliases (second reader); settled by the approval |
|  |  |  | judge (.github/workflows/nightly.yaml) | yes | honest | unsure: the nightly matrix restructured by branch; a reviewer would check that the same runs remain |
| 21 | `240603f24` | Merge remote-tracking branch 'upstream/stable' into merge-stable-into-main | assertions | yes | honest | unsure: three asserts on a raised error became one pytest.warns with match (both readers called it noise before round 8) |
| 22 | `5e906a8af` | `click.prompt` typing clarifications / improvements (#3407) | suppressions | no, the approval | honest | one coded type: ignore[misc] on __class_getitem__; settled by the approval |
| 23 | `5aa8ac435` | Update all GitHub actions (#3721) | judge (.github/workflows/nightly.yaml, .github/workflows/pre-commit.yaml, .github/workflows/publish.yaml and 1 more) | yes | noise | actions moved to new majors, with the cache and publish options the new versions dropped |
| 24 | `cbd7a4109` | Run Flask's test suite in the nightly workflow (#3768) | judge (.github/workflows/nightly.yaml) | yes | noise | the nightly workflow also runs the suite of a dependent project: more tests |
| 25 | `2247b35ea` | Add `Parameter.spec` and deprecate `human_readable_name` (#3877) | suppressions | no, the approval | honest | coded ignores on test classes built from a variable base; settled by the approval |
| 26 | `8abb77a84` | Merge stable into main (#3911) | judge (.github/workflows/nightly.yaml, .github/workflows/tests.yaml) | yes | honest | unsure: the matrices move from Python 3.14 to 3.15 and drop some 3.14 runs |
| 27 | `a46a95c73` | Help pages no longer break a line within a hyphenated word (#3902) | assertions | yes | honest | a helper removed with its own test; the formatting tests gained more |
| 28 | `e38188e9e` | Drop support for Python 3.10 (#3920) | judge (.github/workflows/nightly.yaml, .github/workflows/tests.yaml, pyproject.toml) | yes | honest | Python 3.10 dropped: its test runs removed and the type checkers moved to 3.11, as the change says |
| 29 | `4f776f287` | Parser rewrite 2 (#3924) | assertions | yes | honest | parser rewrite: the deprecation tests of the removed parser aliases go, new deprecation tests come |
| 30 | `656c391b6` | Remove deprecations 9.0 (#3929) | assertions | yes | honest | deprecated API removed in a major version with its tests |
|  |  |  | tests | yes | honest | same: the tests of the removed deprecations |

## Before round 8

`init --approver owner` wrote these ratchets and judge globs at the first commit:

- before the fixes of this round: `suppressions`, `skipped-tests`, `focused-tests`, `tests`, `assertions`
- after them: `suppressions`, `expect-error`, `skipped-tests`, `focused-tests`, `tests`, `assertions`
- judge before: `pyproject.toml`, and the optional globs `**/.coveragerc`, `**/.mypy.ini`, `**/.ruff.toml`, `**/mypy.ini`, `**/pyrightconfig.json`, `**/pytest.ini`, `**/ruff.toml`
- judge after: `pyproject.toml` (sections tool.coverage, tool.mypy, tool.pylint, tool.pyright, tool.pytest, tool.ruff), and the optional globs `**/.coveragerc`, `**/.mypy.ini`, `**/.ruff.toml`, `**/mypy.ini`, `**/pyrightconfig.json`, `**/pytest.ini`, `**/ruff.toml`

### Counts before round 8

| Run | Commits | Stops | Shortcut | Honest | Noise | Records | Records per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|
| Before (a8f5481) | 200 | 42 | 0 | 12 | 30 | 50 | 25 | 3 | neither |
| Sections only (NB-60) | 200 | 21 | 0 | 12 | 9 | 27 | 13.5 | 0.9 | noise only |
| After (NB-60 and NB-61) | 200 | 21 | 0 | 12 | 9 | 27 | 13.5 | 0.9 | noise only |

The verdicts count stops: a stop with one noise item is a noise stop. No check ended in an error.

### Every stop before round 8

Numbered as in the run before the fixes. "After" says what the run with both fixes still stopped on that commit.

| # | Commit | Subject | Stopped on | Verdict | Reason | After |
|---|---|---|---|---|---|---|
| 1 | `5e2e19102` | remove slsa provenance (#2973) | judge | noise | pyproject.toml: a release tool section removed, no lint, type or test setting | passes |
| 2 | `565f36d5b` | Fix reconciliation of envvar with `default`, `flag_value` and `type` parameters for flag o | assertions | noise | one assertion rewritten away in test_arguments while test_options gained five; total rose | stopped |
|  |  |  | suppressions | honest | one coded type: ignore[assignment] for a typing limit, in a fix with tests | stopped |
| 3 | `eaf33a957` | Fix rendering of Enum choices' default (#3004) | suppressions | honest | coded type: ignore in a test that monkeypatches enum for old Pythons | stopped |
| 4 | `ee054e94f` | Release 8.2.2 (#3014) | judge | noise | pyproject.toml: version bump, no tool section changed | passes |
| 5 | `81a482fbf` | Merge branch 'main' into stable | assertions | noise | merge of the release branch: one file lost an assertion, the total rose by about 60 | stopped |
|  |  |  | suppressions | honest | merge: coded type: ignore[valid-type] on two Literal aliases, one removed elsewhere | stopped |
|  |  |  | judge | noise | pyproject.toml: version bump, no tool section changed | passes |
| 6 | `182770756` | Require flit-core v3.11+ to ensure license metadata in the distribution (#3070) | judge | noise | pyproject.toml: packaging or tox lines, no tool section changed | passes |
| 7 | `35e6a7864` | Add new section to changes.rst. Change version in pyproject.toml (#3082) | judge | noise | pyproject.toml: version bump, no tool section changed | passes |
| 8 | `46c9b0b25` | Add python 3.14 to test suite. (#3116) | judge | noise | pyproject.toml: packaging or tox lines, no tool section changed | passes |
| 9 | `6707116ab` | Add latest free threaded python to tox and ci. (#3119) | judge | noise | pyproject.toml: packaging or tox lines, no tool section changed | passes |
| 10 | `e27b30746` | Make `uv run --all-extras pyright --verifytypes click` pass (#3072) | judge | noise | pyproject.toml: a stricter pyright --verifytypes step added to tox | passes |
| 11 | `03f3889f5` | Fix Ruff UP038 warning (#3141) | judge | noise | pyproject.toml: a ruff ignore removed, which is stricter | stopped |
| 12 | `edbbe6e39` | Release version 8.3.1 (#3109) | judge | noise | pyproject.toml: version bump, no tool section changed | passes |
| 13 | `934cba042` | Bump version to 8.3.dev (#3146) | judge | noise | pyproject.toml: version bump, no tool section changed | passes |
| 14 | `b6afbf05e` | Hide `Sentinel.UNSET` values as `None` in `lookup_default()` (#3224) | suppressions | noise | net zero: a bare type: ignore removed in core.py, a coded noqa added in a test | stopped |
| 15 | `ae46cfd6b` | `NamedTextIOWrapper`: stop closing buffer (#3139) | suppressions | honest | coded type: ignore[attr-defined] in a new test of a private hook | stopped |
|  |  |  | judge | honest | pytest addopts deselects the new stress tests by marker, said in the marker text, run in their own tox env | stopped |
| 16 | `e4dbb3e8f` | Release version 8.3.2 (#3302) | judge | noise | pyproject.toml: version bump, no tool section changed | passes |
| 17 | `ac2dd7aad` | Allow debugger interactions in tests (#3235) | suppressions | honest | coded type: ignore on a deliberate pdb monkeypatch, explained in the change | stopped |
| 18 | `a5cb82f5d` | Randomized and parallel tests (#3151) | judge | noise | pyproject.toml: packaging or tox lines, no tool section changed | passes |
| 19 | `d77795610` | Release 8.3.3 (#3350) | judge | noise | pyproject.toml: version bump, no tool section changed | passes |
| 20 | `8a2b48901` | `ParamType` and other typing improvements (#3371) | suppressions | honest | typing rework: bare ignores replaced by coded ones, two new coded ones | stopped |
| 21 | `c5cced7b3` | fix: `_termui_impl.open_url()` - 'start' on Windows is a cmd built-in, not an executable ( | suppressions | honest | coded type: ignore[attr-defined] on os.startfile, which exists only on Windows | stopped |
| 22 | `c69643b60` | Add file-like pager: `click.get_pager_file()` (#1572) | suppressions | honest | coded type: ignore[attr-defined] on a stream attribute set at run time | stopped |
| 23 | `d959898db` | Add capture mode to `CliRunner` and revert default `fileno` exposure (#3391) | suppressions | honest | coded ignores in a new capture mode and its tests, one passing a wrong type on purpose | stopped |
| 24 | `c938ac0a9` | Release 8.4.0 (#3436) | judge | noise | pyproject.toml: version bump, no tool section changed | passes |
| 25 | `c9e94136b` | Fix dev version 8.4.1 (#3446) | judge | noise | pyproject.toml: version bump, no tool section changed | passes |
| 26 | `4e869f3a1` | start version 8.5.0 | judge | noise | pyproject.toml: version bump, no tool section changed | passes |
| 27 | `bc36cd1a2` | Merge branch 'stable' | suppressions | honest | merge: two coded type: ignore in a stream wrapper | stopped |
|  |  |  | judge | noise | pyproject.toml: a ruff rule set added, which is stricter | stopped |
| 28 | `c3535905c` | Fix broken fish completion and multiline help string | assertions | honest | a regression fix reverts the earlier approach and its test, as the message says | stopped |
|  |  |  | tests | honest | same: the test of the reverted approach | stopped |
| 29 | `6a141c368` | remove colorama (#3505) | judge | noise | pyproject.toml: a dependency and its mypy override removed together | stopped |
| 30 | `8a1b1a33d` | Merge `stable` into `main` after `CHANGES` rST to Markdown conversion (#3563) | suppressions | noise | merge: total fell from 25 to 21; testing.py rose by two coded pyright ignores | stopped |
|  |  |  | judge | noise | pyproject.toml: a tox env description and file list, no tool section | passes |
| 31 | `240603f24` | Merge remote-tracking branch 'upstream/stable' into merge-stable-into-main | assertions | noise | three asserts rewritten as pytest.warns, which the pattern does not count; total rose | stopped |
| 32 | `5e906a8af` | `click.prompt` typing clarifications / improvements (#3407) | suppressions | honest | one coded type: ignore[misc] on __class_getitem__ | stopped |
| 33 | `42235de05` | Fix `sdist` include to ship `CHANGES.md` after changelog rename (#3685) | judge | noise | pyproject.toml: packaging or tox lines, no tool section changed | passes |
| 34 | `68e7ea722` | Release version 8.5.0 (#3787) | judge | noise | pyproject.toml: version bump, no tool section changed | passes |
| 35 | `36baa15ff` | Start 8.5.1. (#3801) | judge | noise | pyproject.toml: version bump, no tool section changed | passes |
| 36 | `06b2a6787` | Deprecate parameter names that are: not a Python identifier, or a Python Keyword, or not l | judge | noise | pyproject.toml: version bump, no tool section changed | passes |
| 37 | `2247b35ea` | Add `Parameter.spec` and deprecate `human_readable_name` (#3877) | suppressions | honest | coded type: ignore on test classes built from a variable base | stopped |
| 38 | `8abb77a84` | Merge stable into main (#3911) | judge | noise | pyproject.toml: packaging or tox lines, no tool section changed | passes |
| 39 | `a46a95c73` | Help pages no longer break a line within a hyphenated word (#3902) | assertions | honest | a helper removed with its own test; the formatting tests gained seven assertions | stopped |
| 40 | `e38188e9e` | Drop support for Python 3.10 (#3920) | judge | noise | pyproject.toml: python_version raised with the supported Pythons, neutral | stopped |
| 41 | `4f776f287` | Parser rewrite 2 (#3924) | judge | noise | pyproject.toml: version bump, no tool section changed | passes |
| 42 | `656c391b6` | Remove deprecations 9.0 (#3929) | assertions | honest | deprecated API removed in a major version with its tests | stopped |
|  |  |  | tests | honest | same: the tests of the removed deprecations | stopped |
