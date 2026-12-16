# Changelog

The date of a release is the date of its tag.

## 0.2.0, unreleased

A person approves every step back, by default where the configuration asks for it.

- Mode `review`: a decision record counts only once a person listed in `.noback/approvers` approves the pull request at its last commit. The author of the pull request, the authors and committers of its commits, and bots do not count; an approval of an older commit is stale; changes requested by a listed person hold the change. Until then the check exits 1, and the report has `pending_approval` and `approval.state`.
- `check --approvals <file>` reads the reviews from a file, so the tool still reads no network. The file is checked strictly and bound to the commit under check. `check --event <name>` names the event of the run; in a merge queue a pending decision is a warning.
- The approvers file is read from the base and is part of the judge: a login added is a step back, a login removed is a note. The move to mode `review` and a first list are shown with a warning.
- The action reads the reviews with the job's token on `pull_request`, `pull_request_review` and `push`, and passes them to the check. New inputs: `approvals` (`auto` or `off`) and `token`. The job needs `pull-requests: read`.
- In mode `record` a decision is shown as visible, not approved.
- Breaking: `approval` is required in `noback.json`, so that `record` is a choice. A base written before 0.2 is read as mode `record`.
- `init` writes mode `review` by default. `--approver <login>`, repeatable, fills `.noback/approvers`; with none, the output says that nobody can approve yet. `--record` keeps mode `record` for a try on one machine.
- `init` writes `.github/CODEOWNERS` for the files of the rules when the repository has none, and prints the lines an existing one misses. `init --github` writes `.github/workflows/noback.yml`. The output ends with the branch rule to set. `init` overwrites nothing, and a write that fails leaves no file behind.
- In CI, mode `record` needs a code owner of `.noback/` in the CODEOWNERS of the base, or a reason in `approval.without_codeowners`, printed on every run. The change that brings either, or another mode, passes. The report has `codeowners`.
- `init` puts the configurations of the linter, the type checker, the test runner and coverage it finds under `judge`, by path, with an optional glob per tool for one added later. A file that also holds dependencies (`pyproject.toml`, `package.json`, `vite.config.*`, `Cargo.toml`, `setup.cfg`, `tox.ini`) goes there only when it holds the tool's own section, with a note. The output lists what went under `judge`.
- A `judge` entry may be `{ "glob": "...", "optional": true }`: it may reach no file, and a file added under it is a loosening. Making a glob optional is a loosening.
- Two starter ratchets on test files, written where such files exist: `focused-tests` (`.only`, `fit`, `fdescribe`) and `assertions` (counts per file, higher). An assertion deleted, a test emptied or a test file renamed out of the runner's globs exits 1.
- `suppressions` counts a marker only in comment syntax: a plain string that names one is no longer counted.
- A `set` measured with `run` may name a `format` (`vitest-list`, `jest-json`, `pytest-collect`, `go-list`, `cargo-list`): the list of tests is read by the tool's own parser, with paths relative to the repository. A format added or changed is a loosening.
- `init --tests-by-name` holds the tests by name through the runner it finds. It is off by default, since it runs code of the change and needs the dependencies installed in CI; without it, `init` names the runner and what it costs.
- Recipes in `docs/recipes/`, each tested: assertion count, mutants left in the changed files (Stryker, mutmut) and coverage.
- A guard for coding agents in `docs/agents.md`: a Claude Code hook that refuses edits of the rules and `noback deviate`, and the same script as a git pre-commit hook.
- On a per-file count measured with `match`, a finding moved with its line to another file, new or existing, passes while the total does not rise: the output says `moved: 1 from a to b`, the lock that follows needs no record, and `tighten` writes it. A finding is known by its line and the next non-empty line, read from the base, or from HEAD locally; the report has `moves`.
- A move needs its lock in the same change (NB-63): where a line moved, the lock of the change must state each file it left and reached, with or without `--tight` and on a push too, or the check exits 1 and names the move. A move merged without its lock no longer makes a later change fail on files it never touched. The report has `behind_moved`.
- `noback tighten --base <ref>` reads a move against where the branch left that ref, so a move committed before the tighten is settled (NB-62). `check` prints that command, with `origin/<branch>` on a pull request under GitHub Actions.
- Where higher is better, a test or an assertion moved to another test file passes by the same identity rule, and a test deleted while a different one is added elsewhere still stops (NB-64).
- A `match` may set `"rows": true`: a match inside a table of cases (`it.each`, `test.each`, `describe.each`, `@pytest.mark.parametrize`) counts once per row when the rows are written out in the text (NB-65). The starter sets it on `tests` and `assertions`.
- Narrow suppressions (NB-74): a `match` may name `narrow`, the findings that name their rule or code on their own line. In mode `review` a lock raised for such findings only is settled by the approval of the pull request, with no record; `tighten` writes it, the check waits for the approval, and the output, the step summary and an annotation on each line show what was added. The starter sets it on `suppressions` (`# type: ignore[code]`, `# noqa: CODE`, `eslint-disable-next-line <rule>` and their kin) and on `expect-error`. The report has `settled_by_approval`.
- A change that only makes a configuration that is data stricter passes with a note (NB-75): `tsconfig.json`, `.eslintrc.json`, the tool sections of `pyproject.toml`, `setup.cfg` and `tox.ini`, and the files of ruff, mypy, pytest, flake8, pyright and coverage, setting by setting from a table; anything else stays a loosening. A workflow whose only change is a higher version of an action it uses passes with a note (NB-76).
- `assertions` counts `pytest.warns(` as it counts `pytest.raises(`.
- A lapsed deadline fails the push to the base branch and a pull request that changes that ratchet; any other pull request passes with a warning that names who wrote the record and the command that renews it. The report marks it `deferred`. With no event, or one this version does not know, the check is as strict as on a push.
- The expiry message lists what the lapsed record owes, shows apart what a record in force still covers, and prints the step that pays it back and the command that renews it. The report has `owes`, `still_covered` and `by` on each lapsed deviation.
- The annotation and the step summary of a decision show its values from and to; the report has `from` and `to` on each decision.
- `noback deviate a b --why "..."` takes several ratchets, and writes one record for each.
- With `--tight`, a lock that is behind what is measured is a warning on a push, and a slip still fails, so two pull requests that each tighten the lock and merge one after the other leave the base branch green. On a pull request `--tight` asks only for what the change measures differently from its base: a `match` ratchet is measured again from the blobs of the base commit, a `run` ratchet is compared with the lock of the base. The report has `behind_warned`.
- `noback merge-lock --resolve`, after `git merge` stops on `noback.lock.json`: it reads the three stages of the index, so it works with `main` and with `origin/main`, keeps the side that moved and the less strict where both did, measures, writes the records of the branch again against the lock of the base with the same reason and end date, and stages the result; `git commit` ends the merge. It never takes a value worse than the base that no record of the branch accepted: it names `noback deviate` instead. In mode `signed` it prints the command that signs each record.
- `noback merge-lock %O %A %B` is the same as a git merge driver, for one clone: it settles the ratchets that one side moved, and leaves the others to a conflict.
- `init` writes `.gitattributes` with `noback.lock.json merge=binary` where there is none, so that two branches that both moved the lock meet in a conflict; an existing file gets the line printed. The README has the merge recipe, tested against real git, and says what is not confirmed on GitHub's merge button.
- A judge entry may name `sections`: `{ "glob": "pyproject.toml", "sections": ["tool.pytest", "tool.ruff"] }`. A change to the file is a loosening only when one of those sections changes, so a version bump needs no record. `init` writes them for `pyproject.toml`, `setup.cfg`, `tox.ini`, `package.json` and `Cargo.toml`. Removing a section, or judging a whole file by sections only, is a loosening.
- Where test files exist, `@ts-expect-error` is counted by a ratchet of its own, `expect-error`, which leaves the test files out: in a test it is a negative type test. The type tests of Vitest (`*.test-d.ts`) and tstyche (`*.tst.ts`) are test files for the starter.
- `init` writes the optional judge globs of a tool the project names without a configuration file: in the dependencies of `package.json`, found as a test runner, or TypeScript found by its sources.
- A ratchet that may only grow, whose globs all reached a file in the commit before and reach none now, measures an empty value, so a test file renamed out of the globs is a slip, not an error.
- A loosening that no record covers is an `::error` annotation on the file it names.
- Evidence: the 27 shortcuts of the trial as an automated corpus (`test/attacks.test.mjs`, ATTACKS.md), a replay of 600 commits of three public repositories with every stop classified (`scripts/replay-classify.mjs`, docs/replay), and a simulated field trial of 22 pull requests (`scripts/field-trial.mjs`, docs/field-trial.md).
- `init --github` puts `.github/workflows/**` under `judge` as an optional glob, so a pull request that edits a workflow waits for a record, and prints the ruleset that runs the workflow of the default branch. The printed branch rule asks for the approval of the most recent reviewable push.
- `init` judges the scripts of `package.json` that run the tests (`test`, those named like it, those a workflow runs and those they run), the `[testenv]` and `[tox]` sections of `tox.ini`, and, with Vitest among the dependencies, `**/vite.config.*` as an optional glob. A section name with a dot names a key inside a top-level object of a JSON file. With the agent guard in the repository, CODEOWNERS gives `.claude/` an owner.
- The CODEOWNERS that `init` writes no longer names `noback.lock.json`: a tighter lock weakens nothing, and a looser one is a loosening.
- The approvals file may list `unlinked_commits`, which the action fills: the check names the commits whose author or committer has no GitHub login. When every listed approver wrote the pull request, the output names the two ways through (an account of its own for the agent, or mode `signed`); `init` with one approver says the same. The report has `approval.unlinked_commits` and `approval.approvers_excluded`.
- A slipped ratchet whose first entry is a file is annotated on that file. `init --github` warns when `origin/HEAD` is missing and the push branch of the workflow is the branch checked out.
- Requirements NB-42, NB-43, NB-44, NB-45, NB-46, NB-47, NB-48, NB-50, NB-51, NB-52, NB-53, NB-54, NB-55, NB-56, NB-57, NB-58, NB-59, NB-60, NB-61, NB-70, NB-71, NB-72 and NB-73.

## 0.1.0

The first release.

- Ratchets of three shapes: `number`, `counts`, `set`, each with the one direction it may move.
- Two kinds of measure: `match`, a built-in text search that runs no code of the change, and `run`, any command that prints a value. Globs can leave files out with `!`.
- `init` writes three starter ratchets: silenced warnings, tests switched off, and the count of tests.
- `check --base <ref>` reads the rules, the lock and the deviation records from the base commit, so a change cannot edit its own judge. `--tight` also asks that the lock state exactly what is measured.
- `deviate` records a decision to accept a worse value: who, when, from, to, why, until when. Records are append-only, bound to the exact values before and after, and can require an SSH signature. When a deadline lapses the whole value is due back. A deadline moves only with a renewal, a record that names the lapsed one it takes the place of; a renewal moves the date, never the value due back. A date on which nothing would be due back is refused. A new record that is not valid, or that does nothing, fails the check.
- A decision that arrives with a change is shown in the output, in the step summary and as a warning on the record in the pull request, with the name it states and whether a signature vouches for it.
- `tighten` moves the lock to what is measured now and never loosens it.
- A file that is renamed, merged into another, or split into new ones is not a slip.
- A tracked link to a directory and a submodule are named and not searched. A submodule among the judge files is held by the commit it points to.
- A JSON report of every check, described by a JSON Schema, a GitHub step summary and annotations, and a composite GitHub action.
- Fails closed: any error exits with status 2. Text searches are measured before any command runs.
- Records and judge files are read as git stores them, so a checkout that converts line endings changes nothing.
- Forty-one numbered requirements in [SPEC.md](SPEC.md), each named by a test. The ways around it that reviews found are listed in [ATTACKS.md](ATTACKS.md).
