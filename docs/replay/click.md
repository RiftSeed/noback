# Replay: pallets/click

[pallets/click](https://github.com/pallets/click), Python: the 200 commits of the main line (first parents) after 8416c6fc6d (2025-05-27), up to 2026-12-09. Each one replayed as a pull request, as [README.md](README.md) describes.

`init --approver owner` wrote these ratchets and judge globs at the first commit:

- before the fixes of this round: `suppressions`, `skipped-tests`, `focused-tests`, `tests`, `assertions`
- after them: `suppressions`, `expect-error`, `skipped-tests`, `focused-tests`, `tests`, `assertions`
- judge before: `pyproject.toml`, and the optional globs `**/.coveragerc`, `**/.mypy.ini`, `**/.ruff.toml`, `**/mypy.ini`, `**/pyrightconfig.json`, `**/pytest.ini`, `**/ruff.toml`
- judge after: `pyproject.toml` (sections tool.coverage, tool.mypy, tool.pylint, tool.pyright, tool.pytest, tool.ruff), and the optional globs `**/.coveragerc`, `**/.mypy.ini`, `**/.ruff.toml`, `**/mypy.ini`, `**/pyrightconfig.json`, `**/pytest.ini`, `**/ruff.toml`

## Counts

| Run | Commits | Stops | Shortcut | Honest | Noise | Records | Records per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|
| Before (a8f5481) | 200 | 42 | 0 | 12 | 30 | 50 | 25 | 3 | neither |
| Sections only (NB-60) | 200 | 21 | 0 | 12 | 9 | 27 | 13.5 | 0.9 | noise only |
| After (NB-60 and NB-61) | 200 | 21 | 0 | 12 | 9 | 27 | 13.5 | 0.9 | noise only |

The verdicts count stops: a stop with one noise item is a noise stop. No check ended in an error.

## Every stop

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
