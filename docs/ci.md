# Noback in CI

The README has the workflow that `noback init --github` writes. This page has the rest: what the action does on each event, how the workflow itself is protected, what is read of the other workflows, two long-lived branches, and other CI systems.

## The action

The action finds the base by itself on a pull request, in a merge queue and on a push. In mode `review` it also reads the reviews of the pull request with the job's token (`pull-requests: read`) and passes them to the check: `pull_request_review` runs the check again when someone approves. On a push it reads the pull request the pushed commit merged; a push that merged none has no approval, so a decision it brings fails. Its inputs `approvals` (`auto`, the default, or `off`) and `token` (the job's token by default) set this; with `off`, mode `review` can never pass. The runner needs `gh` and `jq`, which the GitHub-hosted runners have. A run started by hand or on a schedule has no base: there the check stops with exit status 2, unless you pass one with `base`.

With the tests held by name, the action has two more inputs: `list-tests: true` runs `noback list-tests` and writes the listings to the file `listings` names, and nothing else; `listings` alone passes that file to the check, which then runs no listing command. The workflow of `init --tests-by-name --github` uses both in two jobs, so that the code of the change that the install and the runner run never shares a job with the check (see [tests by name](tests-by-name.md)). On another CI system, run `noback list-tests --out <file> --base <ref>` in one job after the install, and `noback check --listings <file>` in another, from a clean checkout of the same commit.

The approvals file the action writes names the commits of the pull request whose author or committer has no GitHub account (`unlinked_commits`). When a decision of the change waits for an approval, or has one, the check names those commits in a warning: whoever wrote them cannot be kept from approving, so a person reads who did.

## The workflow is part of what is judged

On `pull_request` GitHub runs the copy of the workflow that the pull request holds. A change could edit `.github/workflows/noback.yml` to run the check without a base, or not at all, and its own run would be green. Three things stand in the way:

- `init --github` puts `.github/workflows/noback.yml`, and any workflow that already runs Noback, under `judge`, so an edit of it is a loosening that waits for a record and an approval. The base judges it, but the run that judges it is the one the change may have edited, hence the next two. Other workflows (releases, benchmarks, docs) are judged by their test steps only (NB-82): they run in jobs of their own and cannot change what the check reads, judging them whole made most of the stops of the round 8 replay noise, and a test step switched off there is still a test switched off.
- The CODEOWNERS file that `init` writes gives `/.github/` to the approvers, so the rule of the branch asks one of them to review every change to a workflow.
- A ruleset with "Require workflows to pass before merging" names `.github/workflows/noback.yml` at the default branch: GitHub then runs that copy, which the pull request cannot edit. Where your plan offers rulesets of that kind, set it; `init --github` prints it as a step.

The rule of the default branch should also turn on "Require approval of the most recent reviewable push": whoever pushed last then cannot be the approval that counts, so an account that pushed to the pull request, an agent holding a token included, cannot approve what it pushed.

## What is read of a workflow, a Vite configuration and the script settings

Some judged files are read only for what decides the tests (NB-82 to NB-85). A workflow other than the one that runs Noback is judged by its test steps, their conditions and its triggers; the rest of it passes with a warning on the file, and a file the reader is not sure of is judged whole. A `vite.config.*` or `vitest.config.*` is judged by its `test` and `lint` settings: a build plugin passes with a note, and a test block the reader cannot follow (kept in a variable, spread from elsewhere) judges the whole file. An `.npmrc`, `.yarnrc.yml` or `bunfig.toml` is judged by the settings that change how scripts run (`script-shell`, `ignore-scripts`, `scriptShell`, `[test]` and the like), not by its registry. What these readers do not see is in the limits of the README.

## Two long-lived branches

With two long-lived branches (`develop` and `main`, say), a promotion from one to the other is checked without a base. Why, and what that asks of the branches, is under "One branch is the base" in the limits of the README. With the action, in place of its step in the workflow:

```yaml
      - uses: RiftSeed/noback@v0.2.2
        with:
          # true for the pull request from develop of this repository into main, and for every push to main:
          # protect main so that it takes changes only through that pull request
          no-base: ${{ github.ref == 'refs/heads/main' || (github.base_ref == 'main' && github.head_ref == 'develop' && github.event.pull_request.head.repo.full_name == github.repository) }}
```

## Other CI systems

Clone the full history, fetch the main branch by its full name, and install a released copy outside the checkout:

```
git fetch origin +refs/heads/main:refs/remotes/origin/main
npm install --global @riftseed/noback@0.2.2
noback check --base origin/main
```

Run it on merge requests. On the main branch itself, give as base the commit the branch pointed to before the push, which most CI systems expose: `origin/main` is by then the commit under check, and a change may not judge itself.

Do not run the copy in the project's `node_modules` in CI: the change installs it, from files the change can edit. A global install does not read the project's `.npmrc`. `npx @riftseed/noback` and a dev dependency (`npm install --save-dev @riftseed/noback`) are for your own machine.
