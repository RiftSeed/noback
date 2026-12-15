# Noback

**What got better does not go back.**

The screw that moves an aircraft's flaps carries a no-back: a brake that lets the motor drive the surface and stops the air from pushing it back. Noback is that brake for a codebase. Work moves it forward; pressure does not move it back without a decision that everyone can see.

## The problem

A coding agent asked to make CI green has more than one way to do it. It can fix the code. It can also delete the failing test, add a suppression comment, or raise the threshold. Each of those changes is small, passes review on a busy day, and leaves the project a little weaker.

People do the same under deadline. The result is a slow drift that nobody decided.

Noback turns the things you do not want to get worse into **ratchets**. A ratchet is a measurement and the one direction it may move. If a change moves it the other way, the check fails and says exactly what moved.

## Quick start

Noback needs Node 22 or later and git. Nothing else: no service, no account, no dependencies.

On GitHub, from a clone of your repository:

1. Write the files, naming who may approve a step back (one `--approver` per person):

   ```
   npx noback init --approver your-login --github
   ```

   `init` measures the repository as it is today and writes `noback.json` with the starter ratchets and the configurations of your linter, type checker, test runner and coverage under `judge`, `noback.lock.json` with their values, `.noback/approvers`, `.github/CODEOWNERS`, a `.gitattributes` line that makes two changes of the lock meet in a conflict (see "Two branches that both moved the lock") and the workflow `.github/workflows/noback.yml`. It overwrites nothing: when a CODEOWNERS or `.gitattributes` file exists, it prints the lines that file misses.
2. Commit the files on a branch, push it and open a pull request. The check `noback` runs on it.
3. Protect the default branch: in the settings of the repository, add a rule that asks for a pull request with a review from code owners, dismisses stale approvals when new commits are pushed, and requires the status check `noback`.

From then on a change that silences a warning, deletes a test or an assertion, or edits a lint configuration fails its check, until it is undone, or a step back is recorded and a listed approver approves the pull request. Without `--approver`, nobody can approve yet: add the logins to `.noback/approvers` and to `.github/CODEOWNERS` in a change of its own.

## Sixty seconds

To try it on your own machine first:

```
npx noback init --record
```

`--record` writes only the two files of the rules, in mode `record` (see below), and tells you what it found:

```
wrote noback.json and noback.lock.json

  assertions      2 in 1 file
  expect-error    0 in 0 files
  focused-tests   0 in 0 files
  skipped-tests   1 in 1 file
  suppressions    2 in 1 file
  tests           2

These six stop a silenced warning (a @ts-expect-error only outside the tests), a test switched off or marked only, a test removed and an assertion deleted.
They are text searches: adjust the patterns and the "in" globs to your project.
judge: a change to one of these files is a loosening, a stricter one included
  eslint.config.js
  tsconfig.json
  optional, for one added later: **/.eslintrc*, **/eslint.config.*, **/jsconfig.json, **/tsconfig*.json
mode record: anyone who can commit writes a record, and the check shows it as visible, not approved (noback init --approver <login> asks a person)
next: commit both files, then run "noback check --base <your main branch>" on every change
```

Commit the two files. From that moment a change that silences one more warning and deletes a test is stopped, within the [limits below](#what-noback-cannot-guarantee), and the check says where:

```
$ npx noback check --base main
noback: 3 of 5 ratchets slipped

✖ assertions
    src/total.test.ts   2 → 1
  why   An assertion is what a test checks: one deleted, or a test emptied, checks less.
  fix   Undo it. Or a person accepts it, on record: noback deviate assertions --why "..."
        (an AI agent asks the person first: this is not its decision to take)

✖ suppressions
    src/total.ts   0 → 1
  why   A suppression hides a problem instead of fixing it.
  fix   Undo it. Or a person accepts it, on record: noback deviate suppressions --why "..."
        (an AI agent asks the person first: this is not its decision to take)

✖ tests
    2 → 1
  why   A test may be added or moved, never removed without a decision.
  fix   Undo it. Or a person accepts it, on record: noback deviate tests --why "..."
        (an AI agent asks the person first: this is not its decision to take)

✔ focused-tests   0 in 0 files
✔ skipped-tests   1 in 1 file
```

`--base main` reads the rules, the locked values and the records from `main`, not from the change: a change cannot rewrite what it is judged by.

Exit status: 0 when everything holds, 1 when something went back, the change brings a decision record that is not in order, or in mode `review` a decision waits for an approval, 2 for any error.

## Who can take a step back

Sometimes a number has to get worse. Noback makes sure that step is never silent. Who may take it is set in `noback.json`, and the field is required.

| Mode | Who can accept a step back | What it takes |
|---|---|---|
| `review` | A person you list, by GitHub login | The decision is a file in the change, and it counts only once a listed person approves the pull request at its last commit. |
| `signed` | The holders of the keys you list | A record counts only with an SSH signature from a listed key. |
| `record` | Anyone who can commit, an AI agent included | Nothing. The decision is a file in the change, shown as visible, not approved. |

**Review.** The default of `init`. List who may approve, one GitHub login per line, and say so in `noback.json` (`init --approver` writes both):

```
# .noback/approvers
your-login
another-login
```

```json
"approval": { "mode": "review", "approvers": ".noback/approvers" }
```

A change that brings a decision record then fails with exit status 1 until a listed person approves the pull request:

```
noback: no ratchet slipped, and 1 decision waits for approval

✖ pending approval: 1 decision of this change counts only once an approver approves the pull request
    20261215-tests-1a2b3c4d on tests: 2 → 1, by Dev <dev@example.com>: the old importer is removed with its tests
  reviews not read here: they are read in CI, where the action passes them with --approvals
  fix   ask an approver (@your-login, @another-login) to approve the pull request at its last commit
```

An approval counts when it is the latest review of that person, it approves the last commit of the pull request, and the person is listed in the approvers file of the base. It does not count from the author of the pull request, from the author or committer of any commit in it, or from a bot. A push after the approval makes it stale. While a listed person's latest review requests changes, no approval counts.

The list is read from the base, like the rest of the judge. A login added by a change is a step back: it needs a record on the judge (`noback deviate --judge --base <ref> --why "..."`), approved by someone already on the list. A login removed is shown and not stopped. The change that moves to mode `review`, and the first list where the base had an empty one, are shown with a warning and not stopped: read whom they list.

The tool reads no network. On GitHub the action reads the reviews with the job's token and passes them to the check as a file (see "In CI"). Run locally, a check in mode `review` keeps a decision pending and says that reviews are read in CI. In a merge queue a pending decision is a warning: every pull request in the queue passed its own check.

A list of keys can be added with `"signers"`, as in mode `signed`: a record signed by a listed key then needs no review.

**Signed.** List who may sign, in the format of an OpenSSH `allowed_signers` file, and say so in `noback.json`:

```
# .noback/allowed_signers
you@example.com namespaces="noback" ssh-ed25519 AAAAC3...
```

Each line is the e-mail address of a person, the namespace, and that person's public key: the content of their `.pub` file. Signatures are made and checked with `ssh-keygen`, which comes with OpenSSH.

```json
"approval": { "mode": "signed", "signers": ".noback/allowed_signers" }
```

A step back is then accepted with a key:

```
npx noback deviate suppressions --why "The type of the price list is fixed in the next change" --sign --key ~/.ssh/id_ed25519
```

The email in the signers file is the one of your git identity. Keep the key behind a passphrase or on a hardware token, and no agent can sign. Adding a key to the list later is itself a step back, which only a key already listed can accept. The change that turns `signed` on brings the first list with it: the check shows that change and does not stop it, so read whose keys it lists.

**Record.** `"approval": { "mode": "record" }`. An agent told to make the check pass can write the record itself. What it cannot do is hide it: nothing gets worse without a file in the change that states a name and a reason. The output and the step summary call such a decision visible, not approved. The name is the git identity of whoever wrote the file, and nothing checks it. A review from a code owner of `.noback/` keeps a person on it, so in CI this mode asks the CODEOWNERS file of the base for one, and the check fails without it:

```
# .github/CODEOWNERS
/.noback/   @your-name
/.github/   @your-name
```

The rule of the main branch must then ask for a review from code owners: Noback cannot see branch protection. The change that adds the owner, or moves to mode `review`, passes, and the base holds it from then on. A repository that has no reviewer yet can say so in place of the owner, with a reason of at least 10 characters that every run prints first:

```json
"approval": { "mode": "record", "without_codeowners": "One maintainer for now: records are read at release." }
```

## In CI

The check must run from a copy of Noback the change cannot edit, and before any step that runs code of the change (an install, a build, the tests).

On GitHub, the action does both. `noback init --github` writes this workflow, and refuses to overwrite one:

```yaml
# .github/workflows/noback.yml
name: noback
on:
  pull_request:
  pull_request_review:
    types: [submitted, edited, dismissed]
  push:
    branches: [main]
  merge_group:
permissions:
  contents: read
  pull-requests: read
concurrency:
  group: noback-${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: ${{ github.event_name != 'push' }}
jobs:
  noback:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v7
        with:
          node-version: 22
      # before any step that runs code of the change
      - uses: RiftSeed/noback@v0.2.0
        with:
          tight: true
```

The action finds the base by itself on a pull request, in a merge queue and on a push. In mode `review` it also reads the reviews of the pull request with the job's token (`pull-requests: read`) and passes them to the check: `pull_request_review` runs the check again when someone approves. On a push it reads the pull request the pushed commit merged; a push that merged none has no approval, so a decision it brings fails. Its inputs `approvals` (`auto`, the default, or `off`) and `token` (the job's token by default) set this; with `off`, mode `review` can never pass. The runner needs `gh` and `jq`, which the GitHub-hosted runners have. A run started by hand or on a schedule has no base: there the check stops with exit status 2, unless you pass one with `base`.

With two long-lived branches (`develop` and `main`, say), a promotion from one to the other is checked without a base. Why, and what that asks of the branches, is under "One branch is the base" in the limits below. With the action, in place of the last step above:

```yaml
      - uses: RiftSeed/noback@v0.2.0
        with:
          # true for the pull request from develop of this repository into main, and for every push to main:
          # protect main so that it takes changes only through that pull request
          no-base: ${{ github.ref == 'refs/heads/main' || (github.base_ref == 'main' && github.head_ref == 'develop' && github.event.pull_request.head.repo.full_name == github.repository) }}
```

In any other CI system, clone the full history, fetch the main branch by its full name, and install a released copy outside the checkout:

```
git fetch origin +refs/heads/main:refs/remotes/origin/main
npm install --global noback@0.2.0
noback check --base origin/main
```

Run it on merge requests. On the main branch itself, give as base the commit the branch pointed to before the push, which most CI systems expose: `origin/main` is by then the commit under check, and a change may not judge itself.

Do not run the copy in the project's `node_modules` in CI: the change installs it, from files the change can edit. A global install does not read the project's `.npmrc`. `npx noback` and a dev dependency (`npm install --save-dev noback`) are for your own machine.

In CI a check with no base is an error, not a pass.

## Three shapes, one rule

A measurement is a built-in text search that needs no shell (`match`), or any command that prints a value (`run`). A value has one of three shapes.

| Shape | Example | "One direction" means |
|---|---|---|
| `number` | the count of tests, a page weight, a coverage percentage | never above (or never below) the lock |
| `counts` | suppressions per file, lint errors per rule | never above the lock for any key; a file that is renamed, merged into another, or split into new ones is not a slip, and with `match` neither is a finding moved with its line to another file while the total does not rise |
| `set` | the list of dependencies, the list of tests by name | items may only be removed (or only added) |

Every ratchet must say `why`. A rule nobody can explain is the first one to be switched off.

The locked values live in `noback.lock.json`, written by `noback tighten`. It only ever moves a lock in the better direction.

A `match` ratchet reads the files git tracks: `git add` a new file before the check. Its `in` globs take `**`, `*` and `?` (no braces), and a glob that starts with `!` leaves files out. A glob you add must reach a file, so a typo is an error and not a silent zero:

```json
"match": { "pattern": "TODO", "in": ["src/**", "!src/generated/**"] }
```

## Your own ratchet

Anything a command can print can be held. Here the list of dependencies may only shrink, so a new one is a decision. The measure prints one name per line:

```js
// scripts/measure/dependencies.mjs
import { readFileSync } from 'node:fs';

const { dependencies = {} } = JSON.parse(readFileSync('package.json', 'utf8'));
for (const name of Object.keys(dependencies)) console.log(name);
```

Add the ratchet to `noback.json`, and list the script under `judge`. `judge` names the files the check itself depends on: a change that touches one of them fails until a person accepts it, so editing the measure is itself a step back.

```json
"judge": ["scripts/measure/**"],
"ratchets": {
  "dependencies": {
    "type": "set",
    "better": "lower",
    "run": "node scripts/measure/dependencies.mjs",
    "why": "A new dependency is code nobody here has read."
  }
}
```

Lock it at what it measures today, and commit:

```
git add scripts/measure/dependencies.mjs noback.json
npx noback tighten
git add noback.lock.json
git commit -m "Hold the list of dependencies"
```

A change that adds a dependency now stops with `+ left-pad   not in the lock`.

A `run` command is started by the system shell (`sh`, or `cmd.exe` on Windows). Write it as `node scripts/measure/x.mjs` and it runs the same on every machine. It must print the same value every time it runs on the same code.

## What the starter stops, and what it does not

| Shortcut | Stopped by |
|---|---|
| The common comments that silence a linter, a type checker or a compiler warning | `suppressions` |
| A `@ts-expect-error` outside the test files | `expect-error`, where test files exist; in a test it states that a call does not type-check, which TypeScript itself verifies, and is not counted |
| The common ways to switch a test off or mark it todo | `skipped-tests` |
| A test deleted, or commented out line by line | `tests` |
| The other tests left out with `.only`, `fit` or `fdescribe` | `focused-tests`, on test files |
| An assertion deleted, a test emptied, a test file renamed so that the runner no longer loads it | `assertions`, on test files |
| A lint rule switched off, or a threshold lowered, in a configuration file | The judge: `init` lists the configurations it finds there |
| A test inside a block comment, a deleted test replaced by an empty one, a test skipped on a condition (`skipIf`, `pytest.mark.skipif`), an assertion that checks nothing | Not by a text search. Hold the tests by name (below), and review what a test checks |

The starter is a tripwire, not a parser. Its patterns know the common spellings of a suppression in JavaScript, TypeScript, Python, Go, Rust, Java and Ruby, each in comment syntax, so a plain string that names one is not counted; and of a test in all of those but Ruby. `focused-tests` and `assertions` read only the files a test runner loads by default (`*.test.*`, `*.spec.*`, `__tests__`, the type tests `*.test-d.ts` and `*.tst.ts`, `test_*.py`, `*_test.go`, `tests/**/*.rs`), and are written only where such files exist; so is `expect-error`, which reads every other file. A rename between two test files passes; a rename out of those globs is an assertion lost. They leave out vendored code, minified files, lock files of package managers and prose. Noback's own files are never searched, so a reason that names a suppression is not counted as one.

A text search also stops what only looks the same: a test file deleted with its feature, a suppression that leaves one file while a different one appears in another. A suppression moved with its line passes: on a per-file count measured with `match`, a finding is known by its line and the next line that is not empty, and one that left a file which fell in the same change may arrive in another file, new or not, as long as the total does not rise. The output says `moved: 1 from src/a.ts to src/b.ts`. The lock follows the move in the same change and needs no record: `noback tighten` writes it before the commit, and `noback tighten --base main` after it, since the move is then read against where the branch left `main`. Until the lock follows, the check fails and prints that command, with or without `--tight`: a move merged without its lock would make a later change fail on files it never touched. The same holds where higher is better: a test or an assertion moved to another test file passes, and a test deleted in one file while a different one is added in another does not. On `tests` and `assertions` the starter sets `rows`: a table of cases (`it.each`, `test.each`, `describe.each`, `@pytest.mark.parametrize`) counts once per row when its rows are written out in the text, so turning tests into a table passes; a table held in a variable counts once. Open `noback.json` and adjust the patterns and the globs: it is your file.

`init` puts each configuration of eslint, biome, TypeScript, Vitest, Jest, pytest, ruff, mypy, pylint, flake8, pyright, golangci-lint, clippy and coverage tools it finds under `judge`, by path, with an optional glob per tool (`{ "glob": "**/eslint.config.*", "optional": true }`): an optional glob may reach no file, and a file added under it is a loosening too. A tool the project names without a configuration file (eslint, TypeScript, Vitest, Jest or Biome in the dependencies of `package.json`, a test runner found by its test files, TypeScript by its sources) gets the optional glob as well, so that its first configuration is a loosening too. A `pyproject.toml`, `setup.cfg`, `tox.ini`, `package.json` or `Cargo.toml` goes there only when it holds the tool's own section, and then only the sections of the tools are judged (`{ "glob": "pyproject.toml", "sections": ["tool.pytest", "tool.ruff"] }`): a change to them needs a record, a version bump does not. A `vite.config.*` with a `test` section is judged whole; moving that section to `vitest.config.*` avoids a record for every change.

`tests` counts test declarations, so it sees a test that goes away, not which one. To hold the tests by name as well, through your test runner:

```
npx noback init --tests-by-name
```

`init` finds the runner (Vitest, Jest, pytest, Go, Cargo) and adds a ratchet such as `tests-vitest`: a `set` whose `format` tells Noback how to read the runner's own listing, so the parser is part of the tool and a change cannot rewrite it.

| Runner | `run` | `format` |
|---|---|---|
| Vitest | `npx --no-install vitest list --json` | `vitest-list` |
| Jest | `npx --no-install jest --ci --json --testNamePattern='^$'` | `jest-json` |
| pytest | `python -m pytest --collect-only -q -p no:randomly -p no:cacheprovider` | `pytest-collect` |
| Go | `go test -list . ./...` | `go-list` |
| Cargo | `cargo test --tests -q -- --list --format terse` | `cargo-list` |

Without the flag, `init` only names the runner it found, because this measure costs something the starter does not: the runner loads the test files of the change, so it runs code of the change (see the limits below), and CI must install the dependencies before the check (`npm ci --ignore-scripts`, or the way the project installs). With names, a renamed test is one test removed and one added: it needs a record. A name built from a memory address (`0x7f...`), which changes from run to run, is an error. The count `tests` stays beside it: it runs no code, so a change that makes the runner list fewer files is still seen.

To add it later, add the ratchet to `noback.json` and run `npx noback tighten`: a new ratchet only adds protection, so it needs no record.

## Recipes, and what review still has to catch

Tested recipes, each a `run` ratchet with its configuration under `judge`: [assertions per test file](docs/recipes/assertions.md), [mutants left in the files a change touches](docs/recipes/mutation.md) (Stryker, mutmut) and [coverage](docs/recipes/coverage.md).

[docs/agents.md](docs/agents.md) has a tested Claude Code hook that refuses an agent's edit of the rules, the lock, the records and the judge files, and its `noback deviate`; and a git pre-commit hook for other agents, a speed bump, not a boundary.

A ratchet sees a measure move, and some shortcuts move none: special-casing and tautological tests are caught only by review, by mutation testing, or by tests the agent never saw.

## A change cannot edit its own judge

The obvious way around a check is to change the check. So with `--base` Noback reads its configuration, its lock and its records **from the base branch**, not from the change under review.

The change is still measured. But if it removes a ratchet, rewrites a measure, weakens a lock or touches a file you listed under `judge`, that is reported as a **loosening**, and the check fails until it is accepted on record:

```
✖ loosening not covered: lock:suppressions
  the lock entry is weaker than in the base
  fix   Restore it. Or a person accepts it, on record: noback deviate suppressions --why "..."
        (an AI agent asks the person first: this is not its decision to take)
```

Any edit to a file under `judge` counts, a stricter one included: Noback cannot tell a better measure from a weaker one. What only adds protection needs no record: a new ratchet, a tighter lock, a glob added to `judge`, the move from `record` to `signed`. Removing a glob from `judge`, or making it optional, is a loosening. The last two are still shown in the output, since they change who judges the next change.

The base must be an ancestor of the change: a branch that is behind its base is asked to merge the base first.

## A step back leaves a record

Safety-critical standards call an accepted exception a *deviation*: allowed, as long as someone answers for it.

```
npx noback deviate suppressions --why "The type of the price list is fixed in the next change" --until 2027-03-01
```

This writes a record (who, when, from, to, why) next to the code and moves the lock. Commit both with the change.

With `--until`, the debt is tracked instead of forgotten:

- The day after the date, the whole value is due back to where the record started. If another decision was taken on the same ratchet in the meantime, the check asks about it again on that day.
- The same command answers, once the date has passed. It writes a renewal: a record that names the one it takes the place of, and a decision like the first. With `--until` it sets a new date; without it, the value is accepted for good.
- A renewal moves the date and never the value: when it lapses, what the first record asked back is still due. No other decision on the same ratchet moves a deadline.
- When the date has passed, the message lists what the record owes, and apart what a record still in force covers, which is due on that day too; then the exact step that pays it back and the exact command that renews it.
- A lapsed deadline stops the push to the base branch, and a pull request that changes that ratchet: its value, its lock entry, its rule, or a record on it. Any other pull request passes, with a warning that names who wrote the record and the command that renews it, so that unrelated work is not held hostage while the debt stays visible. The event comes from `--event`, or `GITHUB_EVENT_NAME` in the action; with none, or one this version does not know, the check is as strict as on a push.
- Several ratchets that one honest change makes worse (a feature removed with its tests) take one command: `noback deviate tests assertions --why "..."` writes one record for each, with the same reason.
- A date needs a debt. On a per-file count it is judged by the total, so a step that only moves findings from one file to another is recorded without `--until`. To keep a date on new findings while another file was cleaned, land the cleanup first, with `noback tighten`, in a change of its own.

The check then passes for that ratchet, and it shows the decision to whoever reviews the change:

```
decision in this change: 20261214-suppressions-6d97a20f on suppressions, by Dev <dev@example.com> (name not verified), until 2027-03-01: The type of the price list is fixed in the next change
```

A record states what it replaced and what it accepted, both by digest, and the repository it was written for. It cannot be copied to another value, another moment or another repository, and it covers nothing once either side changes. Records are append-only: a change that edits or deletes one fails. So does a change that brings a record that is not valid: one with an end date whose values are not the ones its lock entry replaced and accepted, or on which nothing would be due back, a renewal that is not the step the change takes, a copy, one dated in the future, one without the signature the repository asks for. The output names it with the reason. A new record that covers nothing fails the check too: a record can never be removed once it is merged, so one that does nothing is deleted before.

A change to the judge itself (a ratchet removed, a measure rewritten) is accepted with `noback deviate --judge --base main --why "..."`.

## Keeping the lock exact

A value better than the lock passes, and until the lock moves that improvement is not held: a test added today could be removed tomorrow without a stop. `noback tighten` moves the lock. To make that a rule, add `--tight` in CI:

```
noback check --base origin/main --tight
```

The check then also fails when the lock does not state exactly what is measured, and says to run `noback tighten` and commit the lock. With the action: `with: { tight: true }`. The price is one more file in most changes.

A record that no longer fits its own change (a `tighten` after a `deviate` on the same ratchet, or a deviation whose date passed before the change was merged) is named by the check, with the steps: delete it, take the lock of the base again (`git checkout <base> -- noback.lock.json`), run `noback deviate` once. The lock is one file, so taking it from the base takes back every ratchet: delete the other records of the same change on a ratchet too, run `noback deviate` once for each ratchet they covered, with the same `--until` if it had one, and run `noback tighten` again if the change had tightened.

## Two branches that both moved the lock

With `--tight` most changes move `noback.lock.json`, so two branches open at the same time often both move it. Bring the base branch into yours, after `git fetch`:

```sh merge
git merge origin/main
```

When git merged `noback.lock.json` without a conflict, there is nothing to do but the check:

```sh clean
npx noback check --base origin/main --tight
```

When `noback.lock.json` conflicts, Noback settles it, and the merge is committed:

```sh conflict
npx noback merge-lock --resolve
git commit --no-edit
```

`merge-lock --resolve` reads the three versions of the lock that git keeps during a merge, so it works the same after `git merge main` and after `git merge origin/main`. Ratchet by ratchet, and file by file on a per-file count, it keeps the side that moved; where both moved, the less strict of the two. Then it measures, as `tighten` does, and moves the lock to what is measured where that is better. A record of your branch is written again against the lock of the base, with the same reason and end date, and the old file is removed; a record that the merged lock no longer needs is removed. It stages what it wrote. Settle the other conflicts first: it measures the merged files, so it refuses while one is left, and it leaves `noback.json` to you, since the rules of both sides are decisions.

It never takes a value worse than the lock of the base that a record of your branch did not accept. When the merge asks for more than your record accepted, or for a step back that no record covers, the lock keeps the entry of the base, the record goes, and the output names the ratchet and the command `noback deviate`: that is a decision again.

In mode `signed` it cannot sign for you. Before the commit, it prints the command that signs each record it wrote, `ssh-keygen -Y sign -f <your key> -n noback .noback/deviations/<id>.json`, then `git add .noback`.

**Every change of the lock is a conflict.** `init` writes this line to `.gitattributes`, or prints it when the file exists:

```
noback.lock.json merge=binary
```

Without it git merges two locks line by line. That is exact when they moved different ratchets, but a record merged beside a tightening of other files of the same ratchet stays bound to the lock it was written against, and the check of the base branch fails on it. With the line, two branches that both moved the lock stop on a conflict, which the commands above settle.

**On GitHub.** The merge button runs no merge driver of your own, and whether it honours `merge=binary` is not confirmed yet. Where it does not, a pull request whose lock merges line by line is merged without the steps above. Two settings keep the base branch green: a merge queue, which checks each pull request merged onto the ones before it, or the branch rule that asks for branches to be up to date before merging, so that the merge happens on your branch, with the line above in force. On a push, a lock that is only behind what is measured, as two merged tightenings can leave it, is a warning and not a failure; a slip still fails. On a pull request, `--tight` asks only for what the change measures differently from its base.

**A merge driver, for one clone.** To let git settle the merges where the two branches moved different ratchets, register the driver in your clone and name it in `.git/info/attributes`, which overrides `.gitattributes` for you alone:

```
git config merge.noback.driver "npx noback merge-lock %O %A %B"
echo "noback.lock.json merge=noback" >> .git/info/attributes
```

A ratchet that both branches moved still stops on a conflict, for `--resolve`: the driver sees the three locks, not the records. Keep `merge=noback` out of `.gitattributes` itself: in a clone where the driver is not registered, git falls back to a merge line by line.

## Evidence

`noback check --report run.json` writes what was measured, against which lock, at which commit, with which records in force and which decisions the change brings. Keep it as a build artifact and you can show later what was checked and who accepted each exception. `--json` prints the same to stdout. The format is described by a JSON Schema, [schema/noback.report.1.json](schema/noback.report.1.json).

## It fails closed

A measure that exits with an error, a typo in the configuration, a missing lock entry, a git failure: each one stops the check with exit status 2. Nothing passes by accident, and an empty configuration is an error.

## What Noback cannot guarantee

The line to remember: a `match` ratchet runs no code of the change, so the change cannot lie to it. A `run` ratchet is as honest as the command it runs.

- It must be run from a copy the change cannot edit: a released version, or the base commit. A tool run from the tree under review can be rewritten by that tree.
- For per-file counts measured with `match`, a finding is known by its line and the next non-empty line. An identical pair copied into one file while the same pair is deleted from another passes as a move; a generic suppression copied next to a line of its own does not. The total never rises, and where higher is better it never falls (NB-64). A move is known only in the change that makes it, so the lock follows it in that change (NB-63).
- For per-file counts measured with `match`, a file that git no longer tracks frees what the lock held for it, and other files may take it. Noback cannot tell a moved file from a deleted one and an unrelated change of the same size, nor from a file moved to where no glob reaches. What it guarantees then is the total against the lock, over the files the globs reach. Whatever is better than the lock is slack that such a change can spend: run `tighten` after every improvement.
- It measures only what the globs and commands cover. Code moved outside a glob is no longer measured, and so is a directory replaced by a link to one that no glob reaches (the link is named in the output); prefer broad globs.
- A `match` ratchet runs no code of the change. A `run` ratchet does: it is as honest as the command it runs and the files that command reads. List those files under `judge`, so that editing one is a loosening. A command that loads code of the change runs that code, which can falsify its own value and that of the commands measured after it; text searches are measured before any command for that reason.
- A step that executes code of the change before the check (a build, the tests) can alter what the check will measure. Run the check first, or in a job of its own.
- It cannot tell a real test from an empty one, and its own list of tests comes from loading the test files of the change. A change written to lie to that loader is a matter for review.
- The action judges a push by the commit before it. On a branch anyone can push to, a loosening rejected in one push is the base of the next, and the first push of a new branch is judged by its own tree. Use it on pull requests and on protected branches.
- A record signed for one repository is valid in another that shares its first commit (a fork) and lists the same signer.
- GitHub reports the base of a pull request as it was when the pull request was last updated. A lock tightened on the base branch after that moment judges the next update, not this one.
- It cannot stop someone who can edit the CI workflow from removing the check. Protect workflows with branch rules and required checks.
- In mode `record`, which a configuration now chooses by name, anyone who can commit can write a record, an AI agent included: the tool prints the command, and the name in the record is whatever git identity wrote it, checked by nothing. What that mode guarantees is that a loosening cannot be silent: it is a file in the change, named in the output and in an annotation. That a person decides is guaranteed by mode `review`, by a required review on `.noback/` (code owners, NB-45), or by mode `signed` with a key an agent cannot use (a passphrase, a hardware key).
- Noback cannot see branch protection. A code owner of `.noback/` reviews a record only where the rule of the branch asks for a review from code owners, and an approval in mode `review` stops a merge only where the check is required. `init` prints these steps; only a person with admin rights on the repository can take them.
- Mode `review` reads the reviews the action wrote into the approvals file. The tool checks the file's shape and binds it to the commit under check; it cannot tell a file written by hand from one the action wrote. In CI the file is written before the check by the action, in a step the change does not run, so it is as safe as the workflow: protect workflows as below.
- Mode `review` knows people by GitHub login. A commit whose e-mail is linked to no account has no login, so its author cannot be excluded from approving.
- In a merge queue the reviews of each pull request are not read again: a pending decision there is a warning, since every pull request entered the queue through its own check.
- Mode `signed` is as strong as its list of signers. A change that moves from `record` to `signed` brings its own list: that is shown, in a note and in an annotation, and not stopped.
- Without `--tight`, whatever is better than the lock is not held yet. A test added and never locked can be removed without a stop.
- A `set` knows items by name. A test that is renamed is one item removed and one added: it needs a record, or the rename and the lock go in the same reviewed change. The tests held by name through a runner (`--tests-by-name`) are named with their file: a test moved to another file is renamed there, and a test turned into a row of a table takes the name of the row.
- The starter ratchets are text searches. They see a spelling, not what the code does: a test inside a block comment, a deleted test replaced by an empty one, an option object that skips a test or marks it only (`{ only: true }`), a test skipped on a condition, an assertion deleted in a file that gained another, an assertion that checks nothing (`expect(true).toBe(true)`), a test file in a place no default glob reaches, and a configuration file `init` did not find are not seen. They also stop honest edits that look the same: a suppression or a test moved to another file while the line under it changed, cases turned into a table held in a variable or built in code (NB-65), a marker inside a string that itself looks like a comment (`"// eslint-disable"`), a test file deleted with its feature. List such files under `judge`, and measure with `run` what a search cannot see.
- A file git does not track is not measured: `git add` comes before the check.
- A judge entry with `sections` (NB-60) is cut out by plain text rules, not by a parser of TOML, INI or JSON. They keep too much rather than too little: the lines before the first header, a table whose name leads to a judged one, and a JSON file that does not parse, which is judged whole. A setting of a tool written outside its sections (a `[tool.hatch]` script that passes options to pytest) is not judged.
- `expect-error` leaves the test files out (NB-61): a `@ts-expect-error` written in a test to silence a type error of the test's own code is not seen.
- **One branch is the base.** Each change is checked against the branch it merges into. With two long-lived branches (`develop` and `main`, say), a promotion from the first to the second carries records and lock steps that were each checked when they entered the first branch. Checked again as one change against the second branch they may not fit: a record that was paid back does nothing any more, and it cannot be deleted from a branch that already holds it. So a promotion is checked with `--no-base`, which measures every ratchet against the lock and leaves the judging of each change to the check that ran when it entered the first branch. With `--no-base` a change is judged by its own lock and its own rules: use it only for the promotion (the pull request from the first branch of the same repository, and the push that merges it), and let the second branch take changes only that way. A fix that cannot wait goes into the first branch and is promoted like the rest. The action has the input `no-base` for this; anywhere else it is the flag of the command.
- A lapsed deadline does not stop a pull request that leaves its ratchet as the base holds it: the push that lands on the base branch is what fails. So the base branch turns red on the first merge after the date, whatever that merge holds: that is the signal to pay back or renew.
- A deadline asks a value back, not a place. If a file was deleted in the meantime, what it held makes room: on a per-file count the deadline is met when the total is back to where the deviation started, even if the line that was accepted is still there.
- A deadline lives on its ratchet. When a change removes the ratchet, which takes a record on the judge, the deadline goes with it and no later check names it. A ratchet added again under the same name is held by that deadline again.
- With `--tight`, a lock that is behind what is measured is a warning on a push, so that two pull requests merged one after the other do not turn the base branch red: until a change states it, what is better than that lock is not held. On a pull request a `run` ratchet is compared with the lock of the base, since its command is not run there: a base whose lock is behind asks each pull request that measures it to state it.
- `merge-lock --resolve` takes the branch merged in as the base, and settles a merge, not a rebase. It writes again only the records of this branch on a ratchet, and only one for each ratchet: a record on the judge, or several records on one ratchet, are left to a person. The merge driver settles only the ratchets that one side moved. GitHub's merge button runs no merge driver of the repository, and whether it honours `merge=binary` is not confirmed: without a merge queue or branches kept up to date, a record merged there beside a tightening of the same ratchet can turn the base branch red.
- It does not judge whether a measure is meaningful. A ratchet is only as good as its command.
- A measure that varies between runs will produce false alarms. Ratchet only what is deterministic.

Noback is not a certified tool and does not make software safe. It keeps the things you chose from getting worse, and it records who decided otherwise.

## Borrowed from safety-critical software

Software for aircraft, cars and industrial machines is built under rules that make every change answerable. Noback borrows six of them in a small form.

| Practice | In Noback |
|---|---|
| Configuration baseline | The lock file, versioned with the code |
| Traceability | Every ratchet carries its reason and its references |
| Independence of verification | The judge comes from the base, not from the change |
| Change control by an authority | A loosening needs a record, approved by a listed person or signed if you ask for it |
| Deviation records | Who, when, from, to, why, and until when |
| Verification evidence | A report for every run |

## Held to its own rules

Noback's own repository runs under Noback: zero runtime dependencies, a lint against network modules and code built at run time, a test list that may only grow, and a specification of numbered requirements where every one is named by a test. Its CI runs the copy of the tool from the base commit, not the copy under review, before any step that runs code of the change. See [SPEC.md](SPEC.md) and [noback.json](https://github.com/RiftSeed/noback/blob/main/noback.json).

Before its first release it went through hostile reviews and a release board. The reviewers were AI sessions, each started fresh with one role: an agent that wants the check green without doing the work, an architect, a quality engineer, a release manager, a sceptic of the whole idea. Every way in that was found is listed in [ATTACKS.md](ATTACKS.md), with the requirement that now closes it, or the limit it remains.

It was also replayed over the recent history of four open-source projects of different size and language, with the three starter ratchets: 1,046 commits in all, each project's commits checked one after the other. No check ended in an error. 82 commits were stopped: in each, a file gained a comment that silences a warning or a test switched off, or the count of test declarations went down. Whether each of those was wanted is for the people of those projects to say: a stop is a question to a person, not a verdict. The script is [scripts/replay.mjs](https://github.com/RiftSeed/noback/blob/main/scripts/replay.mjs): it runs on any repository that does not use Noback yet, keeps the lock exact after every commit, and runs none of the repository's code.

## Attacks, replays and a simulated trial

Three measurements of this version, each with its method, its data and its limits:

- **The attack corpus.** The 27 shortcuts an evaluator who played the coding agent tried, each an automated test run in a repository set up as this README recommends: 25 are stopped, and the 2 that pass are semantic (a tautological assertion, special-casing in the code). Mode `review` is attacked too: an agent that approves its own record, as author, committer, bot, on an older commit, or as a second account added in the same change, stays pending. See [ATTACKS.md](ATTACKS.md).
- **The replay.** 600 commits of three public repositories (Python, JavaScript, TypeScript), each replayed as a pull request, every stop sorted by hand as shortcut, honest or noise. Before the fixes of this round: 73 stops, 53 of them noise, 14.8 records per 100 changes. After: 40 stops, 19 noise, 8.8 records per 100. The budget of at most one noise stop in 20 changes is met in all three; the budget of 5 records per 100 changes in one. See [docs/replay](https://github.com/RiftSeed/noback/blob/main/docs/replay/README.md).
- **A simulated field trial.** 22 pull requests written in the style of a coding agent, played by a script against `init --github --approver owner`: 12 stopped, all 5 non-semantic shortcuts among them, 3 false alarms, 9 records. No person took part, so whether records are approved without being read is not measured. See [docs/field-trial.md](https://github.com/RiftSeed/noback/blob/main/docs/field-trial.md).

## How it compares

The idea of a value that may only improve is not new. [betterer](https://github.com/phenomnomnominal/betterer) snapshots test and lint results, ESLint's bulk suppressions freeze existing lint errors, and [imbue-ai/ratchets](https://github.com/imbue-ai/ratchets) applies lint budgets to human and AI developers. A required review on chosen files (`CODEOWNERS`) puts a person on a change.

What Noback adds is narrow: a ratchet for any language, whose rules, locked values and exception records are read from the base commit, so a change that weakens them fails the check itself instead of relying on a reviewer to notice. An exception is a file bound to the exact values before and after, with an expiry date and an optional SSH signature.

## Status and support

- **Version 0.2.0**, not released yet. `noback.json` must now state `approval`; a base written before 0.2 is read as mode `record`. The other formats are stable and this release reads them: the lock (`version: 1`), the records (`version: 1`) and the report (`noback.report/1`, which gains fields). The wording of messages may change: a script should read the exit status and `--json`.
- Tested on Linux, macOS and Windows, with Node 22, 24 and the current release.
- It never touches the network and collects nothing.
- Questions and bugs: [issues](https://github.com/RiftSeed/noback/issues). A way around the check is a security report: see [SECURITY.md](SECURITY.md).
- Open an issue before a pull request. A change of behaviour starts from a numbered requirement in [SPEC.md](SPEC.md) and a test that names it.
- What changed in each release: [CHANGELOG.md](CHANGELOG.md).

Noback comes from [RiftSeed](https://riftseed.com), where AI agents write the code and a person approves every release.

MIT licence.
