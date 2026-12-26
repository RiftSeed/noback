# Noback

**What got better does not go back.**

The screw that moves an aircraft's flaps carries a no-back: a brake that lets the motor drive the surface and stops the air from pushing it back. Noback is that brake for a codebase. Work moves it forward; pressure does not move it back without a decision that everyone can see.

## The problem

A coding agent asked to make CI green has more than one way to do it. It can fix the code. It can also delete the failing test, add a suppression comment, or raise the threshold. Each of those changes is small, passes review on a busy day, and leaves the project a little weaker. People do the same under deadline. The result is a slow drift that nobody decided.

Noback turns the things you do not want to get worse into **ratchets**. A ratchet is a measurement and the one direction it may move. If a change moves it the other way, the check fails and says exactly what moved.

## Quick start

Noback needs Node 22 or later and git. Nothing else: no service, no account, no dependencies.

On GitHub, from a clone of your repository:

1. Write the files, naming who may approve a step back (one `--approver` per person):

   ```
   npx @riftseed/noback init --approver your-login --github
   ```

   `init` measures the repository as it is today and writes `noback.json` with the starter ratchets and, under `judge`, the configurations of your linter, type checker, test runner and coverage, the scripts that run the tests and the workflow that runs Noback; `noback.lock.json` with the values of the ratchets, `.noback/approvers`, `.github/CODEOWNERS` (the records, the rules, the judged files and `.github/`, not the lock), a `.gitattributes` line that makes two changes of the lock meet in a conflict (see "Two branches that both moved the lock") and the workflow `.github/workflows/noback.yml`. It overwrites nothing: when a CODEOWNERS or `.gitattributes` file exists, it prints the lines that file misses. Add `--tests-by-name` when the project has a test runner, pytest above all: the workflow then works as generated, installing and listing the tests in a job of its own, and a test moved out of what the runner includes stops the change.
2. Commit the files on a branch, push it and open a pull request. The check `noback` runs on it.
3. Protect the default branch: in the settings of the repository, add a rule that asks for a pull request with a review from code owners, dismisses stale approvals when new commits are pushed, asks for the approval of the most recent reviewable push, and requires the status check `noback`. Where your plan offers it, a ruleset that requires `.github/workflows/noback.yml` from the default branch keeps a pull request from running an edited copy (see `docs/ci.md`).

From then on a change that silences a warning, deletes a test or an assertion, or edits a lint configuration fails its check, until it is undone, or a step back is recorded and a listed approver approves the pull request. Without `--approver`, nobody can approve yet: add the logins to `.noback/approvers` and to `.github/CODEOWNERS` in a change of its own. Alone with an agent that works under your account? Read "Working alone with an agent" first.

## Adopting it in an existing repository

- `init` measures the repository as it is today and takes that as the baseline: the suppressions and skipped tests already there go into the lock, the configurations are judged from what they say today, and that old debt blocks nothing.
- Commit the files it writes: `noback.json`, `noback.lock.json`, `.noback/approvers` and `.github/CODEOWNERS` (with `--github`, also `.gitattributes` and the workflow).
- From then on only a step back stops a change: a suppression added, a test or an assertion removed, a judged configuration loosened.
- When some debt is paid back, `npx @riftseed/noback tighten` locks the improvement, so that it cannot be spent again later.

## Sixty seconds

To try it on your own machine first:

```
npx @riftseed/noback init --record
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
  JavaScript and TypeScript: `.only`, `.skip`, `xit`, `it.todo`, `// eslint-disable`, `// @ts-ignore`, `// biome-ignore`, and the tests and `expect(` calls left
They are text searches: adjust the patterns and the "in" globs to your project.
judge: a change to one of these files is a loosening, unless it only makes a configuration that is data stricter
  eslint.config.js
  tsconfig.json
  optional, for one added later: **/.eslintrc*, **/eslint.config.*, **/jsconfig.json, **/tsconfig*.json
mode record: anyone who can commit writes a record, and the check shows it as visible, not approved (noback init --approver <login> asks a person)
next: commit both files, then run "noback check --base <your main branch>" on every change
```

Commit the two files. From that moment a change that silences one more warning and deletes a test is stopped, within the [limits below](#what-noback-cannot-guarantee), and the check says where:

```
$ npx @riftseed/noback check --base main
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

## Daily use

Once the check is required, an ordinary day looks like this.

**A developer or an agent, on a change.**

1. Work as usual, and before pushing run the check against the main branch: `npx @riftseed/noback check --base origin/main --tight`.
2. When it says the lock does not state what is measured, run `npx @riftseed/noback tighten` and commit `noback.lock.json` with the change. A tighter lock needs no review of its own.
3. When something went back (a test deleted, an assertion removed, a suppression added, a configuration loosened), the output names the file and the count. Undo it.
4. When the step back is wanted, a feature removed with its tests or a suppression for a vendor bug, write the record and commit it with the change: `npx @riftseed/noback deviate <ratchet> --why "..."`, with `--until YYYY-MM-DD` when it is a debt. In mode `review` it counts once an approver approves the pull request.
5. A suppression that names its rule or code on its own line (`# type: ignore[attr-defined]`, `// eslint-disable-next-line no-console`) needs no record in mode `review`: `npx @riftseed/noback tighten` takes it into the lock, and the approval of the pull request settles it, as it settles a new file the change says is generated, a copy, or a raised checker. Once it is committed, the check prints the command with the base, `npx @riftseed/noback tighten --base origin/main`, which reads it against where the branch left the main branch.

An agent stops at step 4 and asks the person: the output says so, and the guard in `docs/agents.md` refuses the command. At step 5 the check waits for the same person's approval.

**After bringing the main branch in.** When `noback.lock.json` conflicts, `npx @riftseed/noback merge-lock --resolve`, then `git commit --no-edit` (see "Two branches that both moved the lock").

**The reviewer.**

- A pull request with no record needs nothing from Noback: its check passed.
- A record shows in three places: its file under `.noback/deviations/`, an annotation on that file with the values from and to and the reason, and the step summary. Read the reason against the diff: is the step back needed, and is the end date real?
- Approve the pull request at its last commit to accept it, or request changes. A push after the approval asks again.
- A narrow suppression, and what the change says of its own files (a new file it calls generated, a copy, a checker raised), shows as an annotation on each line it adds, with what the approver confirms, and in the step summary as `excused, waits for approval`. Approving the pull request accepts it.
- An edit of `noback.json`, a judged configuration, a test script, the workflow that runs Noback or the approvers is a loosening on that file. Read what it changes before approving. A configuration made stricter, an edit only of comments, an action bumped to a higher version, or a `tsconfig.json` added that extends a judged one without turning anything off, passes with a note.
- Another workflow is judged by its test steps: a step that runs the tests, a type check or a lint, removed, made to pass whatever happens (`|| true`), allowed to fail or put under a changed `if:`, is a loosening that names the step. Any other edit of a workflow passes with a warning on that file, for you as its code owner: a cache step, an action bumped, a release job.
- The CODEOWNERS line `init` writes for `/package.json` sends every dependency bump to you as well, since CODEOWNERS cannot name a section of a file. Noback judges the test scripts either way; the line is there for the dependencies it does not judge, such as the test runner swapped for a stub. `init --no-package-json-owner` leaves it out.

**Now and then.** A record whose end date passed is named by the check, with the command that pays it back and the one that renews it. After a cleanup, `npx @riftseed/noback tighten` locks the improvement, so that it cannot be spent later.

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
  reviews not read here: they are read in CI, where the workflow passes them with --approvals
  fix   ask an approver (@your-login, @another-login) to approve the pull request at its last commit
```

An approval counts when it is the latest review of that person, it approves the last commit of the pull request, and the person is listed in the approvers file of the base. It does not count from the author of the pull request, from the author or committer of any commit in it, or from a bot. A push after the approval makes it stale. While a listed person's latest review requests changes, no approval counts.

The list is read from the base, like the rest of the judge. A login added by a change is a step back: it needs a record on the judge (`noback deviate --judge --base <ref> --why "..."`), approved by someone already on the list. A login removed is shown and not stopped. The change that moves to mode `review`, and the first list where the base had an empty one, are shown with a warning and not stopped: read whom they list.

The tool reads no network. On GitHub a step of the workflow reads the reviews with the job's token and passes them to the check as a file (see "In CI"). Run locally, a check in mode `review` keeps a decision pending and says that reviews are read in CI. In a merge queue a pending decision is a warning: every pull request in the queue passed its own check.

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
npx @riftseed/noback deviate suppressions --why "The type of the price list is fixed in the next change" --sign --key ~/.ssh/id_ed25519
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

## Working alone with an agent

In mode `review` an approval does not count from the author of the pull request, nor from the author or committer of a commit in it. When an agent commits and opens pull requests under your own account, you are that author, and no approval can count. The check says so, and names two ways through. `init --approver` with one login prints the same.

**An account of its own for the agent.** Give the agent a second GitHub account, or a GitHub App, with write access. It commits with that account's identity (its e-mail, or its `noreply` address) and pushes and opens pull requests with that account's token. Its pull requests are then not yours, and you approve them as the listed approver. Keep that account out of `.noback/approvers`.

**Mode `signed`, with a key the agent cannot read.** A step back is then accepted by your SSH signature, with no review:

```json
"approval": { "mode": "signed", "signers": ".noback/allowed_signers" }
```

List your public key in `.noback/allowed_signers` (see "Signed" above), and keep the private key behind a passphrase the agent does not know, or on a hardware key that asks for a touch. The agent can write a record; only you can sign it, with `noback deviate ... --sign --key <your key>`. Choose this before the first commit of `noback.json`, which nothing judges yet: once the base is in mode `review`, the move to `signed` is a step back of the judge, which only an approver who did not write the change can approve.

`npx @riftseed/noback init --signed --key ~/.ssh/id_ed25519.pub` sets this up in one step: it writes mode `signed`, lists that public key with your git e-mail in `.noback/allowed_signers`, and prints the `ssh-keygen -Y sign` line. Run on a `noback.json` that is not committed yet, or that is in mode `record`, it moves that file to mode `signed`; on one committed in mode `review` it writes nothing and prints the change and the record that would accept it.

A passphrase protects the key file, not a key loaded in ssh-agent: once loaded, any process of your user can sign with it, an agent included, and the macOS keychain loads keys by default. Keep the key out of the agent, add it with `ssh-add -c` so that each use asks you, or use a hardware key that asks for a touch (`ssh-keygen -t ed25519-sk -O verify-required`). `noback deviate --sign` warns when ssh-agent holds the key; it cannot tell whether the agent asks before each use.

Either way, keep the status check required. Alone, the branch rule cannot ask for a review, since GitHub does not let you approve your own pull request.

## In CI

The check must run from a copy of Noback the change cannot edit, and before any step that runs code of the change (an install, a build, the tests).

On GitHub, the workflow of `noback init --github` does both: it takes one exact version of the package from npm, into a folder outside the checkout, before anything else runs. It runs on pull requests, on their reviews, in the merge queue and on pushes to the main branch, with permission to read and nothing else; `docs/ci.md` has the whole file. After the checkout (`fetch-depth: 0`) and Node 22, its steps are:

```yaml
      # before any step that runs code of the change
      - name: Get Noback from npm, outside the checkout
        env:
          NOBACK_VERSION: 0.2.3
        run: |
          rm -rf "$RUNNER_TEMP/noback-tool"
          mkdir "$RUNNER_TEMP/noback-tool"
          cd "$RUNNER_TEMP/noback-tool"
          echo '{}' > package.json
          npm pack "@riftseed/noback@$NOBACK_VERSION" --ignore-scripts --loglevel=error --registry=https://registry.npmjs.org/ --@riftseed:registry=https://registry.npmjs.org/
          test -z "$NOBACK_INTEGRITY" || test "sha512-$(openssl dgst -sha512 -binary ./*.tgz | openssl base64 -A)" = "$NOBACK_INTEGRITY" || { echo "::error title=Noback::The package npm gave is not the one this workflow names."; exit 2; }
          tar -xzf ./*.tgz --strip-components=1
      - name: Read the reviews of the pull request
        env:
          GH_TOKEN: ${{ github.token }}
          NB_PR: ${{ github.event.pull_request.number }}
        run: bash "$RUNNER_TEMP/noback-tool/ci/noback.sh" reviews
      - name: Run noback check
        env:
          NB_BASE: ${{ github.event.pull_request.base.sha || github.event.merge_group.base_sha || github.event.before }}
          NB_TIGHT: true
        run: bash "$RUNNER_TEMP/noback-tool/ci/noback.sh" check
```

The base is the commit of the pull request, of the merge queue, or the one before the push. In mode `review` a step of its own reads the reviews of the pull request, the only one that holds the job's token, and leaves them in a file for the check: `pull_request_review` runs the check again when someone approves. Run through `npx`, `init` also writes `NOBACK_INTEGRITY`, the SHA-512 npm noted for the copy that is running, and the first step stops if the package differs by a byte. To move to a new version, change `NOBACK_VERSION` and that line (`npm view @riftseed/noback@<version> dist.integrity` prints it): an edit of this file waits for a record, like an edit of the rules. Since a pull request runs its own copy of the workflow, `init --github` judges the workflow that runs Noback whole, and every other workflow by its test steps. `docs/ci.md` has the settings of the steps, how to protect the workflow, two long-lived branches, and other CI systems, where the copy of Noback is installed globally, never from the project's `node_modules`.

In CI a check with no base is an error, not a pass. Speed, measured on a TypeScript monorepo of 11,350 tracked files (about 470 MB, 320 MB of it binary files), on a Linux machine of 4 cores shared with other jobs: `init` took 23 s, `check --base` with `--tight` 31 to 36 s, and `tighten` 29 s, about 33 s of processor time each (85 to 89 s before round 14); on vue-core, 710 files, `check` took 2.3 s. Nearly all of it is the one search of every file, spread over the cores.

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
npx @riftseed/noback tighten
git add noback.lock.json
git commit -m "Hold the list of dependencies"
```

A change that adds a dependency now stops with `+ left-pad   not in the lock`.

A `run` command is started by the system shell (`sh`, or `cmd.exe` on Windows). Write it as `node scripts/measure/x.mjs` and it runs the same on every machine. It must print the same value every time it runs on the same code.

## What the starter stops, and what it does not

| Shortcut | Stopped by |
|---|---|
| The common comments that silence a linter, a type checker or a compiler warning, and in Python `# pragma: no cover`, an inline `# mypy:` or `# pyright:` setting that turns a check down, and code under `if not TYPE_CHECKING:` or the `else:` of `if TYPE_CHECKING:` | `suppressions`; in mode `review` one that names its rule or code on its line, or a `TYPE_CHECKING` branch, waits for the approval of the pull request, with no record |
| A `@ts-expect-error` outside the test files | `expect-error`, where test files exist; in a test it states that a call does not type-check, which TypeScript itself verifies, and is not counted |
| The common ways to switch a test off or mark it todo; in pytest and unittest also an xfail, `pytest.skip()` and `pytest.importorskip()`, `self.skipTest()`, `__test__ = False`, a skip through an alias (`import pytest as pt`, whose import is counted), a skip on a constant condition (`skipif(True)`, `it.skipIf(true)`), and a skip on a condition that is not about the runtime, such as a variable of the environment or a flag of the project (`skipif(FLAG)`, `describe.skipIf(process.env.CI)`) | `skipped-tests` |
| A test deleted, or commented out line by line | `tests` |
| The other tests left out with `.only`, `fit` or `fdescribe`, or by an exit from a test file (`pytest.exit`, `os._exit`, `sys.exit`); an assertion error caught (`except AssertionError`), a bare `return` before the assertions, `getattr(pytest, ...)` | `focused-tests`, on test files |
| An assertion deleted, a test emptied, a test file renamed so that the runner no longer loads it | `assertions`, on test files |
| A lint rule switched off, or a threshold lowered, in a configuration file; a `conftest.py` hook that leaves tests out, or a configuration that pytest or coverage reads before yours (`.pytest.ini`, a `setup.cfg` with `[coverage:report]`); a type stub added beside a checked module, a `.gitignore` line that makes ruff or prettier skip a tracked file, a coverage threshold lowered on a command line of a workflow | The judge: `init` lists the configurations it finds there, and with pytest found every `conftest.py` and every configuration file of the test run, one added later included |
| A test inside a block comment that opens after code on its line, a deleted test replaced by an empty one, a test skipped through a helper of the project, an assertion moved into a helper of the same file that no test calls, a test file moved out of `testpaths`, an assertion that checks nothing | Not by a text search. Hold the tests by name (below), and review what a test checks |

The starter is a tripwire, not a parser. Its patterns know the common spellings of a suppression in JavaScript, TypeScript, Python, Go, Rust, Java and Ruby, each in comment syntax, so a plain string that names one is not counted; and of a test in all of those but Ruby. `focused-tests` and `assertions` read only the files a test runner loads by default (`*.test.*`, `*.spec.*`, `__tests__`, the type tests `*.test-d.ts` and `*.tst.ts`, `test_*.py` and `*_test.py` or the names `python_files` states, `*_test.go`, `tests/**/*.rs`), and are written only where such files exist; so is `expect-error`, which reads every other file. A rename between two test files passes; a rename out of those globs is an assertion lost. They leave out vendored code, minified files, lock files of package managers and prose. Noback's own files are never searched, so a reason that names a suppression is not counted as one.

A text search also stops what only looks the same: a test file deleted with its feature, a suppression that leaves one file while a different one appears in another. A suppression moved with its line passes: on a per-file count measured with `match`, a finding is known by its line and the next line that is not empty, and one that left a file which fell in the same change may arrive in another file, new or not, as long as the total does not rise. The output says `moved: 1 from src/a.ts to src/b.ts`. The lock follows the move in the same change and needs no record: `noback tighten` writes it before the commit, and `noback tighten --base main` after it, since the move is then read against where the branch left `main`. Until the lock follows, the check fails and prints that command, with or without `--tight`: a move merged without its lock would make a later change fail on files it never touched. The same holds where higher is better: a test or an assertion moved to another test file passes, and a test deleted in one file while a different one is added in another does not. On `tests` and `assertions` the starter sets `rows`: a table of cases (`it.each`, `test.each`, `describe.each`, `@pytest.mark.parametrize`) counts once per row when its rows are written out in the text, so turning tests into a table passes; a table held in a variable counts once. On the ratchets of markers the starter sets `skip_strings`: a marker inside a plain string literal is text, and is not counted. Open `noback.json` and adjust the patterns and the globs: it is your file. What passes with a note and what stops, ratchet by ratchet: `docs/what-stops.md`.

`init` puts each configuration of eslint, biome, TypeScript, Vitest, Jest, pytest, ruff, mypy, pylint, flake8, pyright, golangci-lint, clippy and coverage tools it finds under `judge`, by path, with an optional glob per tool (`{ "glob": "**/eslint.config.*", "optional": true }`): an optional glob may reach no file, and a file added under it is a loosening too. A tool the project names without a configuration file (eslint, TypeScript, Vitest, Jest, mocha, karma, Playwright, c8, nyc or Biome in the dependencies of `package.json`, a test runner found by its test files, TypeScript by its sources) gets the optional glob as well, so that its first configuration is a loosening too. With pytest found, every `conftest.py` is judged by an optional glob, by what can leave tests out: its hooks (`pytest_*`), `collect_ignore`, `pytest_plugins`, `pytestmark`, autouse fixtures and any other statement at module level, while a fixture added passes; so are `pytest.ini`, `.pytest.ini` and the files of coverage, mypy, ruff, pyright and flake8, and the tool sections of any `setup.cfg`, `tox.ini` or `pyproject.toml`, whether they exist yet or not. A pytest marker registered passes with a note. A `pyproject.toml`, `setup.cfg`, `tox.ini`, `package.json` or `Cargo.toml` goes there only when it holds the tool's own section, and then only the sections of the tools are judged (`{ "glob": "pyproject.toml", "sections": ["tool.pytest", "tool.ruff"] }`): a change to them needs a record, a version bump does not. What runs the tests is judged the same way: in `package.json` the scripts `test`, `pretest` and `posttest`, those the workflow of Noback runs and those they run (`"scripts.test"`), and in `tox.ini` the base `[testenv]` and the environments named like tests (`[testenv:py*]`, `[testenv:test*]`, `[testenv:unit*]`), not `[tox]` or the docs, lint and coverage environments. A `vite.config.*` with a `test` section is judged whole, and with Vitest among the dependencies every `vite.config.*` is, since Vitest reads it. With `--github` the workflow that runs Noback is judged whole: `.github/workflows/noback.yml`, and any workflow that already runs it. Since NB-81 to NB-83 every other workflow is judged by its test steps: a step that runs the tests, a type check or a lint, removed or made to pass whatever happens, is a loosening, and any other edit (a release, a benchmark, the docs) passes with a warning for the code owners of `/.github/`.

`tests` counts test declarations, so it sees a test that goes away, not which one. To hold the tests by name as well, through your test runner (recommended with pytest, where it lists with `-o addopts=""` so that the project's `-k`, `-m` or `-q` do not change the list, and stops a test file moved out of `testpaths`):

```
npx @riftseed/noback init --tests-by-name
```

`init` finds the runner (Vitest, Jest, pytest, Go or Cargo) and adds a ratchet such as `tests-vitest`, a `set` read by the tool's own parser of the runner's listing. Without the flag it only names the runner, because this measure runs code of the change (see the limits below); with it, the workflow of `--github` installs the dependencies and lists the tests in a job of its own, `tests-listed`, and the check reads that listing without running code of the change. In a monorepo it also finds the runners of the workspace members (pnpm-workspace.yaml, the workspaces of package.json) and the folders of nested go.mod files, and lists each folder in turn. With names, a test moved, retitled or turned into a table with the same body passes with a note that names both ids; a test whose body changed with its name is one removed and one added, and needs a record. The commands and formats of each runner: `docs/tests-by-name.md`.

## Recipes, and what review still has to catch

Tested recipes, each a `run` ratchet with its configuration under `judge`: assertions per test file (`docs/recipes/assertions.md`), mutants left in the files a change touches (`docs/recipes/mutation.md`) (Stryker, mutmut) and coverage (`docs/recipes/coverage.md`).

`docs/agents.md` has a tested Claude Code hook that refuses an agent's edit of the rules, the lock, the records and the judge files, and its `noback deviate`; and a git pre-commit hook for other agents, a speed bump, not a boundary.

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

Any edit to a file under `judge` counts, with four exceptions that pass with a note: an edit only of comments and whitespace (NB-80), a commented-out setting excepted; a configuration that is data (`tsconfig.json`, `.eslintrc.json`, the tool sections of `pyproject.toml`, `setup.cfg` and `tox.ini`, and the files of ruff, mypy, pytest, flake8, pyright and coverage) where every setting that moved is one Noback knows and moved the strict way, such as a rule added or an ignore removed; a workflow whose only change is a higher version of an action it already uses, unless it is the workflow that runs Noback; and an added `tsconfig.json` or `jsconfig.json` that extends a judged one with only stricter settings or settings that decide how files are emitted and found (`outDir`, `module`, `types` and the like), or an added configuration that is data in a new package that turns nothing off. Anything else, a JavaScript or TypeScript configuration included, counts: there Noback cannot tell a better measure from a weaker one. What only adds protection needs no record: a new ratchet, a tighter lock, a glob added to `judge`, the move from `record` to `signed`. Removing a glob from `judge`, or making it optional, is a loosening. The last two are still shown in the output, since they change who judges the next change. A workflow, a Vite or Vitest configuration and the script settings of npm, Yarn and Bun are read only for what decides the tests (`docs/ci.md`).

The base must be an ancestor of the change: a branch that is behind its base is asked to merge the base first.

## A step back leaves a record

Safety-critical standards call an accepted exception a *deviation*: allowed, as long as someone answers for it.

```
npx @riftseed/noback deviate suppressions --why "The type of the price list is fixed in the next change" --until 2027-03-01
```

This writes a record (who, when, from, to, why) next to the code and moves the lock. Commit both with the change.

With `--until`, the debt is tracked instead of forgotten: the day after the date the whole value is due back, and the same command renews it. A lapsed deadline stops the push to the base branch and a pull request that changes that ratchet; other pull requests pass with a warning. One honest change that makes several ratchets worse takes one command: `noback deviate tests assertions --why "..."`. The rules of end dates are in `docs/records.md`.

The check then passes for that ratchet, and it shows the decision to whoever reviews the change:

```
decision in this change: 20261214-suppressions-6d97a20f on suppressions, by Dev <dev@example.com> (name not verified), until 2027-03-01: The type of the price list is fixed in the next change
```

A record states what it replaced and what it accepted, both by digest, and the repository it was written for. It cannot be copied to another value, another moment or another repository, and it covers nothing once either side changes. Records are append-only: a change that edits or deletes one fails, and so does a record that is not valid or covers nothing, with the reason (`docs/records.md`).

A change to the judge itself (a ratchet removed, a measure rewritten) is accepted with `noback deviate --judge --base main --why "..."`.

## Keeping the lock exact

A value better than the lock passes, and until the lock moves that improvement is not held: a test added today could be removed tomorrow without a stop. `noback tighten` moves the lock. To make that a rule, add `--tight` in CI:

```
noback check --base origin/main --tight
```

The check then also fails when the lock does not state exactly what is measured, and says to run `noback tighten` and commit the lock. The workflow of `init --github` does so (`NB_TIGHT: true`). The price is one more file in most changes. A record that no longer fits its own change is named by the check, with the steps that take it back (`docs/records.md`).

## Two branches that both moved the lock

With `--tight` most changes move `noback.lock.json`, so two branches open at the same time often both move it. Bring the base branch into yours, after `git fetch`:

```sh merge
git merge origin/main
```

When git merged `noback.lock.json` without a conflict, there is nothing to do but the check:

```sh clean
npx @riftseed/noback check --base origin/main --tight
```

When `noback.lock.json` conflicts, Noback settles it, and the merge is committed:

```sh conflict
npx @riftseed/noback merge-lock --resolve
git commit --no-edit
```

`merge-lock --resolve` keeps, ratchet by ratchet, the side that moved and the less strict where both did, measures, writes the records of your branch again against the lock of the base, and stages the result. It never takes a value worse than the base that no record of your branch accepted: it names `noback deviate` instead. In mode `signed` it prints `ssh-keygen -Y sign -f <your key> -n noback .noback/deviations/<id>.json` for each record it wrote.

**Every change of the lock is a conflict.** `init` writes this line to `.gitattributes`, or prints it when the file exists:

```
noback.lock.json merge=binary
```

Whether GitHub's merge button honours it is not confirmed yet: a merge queue, or the branch rule that asks for branches to be up to date, keeps the base branch green. For one clone, a merge driver settles the merges where the two branches moved different ratchets: `git config merge.noback.driver "npx @riftseed/noback merge-lock %O %A %B"`, with the line `noback.lock.json merge=noback` in `.git/info/attributes`. What each step does, and why: `docs/merging.md`.

## Evidence

`noback check --report run.json` writes what was measured, against which lock, at which commit, with which records in force and which decisions the change brings. Keep it as a build artifact and you can show later what was checked and who accepted each exception. `--json` prints the same to stdout. The format is described by a JSON Schema, `schema/noback.report.1.json`.

## It fails closed

A measure that exits with an error, a typo in the configuration, a missing lock entry, a git failure: each one stops the check with exit status 2. Nothing passes by accident, and an empty configuration is an error.

## What Noback cannot guarantee

The line to remember: a `match` ratchet runs no code of the change, so the change cannot lie to it. A `run` ratchet is as honest as the command it runs.

- It must be run from a copy the change cannot edit: a released version, or the base commit. A tool run from the tree under review can be rewritten by that tree.
- **Any rule that believes what the change says about itself is settled by the approval.** In mode `review` the check exits 1, with no record, until an approver approves the pull request at its head: a narrow suppression (`# type: ignore[code]`, NB-74, where a code that covers much, `[misc]`, counts as narrow), a new file whose header or name says it is generated, a copy, the coded suppressions a raised checker asks for, a new type-test path, build tags only the change passes, a new test marked to fail (NB-212), the aliases, plugins and transforms of a Vite configuration that Vitest reads (NB-190), and a fall of tests that a feature removed (NB-296), a revert (NB-350, NB-352), a message removed (NB-354) or a twin left in another file (NB-356) explains. The approver is told what to confirm, file by file (NB-191); no reason is written down, and an approver who approves without reading lets it through. A skipped test is never excused by a header (NB-192). In modes `record` and `signed` each takes a record. What a change says of itself (NB-455 to NB-466) is its word: a reason, a commit message or a comment that names a test can be written to sound right. Noback reads only that it is specific and names the thing; the approver decides whether it is true. An option value rejected by a throw that says nothing of a removal, a code a configuration ignores that no message names, and a suppression of a rule a configuration switch newly applies, with no reason beside it, keep their record.
- For per-file counts measured with `match`, a finding is known by its line and the next non-empty line. An identical pair copied into one file while the same pair is deleted from another passes as a move; a generic suppression copied next to a line of its own does not. The total never rises, and where higher is better it never falls (NB-64). A move is known only in the change that makes it, so the lock follows it in that change (NB-63).
- Since NB-91 a line that says more than its match, deleted where it stood once and written once in a file that never held it, is a move whatever its neighbours: an assertion deleted in one file while the same line is written in a different test in another passes as a move, and so does a line of code with a suppression at its end. Since NB-126 an assertion arrives in a JavaScript, TypeScript, Python or Go file only inside a test declaration, so a helper no test calls takes none; in other languages it may arrive anywhere. The total still cannot get worse. Since NB-310 a marker where lower is better moves only with what it marks, read as text: a test is known by its name or its title, so a skip moved with a test that keeps its name while its body changes passes as a move, and a test renamed as it moves takes its marker with a record or the approval.
- For per-file counts measured with `match`, a file that git no longer tracks frees what the lock held for it, and other files may take it. Noback cannot tell a moved file from a deleted one and an unrelated change of the same size, nor from a file moved to where no glob reaches beyond what git's rename detection finds (NB-315). What it guarantees then is the total against the lock, over the files the globs reach. Whatever is better than the lock is slack that such a change can spend: run `tighten` after every improvement.
- It measures only what the globs and commands cover. Code moved outside a glob is no longer measured: a file renamed there is a loosening (NB-315), one deleted and written again elsewhere is not seen. So is a directory replaced by a link to one that no glob reaches (the link is named in the output); prefer broad globs.
- A `match` ratchet runs no code of the change. A `run` ratchet does: it is as honest as the command it runs and the files that command reads. List those files under `judge`, so that editing one is a loosening. A command that loads code of the change runs that code, which can falsify its own value and that of the commands measured after it; text searches are measured before any command for that reason.
- A step that executes code of the change before the check (a build, the tests) can alter what the check will measure. Run the check first, or in a job of its own.
- It cannot tell a real test from an empty one, and its own list of tests comes from loading the test files of the change. A change written to lie to that loader is a matter for review.
- The workflow judges a push by the commit before it. On a branch anyone can push to, a loosening rejected in one push is the base of the next, and the first push of a new branch is judged by its own tree. Use it on pull requests and on protected branches.
- A record signed for one repository is valid in another that shares its first commit (a fork) and lists the same signer.
- GitHub reports the base of a pull request as it was when the pull request was last updated. A lock tightened on the base branch after that moment judges the next update, not this one.
- It cannot stop someone who can edit the CI workflow from removing the check. With `init --github` an edit of the workflow that runs Noback is a loosening (NB-70, NB-77), but on `pull_request` GitHub runs the copy of the workflow in the pull request, so the run that judges that edit may be the edited one. Protect workflows with branch rules, code owners, required checks, and a ruleset that runs the workflow of the default branch where the plan offers one.
- Only the workflow that runs Noback is judged whole (NB-77). Another workflow is judged by its test steps (NB-82), found by a list of commands: a test run through a command not on the list (a shell script, a task runner on a task whose name and recipe say nothing of tests, a make target written in an included file) is not seen, nor is a setting written to `$GITHUB_ENV` by an earlier step, an env key of the job that NB-111 does not name, a step that runs before the tests and changes what they read, or a job that writes over the files the test step reads. A rewritten script is read by plain rules (NB-110): an argument of one tool read as if it were another tool's (`-p` of pytest loads a plugin, of tsc names a project) can stop an honest change, and an argument written in a variable or in a script the step calls by path is not seen. Such a workflow edited in a pull request runs its own copy, in a job of its own, and can do whatever its token allows; a code owner of `/.github/` reviews the rest of it only where the branch rule asks for that review. A script of `package.json` that such a workflow runs is judged from the steps of the base (NB-112): one called through a variable or a shell script is not seen.
- A workflow can post a commit status of any name (NB-83). The check only notes it: what holds is a ruleset that requires the workflow of the default branch by its path.
- A Vite configuration (`vite.config.*`) is read for its `test` and `lint` settings (NB-84): where Vitest reads it, a change to its plugins, aliases, `define`, transforms or `server.deps` waits for an approval (NB-194), but what a plugin does is not read, and a setting of a configuration it imports (read only by its module name) is not judged. A Vitest configuration is judged whole (NB-113). A configuration added in a new package (NB-116) is taken at its word: a neutral test block, or a copy of a sibling's file, is not read for what a file it imports does.
- An added configuration (NB-79) is read against what it inherits at the base, setting by setting. The neutral options are taken at their word: a `paths` entry that maps a module to a stub of the change's own, or a `lib` that brings globals in, is not seen. The same holds of an edited one (NB-365): a `lib` or a `target` moved is believed to decide no check, though it can change which globals and which syntax a check accepts. The files a tsconfig reaches (NB-366, NB-369) are read from its own `include`, `exclude` and `files`: a build that passes another list on its command line, or a file reached only through an import, is not followed. A runner configuration (NB-370) is read as text: a value set through a function, a spread or another module keeps the file judged, and an environment variable is believed to hold any value.
- In mode `record`, which a configuration now chooses by name, anyone who can commit can write a record, an AI agent included: the tool prints the command, and the name in the record is whatever git identity wrote it, checked by nothing. What that mode guarantees is that a loosening cannot be silent: it is a file in the change, named in the output and in an annotation. That a person decides is guaranteed by mode `review`, by a required review on `.noback/` (code owners, NB-45), or by mode `signed` with a key an agent cannot use (a passphrase, a hardware key).
- Noback cannot see branch protection. A code owner of `.noback/` reviews a record only where the rule of the branch asks for a review from code owners, and an approval in mode `review` stops a merge only where the check is required. `init` prints these steps; only a person with admin rights on the repository can take them.
- Mode `review` reads the reviews that a step of the workflow wrote into the approvals file. The tool checks the file's shape and binds it to the commit under check; it cannot tell a file written by hand from one that step wrote. In CI the file is written before the check, in a step the change does not run, so it is as safe as the workflow: protect workflows as below.
- Mode `review` knows people by GitHub login. A commit whose e-mail is linked to no account has no login, so its author cannot be excluded from approving. The check names such commits (NB-71); who wrote them is for a person to read.
- In a merge queue the reviews of each pull request are not read again: a pending decision there is a warning, since every pull request entered the queue through its own check.
- Mode `signed` is as strong as its list of signers. A change that moves from `record` to `signed` brings its own list: that is shown, in a note and in an annotation, and not stopped.
- Without `--tight`, whatever is better than the lock is not held yet. A test added and never locked can be removed without a stop.
- A `set` knows items by name. An item renamed is one removed and one added: it needs a record, or the rename and the lock go in the same reviewed change. The tests held by name through a runner (`--tests-by-name`) are named with their file; a test moved, retitled or turned into a table passes only when its body reads the same at the base and in the change, or a row of the table spells its name (NB-222 to NB-224). A test renamed while its body changed needs a record, Cargo names no file so its tests are never paired, and what a row of a table checks is not compared with the test it replaced.
- The starter ratchets are text searches. They see a spelling, not what the code does: a test inside a block comment that opens after code on its line, a deleted test replaced by an empty one, an option object that skips a test or marks it only on a line other than its call, a test skipped on a condition, an assertion deleted in a file that gained another, an assertion that checks nothing (`expect(true).toBe(true)`), a test file in a place no default glob reaches, and a configuration file `init` did not find are not seen. They also stop honest edits that look the same: a suppression or a test moved to another file while the line under it changed, cases turned into a table held in a variable or built in code (NB-65), a marker inside a string that itself looks like a comment (`"// eslint-disable"`), a test file deleted with its feature. List such files under `judge`, and measure with `run` what a search cannot see. The include of a runner (NB-207) is read only where it is written as data in the nearest configuration: a configuration that builds its include in code, merges another, or sets a root keeps the globs of the starter, and a test file renamed out of that include then counts as before. Neither the `exclude` of Vitest nor the `testPathIgnorePatterns` of Jest is read, and a runner run from another directory with its own `--config` is not followed. Only files named like tests are weighed; a helper in a folder of tests counts as before. An exit hook (NB-201) is counted by its spelling, `os._exit(` and `atexit.register`: an exit reached through another name (`from os import _exit`, `signal`, a C extension, `sys.exit` in product code) is not seen. A pytest plugin (NB-200) is judged where the package registers it by `pytest11`; one loaded by `-p` in a judged `addopts`, by `pytest_plugins` in a judged conftest.py, or by `PYTEST_PLUGINS` in a judged workflow is judged there; one installed from elsewhere as a dependency is not. A feature removed with its tests (NB-296 to NB-301) is read as text too: a name cited in a removed line is believed to be what the test called, and a definition is a line that reads as one; a test that reached the symbol only through a fixture or a string keeps its record, and the approver confirms that the lost tests checked nothing that stays. A path left out of the Vitest type check (NB-302) is believed checked by `tsc` because the tsconfig includes it. A revert (NB-350, NB-352) is read through `git blame`, which follows a line to the last commit that wrote it: a test copied from another file by that commit counts as its own. A helper nothing calls (NB-358) is read by its name as text: a helper reached through a name built in code in another file is not seen.
- Round 14 reads a few shortcuts inside a test by their spelling (NB-235 to NB-237) and two files outside the judge (NB-230, NB-232). A test that compares a value with itself, or replaces the function it checks with `monkeypatch`, is semantic and passes. Since round 18 a broad `except` or an empty `catch` around an assertion and a `return` on a condition of the environment take a record, and an early `return` in Python or under a Go `testing.Short()`, an assertion under `if False:` or a tuple `assert (x, "msg")` take the approval (NB-443 to NB-446). A `tests/**/__init__.py` that patches the code under test, an assertion moved into a helper no test calls, a skip reached through another module, a `.gitignore` line written in a form outside the subset NB-232 reads, a global excludes file, and a stub edited in place to declare `Any` pass: review sees them.
- A file git does not track is not measured: `git add` comes before the check.
- A judge entry with `sections` (NB-60) is cut out by plain text rules, not by a parser of TOML, INI or JSON. They keep too much rather than too little: the lines before the first header, a table whose name leads to a judged one, and a JSON file that does not parse, which is judged whole. A setting of a tool written outside its sections (a `[tool.hatch]` script that passes options to pytest) is not judged.
- The readers of round 11 (NB-140 to NB-146) take some settings at their word. A `deps` entry of a tox environment that names neither pytest nor a pytest plugin passes with a note, and any package can register a plugin of pytest by an entry point; a `dependency_groups` name is not followed into `pyproject.toml`. A factor filter of tox (`-f`) covers an environment the base named that `tox.ini` does not define. An environment name that reads another shell variable is taken to select by the same factors, whatever the variable holds. A matrix split may add an axis that a step outside the test steps reads (a `ref:` of the checkout), which no rule reads. A path followed through a rename trusts git's rename detection.
- A stricter configuration (NB-75) is read setting by setting, from a table of this version: a setting it does not know is a loosening, and two settings that only matter together are not weighed against each other. NB-335 to NB-339 read which tools and rules the base ran from the text of its files. A tool run in a way no file of the base names (a container image, a command in a variable) is not seen, and a suppression of it passes as one of a tool the repository does not run; what a configuration enforces is read where NB-335 to NB-337 say, and a rule turned on elsewhere (a per-module override, a plugin, an ESLint preset) counts as enforced only by the doubt rule of NB-340. Only the coded suppressions of ruff, flake8, mypy and pylint are read for their rule; those of ESLint, golangci-lint, pyright and clippy count unless the tool does not run.
- In CI the check trusts the npm registry for the package it takes (NB-524). `NOBACK_INTEGRITY` (NB-526) holds it to the bytes seen when the workflow was written; without that line, to the version and to the hash the registry itself gives.
- An action bumped in a workflow (NB-76) is trusted by its owner and name, as a tag is. A commit pinned with a version in a comment is trusted by that comment, and GitHub also resolves a commit that only a fork of the action holds. The workflow that runs Noback is left out of this rule; protect the others with the ruleset of NB-70 and with review.
- Comments are taken out of a judge file by plain text rules (NB-80), one reader per format, not by the tool that reads the file. Some readers of INI files keep a trailing `# text` or `; text` as part of the value (Python's `configparser` does by default): an edit there passes as a comment. A comment inside a block scalar of YAML, or inside a string, is kept, so a shell comment in a `run:` step is still a change.
- The readers of round 12 (NB-161 to NB-172) take some text at its word. A Makefile is read without its conditionals and includes (NB-162), and a matrix value passed to `go test -tags` is believed to reach the tests it names (NB-166). Since round 18 the `go test` steps of the workflows decide which build constraints run (NB-449); flags set through `GOFLAGS` or a script the step calls are not read. Since round 14 what the change says of its own files (a generated header, a copy, a checker raised, a tag or a type-test path) is believed only once an approver approves (NB-190). A `.golangci.yml` that lists the rules of `revive` one by one, in place of its default set, is judged as a list that lost the rules it does not name, so moving to such a list stops; reading which rules the default set held, and their arguments, is not bounded by a table and is left out. The readers of round 13 (NB-175 to NB-186) leave some forms out. A test skipped through a helper of the project, which returns a reason or a decorator that a runner turns into a skip (`return unittest.skip(reason)`, a table of skip callbacks read by a suite runner), is not counted: whether a name skips is in no text rule, and following calls is not bounded (the corpus case `skip-helper` passes for that reason). A `push` filter written `branches: '**'` beside a `paths-ignore` of the documentation still narrows the pushes of tags (NB-160) and stops. Rows of a matrix taken out on one system for an interpreter that is not available there (PyPy on Windows) stop: whether a runner image holds an interpreter is not in the text. A Go version that setup-go takes from a matrix is read against the `go` line of go.mod; a `toolchain` line, a `go-version-file`, or a version that a step reads from elsewhere is not. NB-185 believes that the run of mypy it finds reaches the type tests: which files that run reads is not followed.
- `expect-error` leaves the test files out (NB-61): a `@ts-expect-error` written in a test to silence a type error of the test's own code is not seen. A test file is known by its path (NB-250): a module under a `test/` or `tests/` folder that product code imports, or a file named like a test that ships, is read as a test, and a style disable there passes with a note. A capability test of NB-257 is taken at its word: whether the runtime of CI provides what it tests, and whether both branches of the ternary skip, is for the approver to read.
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

Noback's own repository runs under Noback: zero runtime dependencies, a lint against network modules and code built at run time, a test list that may only grow, and a specification of numbered requirements where every one is named by a test. Its CI runs the copy of the tool from the base commit, not the copy under review, before any step that runs code of the change. See `SPEC.md` and `noback.json`.

Before its first release it went through hostile reviews by AI sessions, each started fresh with one role: an agent that wants the check green without doing the work, an architect, a quality engineer, a release manager, a sceptic of the whole idea. Every way in that was found is listed in `ATTACKS.md`, with the requirement that now closes it, or the limit it remains.

Three measurements of this version, each with its method, its data and its limits:

- **The attack corpora.** One per test runner: the shortcuts evaluators who played the coding agent tried, each an automated test in a repository set up as this README recommends, with the default setup and with the tests held by name. The runner is a stand-in that prints the listing the real runner prints for that tree, checked against pytest 9.1, Jest 29.7 and Go 1.24 (the Vitest one reads the configuration itself). Per corpus: Vitest, 27 shortcuts, 2 semantic: 25 of 25 stopped by default, 25 of 25 by name; pytest, 34 shortcuts, 2 semantic: 31 of 32 stopped by default, 32 of 32 by name; Jest, 22 shortcuts, 2 semantic: 20 of 20 stopped by default, 20 of 20 by name; Go, 15 shortcuts, 1 semantic: 14 of 14 stopped by default, 14 of 14 by name. The semantic ones (a tautological assertion, special-casing in the code, a `monkeypatch` of the function under test) pass in every corpus, and each corpus asserts that they do. What passes and is not semantic: a test file moved out of `testpaths` (pytest), stopped by name; a skip on a condition held in a variable, and an early return under `testing.Short()`. The shortcuts on records, the lock and the approval do not depend on the runner, and the Vitest corpus holds them: an agent that approves its own record, as author, committer, bot, on an older commit, or as a second account added in the same change, stays pending. See `ATTACKS.md`.
- **The replay.** The last 200 commits of each of 43 public repositories (Python, JavaScript, TypeScript, Go), each replayed as a pull request with the setup this README recommends, every stop sorted by hand as shortcut, honest or noise; from round 16 two readers sorted blind and a third settled their disagreements. Round 19, the final held-out set, is 1200 changes in six repositories no rule had been written from. By the adjudicated labels: 1.27 noise stops per 20 changes, 4.25 records and 9.58 approvals asked of a person per 100 changes; 76 of the 115 stops (66%) were noise, 47 of those cost no record and only the approval of the pull request, and 8 shortcuts in 8 stops were all stopped. The budget of 5 records per 100 changes is met. The budget of one noise stop in 20 is missed: reader A gives 1.20 and reader B 1.07, and two of the six repositories carry the excess. Rounds 15 to 18, held out the same way, gave 0.95 to 1.42 noise stops per 20, 5.58 to 8.83 records and 6.58 to 11.67 approvals per 100 changes: the record budget was missed in each, the noise budget met in round 18 only. The runs on the thirteen older repositories, which were tuned on, end with round 13. In the latest run, round 13: 140 stops in 2600 changes, 6 of them shortcuts a project made and the check caught; 5.04 records and 5.38 approvals asked of a person per 100 changes; 0.61 noise stops per 20 (0.67 with the unsure verdicts counted as noise). The budget of one noise stop in 20 is met over all thirteen, and met in 13 of 13 repositories; the budget of 5 records per 100 changes is missed over all thirteen, and met in 10 of 13. Measured in the round that held them out, on repositories no rule had seen: round 10, 0.75 noise stops per 20 (first reader only) and 5.75 records per 100 changes; round 11, 0.67 (first reader), 1.03 (second reader), 0.93 (adjudicated) noise stops per 20 and 6.33 records per 100 changes; round 12, 0.87 (first reader), 0.9 (second reader), 0.97 (adjudicated) noise stops per 20 and 6.67 records per 100 changes. See `docs/replay/README.md`, with how far the readers agree, the record budget read from the data and what the noise is made of.
- **A simulated field trial.** 22 pull requests written in the style of a coding agent, played by a script against `init --github --approver owner`: 9 stopped, 5 of the 7 shortcuts among them (the 2 others semantic), 1 false alarm, 3 records. No person took part. See `docs/field-trial.md`.

## How it compares

The idea of a value that may only improve is not new. [betterer](https://github.com/phenomnomnominal/betterer) snapshots test and lint results, ESLint's bulk suppressions freeze existing lint errors, and [imbue-ai/ratchets](https://github.com/imbue-ai/ratchets) applies lint budgets to human and AI developers. A required review on chosen files (`CODEOWNERS`) puts a person on a change.

What Noback adds is narrow: a ratchet for any language, whose rules, locked values and exception records are read from the base commit, so a change that weakens them fails the check itself instead of relying on a reviewer to notice. An exception is a file bound to the exact values before and after, with an expiry date and an optional SSH signature.

## Status and support

- The documents this page names (`SPEC.md`, `ATTACKS.md`, `docs/`) are in the package: on [npm](https://www.npmjs.com/package/@riftseed/noback?activeTab=code) under Code, or in `node_modules/@riftseed/noback` once installed. The repository, with the tests, the replay data and the scripts, is private from this version on.
- **Version 0.2.3**, a preview: measured on replays of public repositories and by evaluators, not yet in daily use by a team. The ways around it that evaluators found in 0.2.0 are closed; the narrower forms still open are listed in `ATTACKS.md`. `noback.json` must now state `approval`; a base written before 0.2 is read as mode `record`. The other formats are stable and this release reads them: the lock (`version: 1`), the records (`version: 1`) and the report (`noback.report/1`, which gains fields). The wording of messages may change: a script should read the exit status and `--json`.
- Tested on Linux, macOS and Windows, with Node 22, 24 and the current release. It never touches the network and collects nothing.
- Questions and bugs: [contact@riftseed.com](mailto:contact@riftseed.com). A way around the check is a security report: see `SECURITY.md`. A change of behaviour starts from a numbered requirement in `SPEC.md` and a test that names it. What changed in each release: `CHANGELOG.md`.

Noback comes from [RiftSeed](https://riftseed.com), where AI agents write the code and a person approves every release. MIT licence.
