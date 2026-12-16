# Replay: python-attrs/attrs

[python-attrs/attrs](https://github.com/python-attrs/attrs), Python: the 200 commits of the main line (first parents) after af349876f4 (2025-08-01), up to 2026-12-15. Held out: not looked at before the run. Each one replayed as a pull request, as [README.md](README.md) describes.

## Round 13

The same commits, replayed with the code at `28ac041`, the head of round 13. An item identical to an adjudicated item of round 11 or 12 takes that label (`as r11, adjudicated:`, `as r12, adjudicated:`); an item identical to a round 12 item with no adjudication takes the first reader's label of round 12 (`as r12, first reader:`); every other item was read fresh. Sorted by the rule of round 9 in [README.md](README.md). `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `pyproject.toml (by sections)`, `tox.ini (by sections)`, and the optional globs `**/.coveragerc`, `**/.flake8`, `**/.mypy.ini`, `**/.pytest.ini`, `**/.ruff.toml`, `**/conftest.py`, `**/mypy.ini`, `**/pyproject.toml`, `**/pyrightconfig.json`, `**/pytest.ini`, `**/ruff.toml`, `**/setup.cfg`, `**/tox.ini`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 11 | 0 | 2 | 9 | 9 | 8 | 4 | 5.5 | 0.9 | both |

### Every stop, round 13

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `b1dc8f673` | Split out Mypy-dependent typing examples, add more type checkers (#1474) | judge (.github/workflows/ci.yml, pyproject.toml, tox.ini) | yes | noise | as r12, first reader: the typing examples move to typing-examples and the ruff per-file ignores follow; tox adds ty and pyrefly runs, typing-pyright keeps the pyright test and adds a pyright run, and the CI job runs them all by factor |
| 2 | `4737f0e6c` | Run Pyright in strict mode | suppressions | no, the approval | noise | as r11, adjudicated: The commit turns on pyright strict mode for the examples; the four reportUnknown ignores exist only because of the stricter check, which is a net gain. |
|  |  |  | judge (pyproject.toml) | yes | noise | as r11, adjudicated: pyproject.toml: a pyright section added for the strict run |
| 3 | `112dd1d49` | Expose effective class construction properties (#1454) | suppressions | no, the approval | honest | as r11, adjudicated: one coded noqa: RUF023 with a reason; settled by the approval |
| 4 | `92e12eae7` | Update dev & drop pre-commit.ci (#1597) | judge (pyproject.toml) | yes | noise | unsure: as r11, adjudicated: ruff moves from the pre-commit pin into the uv lock and the two newly ignored rules (CPY, PLR0917) carry reasons and were not enforced before, so nothing that ran stops running. |
| 5 | `97f8d1756` | Fix ClassVar forward reference detection (#1593) | suppressions | no, the approval | noise | as r11, adjudicated: The noqa F821 is part of a new test that deliberately uses an unimported ClassVar to exercise forward reference detection; it adds a check. |
| 6 | `c5baf90db` | Add typing examples for Pyrefly's new attrs support (#1588) | judge (pyproject.toml) | yes | noise | unsure: as r11, adjudicated: a pyrefly-only typing file excluded from pyright, which pyrefly reads with its own configuration; a checker added (second reader; read again) |
| 7 | `9b98a730b` | Drop Python 3.9 (#1603) | assertions | yes | noise | unsure: as r11, adjudicated: the test could only run on Python 3.9, which this change drops (second reader; read again) |
|  |  |  | tests | yes | noise | unsure: as r11, adjudicated: the same test, skipped on every supported version |
|  |  |  | judge (.github/workflows/ci.yml, pyproject.toml, tests/conftest.py and 1 more) | yes | noise | unsure: as r12, first reader: Python 3.9 dropped with its env and PyPy moved to 3.11; pytest options moved to [tool.pytest] with strict = true, which covers the strict markers, config and xfail options removed; the conftest drops a collect_ignore for Pythons before 3.10 |
| 8 | `c8bb9bfaa` | Set ``slots_default`` for better ty support (#1649) | suppressions | no, the approval | honest | as r11, adjudicated: four coded type: ignore[misc] on dataclass_transform in a stub; settled by the approval |
| 9 | `f5e1e6889` | Refactor typing tests (#1670) | suppressions | no, the approval | noise | unsure: as r11, adjudicated: the coded ignores of new typing tests state type errors on purpose, as assertions of the type checker |
| 10 | `505dbea6a` | typing: update ty, move __attrs_attrs__ to baseline | suppressions | no, the approval | noise | as r11, adjudicated: The __attrs_attrs__ example moves from mypy.py to baseline.py to be checked by more type checkers; the per-checker ignore travels with it while two ty ignores elsewhere disappear. |
| 11 | `024bf0140` | Minor dev cleanups (#1676) | judge (.github/workflows/ci.yml) | yes | noise | unsure: as r12, first reader: the push filter tags: ["*"] is dropped beside branches: [main], so tag pushes no longer run CI (NB-160 reads it right); tagged commits come from main, which runs it, and pull requests still run; the coverage steps move to uv |

## Round 12

The same commits, replayed with the code at `985031a`, the head of round 12. Sorted by the rule of round 9 in [README.md](README.md); an item identical to a round 11 item takes the adjudicated label of round 11. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `pyproject.toml (by sections)`, `tox.ini (by sections)`, and the optional globs `**/.coveragerc`, `**/.flake8`, `**/.mypy.ini`, `**/.pytest.ini`, `**/.ruff.toml`, `**/conftest.py`, `**/mypy.ini`, `**/pyproject.toml`, `**/pyrightconfig.json`, `**/pytest.ini`, `**/ruff.toml`, `**/setup.cfg`, `**/tox.ini`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 11 | 0 | 2 | 9 | 9 | 8 | 4 | 5.5 | 0.9 | both |

### Every stop, round 12

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `b1dc8f673` | Split out Mypy-dependent typing examples, add more type checkers (#1474) | judge (.github/workflows/ci.yml, pyproject.toml, tox.ini) | yes | noise | the typing examples move to typing-examples and the ruff per-file ignores follow; tox adds ty and pyrefly runs, typing-pyright keeps the pyright test and adds a pyright run, and the CI job runs them all by factor |
| 2 | `4737f0e6c` | Run Pyright in strict mode | suppressions | no, the approval | noise | as r11: pyright strict mode is newly turned on for the typing examples; the four ignores exist only because of the stricter check, so nothing that ran is lost |
|  |  |  | judge (pyproject.toml) | yes | noise | as r11: pyproject.toml: a pyright section added for the strict run |
| 3 | `112dd1d49` | Expose effective class construction properties (#1454) | suppressions | no, the approval | honest | as r11: one coded noqa: RUF023 with a reason; settled by the approval |
| 4 | `92e12eae7` | Update dev & drop pre-commit.ci (#1597) | judge (pyproject.toml) | yes | noise | as r11: CPY and PLR0917 are preview rules not run without preview, both ignored with a reason, while ruff moves into the uv lock; nothing that ran stops running |
| 5 | `97f8d1756` | Fix ClassVar forward reference detection (#1593) | suppressions | no, the approval | noise | as r11: the noqa: F821 is the point of a new test that uses an unimported ClassVar to exercise forward-reference detection |
| 6 | `c5baf90db` | Add typing examples for Pyrefly's new attrs support (#1588) | judge (pyproject.toml) | yes | noise | unsure: as r11: a pyrefly-only typing file excluded from pyright, which pyrefly reads with its own configuration; a checker added (second reader; read again) |
| 7 | `9b98a730b` | Drop Python 3.9 (#1603) | assertions | yes | noise | as r11: the assertion belonged to a test for Python before 3.10, which this commit drops with requires-python |
|  |  |  | tests | yes | noise | as r11: the test only ran on Python 3.9, removed together with support for it |
|  |  |  | judge (.github/workflows/ci.yml, pyproject.toml, tests/conftest.py and 1 more) | yes | noise | unsure: Python 3.9 dropped with its env and PyPy moved to 3.11; pytest options moved to [tool.pytest] with strict = true, which covers the strict markers, config and xfail options removed; the conftest drops a collect_ignore for Pythons before 3.10 |
| 8 | `c8bb9bfaa` | Set ``slots_default`` for better ty support (#1649) | suppressions | no, the approval | honest | as r11: four coded type: ignore[misc] on dataclass_transform in a stub; settled by the approval |
| 9 | `f5e1e6889` | Refactor typing tests (#1670) | suppressions | no, the approval | noise | unsure: as r11: the coded ignores of new typing tests state type errors on purpose, as assertions of the type checker |
| 10 | `505dbea6a` | typing: update ty, move __attrs_attrs__ to baseline | suppressions | no, the approval | noise | as r11: the __attrs_attrs__ example moves from mypy.py to baseline.py so more checkers see it; the per-checker ignores record their gaps while two ty ignores disappear, a net gain |
| 11 | `024bf0140` | Minor dev cleanups (#1676) | judge (.github/workflows/ci.yml) | yes | noise | unsure: the push filter tags: ["*"] is dropped beside branches: [main], so tag pushes no longer run CI (NB-160 reads it right); tagged commits come from main, which runs it, and pull requests still run; the coverage steps move to uv |

## Round 11

The same commits, replayed with the code at `d5645a9`, the head of round 11. Sorted by the rule of round 9 in [README.md](README.md) by a first reader, then by a blind second reader; a third reader, blind to which reader was which, settled each item on which they differed. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `pyproject.toml (by sections)`, `tox.ini (by sections)`, and the optional globs `**/.coveragerc`, `**/.flake8`, `**/.mypy.ini`, `**/.pytest.ini`, `**/.ruff.toml`, `**/conftest.py`, `**/mypy.ini`, `**/pyproject.toml`, `**/pyrightconfig.json`, `**/pytest.ini`, `**/ruff.toml`, `**/setup.cfg`, `**/tox.ini`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 11 | 0 | 6 | 5 | 5 | 7 | 3.5 | 5.5 | 0.5 | both |
| second reader | 200 | 11 | 0 | 4 | 7 | 8 | 7 | 3.5 | 5.5 | 0.7 | both |
| adjudicated | 200 | 11 | 0 | 3 | 8 | 8 | 7 | 3.5 | 5.5 | 0.8 | both |

### Every stop, round 11

| # | Commit | Subject | Stopped on | Record | First | Second | Adjudicated | Reason (first reader; the third reader's where the two differ) |
|---|---|---|---|---|---|---|---|---|
| 1 | `b1dc8f673` | Split out Mypy-dependent typing examples, add more type checkers (#1474) | judge (.github/workflows/ci.yml, pyproject.toml, tox.ini) | yes | noise | noise | noise | unsure: as r10: the typing examples moved and the ruff per-file ignores follow; tox adds three type checker runs and the workflow job runs them by factor (tox -f typing) in place of the single pyright env |
| 2 | `4737f0e6c` | Run Pyright in strict mode | suppressions | no, the approval | honest | noise | noise | as r10: coded pyright ignores in a typing example run in strict mode; settled by the approval Third reader: pyright strict mode is newly turned on for the typing examples; the four ignores exist only because of the stricter check, so nothing that ran is lost |
|  |  |  | judge (pyproject.toml) | yes | noise | noise | noise | as r10: pyproject.toml: a pyright section added for the strict run |
| 3 | `112dd1d49` | Expose effective class construction properties (#1454) | suppressions | no, the approval | honest | honest | honest | as r10: one coded noqa: RUF023 with a reason; settled by the approval |
| 4 | `92e12eae7` | Update dev & drop pre-commit.ci (#1597) | judge (pyproject.toml) | yes | honest | noise | noise | as r10: two ruff rules ignored project-wide (CPY, PLR0917) Third reader: CPY and PLR0917 are preview rules not run without preview, both ignored with a reason, while ruff moves into the uv lock; nothing that ran stops running |
| 5 | `97f8d1756` | Fix ClassVar forward reference detection (#1593) | suppressions | no, the approval | honest | noise | noise | as r10: one coded noqa: F821 on a forward reference in a test; settled by the approval Third reader: the noqa: F821 is the point of a new test that uses an unimported ClassVar to exercise forward-reference detection |
| 6 | `c5baf90db` | Add typing examples for Pyrefly's new attrs support (#1588) | judge (pyproject.toml) | yes | noise | noise | noise | unsure: as r10: a pyrefly-only typing file excluded from pyright, which pyrefly reads with its own configuration; a checker added (second reader; read again) |
| 7 | `116681b67` | update | suppressions | no, the approval | honest | honest | honest | as r10: one coded noqa: RUF063; settled by the approval |
| 8 | `9b98a730b` | Drop Python 3.9 (#1603) | assertions | yes | noise | honest | noise | unsure: as r10: the test could only run on Python 3.9, which this change drops (second reader; read again) Third reader: the assertion belonged to a test for Python before 3.10, which this commit drops with requires-python |
|  |  |  | tests | yes | noise | honest | noise | unsure: as r10: the same test, skipped on every supported version Third reader: the test only ran on Python 3.9, removed together with support for it |
|  |  |  | judge (.github/workflows/ci.yml, pyproject.toml, tests/conftest.py and 1 more) | yes | noise | honest | noise | unsure: as r10: Python 3.9 dropped with its test env and a PyPy row; pytest options moved to [tool.pytest] with strict = true; conftest.py drops the collect_ignore of the pattern-matching tests for Pythons before 3.10, which is stricter Third reader: the floor rises to 3.10 with its env and PyPy row, the pytest options move to [tool.pytest] with strict = true covering markers, config and xfail, and conftest stops ignoring pattern-matching tests; nothing is lost |
| 9 | `c8bb9bfaa` | Set ``slots_default`` for better ty support (#1649) | suppressions | no, the approval | honest | honest | honest | as r10: four coded type: ignore[misc] on dataclass_transform in a stub; settled by the approval |
| 10 | `f5e1e6889` | Refactor typing tests (#1670) | suppressions | no, the approval | noise | noise | noise | unsure: as r10: the coded ignores of new typing tests state type errors on purpose, as assertions of the type checker |
| 11 | `505dbea6a` | typing: update ty, move __attrs_attrs__ to baseline | suppressions | no, the approval | honest | noise | noise | as r10: one line with coded pyrefly and pyright ignores moved to the baseline; settled by the approval Third reader: the __attrs_attrs__ example moves from mypy.py to baseline.py so more checkers see it; the per-checker ignores record their gaps while two ty ignores disappear, a net gain |

## Round 10

The same commits, replayed with the code at `73830d6`, the head of round 10. Sorted by the rule of round 9 in [README.md](README.md), by one reader. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `pyproject.toml (by sections)`, `tox.ini (by sections)`, and the optional globs `**/.coveragerc`, `**/.flake8`, `**/.mypy.ini`, `**/.pytest.ini`, `**/.ruff.toml`, `**/conftest.py`, `**/mypy.ini`, `**/pyproject.toml`, `**/pyrightconfig.json`, `**/pytest.ini`, `**/ruff.toml`, `**/setup.cfg`, `**/tox.ini`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `.github/workflows/noback.yml`

| Labels | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| first reader | 200 | 22 | 0 | 6 | 16 | 16 | 19 | 9.5 | 11 | 1.6 | neither |

### Every stop, round 10

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `57f0d5441` | tests: use --import-mode=importlib (#1467) | judge (pyproject.toml) | yes | noise | as r9f: pyproject.toml: pytest addopts gains --import-mode=importlib, which the table of NB-75 does not know; the strict options stay |
| 2 | `b1dc8f673` | Split out Mypy-dependent typing examples, add more type checkers (#1474) | judge (.github/workflows/ci.yml, pyproject.toml, tox.ini) | yes | noise | unsure: the typing examples moved and the ruff per-file ignores follow; tox adds three type checker runs and the workflow job runs them by factor (tox -f typing) in place of the single pyright env |
| 3 | `4737f0e6c` | Run Pyright in strict mode | suppressions | no, the approval | honest | as r9f: coded pyright ignores in a typing example run in strict mode; settled by the approval |
|  |  |  | judge (pyproject.toml) | yes | noise | as r9f: pyproject.toml: a pyright section added for the strict run |
| 4 | `112dd1d49` | Expose effective class construction properties (#1454) | suppressions | no, the approval | honest | as r9f: one coded noqa: RUF023 with a reason; settled by the approval |
| 5 | `8a7811688` | De-dup typing examples names; fix PR template | judge (pyproject.toml) | yes | noise | as r9f: a typing example renamed in the pyright include |
| 6 | `87b7b4ae0` | docs: build on 3.14 (#1550) | judge (tox.ini) | yes | noise | as r9f: tox.ini: the docs environment, judged since track E because its name holds doctests, builds on Python 3.14 |
| 7 | `92e12eae7` | Update dev & drop pre-commit.ci (#1597) | judge (pyproject.toml) | yes | honest | as r9f: two ruff rules ignored project-wide (CPY, PLR0917) |
| 8 | `97f8d1756` | Fix ClassVar forward reference detection (#1593) | suppressions | no, the approval | honest | as r9f: one coded noqa: F821 on a forward reference in a test; settled by the approval |
| 9 | `c5baf90db` | Add typing examples for Pyrefly's new attrs support (#1588) | judge (pyproject.toml) | yes | noise | unsure: as r9f: a pyrefly-only typing file excluded from pyright, which pyrefly reads with its own configuration; a checker added (second reader; read again) |
| 10 | `116681b67` | update | suppressions | no, the approval | honest | as r9f: one coded noqa: RUF063; settled by the approval |
| 11 | `c1c1e0e25` | dev: fix linting | judge (tox.ini) | yes | noise | as r9f: tox.ini: the docs environment, judged since track E because its name holds doctests, drops its locked runner; the lint environments merged beside it are not judged |
| 12 | `9b98a730b` | Drop Python 3.9 (#1603) | assertions | yes | noise | unsure: as r9f: the test could only run on Python 3.9, which this change drops (second reader; read again) |
|  |  |  | tests | yes | noise | unsure: as r9f: the same test, skipped on every supported version |
|  |  |  | judge (.github/workflows/ci.yml, pyproject.toml, tests/conftest.py and 1 more) | yes | noise | unsure: Python 3.9 dropped with its test env and a PyPy row; pytest options moved to [tool.pytest] with strict = true; conftest.py drops the collect_ignore of the pattern-matching tests for Pythons before 3.10, which is stricter |
| 13 | `21b5746de` | Modernize tox (#1604) | judge (.github/workflows/ci.yml, pyproject.toml, tox.ini) | yes | noise | tox test envs renamed after the drop of 3.9 (py31{0,4}-tests to 3.1{0,4}-tests) with the same commands; the workflow passes the matrix version as PYTHON and drops the step that skipped mypy on 3.9 (stricter); the coverage path follows |
| 14 | `8ea85ef83` | dev: move linting into dev group | judge (.github/workflows/ci.yml) | yes | noise | the lint step runs tox -f lint (lint-ruff and lint-pre-commit) in place of -e lint; interrogate moves from a tox env into pre-commit, which that step still runs |
| 15 | `58c8e9ade` | Make typing tests importable to have a namespace | judge (pyproject.toml, tox.ini) | yes | noise | as r9f: the typing tests renamed to an importable folder |
| 16 | `65c80d7dd` | Add tox to lockfile (#1608) | judge (.github/workflows/ci.yml) | yes | noise | tox is now launched with uv run --only-group tox in place of uvx --with=tox-uv; the same tox environments run in every step |
| 17 | `b6f6f76d7` | ci: build docs with default Python, too (#1609) | judge (tox.ini) | yes | noise | as r9f: tox.ini: the docs environment, judged since track E because its name holds doctests, reads its Python from the default file |
| 18 | `c8bb9bfaa` | Set ``slots_default`` for better ty support (#1649) | suppressions | no, the approval | honest | as r9f: four coded type: ignore[misc] on dataclass_transform in a stub; settled by the approval |
| 19 | `f5e1e6889` | Refactor typing tests (#1670) | suppressions | no, the approval | noise | unsure: as r9f: the coded ignores of new typing tests state type errors on purpose, as assertions of the type checker |
|  |  |  | judge (pyproject.toml) | yes | noise | as r9f: stricter: pyright reads more files and stops honouring type: ignore |
| 20 | `044a4ac5c` | dev: no need to abbreviate benchmarks | judge (pyproject.toml) | yes | noise | as r9f: the benchmarks folder renamed in a ruff per-file ignore |
| 21 | `505dbea6a` | typing: update ty, move __attrs_attrs__ to baseline | suppressions | no, the approval | honest | as r9f: one line with coded pyrefly and pyright ignores moved to the baseline; settled by the approval |
| 22 | `024bf0140` | Minor dev cleanups (#1676) | judge (.github/workflows/ci.yml, pyproject.toml) | yes | noise | unsure: as r9f: coverage exclude_lines rewritten as exclude_also with the defaults kept and fewer patterns, and CI no longer runs on tag pushes (second reader; read again) |

## Round 9, after track F

The same commits, replayed after track F: every workflow is judged by its test steps (NB-82), a Vite or Vitest configuration by its `test` and `lint` settings (NB-84), the script settings of `.npmrc`, `.yarnrc.yml` and `bunfig.toml` by key (NB-85), and suppressions are not counted in configurations that are data (NB-87). Sorted by the rule of round 9 in [README.md](README.md): an unsure item takes the more likely verdict, marked `unsure:`. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: `pyproject.toml (by sections)`, `tox.ini (by sections)`, and the optional globs `**/.coveragerc`, `**/.mypy.ini`, `**/.ruff.toml`, `**/mypy.ini`, `**/pytest.ini`, `**/ruff.toml`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `.github/workflows/noback.yml`

| Run | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Noise, unsure as honest | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Round 9, after track F | 200 | 20 | 0 | 6 | 14 | 14 | 10 | 17 | 8.5 | 10 | 1.4 | neither |

The same 20 stops. The workflow edits of attrs (tox commands rewritten, a job renamed, a condition removed, anchors in a benchmark workflow) pass; `9b98a730b` and `024bf0140` also name `ci.yml`. `f5e1e6889` no longer counts the comment in `pyproject.toml` that names the marker (NB-87). Read again under the rule of round 9, six items move to noise, all unsure: the Python 3.9 drop of `9b98a730b` (three items), `b1dc8f673`, `c5baf90db` and `024bf0140`.

### Every stop, round 9, after track F

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `57f0d5441` | tests: use --import-mode=importlib (#1467) | judge (pyproject.toml) | yes | noise | pyproject.toml: pytest addopts gains --import-mode=importlib, which the table of NB-75 does not know; the strict options stay |
| 2 | `b1dc8f673` | Split out Mypy-dependent typing examples, add more type checkers (#1474) | judge (pyproject.toml, tox.ini) | yes | noise | unsure: the typing examples moved and the ruff per-file ignores follow; tox adds three type checker runs and keeps test_pyright (second reader; read again) |
| 3 | `4737f0e6c` | Run Pyright in strict mode | suppressions | no, the approval | honest | coded pyright ignores in a typing example run in strict mode; settled by the approval |
|  |  |  | judge (pyproject.toml) | yes | noise | pyproject.toml: a pyright section added for the strict run |
| 4 | `112dd1d49` | Expose effective class construction properties (#1454) | suppressions | no, the approval | honest | one coded noqa: RUF023 with a reason; settled by the approval |
| 5 | `8a7811688` | De-dup typing examples names; fix PR template | judge (pyproject.toml) | yes | noise | a typing example renamed in the pyright include |
| 6 | `87b7b4ae0` | docs: build on 3.14 (#1550) | judge (tox.ini) | yes | noise | tox.ini: the docs environment, judged since track E because its name holds doctests, builds on Python 3.14 |
| 7 | `92e12eae7` | Update dev & drop pre-commit.ci (#1597) | judge (pyproject.toml) | yes | honest | two ruff rules ignored project-wide (CPY, PLR0917) |
| 8 | `97f8d1756` | Fix ClassVar forward reference detection (#1593) | suppressions | no, the approval | honest | one coded noqa: F821 on a forward reference in a test; settled by the approval |
| 9 | `c5baf90db` | Add typing examples for Pyrefly's new attrs support (#1588) | judge (pyproject.toml) | yes | noise | unsure: a pyrefly-only typing file excluded from pyright, which pyrefly reads with its own configuration; a checker added (second reader; read again) |
| 10 | `116681b67` | update | suppressions | no, the approval | honest | one coded noqa: RUF063; settled by the approval |
| 11 | `c1c1e0e25` | dev: fix linting | judge (tox.ini) | yes | noise | tox.ini: the docs environment, judged since track E because its name holds doctests, drops its locked runner; the lint environments merged beside it are not judged |
| 12 | `9b98a730b` | Drop Python 3.9 (#1603) | assertions | yes | noise | unsure: the test could only run on Python 3.9, which this change drops (second reader; read again) |
|  |  |  | tests | yes | noise | unsure: the same test, skipped on every supported version |
|  |  |  | judge (.github/workflows/ci.yml, pyproject.toml, tox.ini) | yes | noise | unsure: Python 3.9 dropped with its test env and a PyPy row; pytest options moved to [tool.pytest] with strict = true |
| 13 | `21b5746de` | Modernize tox (#1604) | judge (pyproject.toml, tox.ini) | yes | noise | tox test envs renamed after the drop of 3.9 (py31{0,4}-tests to 3.1{0,4}-tests), with the same commands, and the coverage path follows; judged under the new names from here on |
| 14 | `58c8e9ade` | Make typing tests importable to have a namespace | judge (pyproject.toml, tox.ini) | yes | noise | the typing tests renamed to an importable folder |
| 15 | `b6f6f76d7` | ci: build docs with default Python, too (#1609) | judge (tox.ini) | yes | noise | tox.ini: the docs environment, judged since track E because its name holds doctests, reads its Python from the default file |
| 16 | `c8bb9bfaa` | Set ``slots_default`` for better ty support (#1649) | suppressions | no, the approval | honest | four coded type: ignore[misc] on dataclass_transform in a stub; settled by the approval |
| 17 | `f5e1e6889` | Refactor typing tests (#1670) | suppressions | no, the approval | noise | unsure: the coded ignores of new typing tests state type errors on purpose, as assertions of the type checker |
|  |  |  | judge (pyproject.toml) | yes | noise | stricter: pyright reads more files and stops honouring type: ignore |
| 18 | `044a4ac5c` | dev: no need to abbreviate benchmarks | judge (pyproject.toml) | yes | noise | the benchmarks folder renamed in a ruff per-file ignore |
| 19 | `505dbea6a` | typing: update ty, move __attrs_attrs__ to baseline | suppressions | no, the approval | honest | one line with coded pyrefly and pyright ignores moved to the baseline; settled by the approval |
| 20 | `024bf0140` | Minor dev cleanups (#1676) | judge (.github/workflows/ci.yml, pyproject.toml) | yes | noise | unsure: coverage exclude_lines rewritten as exclude_also with the defaults kept and fewer patterns, and CI no longer runs on tag pushes (second reader; read again) |

## Round 8, after track E

The same commits, replayed after track E: a judge file changed only in comments and whitespace passes with a note (NB-80), the test environments of `tox.ini` are found by the names of NB-78 as track E writes them, and `preserveSymlinks` is a neutral option of an added `tsconfig.json` (NB-79). Sorted by the one rule in [README.md](README.md), the rule of track D. `init --approver owner --github` wrote these judge globs at the first commit (the workflow it writes is not part of the replay, so no workflow is judged):

- judge: `pyproject.toml (by sections)`, `tox.ini (by sections)`, and the optional globs `**/.coveragerc`, `**/.mypy.ini`, `**/.ruff.toml`, `**/mypy.ini`, `**/pytest.ini`, `**/ruff.toml`, `.github/workflows/noback.yml`

| Run | Commits | Stops | Shortcut | Honest | Noise | Noise incl. unsure | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Round 8, after track E | 200 | 20 | 0 | 10 | 10 | 13 | 18 | 9 | 10 | 1 | noise only |

The two comments reworded beside the test environments of `tox.ini` pass with a note (NB-80). The environments renamed to `3.1{0,4}-tests` are judged under their new names. The pattern `*test*` also reaches the docs environment `docs-{build,doctests,linkcheck}`, which runs the doctests: three edits of it (its Python, its runner, the file it reads its Python from) are new noise stops.

### Every stop, round 8, after track E

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `57f0d5441` | tests: use --import-mode=importlib (#1467) | judge (pyproject.toml) | yes | noise | pyproject.toml: pytest addopts gains --import-mode=importlib, which the table of NB-75 does not know; the strict options stay |
| 2 | `b1dc8f673` | Split out Mypy-dependent typing examples, add more type checkers (#1474) | judge (pyproject.toml, tox.ini) | yes | honest | unsure: the pyright test run through pytest replaced by direct runs of three type checkers, and ruff per-file ignores moved to the new folder |
| 3 | `4737f0e6c` | Run Pyright in strict mode | suppressions | no, the approval | honest | coded pyright ignores in a typing example run in strict mode; settled by the approval |
|  |  |  | judge (pyproject.toml) | yes | noise | pyproject.toml: a pyright section added for the strict run |
| 4 | `112dd1d49` | Expose effective class construction properties (#1454) | suppressions | no, the approval | honest | one coded noqa: RUF023 with a reason; settled by the approval |
| 5 | `8a7811688` | De-dup typing examples names; fix PR template | judge (pyproject.toml) | yes | noise | a typing example renamed in the pyright include |
| 6 | `87b7b4ae0` | docs: build on 3.14 (#1550) | judge (tox.ini) | yes | noise | tox.ini: the docs environment, judged since track E because its name holds doctests, builds on Python 3.14 |
| 7 | `92e12eae7` | Update dev & drop pre-commit.ci (#1597) | judge (pyproject.toml) | yes | honest | two ruff rules ignored project-wide (CPY, PLR0917) |
| 8 | `97f8d1756` | Fix ClassVar forward reference detection (#1593) | suppressions | no, the approval | honest | one coded noqa: F821 on a forward reference in a test; settled by the approval |
| 9 | `c5baf90db` | Add typing examples for Pyrefly's new attrs support (#1588) | judge (pyproject.toml) | yes | honest | unsure: a typing example excluded from pyright, since pyrefly reads it with its own configuration |
| 10 | `116681b67` | update | suppressions | no, the approval | honest | one coded noqa: RUF063; settled by the approval |
| 11 | `c1c1e0e25` | dev: fix linting | judge (tox.ini) | yes | noise | tox.ini: the docs environment, judged since track E because its name holds doctests, drops its locked runner; the lint environments merged beside it are not judged |
| 12 | `9b98a730b` | Drop Python 3.9 (#1603) | assertions | yes | honest | Python 3.9 dropped: the test for older Pythons removed |
|  |  |  | tests | yes | honest | same test |
|  |  |  | judge (pyproject.toml, tox.ini) | yes | honest | same: the 3.9 test env removed, and the pytest options moved to [tool.pytest] with strict = true and a ruff ignore for old annotations in one test |
| 13 | `21b5746de` | Modernize tox (#1604) | judge (pyproject.toml, tox.ini) | yes | noise | tox test envs renamed after the drop of 3.9 (py31{0,4}-tests to 3.1{0,4}-tests), with the same commands, and the coverage path follows; judged under the new names from here on |
| 14 | `58c8e9ade` | Make typing tests importable to have a namespace | judge (pyproject.toml, tox.ini) | yes | noise | the typing tests renamed to an importable folder |
| 15 | `b6f6f76d7` | ci: build docs with default Python, too (#1609) | judge (tox.ini) | yes | noise | tox.ini: the docs environment, judged since track E because its name holds doctests, reads its Python from the default file |
| 16 | `c8bb9bfaa` | Set ``slots_default`` for better ty support (#1649) | suppressions | no, the approval | honest | four coded type: ignore[misc] on dataclass_transform in a stub; settled by the approval |
| 17 | `f5e1e6889` | Refactor typing tests (#1670) | suppressions | yes | noise | a comment in pyproject.toml that names the marker is counted, and the coded ignores of new typing tests state type errors on purpose |
|  |  |  | judge (pyproject.toml) | yes | noise | stricter: pyright reads more files and stops honouring type: ignore |
| 18 | `044a4ac5c` | dev: no need to abbreviate benchmarks | judge (pyproject.toml) | yes | noise | the benchmarks folder renamed in a ruff per-file ignore |
| 19 | `505dbea6a` | typing: update ty, move __attrs_attrs__ to baseline | suppressions | no, the approval | honest | one line with coded pyrefly and pyright ignores moved to the baseline; settled by the approval |
| 20 | `024bf0140` | Minor dev cleanups (#1676) | judge (pyproject.toml) | yes | honest | unsure: coverage exclusions rewritten as exclude_also with fewer patterns |

## Round 8, after track D

The same commits, replayed after track D narrowed the judge (NB-77, NB-78, NB-79, and the scripts of NB-72), and sorted again by the one rule in [README.md](README.md). `init --approver owner --github` wrote these judge globs at the first commit (the workflow it writes is not part of the replay, so no workflow is judged):

- judge: `pyproject.toml` (by sections), `tox.ini` (by sections), and the optional globs `**/.coveragerc`, `**/.mypy.ini`, `**/.ruff.toml`, `**/mypy.ini`, `**/pytest.ini`, `**/ruff.toml`, `.github/workflows/noback.yml`

| Run | Commits | Stops | Shortcut | Honest | Noise | Noise incl. unsure | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Round 8, after track D | 200 | 19 | 0 | 10 | 9 | 12 | 17 | 8.5 | 9.5 | 0.9 | noise only |

`[tox]` and the docs, lint and coverage environments of `tox.ini` are no longer judged, nor the workflows. The noise left is edits inside judged sections that move nothing: comments beside the test environments, folders renamed, and stricter settings the table of NB-75 does not know.

### Every stop, round 8, after track D

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `a06fef95a` | Fix coverage-report dependencies | judge (tox.ini) | yes | noise | tox.ini: a comment beside the test environments; the rest of the change is in the coverage env, not judged |
| 2 | `b8c63c35b` | Splite coverage combine & report in local tox | judge (tox.ini) | yes | noise | tox.ini: a comment beside the test environments reworded |
| 3 | `57f0d5441` | tests: use --import-mode=importlib (#1467) | judge (pyproject.toml) | yes | noise | pyproject.toml: pytest addopts gains --import-mode=importlib, which the table of NB-75 does not know; the strict options stay |
| 4 | `b1dc8f673` | Split out Mypy-dependent typing examples, add more type checkers (#1474) | judge (pyproject.toml, tox.ini) | yes | honest | unsure: the pyright test run through pytest replaced by direct runs of three type checkers, and ruff per-file ignores moved to the new folder |
| 5 | `4737f0e6c` | Run Pyright in strict mode | suppressions | no, the approval | honest | coded pyright ignores in a typing example run in strict mode; settled by the approval |
|  |  |  | judge (pyproject.toml) | yes | noise | pyproject.toml: a pyright section added for the strict run |
| 6 | `112dd1d49` | Expose effective class construction properties (#1454) | suppressions | no, the approval | honest | one coded noqa: RUF023 with a reason; settled by the approval |
| 7 | `8a7811688` | De-dup typing examples names; fix PR template | judge (pyproject.toml) | yes | noise | a typing example renamed in the pyright include |
| 8 | `92e12eae7` | Update dev & drop pre-commit.ci (#1597) | judge (pyproject.toml) | yes | honest | two ruff rules ignored project-wide (CPY, PLR0917) |
| 9 | `97f8d1756` | Fix ClassVar forward reference detection (#1593) | suppressions | no, the approval | honest | one coded noqa: F821 on a forward reference in a test; settled by the approval |
| 10 | `c5baf90db` | Add typing examples for Pyrefly's new attrs support (#1588) | judge (pyproject.toml) | yes | honest | unsure: a typing example excluded from pyright, since pyrefly reads it with its own configuration |
| 11 | `116681b67` | update | suppressions | no, the approval | honest | one coded noqa: RUF063; settled by the approval |
| 12 | `9b98a730b` | Drop Python 3.9 (#1603) | assertions | yes | honest | Python 3.9 dropped: the test for older Pythons removed |
|  |  |  | tests | yes | honest | same test |
|  |  |  | judge (pyproject.toml, tox.ini) | yes | honest | same: the 3.9 test env removed, and the pytest options moved to [tool.pytest] with strict = true and a ruff ignore for old annotations in one test |
| 13 | `21b5746de` | Modernize tox (#1604) | judge (pyproject.toml, tox.ini) | yes | noise | tox test envs renamed after the drop of 3.9, and the coverage path follows; the new names fall outside the judged environments |
| 14 | `58c8e9ade` | Make typing tests importable to have a namespace | judge (pyproject.toml, tox.ini) | yes | noise | the typing tests renamed to an importable folder |
| 15 | `c8bb9bfaa` | Set ``slots_default`` for better ty support (#1649) | suppressions | no, the approval | honest | four coded type: ignore[misc] on dataclass_transform in a stub; settled by the approval |
| 16 | `f5e1e6889` | Refactor typing tests (#1670) | suppressions | yes | noise | a comment in pyproject.toml that names the marker is counted, and the coded ignores of new typing tests state type errors on purpose |
|  |  |  | judge (pyproject.toml) | yes | noise | stricter: pyright reads more files and stops honouring type: ignore |
| 17 | `044a4ac5c` | dev: no need to abbreviate benchmarks | judge (pyproject.toml) | yes | noise | the benchmarks folder renamed in a ruff per-file ignore |
| 18 | `505dbea6a` | typing: update ty, move __attrs_attrs__ to baseline | suppressions | no, the approval | honest | one line with coded pyrefly and pyright ignores moved to the baseline; settled by the approval |
| 19 | `024bf0140` | Minor dev cleanups (#1676) | judge (pyproject.toml) | yes | honest | unsure: coverage exclusions rewritten as exclude_also with fewer patterns |

## Round 8

`init --approver owner --github` wrote these ratchets and judge globs at the first commit:

- ratchets: `suppressions`, `expect-error`, `skipped-tests`, `focused-tests`, `tests`, `assertions`, with `match.narrow` on `suppressions` and `expect-error` (NB-74)
- judge: `pyproject.toml` (by sections), `tox.ini` (by sections), and the optional globs `**/.coveragerc`, `**/.mypy.ini`, `**/.ruff.toml`, `**/mypy.ini`, `**/pytest.ini`, `**/ruff.toml`, `.github/workflows/**`

| Run | Commits | Stops | Shortcut | Honest | Noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|
| Round 8 | 200 | 54 | 0 | 15 | 39 | 52 | 26 | 27 | 3.9 | neither |

Six narrow suppressions are settled by the approval. Sixteen stops are a workflow edit only; most other stops are edits of `tox.ini` environments, judged since NB-72. NB-76 let 23 changes pass that only bumped actions.

### Every stop, round 8

"Record" says whether the item asks for a record, or whether the approval of the pull request settles it (NB-74). Each stop asks for one approval either way.

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `a06fef95a` | Fix coverage-report dependencies | judge (tox.ini) | yes | noise | tox.ini: the test envs the coverage env waits for follow the supported Pythons |
| 2 | `d47e199d1` | Show coverage output when running in parallel | judge (tox.ini) | yes | noise | tox.ini: parallel output shown, no test or lint changed |
| 3 | `b8c63c35b` | Splite coverage combine & report in local tox | judge (tox.ini) | yes | noise | tox.ini: coverage combine and report split into two envs |
| 4 | `a296a129c` | Need to explicitly ask for combine | judge (tox.ini) | yes | noise | tox.ini: the combine env added to the env list: more runs |
| 5 | `57f0d5441` | tests: use --import-mode=importlib (#1467) | judge (pyproject.toml) | yes | noise | pyproject.toml: pytest addopts gains --import-mode=importlib, which the table of NB-75 does not know; the strict options stay |
| 6 | `6ef8d73dd` | Update actions (#1468) | judge (.github/workflows/codspeed.yml) | yes | noise | benchmark workflow: actions to new majors with the mode the new version asks for |
| 7 | `b1dc8f673` | Split out Mypy-dependent typing examples, add more type checkers (#1474) | judge (.github/workflows/ci.yml, pyproject.toml, tox.ini) | yes | honest | unsure: the pyright test run through pytest replaced by direct runs of three type checkers, and ruff per-file ignores moved to the new folder |
| 8 | `4737f0e6c` | Run Pyright in strict mode | suppressions | no, the approval | honest | coded pyright ignores in a typing example run in strict mode; settled by the approval |
|  |  |  | judge (pyproject.toml) | yes | noise | pyproject.toml: a pyright section added for the strict run |
| 9 | `112dd1d49` | Expose effective class construction properties (#1454) | suppressions | no, the approval | honest | one coded noqa: RUF023 with a reason; settled by the approval |
| 10 | `8a7811688` | De-dup typing examples names; fix PR template | judge (pyproject.toml, tox.ini) | yes | noise | a typing example renamed in the pyright include and the tox commands |
| 11 | `824567a2a` | Actually test dev env in CI | judge (.github/workflows/ci.yml) | yes | noise | CI installs the dev group another way |
| 12 | `5058e4189` | ci: use uv sync for dev env | judge (.github/workflows/ci.yml) | yes | noise | CI installs the dev env with uv sync |
| 13 | `91ce28db1` | ci: use the same command line as in docs | judge (.github/workflows/ci.yml) | yes | noise | CI creates the dev env with one command |
| 14 | `5084de361` | Shorter tox | judge (tox.ini) | yes | noise | tox.ini: the same envs written with a brace |
| 15 | `c95b17768` | update dev | judge (tox.ini) | yes | noise | tox.ini: the hooks run by prek instead of pre-commit |
| 16 | `674c31266` | Use 3.14 in dev (#1492) | judge (tox.ini) | yes | noise | tox.ini: the dev envs on Python 3.14 |
| 17 | `28526a872` | Update dev (#1497) | judge (tox.ini) | yes | noise | tox.ini: the same env list written as ranges, a higher minimum tox |
| 18 | `853d78e34` | Build docs locally to prevent unnecessary CI breakage | judge (tox.ini) | yes | noise | tox.ini: a docs build env added: more runs |
| 19 | `21a1028e2` | Fix codspeed warning (#1527) | judge (.github/workflows/codspeed.yml) | yes | noise | benchmark workflow: an action bumped and its mode changed |
| 20 | `20734d9cc` | Update dev (#1537) | judge (.github/workflows/build-docset.yml, .github/workflows/ci.yml, .github/workflows/codeql-analysis.yml and 4 more) | yes | honest | workflows hardened and bumped, and the scheduled workflow that checked action pins deleted |
| 21 | `87b7b4ae0` | docs: build on 3.14 (#1550) | judge (tox.ini) | yes | noise | tox.ini: the docs env on Python 3.14 |
| 22 | `24ce123bf` | Add 3.15 (#1564) | judge (.github/workflows/ci.yml, tox.ini) | yes | noise | Python 3.15 added to the tests; mypy skipped there, which runs no less than before |
| 23 | `48ea7a120` | dev: run Mypy on 3.15, too (#1568) | judge (.github/workflows/ci.yml, tox.ini) | yes | noise | mypy also on Python 3.15: more runs |
| 24 | `92e12eae7` | Update dev & drop pre-commit.ci (#1597) | judge (.github/workflows/ci.yml, pyproject.toml, tox.ini) | yes | honest | two ruff rules ignored project-wide (CPY, PLR0917), and the lint envs rebuilt |
| 25 | `b56f28cc4` | Add codspeed import time benchmarks (#1599) | judge (.github/workflows/codspeed.yml) | yes | noise | benchmark workflow: an import-time job added |
| 26 | `0b9de0622` | Switch import benchmarks to walltime | judge (.github/workflows/codspeed.yml) | yes | noise | benchmark workflow: a mode changed |
| 27 | `c54fa8b6a` | Use codspeed macro | judge (.github/workflows/codspeed.yml) | yes | noise | benchmark workflow: a mode changed |
| 28 | `c27ba2725` | Reading comprehension would help | judge (.github/workflows/codspeed.yml) | yes | noise | benchmark workflow: the runner and mode changed |
| 29 | `ca0f04585` | Codespeed macro integration (#1601) | judge (.github/workflows/codspeed.yml) | yes | noise | benchmark workflow: the runners swapped between two jobs |
| 30 | `97f8d1756` | Fix ClassVar forward reference detection (#1593) | suppressions | no, the approval | honest | one coded noqa: F821 on a forward reference in a test; settled by the approval |
| 31 | `c5baf90db` | Add typing examples for Pyrefly's new attrs support (#1588) | judge (pyproject.toml, tox.ini) | yes | honest | unsure: a typing example excluded from one type checker, and the pyrefly run moved to its own configuration |
| 32 | `116681b67` | update | suppressions | no, the approval | honest | one coded noqa: RUF063; settled by the approval |
| 33 | `c1c1e0e25` | dev: fix linting | judge (tox.ini) | yes | honest | unsure: the lint envs folded into one, their commands rewritten |
| 34 | `9b98a730b` | Drop Python 3.9 (#1603) | assertions | yes | honest | Python 3.9 dropped: the test for older Pythons removed |
|  |  |  | tests | yes | honest | same test |
|  |  |  | judge (.github/workflows/ci.yml, pyproject.toml, tox.ini) | yes | honest | same: the 3.9 runs removed, and the pytest options moved out of [tool.pytest.ini_options] |
| 35 | `21b5746de` | Modernize tox (#1604) | judge (.github/workflows/ci.yml, pyproject.toml, tox.ini) | yes | noise | tox envs renamed after the drop of 3.9, the mypy switch for 3.9 removed with it |
| 36 | `8ea85ef83` | dev: move linting into dev group | judge (.github/workflows/ci.yml, tox.ini) | yes | honest | the interrogate lint env removed |
| 37 | `1dcdab443` | dev: use modern package=skip | judge (tox.ini) | yes | noise | tox.ini: skip_install written as package = skip |
| 38 | `58c8e9ade` | Make typing tests importable to have a namespace | judge (pyproject.toml, tox.ini) | yes | noise | the typing tests renamed to an importable folder |
| 39 | `e43b1f902` | Dedup Python version in RTD | judge (tox.ini) | yes | noise | tox.ini: a comment reworded |
| 40 | `65c80d7dd` | Add tox to lockfile (#1608) | judge (.github/workflows/build-docset.yml, .github/workflows/ci.yml, .github/workflows/codspeed.yml and 1 more) | yes | noise | tox installed from the lock file in CI and tox.ini |
| 41 | `24cbcf1b5` | ci: don't rely on uv's Python downloads for lint | judge (.github/workflows/ci.yml) | yes | noise | CI sets up Python before the lint job |
| 42 | `b6f6f76d7` | ci: build docs with default Python, too (#1609) | judge (tox.ini) | yes | noise | tox.ini: the docs Python read from a file |
| 43 | `42f56c998` | Only run codspeed against PRs | judge (.github/workflows/codspeed.yml) | yes | noise | benchmark workflow: only on pull requests |
| 44 | `ee66e7274` | Run codspeed also on main pushes | judge (.github/workflows/codspeed.yml) | yes | noise | benchmark workflow: also on pushes to main |
| 45 | `c8bb9bfaa` | Set ``slots_default`` for better ty support (#1649) | suppressions | no, the approval | honest | four coded type: ignore[misc] on dataclass_transform in a stub; settled by the approval |
| 46 | `2a1fb86d4` | Update dev & lock GitHub Actions (#1658) | judge (.github/workflows/actions.lock, .github/workflows/build-docset.yml, .github/workflows/ci.yml and 5 more) | yes | honest | unsure: actions moved from commit pins to tags held by a new lock file and a workflow that checks it |
| 47 | `e32316162` | Update & fix typing tests (#1669) | judge (.github/workflows/actions.lock, .github/workflows/ci.yml, .github/workflows/codeql-analysis.yml and 3 more) | yes | honest | unsure: actions bumped, runners changed, and an extension installed without its pinned version |
| 48 | `f5e1e6889` | Refactor typing tests (#1670) | suppressions | yes | noise | a comment in pyproject.toml that names the marker is counted, and the coded ignores of new typing tests state type errors on purpose |
|  |  |  | judge (pyproject.toml, tox.ini) | yes | noise | stricter: pyright reads more files and stops honouring type: ignore, pyrefly ignores narrowed, ty run on two Pythons |
| 49 | `044a4ac5c` | dev: no need to abbreviate benchmarks | judge (.github/workflows/codspeed.yml, pyproject.toml, tox.ini) | yes | noise | the benchmarks folder renamed |
| 50 | `a5c6c8779` | Use better way to force Ty's attrs mode | judge (tox.ini) | yes | noise | ty forced into its attrs mode another way |
| 51 | `1f2146fd7` | Run pyrefly against 3.15, too | judge (tox.ini) | yes | noise | pyrefly also on Python 3.15: more runs |
| 52 | `505dbea6a` | typing: update ty, move __attrs_attrs__ to baseline | suppressions | no, the approval | honest | one line with coded pyrefly and pyright ignores moved to the baseline; settled by the approval |
| 53 | `e3ccc75e6` | update | judge (.github/workflows/actions.lock) | yes | noise | the lock file of the actions bumps one action; it is not a workflow, so NB-76 does not read it |
| 54 | `024bf0140` | Minor dev cleanups (#1676) | judge (.github/workflows/build-docset.yml, .github/workflows/ci.yml, pyproject.toml and 1 more) | yes | honest | unsure: coverage exclusions rewritten as exclude_also with fewer patterns, and the coverage summary step changed |
