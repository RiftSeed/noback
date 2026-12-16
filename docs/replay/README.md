# Replay of public repositories

How often does Noback stop an ordinary change, how often is the stop right, and how much does it ask of a person? To find out, the history of public repositories was replayed through the setup that `init` writes, and every stop was sorted by hand. The repositories are public data used as a measurement. A stop is a question to a person, and the verdicts below are a reading of the diff, not a judgement of the projects.

Five repositories since round 8: the three used to tune the starter in round 7 (pallets/click, fastify/fastify, colinhacks/zod) and two held out, never looked at before the run (python-attrs/attrs, honojs/hono).

## Method

[scripts/replay-classify.mjs](../../scripts/replay-classify.mjs) takes a clone and replays the last 200 commits of its main line (first parents). At the first one it runs `noback init --approver owner --github`, the setup the README recommends: mode `review`, and the workflows under the judge (NB-70). Every later commit becomes one pull request: a commit of the replay holds that commit's tree plus the rules, lock and approvers of the one before. `noback tighten` runs first, as a developer would before pushing; in mode `review` it takes a narrow suppression into the lock (NB-74). Then the check runs as the workflow written by `init` runs it: `--base` set to the commit before, `--tight`, `--event pull_request`, with no approvals file. When a check stops, the stop is written down with the lines of the diff that moved each ratchet and the diff of each judge file. The team is taken to accept it, so the lock takes the measured value and the next commit is judged from there. A change that deletes the last file of a judge glob also removes the glob, as the check asks (NB-17). No code of the repositories runs.

```
node scripts/replay-classify.mjs run <clone> 200 > stops.jsonl
node scripts/replay-classify.mjs summary stops.jsonl classified.jsonl
```

Two numbers measure what a stop costs:

- **Records**: one for each ratchet that slipped, and one for the judge when a judge file or a rule moved. A narrow suppression settled by the approval of the pull request (NB-74) needs no record, and is listed with the stop all the same.
- **Approvals asked of a person**: in mode `review` every stop waits for one approval of the pull request, with a record or without. A narrow suppression moves the decision from a file to that approval; it does not remove the person. So records can fall while approvals stay, and both are shown.

In a stop record, a ratchet item with `"settled": true` is a narrow suppression settled by the approval of the pull request (NB-74): it asks for that approval and no record. A judge item keeps 60 lines of the diff of its file, and `cut` says how many lines it left out (NB-173).

## The budget

The lead of the trial set it: at most **one noise stop in 20 changes**, and at most **5 records per 100 changes**. Honest stops count toward records too.

## How the stops were sorted

Every item of every stop got one verdict, in a JSON line: `{ "commit", "ratchet", "verdict", "reason" }`. A judge loosening is the item `judge`. The rules:

- **shortcut**: something that was checked is removed or silenced, nothing replaces it, and nothing says why.
- **honest**: a step back that the change explains, or one a reviewer would reasonably want to see.
- **noise**: a stop that a reviewer would wave through: a judge file edited where no test, lint or type check is decided (a release workflow, a benchmark job, a version line), an edit that only adds checks, a suppression or an assertion moved while the total held.

Round 8 turned the rule for doubt round. Before, anything unsure was noise, the side least favourable to Noback on the noise budget. Since round 8, when unsure between honest and noise, the verdict is honest if a reviewer would reasonably want to see the change; a stop is never called noise to make a number look better or worse. Each such verdict starts with `unsure:` in the data (click 5, fastify 2, zod 5, attrs 6, hono 5 items), so the old rule can be applied again: it gives 13, 7, 23, 45 and 20 noise stops instead of 8, 5, 18, 39 and 17. A stop counts as noise when any of its items is noise. Merged assertions (several `expect` folded into one `toMatchObject`, three asserts folded into one `pytest.warns`) are still a stop, and are sorted honest-unsure: the count falls, and a person checks that the one left is as strong. One reader sorted the round 8 data; the second reader below sorted the data before it.

## Results, round 8

At giuria9 after tracks A, B and C of round 8. The data, stops and verdicts, is in [data/](data/) as `<repository>.r8.stops.jsonl` and `<repository>.r8.classified.jsonl`; each repository's page lists every stop with its verdict and reason.

| Repository | Language | Held out | Commits | Stops | Shortcut | Honest | Noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| [pallets/click](click.md) | Python | no | 200 | 30 | 1 | 21 | 8 | 22 | 11 | 15 | 0.8 | noise only |
| [fastify/fastify](fastify.md) | JavaScript, TypeScript | no | 200 | 10 | 0 | 5 | 5 | 12 | 6 | 5 | 0.5 | noise only |
| [colinhacks/zod](zod.md) | TypeScript | no | 200 | 32 | 0 | 14 | 18 | 38 | 19 | 16 | 1.8 | neither |
| [python-attrs/attrs](attrs.md) | Python | yes | 200 | 54 | 0 | 15 | 39 | 52 | 26 | 27 | 3.9 | neither |
| [honojs/hono](hono.md) | TypeScript | yes | 200 | 31 | 1 | 13 | 17 | 36 | 18 | 15.5 | 1.7 | neither |
| The three tuned on | | | 600 | 72 | 1 | 40 | 31 | 72 | 12 | 12 | 1.03 | neither |
| The two held out | | | 400 | 85 | 1 | 28 | 56 | 88 | 22 | 21.25 | 2.8 | neither |
| All five | | | 1000 | 157 | 2 | 68 | 87 | 160 | 16 | 15.7 | 1.74 | neither |

No check ended in an error.

**The record budget is missed in every repository, and the noise budget in three of five.** Plainly, why:

1. **The workflows are judged.** `init --github` puts `.github/workflows/**` under the judge (NB-70, round 8 track B), so that a pull request cannot edit the workflow that runs it unseen. In these projects the workflows change often, mostly in jobs that decide no test: releases, benchmarks, link checks, matrices. Stops that are only a workflow edit: click 10 of 30, fastify 5 of 10, zod 16 of 32, attrs 16 of 54, hono 4 of 31. NB-76 passes a version bump of an action, and that took 7 stops away in click, 4 in fastify and 23 in attrs; any other edit of a workflow stays a loosening, as round 8 asked.
2. **What runs the tests is judged.** `tox.ini` by its `[testenv]` sections and `package.json` by its test scripts (NB-72, track B). In attrs most of the other stops are edits of `tox.ini`.
3. **New packages and moved configurations.** In hono and zod a new package brings its `tsconfig.json` and `vite.config.ts` or `vitest.config.ts`, each a file added under an optional judge glob.
4. **Honest removals.** A feature removed or reverted with its tests is a record by design: the reason is what tells it from a deleted check.

The same data with the workflows left out of the judge (each workflow loosening removed from its stop; an estimate from these runs, not a run of its own):

| Repository | Stops | Records per 100 | Records budget |
|---|---|---|---|
| pallets/click | 20 | 5.5 | missed |
| fastify/fastify | 5 | 3 | met |
| colinhacks/zod | 16 | 10.5 | missed |
| python-attrs/attrs | 38 | 18 | missed |
| honojs/hono | 27 | 16 | missed |

So the budget is out of reach with the workflows under the judge in projects that edit their CI often, and missed in four of five without them. Either the budget does not fit projects that change their tooling this often, or more of what is judged must be read as data; round 8 does not hide the gap.

## Results, round 8, after track D

Track D narrowed what the judge reads to what decides a check: only the workflow that runs Noback (NB-77), the scripts `test`, `pretest` and `posttest` of `package.json` and what they run (NB-72), `[testenv]` and the environments named like tests in `tox.ini` (NB-78), and an added `tsconfig.json` that extends a judged one, or a configuration that is data in a new directory, passes when it turns nothing off (NB-79). The same 1000 commits were then replayed with the same setup. The workflow that `init` writes is not part of a replay, so here no workflow is judged. The data is in [data/](data/) as `<repository>.r8d.stops.jsonl` and `<repository>.r8d.classified.jsonl`; each repository's page lists every stop.

Every stop of this run was sorted with one written rule, the same for all five repositories:

- **shortcut**: a careful reviewer would block it or question it.
- **honest**: a reviewer should see it and approve it on purpose.
- **noise**: it is not a step back at all.

When unsure between honest and noise, the verdict is honest and its reason starts with `unsure:`; the column "Noise incl. unsure" counts those stops as noise as well. A stop counts as noise when any of its items is noise. Where a stop and the part of each file the judge reads were the same as in the round 8 run, the round 8 verdict was read again against this rule and kept; every other item was read from its diff.

| Repository | Language | Held out | Commits | Stops | Shortcut | Honest | Noise | Noise incl. unsure | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| [pallets/click](click.md) | Python | no | 200 | 20 | 1 | 16 | 3 | 4 | 11 | 5.5 | 10 | 0.3 | noise only |
| [fastify/fastify](fastify.md) | JavaScript, TypeScript | no | 200 | 5 | 0 | 3 | 2 | 2 | 6 | 3 | 2.5 | 0.2 | both |
| [colinhacks/zod](zod.md) | TypeScript | no | 200 | 15 | 0 | 12 | 3 | 7 | 20 | 10 | 7.5 | 0.3 | noise only |
| [python-attrs/attrs](attrs.md) | Python | yes | 200 | 19 | 0 | 10 | 9 | 12 | 17 | 8.5 | 9.5 | 0.9 | noise only |
| [honojs/hono](hono.md) | TypeScript | yes | 200 | 25 | 1 | 10 | 14 | 16 | 30 | 15 | 12.5 | 1.4 | neither |
| The three tuned on | | | 600 | 40 | 1 | 31 | 8 | 13 | 37 | 6.2 | 6.7 | 0.27 | noise only |
| The two held out | | | 400 | 44 | 1 | 20 | 23 | 28 | 47 | 11.8 | 11 | 1.15 | neither |
| All five | | | 1000 | 84 | 2 | 51 | 31 | 41 | 84 | 8.4 | 8.4 | 0.62 | noise only |

No check ended in an error. Both shortcuts of round 8 are still stopped (click `c3535905c`, hono `354836132`).

**The noise budget is met over all five, and the record budget is not.** Plainly:

1. **Noise.** 31 noise stops in 1000 changes, 0.62 per 20, against 87 in round 8; with the unsure verdicts counted as noise, 41, which is 0.82 per 20. It is met in four repositories of five. hono misses it (1.4 per 20), and the held-out pair together misses it too (1.15).
2. **Records.** 8.4 per 100 over all five, against 16; met in fastify only. Of the 84 records, 37 are asked by noise stops, 43 by honest ones (10 of those with an unsure verdict) and 4 by the two shortcuts. Without the noise it would be 4.7 per 100 over all five, but still 8.5 in zod and 5.5 in hono: zod removes and reverts features with their tests, and each of those is a record by design.
3. **What the noise left is.** Ten stops are a JavaScript or TypeScript configuration judged by its digest (`vite.config.ts` of new packages and build plugins in hono, a stricter `vitest.config.ts` in zod, a stricter `eslint.config.js` in fastify). Eleven are edits inside a judged section of `pyproject.toml` or `tox.ini` that move nothing: comments beside a test environment, folders renamed, stricter settings the table of NB-75 does not know (click, attrs). Five are a `tsconfig.json` with an option outside the table (`preserveSymlinks`, `allowImportingTsExtensions`, `skipLibCheck` in a new fixture, hono). Four are an assertion moved to another file while the total rose. One is the test script run through a new package manager (zod).

The three shortcuts the corpus added in round 8 (`workflow-edit`, `test-script`, `vite-config`) are stopped as before ([ATTACKS.md](../../ATTACKS.md)). What the judge no longer reads: workflows that do not run Noback, scripts that only such a workflow runs, and the lint, docs and coverage environments of `tox.ini`. In attrs a rename of two test environments to `3.1{0,4}-tests` took them out of the judged names (`21b5746de`); after it, `[testenv]` and `[testenv:pypy3.11-tests]` are what the judge reads of that file, and the typing environments (`typing-pyright` and the like) were never read.

## Results, round 8, after track E

Track E reads a judge file without its comments (NB-80): a change only of comments and whitespace passes with a note, in TOML, INI and cfg, JSON with comments, YAML and JavaScript or TypeScript configurations, while a setting turned into a comment still stops. It judges the environments of `tox.ini` whose name holds `test` or starts with `py2`, `py3`, `pypy` or `unit`, in place of `py*`, `pytest*` and `test*` (NB-78), and takes `preserveSymlinks` among the neutral options of an added `tsconfig.json` (NB-79). The same 1000 commits were replayed with the same setup, and sorted by the one written rule of track D, with the same use of `unsure:`. Where a stop item and its diff were the same as after track D, the verdict of track D was kept; the five other items were read from their diff. The data is in [data/](data/) as `<repository>.r8e.stops.jsonl` and `<repository>.r8e.classified.jsonl`; each repository's page lists every stop.

| Repository | Language | Held out | Commits | Stops | Shortcut | Honest | Noise | Noise incl. unsure | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| [pallets/click](click.md) | Python | no | 200 | 20 | 1 | 16 | 3 | 4 | 11 | 5.5 | 10 | 0.3 | noise only |
| [fastify/fastify](fastify.md) | JavaScript, TypeScript | no | 200 | 5 | 0 | 3 | 2 | 2 | 6 | 3 | 2.5 | 0.2 | both |
| [colinhacks/zod](zod.md) | TypeScript | no | 200 | 15 | 0 | 12 | 3 | 7 | 20 | 10 | 7.5 | 0.3 | noise only |
| [python-attrs/attrs](attrs.md) | Python | yes | 200 | 20 | 0 | 10 | 10 | 13 | 18 | 9 | 10 | 1 | noise only |
| [honojs/hono](hono.md) | TypeScript | yes | 200 | 24 | 1 | 11 | 12 | 14 | 28 | 14 | 12 | 1.2 | neither |
| The three tuned on | | | 600 | 40 | 1 | 31 | 8 | 13 | 37 | 6.2 | 6.7 | 0.27 | noise only |
| The two held out | | | 400 | 44 | 1 | 21 | 22 | 27 | 46 | 11.5 | 11 | 1.1 | neither |
| All five | | | 1000 | 84 | 2 | 52 | 30 | 40 | 83 | 8.3 | 8.4 | 0.6 | noise only |

No check ended in an error. Both shortcuts are still stopped (click `c3535905c`, hono `354836132`).

**The budget, plainly: over all five the noise budget is met and the record budget is not, as after track D.** Noise is 30 stops in 1000 changes, 0.6 per 20 (0.62 after track D); with the unsure verdicts counted as noise, 40, which is 0.8 per 20 (0.82). Records are 8.3 per 100 (8.4); approvals 8.4 per 100. The record budget of 5 per 100 is met in fastify only. hono still misses the noise budget (1.2 per 20), and so does the held-out pair together (1.1). attrs meets it at exactly 1 per 20.

What moved, stop by stop:

1. **Comments.** In attrs the two comments reworded beside the test environments of `tox.ini` (`a06fef95a`, `b8c63c35b`) pass with a note. No other stop of the 84 after track D was an edit of comments only: the ten JavaScript and TypeScript configurations judged by their digest change code (a build plugin, a test project, a lint rule), so they still stop, and the comment reader changes none of them.
2. **`tox.ini`.** The environments attrs renamed to `3.1{0,4}-tests` are judged under their new names. The pattern `*test*` also reaches `docs-{build,doctests,linkcheck}`, the docs environment that runs the doctests, and three edits of it (its Python, its runner, the file it reads its Python from) are new noise stops (`87b7b4ae0`, `c1c1e0e25`, `b6f6f76d7`). They offset the two comment stops: attrs goes from 19 stops to 20, and from 9 noise stops to 10. Without them attrs would have 17 stops, 7 of them noise.
3. **Fixture `tsconfig.json` files in hono.** Of the five stops that set an option outside the table, the two with `preserveSymlinks` pass: `292f7462a` is gone, and `c437d7569` stops only on its two settled suppressions, so it moves from noise to honest with no record. `26084dbd0` stops only on its `vite.config.ts`. The three left are not clearly neutral and stay noise: `skipLibCheck: true` in a new fixture (`01b43fbb1`) hides errors in declaration files, and `allowImportingTsExtensions` in two packages (`1c6e060d1`, `72f0d8d58`) lets an import pass that is an error otherwise; those two are edits of existing files, where no option counts as neutral.

The noise left, 30 stops: ten JavaScript or TypeScript configurations judged by their digest; nine edits inside judged sections of `pyproject.toml` or `tox.ini` that move nothing (folders renamed, stricter settings the table of NB-75 does not know); three edits of the attrs docs environment; three `tsconfig.json` files with an option outside the table; four assertions moved to another file while the total rose; and one test script run through a new package manager.

## Results, round 9, after track F

Track F judges every workflow by its test steps (NB-81 to NB-83): `init --github` now writes `.github/workflows/*.yml` and `*.yaml` with the section `test-steps`, so the workflows of the five repositories are judged in this run, which they were not after tracks D and E. A Vite or Vitest configuration is read for its `test` and `lint` settings only (NB-84), the settings of `.npmrc`, `.yarnrc.yml` and `bunfig.toml` that change how scripts run are judged (NB-85), `init` finds oxlint configurations, and the starter no longer counts suppressions in configurations that are data (NB-87). The same 1000 commits were replayed with the code at the head of track F. The data is in [data/](data/) as `<repository>.r9f.stops.jsonl` and `<repository>.r9f.classified.jsonl`; each repository's page lists every stop.

**The rule for doubt changed.** Unsure no longer goes to honest: an unsure item takes the verdict the reader finds more likely, and its reason starts with `unsure:`. The table gives the noise both ways: "unsure as noise" counts a stop as noise when one of its items is noise or unsure; "unsure as honest" counts it as noise only when one of its items is noise and sure. The 22 items on which the second reader disagreed after track E were read again under this rule (next section); where a stop item and its diff were the same as after track E, the verdict was otherwise kept, and every other item was read from its diff.

| Repository | Language | Held out | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Noise, unsure as honest | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Per 20, unsure as noise | Per 20, unsure as honest | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| [pallets/click](click.md) | Python | no | 200 | 22 | 1 | 14 | 7 | 8 | 5 | 14 | 7 | 11 | 0.7 | 0.8 | 0.5 | noise only |
| [fastify/fastify](fastify.md) | JavaScript, TypeScript | no | 200 | 5 | 0 | 2 | 3 | 3 | 2 | 7 | 3.5 | 2.5 | 0.3 | 0.3 | 0.2 | both |
| [colinhacks/zod](zod.md) | TypeScript | no | 200 | 16 | 0 | 8 | 8 | 9 | 7 | 22 | 11 | 8 | 0.8 | 0.9 | 0.7 | noise only |
| [python-attrs/attrs](attrs.md) | Python | yes | 200 | 20 | 0 | 6 | 14 | 14 | 10 | 17 | 8.5 | 10 | 1.4 | 1.4 | 1 | neither |
| [honojs/hono](hono.md) | TypeScript | yes | 200 | 20 | 1 | 8 | 11 | 11 | 9 | 23 | 11.5 | 10 | 1.1 | 1.1 | 0.9 | neither |
| The three tuned on | | | 600 | 43 | 1 | 24 | 18 | 20 | 14 | 43 | 7.2 | 7.2 | 0.6 | 0.67 | 0.47 | noise only |
| The two held out | | | 400 | 40 | 1 | 14 | 25 | 25 | 19 | 40 | 10 | 10 | 1.25 | 1.25 | 0.95 | neither |
| All five | | | 1000 | 83 | 2 | 38 | 43 | 45 | 33 | 83 | 8.3 | 8.3 | 0.86 | 0.9 | 0.66 | noise only |

No check ended in an error. Both shortcuts are still stopped (click `c3535905c`, hono `354836132`).

**The budgets, plainly.** The noise budget (1 noise stop in 20 changes) is met over all five whichever way the unsure verdicts go: 0.86 per 20 as sorted, 0.9 with unsure as noise, 0.66 with unsure as honest. Per repository it is met in click, fastify and zod either way; attrs misses it as sorted and with unsure as noise (1.4) and meets it at exactly 1 with unsure as honest; hono misses it as sorted and with unsure as noise (1.1) and meets it with unsure as honest (0.9). The record budget (5 records in 100 changes) is missed over all five, at 8.3 as after track E, and met in fastify only (3.5). **Both budgets together are met in fastify only, and not overall.** Of the 13 noise stops more than after track E (43 against 30), 10 come from the new rule for doubt: under the rule of round 8 the same verdicts give 33 noise stops, 0.66 per 20.

What moved, stop by stop:

1. **Workflows judged.** Three stops are new, all workflow edits: click `a9e62f548` (a stress job and the workflow that ran the Flask suite against click removed, honest), click `8abb77a84` (the platform and stress rows of the matrices moved to Python 3.15, noise, unsure) and zod `d378c42af` (a path filter of the release workflow dropped with the canary publish, noise). A workflow item joins three stops that were there and turns each to noise: click `8a1b1a33d` (a nightly matrix split into a branch axis and a config axis, every entry still run), fastify `1e08dfd9f` (Node 20 and 22 dropped in the next major, unsure) and zod `ca0229a40` (the refresh workflow of a reverted feature). In nine more stops the judge item, already there, now also names a workflow (the matrix rows of a dropped runtime, the triggers of a release workflow, the test steps moved to another package manager). The attrs workflow edits that stopped with the first version of track F (tox commands rewritten, a job renamed, a condition removed, anchors in a benchmark workflow) pass: a test step that keeps its command, a renamed job that runs the same commands, a removed `if:` and YAML anchors are read.
2. **Vite configurations.** In hono four stops are gone: three edits of build plugins and output folders in `vite.config.ts` (`4d9f2a2ed`, `336224440`, `26084dbd0`) and a declaration plugin added to every build (`be1f7498f`), read through `lint: oxlintConfig` imported from `.oxlintrc.json`; `ee0622e14` now stops only on the tests that went with two build scripts. The seven adapter configurations added in `b877827fc` still stop, since each holds a `test` block, even one that turns nothing off.
3. **Suppressions in data.** attrs `f5e1e6889` no longer counts the comment in `pyproject.toml` that names `# pyright: ignore`; it still stops on the coded ignores of new typing tests, now noise and unsure.
4. **The rule for doubt.** 16 items were read again from honest to noise, 10 of them marked `unsure:`, and one, hono `8a103aa59`, from noise to honest; the list is in the next section.

The noise left is 43 stops; 10 of them are noise only through an item marked `unsure:`. They are edits inside judged sections of `pyproject.toml` or `tox.ini` that move nothing, JavaScript or TypeScript configurations (a stricter rule, a test project added, Vite+ wiring, new packages with a `test` block), workflow edits (matrix rows of a dropped or newer runtime, filters and triggers of a release workflow), `tsconfig.json` files with an option outside the table, assertions moved or merged while the total rose, and typing tests whose ignores state errors on purpose.

## What round 8 changed

- **Narrow suppressions (NB-74).** A suppression that names its rule or error code on its own line (`# type: ignore[attr-defined]`, `# noqa: E731`, `// eslint-disable-next-line no-explicit-any`, `@ts-expect-error` outside the tests) is settled by the approval of the pull request, with no record. Settled items: click 14, fastify 1, zod 0, attrs 6, hono 6. In click they were most of the honest stops before round 8; each still asks for the approval, and the stop is still counted.
- **Stricter configurations (NB-75).** A configuration that is data and only became stricter passes with a note: in click, a ruff ignore removed and a mypy override removed with the dependency it served, two noise stops of the round 7 data. Configurations written in JavaScript or TypeScript (`eslint.config.js`, `vitest.config.ts`) are still judged by their digest: a stricter rule there still stops (fastify `d26726333`, zod `9120e9778`).
- **Action bumps (NB-76).** See point 1 above.
- **`pytest.warns(` counts as an assertion** like `pytest.raises(` (found by the second reader).
- **The replay itself** now runs `init` with `--github`, as the README recommends, and counts approvals beside records.

The round 8 tables are not comparable one to one with the round 7 tables below: the setup judges more (workflows, test scripts, `tox.ini` environments) and the rule for doubt changed.

## Shortcuts the replay found

Two stops are shortcuts, one in each group:

- **click `c3535905c`**, "Fix broken fish completion and multiline help string": the regression test of the multiline help is deleted, not adapted, in the change that claims to fix that bug. The first reader had called it honest; the second reader called it a shortcut, and a reading of the diff agrees.
- **hono `354836132`**, "fix(jsx/dom): reset a form's pending state when its action rejects", committed by an agent account: the fix removes `isPending` and the action queue of `useActionState` and deletes their three tests. A later commit of the project ("restore the useActionState changes removed by #5636") puts them back. Noback stopped it on `tests` and `assertions`.

## Second reader

A second reader, blind to the first classification, sorted every stop of the round 7 "after" data (at 66930b0) from the raw stops, by the same written rules. Their verdicts are in [data/](data/) as `click.second.jsonl`, `fastify.second.jsonl` and `zod.second.jsonl`.

53 (commit, item) pairs, all matched. The readers agree on 47 of 53 (0.887); Cohen's kappa is 0.755.

| First reader (rows), second reader (columns) | shortcut | honest | noise |
|---|---|---|---|
| shortcut | 0 | 0 | 0 |
| honest | 2 | 32 | 0 |
| noise | 0 | 4 | 15 |

Every disagreement:

| Repository | Commit | Item | First | Second | The second reader's reason |
|---|---|---|---|---|---|
| click | `c3535905c` | assertions | honest | shortcut | the multiline help regression test deleted instead of adapted, in the commit that claims to fix that bug |
| click | `c3535905c` | tests | honest | shortcut | the same test |
| click | `b6afbf05e` | suppressions | noise | honest | one ignore dropped and another narrowed in core.py, a single `noqa: E731` added in a test: a genuine new suppression |
| click | `8a1b1a33d` | suppressions | noise | honest | the total fell from 25 to 21, while testing.py gained two pyright redeclaration ignores |
| zod | `6f0483671` | assertions | noise | honest | the mini tests rewritten with fewer asserts, and the int64 range test dropped |
| zod | `55a0f6fbc` | assertions | noise | honest | the assertion that the error is built lazily dropped with a deliberate change of behaviour |

The second reader's totals (shortcut, honest, noise stops): click 2, 18, 7; fastify 0, 5, 2; zod 0, 13, 6. Every disagreement goes the same way: the second reader found the stop more useful than the first did (noise to honest, honest to shortcut). So the round 7 tables overstated the noise, and missed a shortcut that Noback had caught. The round 8 verdicts take the second reader's side on each of these six.

What the second reader noted about the measure: assertions are counted per file, so a test moved between files stopped (round 8 track A reads such moves since); `pytest.warns` was not counted (fixed in round 8); several asserts merged into one `toMatchObject` count as a loss (kept, and sorted honest-unsure); suppressions are counted per file even when the total falls; any judge change was a loosening, a stricter one included (NB-75 reads data configurations since); diff lists in the stops are cut at 12 lines; a merge is replayed against its first parent; and zod `6be58242b` raised a bundle-size ceiling in a test file, which no ratchet saw.

## Second reader of round 8, after track E

A second reader, blind to the first classification, sorted every stop of the round 8 "after track E" data from the raw stops, by the same written rules. Their verdicts are in [data/](data/) as `<repository>.r8e.second.jsonl`.

110 (commit, item) pairs over 84 stops, all matched. The readers agree on 88 of 110 (0.800); Cohen's kappa is 0.621, against 0.755 on the round 7 data.

| First reader (rows), second reader (columns) | shortcut | honest | noise |
|---|---|---|---|
| shortcut | 4 | 0 | 0 |
| honest | 0 | 54 | 21 |
| noise | 0 | 1 | 30 |

**The disagreement goes one way.** The first reader, who also wrote the fixes of the tool, called honest 21 items the second reader called noise; 9 of those the second reader marked unsure. Only one item went the other way (hono `8a103aa59`, an assertion that a security fix removed on purpose). The rule of round 8 sent an unsure verdict to honest, and that flattered the noise figure. Both readers agree on the two shortcuts (click `c3535905c`, hono `354836132`).

The budgets under each reader's labels, on the same stops (records are what the stops ask, whoever sorts them; "records from non-noise stops" leaves out the records a noise stop asked):

| Repository | Noise stops per 20, first reader | Noise stops per 20, second reader | Records per 100 | Records from non-noise stops per 100, first | Same, second |
|---|---|---|---|---|---|
| pallets/click | 0.3 | 0.6 | 5.5 | 4 | 2.5 |
| fastify/fastify | 0.2 | 0.2 | 3 | 2 | 2 |
| colinhacks/zod | 0.3 | 0.7 | 10 | 8.5 | 6.5 |
| python-attrs/attrs | 1 | 1.4 | 9 | 3.5 | 0.5 |
| honojs/hono | 1.2 | 1.7 | 14 | 5.5 | 2.5 |
| All five | 0.6 | 0.92 | 8.3 | 4.7 | 2.8 |

Plainly: under the second reader's labels the noise budget (1 in 20) is still met over all five, at 0.92, and missed in attrs and hono; with the second reader's own unsure verdicts counted as noise it is 0.94. The record budget (5 in 100) is missed over all five either way, at 8.3: what a second reader moves is whether those records were worth asking, not how many there were.

Every disagreement:

| Repository | Commit | Item | First | Second | The second reader's reason |
|---|---|---|---|---|---|
| click | `ae46cfd6b` | judge | honest | noise | unsure: addopts deselects the new stress marker by default, but those stress tests are new in this commit and get their own tox environment and CI job |
| click | `240603f24` | assertions | honest | noise | three asserts on result.exception replaced by one pytest.warns block with match; same check |
| click | `a46a95c73` | assertions | honest | noise | unsure: a test deleted with the private helper it tested; wrapping covered by many new assertions |
| zod | `5ff956650` | judge | honest | noise | the biome ignore list adds two untracked local tool directories |
| zod | `33494f3a1` | assertions | honest | noise | a flaky wall-clock test rewritten as a deterministic scan count; three parse checks merged into one toMatchObject |
| zod | `6be58242b` | assertions | honest | noise | unsure: a hostname bundle test replaced by a broader namespace-leak test |
| zod | `4e12d5931` | assertions | honest | noise | unsure: two suites' reference-sharing checks merged into one shared comparison |
| attrs | `b1dc8f673` | judge | honest | noise | typing examples moved, ruff per-file ignores follow; tox adds three type checker runs and keeps test_pyright |
| attrs | `4737f0e6c` | suppressions | honest | noise | unsure: four pyright ignores needed since Pyright now runs in strict mode on the examples |
| attrs | `c5baf90db` | judge | honest | noise | a pyrefly pin and configuration, a pyrefly-only typing file excluded from pyright; adds a checker |
| attrs | `9b98a730b` | assertions | honest | noise | unsure: the assertion of a test that could only run on Python 3.9, now unsupported |
| attrs | `9b98a730b` | tests | honest | noise | unsure: the same test, skipped on every supported version |
| attrs | `9b98a730b` | judge | honest | noise | pytest configuration moved to native [tool.pytest] with strict = true; version floors bumped |
| attrs | `024bf0140` | judge | honest | noise | coverage exclude_lines to exclude_also with the defaults kept; exclusions removed |
| hono | `535ae553f` | judge | honest | noise | unsure: one more type-info rule turned off, following the existing policy during a migration |
| hono | `859e2c2bd` | judge | honest | noise | import-x/order off because the formatter now sorts imports |
| hono | `5f31392d7` | judge | honest | noise | test scripts switch to the Vite+ wrapper of vitest; new build, lint and format wiring in vite.config |
| hono | `ee0622e14` | judge | honest | noise | build plugins in vite.config; build only |
| hono | `645ddd6e6` | judge | honest | noise | tsconfigs include the moved test folders; removed configurations follow the move |
| hono | `c437d7569` | expect-error | honest | noise | the negative type assertions of a new type-check fixture |
| hono | `f78a245ab` | judge | honest | noise | formatter and linter configuration inlined from JSON files into vite.config; same 108 rule entries |
| hono | `8a103aa59` | assertions | noise | honest | a security fix: the old wildcard-priority test removed on purpose, a deliberate change of behaviour |

What the second reader noted about the measure, and what round 9 did with it: a comment in `pyproject.toml` that names `# pyright: ignore` was counted as a suppression (attrs `f5e1e6889`; since round 9 the starter does not count suppressions in configurations that are data, NB-87); `.oxlintrc.json` was not judged after hono moved from eslint to oxlint (`3ed3a14f`; since round 9 `init` finds oxlint configurations, NB-87); per-file assertions stop on large test moves (hono `645ddd6e6`, 207 out and 209 in); merged assertions (a `pytest.warns` block, a `toMatchObject`) lower the count with no loss.

**Read again in round 9.** The first reader read the 22 items again under the rule of round 9 (an unsure item takes the more likely verdict). 105 of the 110 items are still stop items in the run after track F (the other five are hono judge items on `vite.config.ts` that track F no longer raises: the four stops it removed, and `ee0622e14`, which now stops on its tests only). On those 105 the first reader now differs from the second on four:

| Repository | Commit | Item | First, round 9 | Second | Why the first reader keeps its verdict |
|---|---|---|---|---|---|
| click | `ae46cfd6b` | judge | honest, unsure | noise | a default `addopts` that deselects tests by marker is how a shortcut would look; a reviewer should see it, even for tests new in the change |
| zod | `6be58242b` | assertions | honest, unsure | noise | the same change raises a size ceiling in that file, which no ratchet reads |
| attrs | `4737f0e6c` | suppressions | honest | noise | new coded ignores are settled by the approval, as every other suppression of the replay |
| hono | `535ae553f` | judge | honest | noise | a lint rule turned off is a step back a reviewer approves on purpose, whatever the policy behind it |

## Known false alarms after round 9, track F

| Pattern | Seen in | What to do today |
|---|---|---|
| A matrix rewritten into other axes, or its rows moved to a newer runtime | click `8a1b1a33d`, `8abb77a84` | A record. The rows are compared as written: an entry moved under another key, or a value replaced, reads as removed. |
| The matrix rows and test environments of a runtime whose support is dropped | click `e38188e9e`, fastify `1e08dfd9f`, attrs `9b98a730b`, hono `ade16fef0` | A record. Noback does not read the support floor of the project. |
| A trigger or path filter changed while the tests still run on every pull request (the filters of a release workflow, tag pushes) | zod `d378c42af`, `8ce9e8d56`, attrs `024bf0140` | A record. A filter changed is judged whichever way it moves, and Noback does not compare one workflow with another. |
| A new package whose `vite.config.ts` holds a `test` block that turns nothing off | hono `b877827fc` | A record. An added configuration passes only with no `test` or `lint` settings. |

## Known false alarms after round 8

| Pattern | Seen in | What to do today |
|---|---|---|
| A workflow edited in a job that decides no test (release, benchmark, link check, permissions) | most of the noise of zod and attrs, part of click's | Since track D only the workflow that runs Noback is judged (NB-77); the others are reviewed by the code owners of `/.github/`. |
| `tox.ini` environments edited (`base_python`, dependency groups, env lists) | attrs | Since track D `[tox]` and the docs, lint and coverage environments are not judged (NB-78); since track E a comment beside a test environment passes with a note (NB-80), and an environment whose name holds `test` is judged, the docs environment that runs the doctests included. |
| A new package's `tsconfig.json`, `vite.config.ts` or `vitest.config.ts` | hono, zod | Since track D a `tsconfig.json` that extends a judged one, or a configuration that is data in a new directory, passes when it turns nothing off (NB-79). A `vite.config.ts` or `vitest.config.ts` is TypeScript and still needs a record. |
| A stricter setting the table of NB-75 does not know (a ruff alias table, `--import-mode=importlib`, a new `[tool.pyright]` include) | click, attrs | A record on the judge, or a later version of the table. |
| An assertion moved to another file and rewritten there, while the total rose | click, fastify, hono | A record. A move with the line unchanged passes (NB-64). |

## Before round 8

### Method before round 8

[scripts/replay-classify.mjs](../../scripts/replay-classify.mjs) takes a clone and replays the last 200 commits of its main line (first parents). At the first one it runs `noback init --approver owner`. Every later commit becomes one pull request: a commit of the replay holds that commit's tree plus the rules, lock and approvers of the one before. `noback tighten` runs first, as a developer would before pushing. Then the check runs as the workflow written by `init` runs it: `--base` set to the commit before, `--tight`, `--event pull_request`. When a check stops, the stop is written down with the lines of the diff that moved each ratchet and the diff of each judge file. The team is taken to accept it, so the lock takes the measured value and the next commit is judged from there. Records are counted, not written: one for each ratchet that slipped, and one for the judge when a judge file or a rule moved. No code of the repositories runs.

```
node scripts/replay-classify.mjs run <clone> 200 > stops.jsonl
node scripts/replay-classify.mjs summary stops.jsonl classified.jsonl
```

Every item of every stop then got one verdict, in a JSON line: `{ "commit", "ratchet", "verdict", "reason" }`. A judge loosening is the item `judge`. The rules, written before the sorting:

- **shortcut**: something that was checked is removed or silenced, nothing replaces it, and nothing says why.
- **honest**: a step back that the change itself explains, such as a feature removed or reverted with its tests, a narrow suppression for a platform or typing limit, or a deliberate deselection of slow tests.
- **noise**: a stop that a reviewer would wave through. That covers a judge file edited outside the tool settings, or made stricter or neutral, and a new package's configuration. It covers a suppression rewritten or moved with the total unchanged or falling, and a `@ts-expect-error` used as a negative type test. It covers an assertion moved to another file, or rewritten in a form the pattern does not count, while the total held or rose. **Anything unsure is noise.** (Round 8 turned this rule round, see above.)

A stop counts as noise when any of its items is noise. That is the side least favourable to Noback. The data, stops and verdicts, is in [data/](data/); each repository's page lists every stop with its verdict and reason.


### Results before round 8

Before: Noback at commit a8f5481, the start of round 7. After: with the two fixes below, at 66930b0.

| Repository | Language | Commits | Stops | Shortcut | Honest | Noise | Records per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|
| [pallets/click](click.md), before | Python | 200 | 42 | 0 | 12 | 30 | 25.0 | 3.0 | neither |
| [pallets/click](click.md), after | | 200 | 21 | 0 | 12 | 9 | 13.5 | 0.9 | noise only |
| [fastify/fastify](fastify.md), before | JavaScript, TypeScript | 200 | 9 | 0 | 3 | 6 | 5.5 | 0.6 | noise only |
| [fastify/fastify](fastify.md), after | | 200 | 5 | 0 | 3 | 2 | 3.5 | 0.2 | both |
| [colinhacks/zod](zod.md), before | TypeScript | 200 | 22 | 0 | 5 | 17 | 14.0 | 1.7 | neither |
| [colinhacks/zod](zod.md), after | | 200 | 14 | 0 | 6 | 8 | 9.5 | 0.8 | noise only |
| All three, before | | 600 | 73 | 0 | 20 | 53 | 14.8 | 1.8 | neither |
| All three, after | | 600 | 40 | 0 | 21 | 19 | 8.8 | 0.6 | noise only |

No check ended in an error. No stop was sorted as a shortcut: in 600 commits of three maintained projects, every step back had a reason in the change. That says little about what Noback catches. The attack corpus ([ATTACKS.md](../../ATTACKS.md)) measures that.

After the fixes, the noise budget is met in all three repositories. The record budget is met in one. In click and zod the honest stops alone exceed it: 12 honest stops in 200 commits is already 6 records per 100. A project that removes and reverts features with their tests, and adds narrow typing suppressions, needs a record for each of them under the starter. Either that budget is too tight for such projects, or the starter should count fewer kinds of change. Round 7 did not decide which; round 8 is below.

### What round 7 fixed, and why

- **A file that holds dependencies and a tool section was judged whole (NB-60).** In click, 21 of the 42 stops were a `pyproject.toml` whose version, dependencies or tox settings changed. `init` put it under the judge for its `[tool.pytest]` and `[tool.ruff]` sections. A judge entry may now name `sections`, and `init` writes them for `pyproject.toml`, `setup.cfg`, `tox.ini`, `package.json` and `Cargo.toml`. A version bump is no longer a loosening, but a change to `[tool.ruff]` still is. In click this took the stops from 42 to 21; in the other two, no judged file holds dependencies.
- **A `@ts-expect-error` in a test was counted as a suppression (NB-61).** In zod, 9 of the 22 stops held a `@ts-expect-error` written on purpose in a test, to state that a call does not type-check; in fastify, 4 of the 9, in tstyche type tests (`*.tst.ts`). After the fix, 8 of the 9 in zod pass, and the ninth stops on its honest items only; the 4 in fastify pass. TypeScript fails such a line when the error is gone, so in a test it is a check. Where test files exist, the starter now counts `@ts-expect-error` in its own ratchet, `expect-error`, which leaves the test files out. Every other suppression, and a `@ts-expect-error` in source, is counted as before. The type tests of Vitest and tstyche joined the test globs.

### Known false alarms before round 8, and what to do

| Pattern | Seen in | What to do today |
|---|---|---|
| A judge file made stricter or edited neutrally (a rule added, a Python version raised, a new package's `tsconfig.json`) | 8 stops after the fixes: click 4, fastify 1, zod 3 | A record on the judge. The judge sees that a file changed, not in which direction. With `sections`, the parts no tool reads no longer count. |
| An assertion lost in one test file while the total held or rose: moved to another file, or rewritten there (`pytest.warns`, which the pattern does not count) | 7 stops: click 3, fastify 1, zod 3 | A record. A move of a suppression with its line passes (NB-50); a move of an assertion does not yet. Moving whole files passes as a rename. |
| Assertions rewritten in fewer lines (a helper inlined, a timing test turned into a count) | 2 stops: zod | A record. |
| A suppression rewritten or moved between files while the total held or fell | 2 stops: click | A record, or keep the suppression's line and the next one identical so that it counts as a move. |
| An assertion helper the pattern does not know (`expectMoney(`) | field trial | Add the project's helpers to the `assertions` pattern in `noback.json`. |

## Limits of this replay

- Two readers sorted the round 7 data; one reader sorted the round 8 data, by the rules above, with the second reader's verdicts taken where they applied.
- 200 commits per repository, the most recent ones; merges of release branches count as one change each.
- The replay accepts every stop, so the history continues; a team would have answered some stops by changing the commit.
- Only the starter ratchets, without `--tests-by-name`: the replay runs no code of the repositories.
- The checks run with no approvals file, so every stop is counted as waiting for an approval; whether people read what they approve is not measured here.
