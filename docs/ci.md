# Noback in CI

This page has the workflow that `noback init --github` writes, and the rest: what the steps do on each event, how the workflow itself is protected, what is read of the other workflows, two long-lived branches, and other CI systems.

## The steps

`noback init --github` writes this file, `.github/workflows/noback.yml`, and refuses to overwrite one:

```yaml
# Written by noback init --github.
name: noback
on:
  pull_request:
  # An approval runs the check again (mode review).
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

It takes Noback from npm and runs it in steps of their own (NB-524):

1. **Get Noback from npm, outside the checkout.** `npm pack` takes one exact version into a new folder of `$RUNNER_TEMP`. The registry is on the command line and the folder has an empty `package.json`, so the `.npmrc`, the `package.json` and the `node_modules` of the change are never read; no script of a package runs. With `NOBACK_INTEGRITY` the bytes are checked before they are unpacked. A runner that reaches npm only through a mirror needs that mirror in place of `https://registry.npmjs.org/`, in both options. The steps are written for bash: in a job on a Windows runner, add `shell: bash` to each of them.
2. **Read the reviews of the pull request.** `noback.sh reviews`, the only step that holds a token.
3. **Run noback check.** `noback.sh check`, with these variables:

| Variable | What it does |
|---|---|
| `NB_BASE` | the commit that judges; the workflow gives the base of the pull request or of the merge group, or the commit before the push |
| `NB_TIGHT` | `true`: fail also when the lock does not state what is measured (`--tight`) |
| `NB_NO_BASE` | `true`: check without a base (`--no-base`), only for a promotion between two long-lived branches |
| `NB_REPORT` | the path of the JSON report to write (`--report`) |
| `NB_LISTINGS` | the listings of the tests held by name, written by another job (`--listings`) |

The step of the reviews needs `pull-requests: read`: `pull_request_review` runs the check again when someone approves. On a push it reads the pull request the pushed commit merged; a push that merged none has no approval, so a decision it brings fails. Without that step, mode `review` can never pass. The runner needs `gh` and `jq`, which the GitHub-hosted runners have. A run started by hand or on a schedule has no base: there the check stops with exit status 2, unless you give one in `NB_BASE`.

With the tests held by name, `noback.sh list-tests` runs `noback list-tests` and writes the listings to the file `NB_LISTINGS` names; `noback.sh check` with the same variable reads that file, and then runs no listing command. The workflow of `init --tests-by-name --github` uses both in two jobs, so that the code of the change that the install and the runner run never shares a job with the check (see [tests by name](tests-by-name.md)). On another CI system, run `noback list-tests --out <file> --base <ref>` in one job after the install, and `noback check --listings <file>` in another, from a clean checkout of the same commit.

The approvals file names the commits of the pull request whose author or committer has no GitHub account (`unlinked_commits`). When a decision of the change waits for an approval, or has one, the check names those commits in a warning: whoever wrote them cannot be kept from approving, so a person reads who did.

## The workflow is part of what is judged

On `pull_request` GitHub runs the copy of the workflow that the pull request holds. A change could edit `.github/workflows/noback.yml` to run the check without a base, or not at all, and its own run would be green. Three things stand in the way:

- `init --github` puts `.github/workflows/noback.yml`, and any workflow that already runs Noback, under `judge`, so an edit of it is a loosening that waits for a record and an approval. The base judges it, but the run that judges it is the one the change may have edited, hence the next two. Other workflows (releases, benchmarks, docs) are judged by their test steps only (NB-82): they run in jobs of their own and cannot change what the check reads, judging them whole made most of the stops of the round 8 replay noise, and a test step switched off there is still a test switched off.
- The CODEOWNERS file that `init` writes gives `/.github/` to the approvers, so the rule of the branch asks one of them to review every change to a workflow.
- A ruleset with "Require workflows to pass before merging" names `.github/workflows/noback.yml` at the default branch: GitHub then runs that copy, which the pull request cannot edit. Where your plan offers rulesets of that kind, set it; `init --github` prints it as a step.

The rule of the default branch should also turn on "Require approval of the most recent reviewable push": whoever pushed last then cannot be the approval that counts, so an account that pushed to the pull request, an agent holding a token included, cannot approve what it pushed.

## What is read of a workflow, a Vite configuration and the script settings

Some judged files are read only for what decides the tests (NB-82 to NB-85). A workflow other than the one that runs Noback is judged by its test steps, their conditions and its triggers; the rest of it passes with a warning on the file, and a file the reader is not sure of is judged whole. A `vite.config.*` or `vitest.config.*` is judged by its `test` and `lint` settings: a build plugin passes with a note, and a test block the reader cannot follow (kept in a variable, spread from elsewhere) judges the whole file. An `.npmrc`, `.yarnrc.yml` or `bunfig.toml` is judged by the settings that change how scripts run (`script-shell`, `ignore-scripts`, `scriptShell`, `[test]` and the like), not by its registry. What these readers do not see is in the limits of the README.

## Two long-lived branches

With two long-lived branches (`develop` and `main`, say), a promotion from one to the other is checked without a base. Why, and what that asks of the branches, is under "One branch is the base" in the limits of the README. In the workflow, one more variable of the last step:

```yaml
      - name: Run noback check
        env:
          # beside the others; true for the pull request from develop of this repository into main, and for every push to main:
          # protect main so that it takes changes only through that pull request
          NB_NO_BASE: ${{ github.ref == 'refs/heads/main' || (github.base_ref == 'main' && github.head_ref == 'develop' && github.event.pull_request.head.repo.full_name == github.repository) }}
```

## From the action of the versions before 0.2.3

Up to 0.2.2 the workflow used the repository of Noback as an action, `uses: RiftSeed/noback@v0.2.2`. That repository is private now, and a workflow that still names it stops before the check runs: it fails, it does not pass. `npx @riftseed/noback init --github` in such a repository changes nothing and prints the steps to put in place of that one, with the inputs it had, and the command that records the edit. The person who approves the records approves this one too, on a pull request whose own run uses the new steps.

Dependabot reads `uses:` and not these steps, so it no longer proposes new versions of Noback: a person edits `NOBACK_VERSION` and `NOBACK_INTEGRITY`, and that edit waits for a record, as the bump of the action did.

## Other CI systems

Clone the full history, fetch the main branch by its full name, and install a released copy outside the checkout:

```
git fetch origin +refs/heads/main:refs/remotes/origin/main
npm install --global @riftseed/noback@0.2.3
noback check --base origin/main
```

Run it on merge requests. On the main branch itself, give as base the commit the branch pointed to before the push, which most CI systems expose: `origin/main` is by then the commit under check, and a change may not judge itself.

Do not run the copy in the project's `node_modules` in CI: the change installs it, from files the change can edit. A global install does not read the project's `.npmrc`. `npx @riftseed/noback` and a dev dependency (`npm install --save-dev @riftseed/noback`) are for your own machine.
