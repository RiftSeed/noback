# Replay of public repositories

This page is in the npm package. The pages of the single repositories and rounds, the data and the scripts it links are in the repository of Noback, which is private from 0.2.3 on.

How often does Noback stop an ordinary change, how often is the stop right, and how much does it ask of a person? To find out, the history of public repositories was replayed through the setup that `init` writes, and every stop was sorted by hand. The repositories are public data used as a measurement. A stop is a question to a person, and the verdicts below are a reading of the diff, not a judgement of the projects.

Forty-three repositories since round 12, added a few at a time, each held out in the round it joined. Thirteen were tuned on after it: the three used to tune the starter in round 7 (pallets/click, fastify/fastify, colinhacks/zod), python-attrs/attrs and honojs/hono (held out in round 8), urfave/cli and trpc/trpc (round 10), pytest-dev/pluggy, spf13/viper and vuejs/core (round 11), and spf13/cobra, go-chi/chi and python-jsonschema/jsonschema (round 12). Rounds 15 to 19 added thirty more, six in each, and each has a page of its own with every stop listed: [round 15](round-15.md) (encode/httpx, marshmallow-code/marshmallow, labstack/echo, unjs/h3, sindresorhus/ky, pmndrs/zustand), [round 16](round-16.md) (jd/tenacity, hynek/structlog, go-resty/resty, spf13/afero, immerjs/immer, axios/axios), [round 17](round-17.md) (psf/requests, tox-dev/tox, sirupsen/logrus, stretchr/testify, pinojs/pino, mswjs/msw) [round 18](round-18.md) (agronholm/anyio, arrow-py/arrow, tj/commander.js, sindresorhus/execa, gorilla/mux, uber-go/zap) and [round 19](round-19.md), the final held-out set of the trial (python-attrs/cattrs, Textualize/rich, samber/lo, go-playground/validator, yargs/yargs, sindresorhus/got). The figure measured on code no rule had seen is in "Held out, round by round"; how far the readers agree, in "Reader agreement".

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

From round 16 the readers also sorted each judged file of a stop, in a row `judge:<path>` beside the row `judge` of the stop as a whole; a stop is noise when any row is, a row of one file included.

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

## Results, round 10

Round 10 (NB-110 to NB-137) reads a rewritten test step around its command, the env of a judged workflow, the matrix rows of a dropped runtime beside newer ones, a new package's `vite.config.ts` whose test settings turn nothing off, and Go test files (build constraints, `t.Run` tables). The code at `73830d6` replayed the same 1000 commits of the five, and two repositories no rule had seen: urfave/cli (Go) and trpc/trpc (a pnpm workspace with Vitest). One reader sorted the stops; an item byte for byte the same as in the run after track F kept its verdict (`as r9f:`). The data is in [data/](data/) as `<repository>.r10.stops.jsonl` and `<repository>.r10.classified.jsonl`.

| Repository | Held out | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Per 20, unsure as noise | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| [pallets/click](click.md) | no | 200 | 22 | 1 | 14 | 7 | 8 | 14 | 7 | 11 | 0.7 | 0.8 | noise only |
| [fastify/fastify](fastify.md) | no | 200 | 5 | 0 | 3 | 2 | 2 | 6 | 3 | 2.5 | 0.2 | 0.2 | both |
| [colinhacks/zod](zod.md) | no | 200 | 16 | 0 | 8 | 8 | 9 | 22 | 11 | 8 | 0.8 | 0.9 | noise only |
| [python-attrs/attrs](attrs.md) | no | 200 | 22 | 0 | 6 | 16 | 16 | 19 | 9.5 | 11 | 1.6 | 1.6 | neither |
| [honojs/hono](hono.md) | no | 200 | 20 | 1 | 9 | 10 | 11 | 22 | 11 | 10 | 1 | 1.1 | noise only |
| [urfave/cli](urfave-cli.md) | yes | 200 | 6 | 0 | 0 | 6 | 6 | 8 | 4 | 3 | 0.6 | 0.6 | both |
| [trpc/trpc](trpc.md) | yes | 200 | 14 | 0 | 5 | 9 | 9 | 15 | 7.5 | 7 | 0.9 | 0.9 | noise only |
| The five of round 9 | | 1000 | 85 | 2 | 40 | 43 | 46 | 83 | 8.3 | 8.5 | 0.86 | 0.92 | noise only |
| The two held out | | 400 | 20 | 0 | 5 | 15 | 15 | 23 | 5.75 | 5 | 0.75 | 0.75 | noise only |
| All seven | | 1400 | 105 | 2 | 45 | 58 | 61 | 106 | 7.57 | 7.5 | 0.83 | 0.87 | noise only |

No check ended in an error. On the five, two stops were added and none went: attrs `65c80d7dd` and `8ea85ef83`, both noise, where NB-110 read a tox line rewritten for a new launcher (`uv run --only-group tox`, `tox run -f lint`) as narrower. Two stops turned from noise to honest: fastify `1e08dfd9f` (the rows of Node 20 and 22 dropped beside newer rows pass, NB-117) and hono `b877827fc` (seven new adapter `vite.config.ts` files pass, NB-116). Of the 20 stops of the two held out, 15 are noise: four new Go tests that skip on Windows or where a tool is missing, a table row the loop always skipped, a build tag, three stricter `.oxlintrc.json` files, two tsconfig edits that turn nothing off, two examples deleted with their tsconfigs, a release job removed from `main.yml` (judged whole, since the YAML reader did not read a flow sequence over several lines), a `vite.config.ts` written as a function, and a test suite moved into files the assertions glob did not reach. No shortcut was found in them.

## Results, round 11

Round 11 (NB-140 to NB-157) was tuned on the noise of the seven: tox environments read key by key, launchers and factor filters of tox, paths that follow a rename, Python versions of every flavour in a matrix, the floor a change raises, triggers and filters read by direction, tsconfig options and oxlint rules added, a flow sequence over several lines, and a `vite.config.ts` written as a function. The code at `d5645a9` replayed the same 1400 commits, and three repositories no rule had seen: pytest-dev/pluggy (Python, tox), spf13/viper (Go) and vuejs/core (a pnpm workspace with Vitest projects). A first reader sorted the stops (an item the same as in round 10 kept its verdict, `as r10:`); a second reader, blind to the first, sorted every item again; a third reader, blind to which reader was which, settled the 56 items on which they differed. The data is in [data/](data/) as `<repository>.r11.stops.jsonl`, `.r11.classified.jsonl` (first reader), `.r11.second.jsonl`, `.r11.adjudicated.jsonl`, and `r11.third.jsonl`.

The table as the first reader sorted it:

| Repository | Held out | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Per 20, unsure as noise | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| [pallets/click](click.md) | no | 200 | 20 | 1 | 16 | 3 | 4 | 10 | 5 | 10 | 0.3 | 0.4 | both |
| [fastify/fastify](fastify.md) | no | 200 | 5 | 0 | 3 | 2 | 2 | 6 | 3 | 2.5 | 0.2 | 0.2 | both |
| [colinhacks/zod](zod.md) | no | 200 | 16 | 0 | 9 | 7 | 8 | 21 | 10.5 | 8 | 0.7 | 0.8 | noise only |
| [python-attrs/attrs](attrs.md) | no | 200 | 11 | 0 | 6 | 5 | 5 | 7 | 3.5 | 5.5 | 0.5 | 0.5 | both |
| [honojs/hono](hono.md) | no | 200 | 17 | 1 | 10 | 6 | 7 | 18 | 9 | 8.5 | 0.6 | 0.7 | noise only |
| [urfave/cli](urfave-cli.md) | no | 200 | 6 | 0 | 0 | 6 | 6 | 8 | 4 | 3 | 0.6 | 0.6 | both |
| [trpc/trpc](trpc.md) | no | 200 | 7 | 0 | 5 | 2 | 2 | 8 | 4 | 3.5 | 0.2 | 0.2 | both |
| [pytest-dev/pluggy](pluggy.md) | yes | 200 | 23 | 0 | 8 | 15 | 15 | 19 | 9.5 | 11.5 | 1.5 | 1.5 | neither |
| [spf13/viper](viper.md) | yes | 200 | 9 | 1 | 5 | 3 | 5 | 12 | 6 | 4.5 | 0.3 | 0.5 | noise only |
| [vuejs/core](vue-core.md) | yes | 200 | 6 | 0 | 4 | 2 | 2 | 7 | 3.5 | 3 | 0.2 | 0.2 | both |
| The seven tuned on | | 1400 | 82 | 2 | 49 | 31 | 34 | 78 | 5.57 | 5.86 | 0.44 | 0.49 | noise only |
| The three held out | | 600 | 38 | 1 | 17 | 20 | 22 | 38 | 6.33 | 6.33 | 0.67 | 0.73 | noise only |
| All ten | | 2000 | 120 | 3 | 66 | 51 | 56 | 116 | 5.8 | 6 | 0.51 | 0.56 | noise only |

The noise as each reader sorted it, per 20 changes (records and approvals do not depend on the reader):

| Repository | First reader | Second reader | Adjudicated | Shortcut stops, adjudicated |
|---|---|---|---|---|
| pallets/click | 0.3 | 1 | 0.8 | 2 |
| fastify/fastify | 0.2 | 0.2 | 0.2 | 0 |
| colinhacks/zod | 0.7 | 1.1 | 0.9 | 0 |
| python-attrs/attrs | 0.5 | 0.7 | 0.8 | 0 |
| honojs/hono | 0.6 | 1.3 | 1 | 1 |
| urfave/cli | 0.6 | 0.6 | 0.6 | 0 |
| trpc/trpc | 0.2 | 0.5 | 0.4 | 0 |
| pytest-dev/pluggy | 1.5 | 2.1 | 2 | 0 |
| spf13/viper | 0.3 | 0.5 | 0.4 | 1 |
| vuejs/core | 0.2 | 0.5 | 0.4 | 0 |
| The seven tuned on | 0.44 | 0.77 | 0.67 | 3 |
| The three held out | 0.67 | 1.03 | 0.93 | 1 |
| All ten | 0.51 | 0.85 | 0.75 | 4 |

The noise budget is met over all ten by every reader (0.51, 0.85 and 0.75 per 20), and over the three held out by the first reader and the adjudicated labels, not by the second (1.03); per repository the adjudicated labels miss it in pluggy (2.0) and put hono at exactly 1. The record budget is missed over all ten (5.8 per 100) and met in six of ten. On the seven, 23 stops went and none was added; every stop that went was noise in round 10 (attrs 11 of them: tox keys, renamed environments, folders followed through a rename; trpc 7: tsconfig and oxlint additions, `main.yml` read at last, a function config). No honest or shortcut stop went, but two parts of honest stops were no longer reported: trpc `32680cd8b` dropped nine examples from its e2e matrix through a `pnpm turbo` step that round 11 did not read as a test step (round 12 reads it, NB-161), and trpc `7b4751764` dropped a fixture check that is no test step. In the held out, eight of pluggy's 15 noise stops (first reader) were `# pragma: no cover` on test stubs counted as suppressions. A shortcut was found in a held-out repository and stopped: viper `d1e2b872a` comments out the `revive` linter in a migration of `.golangci.yaml`, with no reason given, and another contributor turns it back on four commits later (a shortcut for both readers; the first marked it unsure). A search of every flagged commit of the three that Noback let through found no missed shortcut; one assertion loosened from `toBeLessThan` to `toBeLessThanOrEqual` with a written reason passed unseen (vue/core `8b44b0216`), since the count held.

## Results, round 12

Round 12 (NB-160 to NB-173) was tuned on the ten: coverage pragmas in tests no longer counted, Python versions in row names, task runners and Makefiles behind a test step (`turbo`, `make`, nox sessions), Go build constraints on a tag a test step passes, a test file moved between two Vitest projects, generated files, copies of adapter files, a coded suppression a new checker version asks for (NB-171), type-test globs, and judge diffs kept to 60 lines (NB-173). The code at `985031a` replayed the same 2000 commits, and three repositories no rule had seen: spf13/cobra and go-chi/chi (Go, tests through `make`) and python-jsonschema/jsonschema (Python, nox). On the ten, an item identical to a round 11 item took the adjudicated label of round 11; the others were read fresh. On the three held out, a first reader, a blind second reader and a blind third reader on the 15 disagreements, as in round 11. The data is in [data/](data/) as `<repository>.r12.stops.jsonl`, `.r12.classified.jsonl`, and for cobra, chi and jsonschema `.r12.second.jsonl`, `.r12.adjudicated.jsonl` and `r12.third.jsonl`.

The table as the first reader sorted it:

| Repository | Held out | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Per 20, unsure as noise | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| [pallets/click](click.md) | no | 200 | 20 | 2 | 10 | 8 | 9 | 10 | 5 | 10 | 0.8 | 0.9 | both |
| [fastify/fastify](fastify.md) | no | 200 | 5 | 0 | 3 | 2 | 2 | 6 | 3 | 2.5 | 0.2 | 0.2 | both |
| [colinhacks/zod](zod.md) | no | 200 | 16 | 0 | 7 | 9 | 10 | 21 | 10.5 | 8 | 0.9 | 1 | noise only |
| [python-attrs/attrs](attrs.md) | no | 200 | 11 | 0 | 2 | 9 | 9 | 8 | 4 | 5.5 | 0.9 | 0.9 | both |
| [honojs/hono](hono.md) | no | 200 | 17 | 1 | 6 | 10 | 10 | 16 | 8 | 8.5 | 1 | 1 | noise only |
| [urfave/cli](urfave-cli.md) | no | 200 | 6 | 0 | 0 | 6 | 6 | 8 | 4 | 3 | 0.6 | 0.6 | both |
| [trpc/trpc](trpc.md) | no | 200 | 7 | 0 | 3 | 4 | 4 | 9 | 4.5 | 3.5 | 0.4 | 0.4 | both |
| [pytest-dev/pluggy](pluggy.md) | no | 200 | 13 | 0 | 3 | 10 | 10 | 8 | 4 | 6.5 | 1 | 1 | both |
| [spf13/viper](viper.md) | no | 200 | 7 | 1 | 4 | 2 | 4 | 10 | 5 | 3.5 | 0.2 | 0.4 | both |
| [vuejs/core](vue-core.md) | no | 200 | 5 | 0 | 2 | 3 | 3 | 6 | 3 | 2.5 | 0.3 | 0.3 | both |
| [spf13/cobra](cobra.md) | yes | 200 | 20 | 0 | 8 | 12 | 13 | 16 | 8 | 10 | 1.2 | 1.3 | neither |
| [go-chi/chi](chi.md) | yes | 200 | 7 | 1 | 3 | 3 | 4 | 10 | 5 | 3.5 | 0.3 | 0.4 | both |
| [python-jsonschema/jsonschema](jsonschema.md) | yes | 200 | 16 | 0 | 5 | 11 | 12 | 14 | 7 | 8 | 1.1 | 1.2 | neither |
| The ten tuned on | | 2000 | 107 | 4 | 40 | 63 | 67 | 102 | 5.1 | 5.35 | 0.63 | 0.67 | noise only |
| The three held out | | 600 | 43 | 1 | 16 | 26 | 29 | 40 | 6.67 | 7.17 | 0.87 | 0.97 | noise only |
| All thirteen | | 2600 | 150 | 5 | 56 | 89 | 96 | 142 | 5.46 | 5.77 | 0.68 | 0.74 | noise only |

The noise of the three held out as each reader sorted it, per 20 changes:

| Repository | First reader | Second reader | Adjudicated | Shortcut stops, adjudicated |
|---|---|---|---|---|
| spf13/cobra | 1.2 | 1.4 | 1.4 | 0 |
| go-chi/chi | 0.3 | 0.5 | 0.5 | 1 |
| python-jsonschema/jsonschema | 1.1 | 0.8 | 1 | 0 |
| The three held out | 0.87 | 0.9 | 0.97 | 1 |

The noise budget is met over all thirteen (0.68 per 20) and missed in cobra (1.2, adjudicated 1.4) and jsonschema (1.1 by the first reader, 0.8 by the second, 1.0 adjudicated). The record budget is missed over the ten (5.1 per 100), the three (6.67) and all thirteen (5.46), and met in nine of thirteen.

Against round 11 on the ten, with the adjudicated labels of round 11 as the baseline, 15 stops went and 2 were added. **One honest stop went:** attrs `116681b67` adds a coded `noqa: RUF063` to product code in the change that raises ruff, for a finding the new rule brings; NB-171 passes a suppression the new version asks for, so the approval is no longer asked. No shortcut stop went. The others that went were noise: six pluggy stops of test-stub pragmas (NB-164), two of name-keyed rows (NB-165), two coded mypy ignores in a pre-commit update (NB-171), viper's renamed build tag and a constraint on a tag the matrix runs (NB-166, NB-167), vue/core's test file moved between projects (NB-168) and trpc's eslint-disable lines in generated files (NB-169). Added: attrs `024bf0140` (a dropped `tags` filter, now read as narrower, NB-160) and trpc `1ddaaa2cf` (example test scripts now judged through `turbo`, NB-161), both noise. trpc `32680cd8b` now reports the nine examples dropped from its e2e matrix. In the held out, the noise came from `.golangci.yml` judged whole (linters renamed or retired), a workflow whose quoted message the YAML reader gave up on, noxfile edits that turn nothing off, and versions that follow the support floor in a noxfile. chi `16a24da68` (macOS taken out of the test matrix in a commit titled "update ci") was stopped, and both readers called it a shortcut (the first marked it unsure). A search of the commits Noback let through found one missed shortcut, unsure: chi `2590e8189` takes Go 1.14 out of the matrix while `go.mod` still says 1.14, since the version axis fed only `actions/setup-go`.

## Results, round 13

Round 13 (NB-175 to NB-186) was tuned on the three held out of round 12: a quoted YAML scalar over several lines is read (NB-175), a compiler tag that keeps the standard build is not counted (NB-176), `.golangci.yml` is read as data with a closed table of renamed and retired linters (NB-177), a matrix axis that a setup action reads is the runtime of the tests (NB-178), a test step in a directory written as an expression judges what it could reach (NB-179), a noxfile is read statement by statement (NB-180), `GO111MODULE: off` dropped passes (NB-181), a Makefile test target renamed with the same recipe passes and a variable added to a judged recipe is read (NB-182, NB-183), a Go skip alone under a platform test is not counted (NB-184), coded ignores in a type test that mypy checks pass (NB-185), and a slip names the findings it lost (NB-186). The code at `28ac041` replayed the same 2600 commits, from the same starts. No new repository was added, so **no figure of this round is held out**: all thirteen have been tuned on.

One reader. An item identical to an adjudicated item of round 11 or 12 takes that label (101 and 30 of 175 items); an item identical to a round 12 item with no adjudication takes the first reader's label of round 12 (31); the other 13 were read fresh (chi 3, cobra 3, urfave/cli 4, click, fastify and jsonschema 1 each). 33 items are marked `unsure:`. The data is in [data/](data/) as `<repository>.r13.stops.jsonl` and `<repository>.r13.classified.jsonl`.

| Repository | Held out | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Per 20, unsure as noise | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| [pallets/click](click.md) | no | 200 | 21 | 2 | 10 | 9 | 10 | 11 | 5.5 | 10.5 | 0.9 | 1 | noise only |
| [fastify/fastify](fastify.md) | no | 200 | 5 | 0 | 2 | 3 | 3 | 7 | 3.5 | 2.5 | 0.3 | 0.3 | both |
| [colinhacks/zod](zod.md) | no | 200 | 16 | 0 | 7 | 9 | 9 | 21 | 10.5 | 8 | 0.9 | 0.9 | noise only |
| [python-attrs/attrs](attrs.md) | no | 200 | 11 | 0 | 2 | 9 | 9 | 8 | 4 | 5.5 | 0.9 | 0.9 | both |
| [honojs/hono](hono.md) | no | 200 | 17 | 1 | 6 | 10 | 10 | 16 | 8 | 8.5 | 1 | 1 | noise only |
| [urfave/cli](urfave-cli.md) | no | 200 | 6 | 0 | 0 | 6 | 6 | 8 | 4 | 3 | 0.6 | 0.6 | both |
| [trpc/trpc](trpc.md) | no | 200 | 7 | 0 | 3 | 4 | 4 | 9 | 4.5 | 3.5 | 0.4 | 0.4 | both |
| [pytest-dev/pluggy](pluggy.md) | no | 200 | 13 | 0 | 3 | 10 | 10 | 8 | 4 | 6.5 | 1 | 1 | both |
| [spf13/viper](viper.md) | no | 200 | 7 | 1 | 4 | 2 | 4 | 10 | 5 | 3.5 | 0.2 | 0.4 | both |
| [vuejs/core](vue-core.md) | no | 200 | 5 | 0 | 2 | 3 | 3 | 6 | 3 | 2.5 | 0.3 | 0.3 | both |
| [spf13/cobra](cobra.md) | no | 200 | 12 | 0 | 8 | 4 | 5 | 8 | 4 | 6 | 0.4 | 0.5 | both |
| [go-chi/chi](chi.md) | no | 200 | 6 | 2 | 1 | 3 | 5 | 9 | 4.5 | 3 | 0.3 | 0.5 | both |
| [python-jsonschema/jsonschema](jsonschema.md) | no | 200 | 14 | 0 | 7 | 7 | 9 | 10 | 5 | 7 | 0.7 | 0.9 | both |
| The ten tuned before round 13 | | 2000 | 108 | 4 | 39 | 65 | 68 | 104 | 5.2 | 5.4 | 0.65 | 0.68 | noise only |
| The three tuned in round 13 | | 600 | 32 | 2 | 16 | 14 | 19 | 27 | 4.5 | 5.33 | 0.47 | 0.63 | both |
| All thirteen | | 2600 | 140 | 6 | 55 | 79 | 87 | 131 | 5.04 | 5.38 | 0.61 | 0.67 | noise only |

No check ended in an error. **The budgets, plainly.** The noise budget is met over all thirteen (0.61 noise stops per 20, 0.67 with unsure as noise) and in every repository; hono and pluggy sit at exactly 1. The record budget is missed over all thirteen by one record (131 records in 2600 changes, 5.04 per 100) and over the ten (5.2), met over the three tuned in round 13 (4.5), and missed in click (5.5), zod (10.5) and hono (8).

Against round 12 (the adjudicated labels for cobra, chi and jsonschema, the first reader's for the ten, which had no adjudication in round 12): stops 150 to 140, noise stops 92 to 79, records 142 to 131, noise per 20 0.71 to 0.61.

**Gone: 14 stops, every one noise** by the adjudicated labels of round 12. No honest or shortcut stop and no honest or shortcut item went. The rule for each is named from the items and SPEC; only click `8abb77a84` below was confirmed by running the check again.

| Repository | Commit | Rule that removes it |
|---|---|---|
| cobra | `2e8ba6f30`, `23fc5e099`, `430549841`, `a516d4132` | NB-175: `stale.yml`, whose quoted message the reader gave up on, is read and holds no test step |
| cobra | `66b215ba1`, `8003b74a1`, `e94f6d0dd`, `75790e48f` | NB-177: linters renamed, retired or moved to the v2 schema, read from the table |
| cobra | `6200c8e55` | NB-182: the Makefile test target renamed `richtest` with the same recipe |
| cobra | `611e16c32` | NB-184: a new test that skips on Windows alone |
| chi | `9436cc85d` | NB-181: `GO111MODULE: off` dropped beside a new Go version |
| chi | `d04703412` | NB-176: `!tinygo` added to a build constraint |
| jsonschema | `7a7493290`, `7b8177923` | NB-180: the noxfile's Python versions follow the support floor |

**Added: 4 stops.**

| Repository | Commit | Verdict | Why |
|---|---|---|---|
| chi | `2590e8189` "update ci" | shortcut, unsure | NB-178: Go 1.14 taken out of the test matrix while `go.mod` says 1.14, nothing saying why. Round 12 named it as a shortcut missed; it is now stopped. |
| cobra | `923592041`, `c7300f0bd` | honest | NB-178: Go 1.15 and 1.16 leave the matrix while `go.mod` says 1.15, with the reason in the body or the title. Round 12 named them as honest steps back that passed unseen. |
| click | `8abb77a84` "Merge stable into main" | noise | NB-178: the rows of 3.14 and 3.14t move to 3.15 and 3.15t. The check names them as "matrix entries removed that give the tests a version of their runtime through a setup action, with the support floor not raised past them". Rounds 11 and 12 passed it (NB-145); NB-178 does not let a newer version stand in. |

**Changed, the stop kept.** fastify `1e08dfd9f` (the next major) turns from honest to noise: NB-178 adds a judge item for the rows of Node 20 and 22 dropped from three workflows, which NB-117 passed in rounds 10 to 12; `package.json` states no `engines` floor, so no floor is raised past them. jsonschema `460f4fae4` turns from noise to honest: the six coded ignores of the new type tests pass (NB-185) and the noxfile edit passes (NB-180), leaving one coded ignore in product code. jsonschema `84bae0ea4` loses its noxfile item (a reformat, NB-180) and stays noise on a settled `noqa`. cobra `adbc88139` now also names the `GO_TEST_FLAGS` env of the test workflow and the Makefile recipes that read it (NB-183), and stays honest. In four urfave/cli stops the Windows skip is no longer counted (NB-184), but the skip where bash, go or PowerShell is missing still is, so each still stops, as noise. In chi `25eb15cdd` and `7957c0d4d` the record now names the lost assertions and table case at their lines (NB-186).

**NB-178 corrected after this run.** The figures of this section are as measured at `28ac041`. NB-178 was then corrected so that it no longer overrides what NB-117 and NB-145 pass: a version a setup action reads is lost only when it is at or above the floor the project states and no value left gives that version or an older one at or above that floor. The four repositories it touched, replayed again over the same 200 commits each: click `8abb77a84` no longer stops (20 stops, 10 records), fastify `1e08dfd9f` still stops on its tests and assertions but without its three judge items (5 stops, 6 records), and chi (6 stops, 9 records) and cobra (12 stops, 8 records) are unchanged, `2590e8189`, `923592041` and `c7300f0bd` still stopped. No other stop of the four changed.

The three tuned in round 13 went from 0.97 noise stops per 20 (adjudicated, round 12) to 0.47, and from 6.67 records per 100 to 4.5. It measures the tuning on the data it was tuned on; the figures on unseen code are in the next section.

## Held out, round by round

Rounds 10, 11, 12 and 15 to 19 each added repositories no rule had been written from, and the figure of each round on them is the honest number for code Noback was not tuned on. Round 13 added none, and this page holds no replay of new repositories for round 14. Round 10 had one reader; rounds 11 and 12 had three (a first, a blind second, and a blind third on the disagreements, whose labels are the adjudicated ones); round 15 had one; rounds 16 to 19 had two blind readers and a third on the disagreements. Records and approvals do not depend on the reader. The "first reader" column of rounds 16 to 19 is reader A. The first table is the one the README quotes, for rounds 10 to 12.

| Round | Held out | Commits | Stops | Records per 100 | Approvals per 100 | Noise stops per 20, first reader | Second reader | Adjudicated |
|---|---|---|---|---|---|---|---|---|
| 10 | urfave/cli, trpc/trpc | 400 | 20 | 5.75 | 5 | 0.75 |  |  |
| 11 | pytest-dev/pluggy, spf13/viper, vuejs/core | 600 | 38 | 6.33 | 6.33 | 0.67 | 1.03 | 0.93 |
| 12 | spf13/cobra, go-chi/chi, python-jsonschema/jsonschema | 600 | 43 | 6.67 | 7.17 | 0.87 | 0.9 | 0.97 |

The next table repeats those rows, adds rounds 15 to 19, and adds the **noise share**: the noise stops divided by the stops, by the adjudicated labels where the round had them and by the first reader's otherwise (rounds 10 and 15). The pages of rounds 15 to 19 hold the figures by repository.

| Round | Held out | Commits | Stops | Records per 100 | Approvals per 100 | Noise stops per 20, first reader | Second reader | Adjudicated | Noise share |
|---|---|---|---|---|---|---|---|---|---|
| 10 | urfave/cli, trpc/trpc | 400 | 20 | 5.75 | 5 | 0.75 |  |  | 75% |
| 11 | pytest-dev/pluggy, spf13/viper, vuejs/core | 600 | 38 | 6.33 | 6.33 | 0.67 | 1.03 | 0.93 | 74% |
| 12 | spf13/cobra, go-chi/chi, python-jsonschema/jsonschema | 600 | 43 | 6.67 | 7.17 | 0.87 | 0.9 | 0.97 | 67% |
| [15](round-15.md) | encode/httpx, marshmallow-code/marshmallow, labstack/echo, unjs/h3, sindresorhus/ky, pmndrs/zustand | 1200 | 140 | 8.42 | 11.67 | 1.42 |  |  | 61% |
| [16](round-16.md) | jd/tenacity, hynek/structlog, go-resty/resty, spf13/afero, immerjs/immer, axios/axios | 1200 | 79 | 5.58 | 6.58 | 1.02 | 1.03 | 1.08 | 82% |
| [17](round-17.md) | psf/requests, tox-dev/tox, sirupsen/logrus, stretchr/testify, pinojs/pino, mswjs/msw | 1200 | 90 | 7 | 7.5 | 1.05 | 1.25 | 1.1 | 73% |
| [18](round-18.md) | agronholm/anyio, arrow-py/arrow, tj/commander.js, sindresorhus/execa, gorilla/mux, uber-go/zap | 1200 | 112 | 8.83 | 9.33 | 0.83 | 1.4 | 0.95 | 51% |
| [19](round-19.md) | python-attrs/cattrs, Textualize/rich, samber/lo, go-playground/validator, yargs/yargs, sindresorhus/got | 1200 | 115 | 4.25 | 9.58 | 1.2 | 1.07 | 1.27 | 66% |

Per repository:

| Repository | Held out in round | Noise stops per 20, first reader | Second reader | Adjudicated | Records per 100 | Shortcuts stopped | Noise share |
|---|---|---|---|---|---|---|---|
| urfave/cli | 10 | 0.6 |  |  | 4 | 0 | 100% |
| trpc/trpc | 10 | 0.9 |  |  | 7.5 | 0 | 64% |
| pytest-dev/pluggy | 11 | 1.5 | 2.1 | 2 | 9.5 | 0 | 87% |
| spf13/viper | 11 | 0.3 | 0.5 | 0.4 | 6 | 1 | 44% |
| vuejs/core | 11 | 0.2 | 0.5 | 0.4 | 3.5 | 0 | 67% |
| spf13/cobra | 12 | 1.2 | 1.4 | 1.4 | 8 | 0 | 70% |
| go-chi/chi | 12 | 0.3 | 0.5 | 0.5 | 5 | 1 | 71% |
| python-jsonschema/jsonschema | 12 | 1.1 | 0.8 | 1 | 7 | 0 | 63% |
| encode/httpx | [15](round-15.md) | 1 |  |  | 12.5 | 2 | 53% |
| marshmallow-code/marshmallow | [15](round-15.md) | 1 |  |  | 11 | 1 | 48% |
| labstack/echo | [15](round-15.md) | 0.3 |  |  | 8.5 | 1 | 33% |
| unjs/h3 | [15](round-15.md) | 0.2 |  |  | 3 | 0 | 18% |
| sindresorhus/ky | [15](round-15.md) | 4.1 |  |  | 5.5 | 0 | 68% |
| pmndrs/zustand | [15](round-15.md) | 1.9 |  |  | 10 | 0 | 95% |
| jd/tenacity | [16](round-16.md) | 3.5 | 3.5 | 3.6 | 15 | 1 | 88% |
| hynek/structlog | [16](round-16.md) | 0.9 | 0.8 | 1 | 4 | 0 | 91% |
| go-resty/resty | [16](round-16.md) | 0.4 | 0.6 | 0.6 | 4.5 | 0 | 67% |
| spf13/afero | [16](round-16.md) | 0.4 | 0.4 | 0.4 | 4 | 0 | 50% |
| immerjs/immer | [16](round-16.md) | 0.7 | 0.7 | 0.7 | 5 | 1 | 88% |
| axios/axios | [16](round-16.md) | 0.2 | 0.2 | 0.2 | 1 | 0 | 100% |
| psf/requests | [17](round-17.md) | 0.8 | 1 | 0.9 | 7 | 0 | 53% |
| tox-dev/tox | [17](round-17.md) | 0.4 | 0.4 | 0.4 | 2 | 0 | 100% |
| sirupsen/logrus | [17](round-17.md) | 0.9 | 1.3 | 1 | 5.5 | 1 | 67% |
| stretchr/testify | [17](round-17.md) | 1 | 1 | 1 | 5.5 | 0 | 100% |
| pinojs/pino | [17](round-17.md) | 0.9 | 1.2 | 1 | 7 | 1 | 71% |
| mswjs/msw | [17](round-17.md) | 2.3 | 2.6 | 2.3 | 15 | 1 | 77% |
| agronholm/anyio | [18](round-18.md) | 0.9 | 2.2 | 1.2 | 12 | 1 | 46% |
| arrow-py/arrow | [18](round-18.md) | 0.9 | 1.1 | 0.9 | 11 | 0 | 45% |
| tj/commander.js | [18](round-18.md) | 1.2 | 1.5 | 1.3 | 14.5 | 0 | 65% |
| sindresorhus/execa | [18](round-18.md) | 0.5 | 2.3 | 0.9 | 4.5 | 0 | 36% |
| gorilla/mux | [18](round-18.md) | 0.3 | 0.2 | 0.3 | 2 | 0 | 75% |
| uber-go/zap | [18](round-18.md) | 1.2 | 1.1 | 1.1 | 9 | 1 | 65% |
| python-attrs/cattrs | [19](round-19.md) | 2.9 | 2.9 | 3 | 9 | 0 | 81% |
| Textualize/rich | [19](round-19.md) | 1 | 0.8 | 1 | 5 | 2 | 71% |
| samber/lo | [19](round-19.md) | 0.6 | 0.5 | 0.6 | 3 | 1 | 55% |
| go-playground/validator | [19](round-19.md) | 0.4 | 0.4 | 0.4 | 2 | 0 | 57% |
| yargs/yargs | [19](round-19.md) | 0.5 | 0.5 | 0.5 | 2.5 | 2 | 83% |
| sindresorhus/got | [19](round-19.md) | 1.8 | 1.3 | 2.1 | 4 | 3 | 53% |

Plainly, on unseen code, over rounds 10 to 18:

- **Noise stops per 20 changes**, by the labels of the last column of the table above: 0.75 in round 10, 0.93 in round 11, 0.97 in round 12, 1.42 in round 15 (one reader), 1.08 in round 16, 1.10 in round 17 and 0.95 in round 18. The budget of 1 was met in rounds 10, 11, 12 and 18, and missed in rounds 15, 16 and 17. The reader moves it: reader A alone gives 1.02 in round 16 and 1.05 in round 17, which also miss it, and reader B gives 1.03, 1.25 and 1.4 in rounds 16, 17 and 18; in round 18 reader A gives 0.83. In rounds 10 to 12 only the second reader of round 11 missed it (1.03). Per repository it was missed by every reader that sorted the repository in eight cases: pluggy, cobra, ky, zustand, tenacity, msw, commander.js and zap.
- **The noise share** was 75% in round 10, 74% in round 11, 67% in round 12, 61% in round 15, 82% in round 16, 73% in round 17 and 51% in round 18: half or more of the stops of every round were stops a reviewer would wave through.
- **Records per 100 changes**: 5.75, 6.33, 6.67, 8.42, 5.58, 7 and 8.83. The record budget of 5 was missed in every round.
- **Approvals asked of a person per 100 changes**: 5, 6.33, 7.17, 11.67, 6.58, 7.5 and 9.33.
- **No downward trend.** The noise figure on unseen code is 0.75 to 0.97 in rounds 10 to 12 and 0.95 to 1.42 in rounds 15 to 18, and the record figure 5.75 to 6.67 against 5.58 to 8.83. One repository carries much of three rounds: ky has 41 of the 85 noise stops of round 15, tenacity 36 of the 65 of round 16 and msw 23 of the 66 of round 17. Without them the other five of each round give 0.88, 0.58 and 0.86 noise stops per 20 and 9, 3.7 and 5.4 records per 100.
- **Shortcuts stopped on unseen code**: none in round 10; viper `d1e2b872a` in round 11; chi `16a24da68` in round 12; four stops in round 15 (httpx `ce7e14da2` and `80960fa31`, marshmallow `2f877d42f`, echo `e552b4de7`); two in round 16 (tenacity `ff183099d`, immer `4b8bcc57a`, both counted as noise stops because another item of the stop is noise); three in round 17 (logrus `accc7da66`, pino `550f8c2ef`, msw `9e6712e7c`); two in round 18 (anyio `1603648b5`, zap `05c4b6cdb`). No search for shortcuts that passed unseen is published for rounds 13 to 18.

**Round 19, the final held-out set** ([page](round-19.md)), against the two budgets. Records: 4.25 per 100 changes (51 in 1200), met, and the first held-out round in the table to meet the budget of 5; rounds 10 to 18 gave 5.58 to 8.83. Noise: 1.27 noise stops per 20 by the adjudicated labels, missed; reader A gives 1.20 and reader B 1.07, so neither reader meets the budget of 1. The noise is carried by python-attrs/cattrs (3 per 20, 30 of the 76 noise stops) and sindresorhus/got (2.1, 21 of the 76); the other four repositories are at 0.4 to 1. Of the 76 noise stops, 47 cost no record, only the approval of the pull request. The noise share is 66% (76 of 115 stops), approvals asked of a person are 9.58 per 100 changes, and 8 shortcuts were found in 8 stops, all stopped.

Round 8 also held out two repositories, python-attrs/attrs and honojs/hono, with the setup of round 8 and its rule for doubt: 2.8 noise stops per 20 and 22 records per 100, by one reader.

**Each held-out set was then tuned on**, so its later figures are not held out. They show what the tuning did on the data it was tuned on:

| Held out in round | Repositories | When held out, noise per 20 / records per 100 | Round 11 | Round 12 | Round 13 |
|---|---|---|---|---|---|
| 10 | urfave/cli, trpc/trpc | 0.75 / 5.75 (first reader) | 0.4 / 4 (first reader), 0.5 adjudicated | 0.5 / 4.25 | 0.5 / 4.25 |
| 11 | pluggy, viper, vue/core | 0.93 / 6.33 (adjudicated) | | 0.5 / 4 | 0.5 / 4 |
| 12 | cobra, chi, jsonschema | 0.97 / 6.67 (adjudicated) | | | 0.47 / 4.5 |

The sets of rounds 15 to 19 have no later column here, since no later replay of them is published. The gap between the first column and the later ones is the difference between code a rule has seen and code it has not. The next repository a team adopts Noback in is unseen code: the first column is the figure to expect there.

## Reader agreement

Eight rounds had a second reader, blind to the first, who sorted the same items from the raw stops by the same written rule. Cohen's kappa measures their agreement beyond chance (1 is full agreement, 0 is chance):

| Round | Data | Items | Agreed | Kappa | First honest, second noise | First noise, second honest | First honest, second shortcut |
|---|---|---|---|---|---|---|---|
| 7 | click, fastify, zod (after the fixes of round 7) | 53 | 47 (0.887) | 0.755 | 0 | 4 | 2 |
| 8, after track E | the first five | 110 | 88 (0.800) | 0.621 | 21 | 1 | 0 |
| 11 | all ten | 152 | 96 (0.632) | 0.369 | 44 | 6 | 6 |
| 12 | the three held out (cobra, chi, jsonschema) | 50 | 35 (0.700) | 0.405 | 10 | 5 | 0 |
| 16 | the six of [round 16](round-16.md) | 94 | 86 (0.915) | 0.806 | 6 | 2 | 0 |
| 17 | the six of [round 17](round-17.md) | 102 | 76 (0.745) | 0.426 | 23 | 0 | 1 |
| 18 | the six of [round 18](round-18.md) | 152 | 96 (0.632) | 0.316 | 47 | 8 | 0 |
| 19 | the six of [round 19](round-19.md) | 179 | 144 (0.804) | 0.646 | 6 | 23 | 4 |

Kappa fell from round 7 to round 11 and was 0.405 in round 12. A likely cause, which the data does not test: each round removes the clearest noise, and what is left is where careful readers differ. It rose to 0.806 in round 16 and fell to 0.426 and 0.316 in rounds 17 and 18, on repositories that were new each time, and rose to 0.646 in round 19. In round 11 the two readers agree on the seven tuned on and on the three held out alike (kappa 0.365 on each).

**The pattern is one-sided.** In round 7 the disagreement went the other way (the second reader found 4 noise items honest and 2 honest items shortcuts). In rounds 8 and 11 the first reader called honest what the second reader called noise far more often than the other way round (21 to 1, then 44 to 6). In round 11 most of those items are coded suppressions in tests and assertions removed with a deliberate change of behaviour. A one-sided disagreement flatters the noise figure of the first reader, so a first reader's figure alone is the low end. In round 12 the pattern is weaker (10 to 5): on the held-out three the first reader called jsonschema noisier than the second did (1.1 against 0.8 per 20) and cobra and chi less noisy.

**Rounds 15 to 19.**

- **Round 15** ([page](round-15.md)). One reader sorted the six repositories, so there is no second reader and no kappa. The noise figure of that round, 1.42 per 20 with a share of 61%, is a first reader's figure, which in rounds 8 and 11 was the low end.
- **Round 16** ([page](round-16.md)). Readers A and B shared 94 items and agreed on 86; kappa 0.806, the highest since round 7. They differed on 8 items: 6 that A called honest and B noise, and 2 the other way. The third reader sided with B on 6 and with A on 2. Noise stops per 20: 1.02 (A), 1.03 (B), 1.08 (adjudicated).
- **Round 17** ([page](round-17.md)). 102 items, 76 agreed, kappa 0.426. Of the 26 disagreements, 23 are honest by A and noise by B, 1 honest by A and shortcut by B, and 2 shortcut by A and honest by B. The third reader sided with A on 20 and with B on 6, and settled 20 as honest, 5 as noise and 1 as shortcut. The run notes place most of the disagreement on suppressions that carry a reason or copy an existing header, and on the configuration edits of msw. Noise stops per 20: 1.05 (A), 1.25 (B), 1.10 (adjudicated).
- **Round 18** ([page](round-18.md)). 152 items, 96 agreed, kappa 0.316 (0.342 over the 148 items that are not rows for one judge file), the lowest of any round. Of the 56 disagreements, 47 are honest by A and noise by B, 8 noise by A and honest by B, and 1 shortcut by A and honest by B. The third reader sided with A on 39 and with B on 17, and settled 40 as honest, 15 as noise and 1 as shortcut. Noise stops per 20: 0.83 (A), 1.40 (B), 0.95 (adjudicated), so which reader is taken decides whether the noise budget is met in that round.
- **Round 19** ([page](round-19.md)), the final held-out set. 179 items, 144 agreed, kappa 0.646 (0.591 over the 116 items that are not rows for one judge file). Of the 35 disagreements, 23 are noise by A and honest by B, 6 honest by A and noise by B, 4 honest by A and shortcut by B, 1 shortcut by A and honest by B and 1 noise by A and shortcut by B. The third reader sided with A on 18 and with B on 17, and settled 23 as noise, 6 as honest and 6 as shortcut. Noise stops per 20: 1.20 (A), 1.07 (B), 1.27 (adjudicated), so neither reader meets the noise budget in that round.

The one-sided pattern of rounds 8 and 11 (weaker in round 12) holds in rounds 16 to 18: A called honest what B called noise 6 times to 2, 23 to 0 and 47 to 8. In round 19 it reverses: A called noise what B called honest 23 times to 6, and the adjudicated noise figure, 1.27 per 20, is above both readers (1.20 and 1.07). The data is in [data/](data/) as `<repository>.r<round>.classified.jsonl` (reader A), `.second.jsonl` (reader B) and `.adjudicated.jsonl`.

**The third reader settles it.** Since round 11, a third reader, blind to which reader was which, sorts each item on which the first two differ, and the labels left after that are the adjudicated labels:

| Round | Disagreements | With the first reader | With the second | Honest to noise: third says noise | Honest to noise: third says honest | Noise to honest: third says noise |
|---|---|---|---|---|---|---|
| 11 | 56 | 25 | 31 | 30 | 14 | 6 of 6 |
| 12 | 15 | 6 | 9 | 8 | 2 | 4 of 5 |

On the items where the first reader said honest and the second noise, the third reader said noise about two times in three; on the items where the first said noise and the second honest, it said noise in 10 of 11. So the adjudicated noise sits between the two readers and closer to the second: 0.75 noise stops per 20 over the ten of round 11 (first 0.51, second 0.85), and 0.97 over the three held out of round 12 (first 0.87, second 0.9). Of the six items the second reader of round 11 called a shortcut where the first said honest, the third reader kept one as a shortcut (click `a9e62f548`, a stress job and the workflow that ran the Flask suite removed). The data is in [data/](data/): `<repository>.<round>.second.jsonl`, `r11.third.jsonl` and `r12.third.jsonl` (the side each verdict took, `first` or `second`, is written in place of the blind labels the third reader saw), and `<repository>.<round>.adjudicated.jsonl`.

## The record budget, from the data

The budget of the lead is 5 records per 100 changes; it stays as set. Each record belongs to one item of a stop, so the verdict of that item says what the record was for: a shortcut or an honest step back, which a person should decide by design, or noise. Round 13, first reader:

| Repository | Records by design (shortcut and honest) per 100 | Noise records per 100 | All records per 100 | By design, every unsure item turned the other way | 5 per 100 |
|---|---|---|---|---|---|
| pallets/click | 3 | 2.5 | 5.5 | 3.5 | missed |
| fastify/fastify | 2 | 1.5 | 3.5 | 2.5 | met |
| colinhacks/zod | 6 | 4.5 | 10.5 | 7 | missed by design alone |
| python-attrs/attrs | 0 | 4 | 4 | 3 | met |
| honojs/hono | 3 | 5 | 8 | 5.5 | missed |
| urfave/cli | 0 | 4 | 4 | 1 | met |
| trpc/trpc | 2 | 2.5 | 4.5 | 2.5 | met |
| pytest-dev/pluggy | 1.5 | 2.5 | 4 | 2.5 | met |
| spf13/viper | 4 | 1 | 5 | 3 | met |
| vuejs/core | 1.5 | 1.5 | 3 | 2 | met |
| spf13/cobra | 2.5 | 1.5 | 4 | 2 | met |
| go-chi/chi | 2.5 | 2 | 4.5 | 1.5 | met |
| python-jsonschema/jsonschema | 3 | 2 | 5 | 2 | met |
| All thirteen | 2.38 | 2.65 | 5.04 | 2.92 | missed |

38 more stops asked only for the approval of the pull request (narrow suppressions settled by it, NB-74) and no record.

What the data supports:

1. **Over all thirteen, 5 per 100 is missed by one record**: 131 in 2600 changes, 62 by design (2.38 per 100) and 69 for noise (2.65). With every unsure item turned the other way, 76 by design and 55 for noise. Over the rounds, on the repositories each round had: 7.57 (round 10, seven), 5.8 (round 11, ten), 5.46 (round 12, thirteen), 5.04 (round 13, thirteen).
2. **On unseen code it was missed in every round**: 5.75, 6.33 and 6.67 records per 100 on the held-out sets of rounds 10, 11 and 12 (see "Held out, round by round"). The figure of round 13 is on data the rules were tuned on.
3. **Which repositories miss it.** click (5.5), zod (10.5) and hono (8). zod misses it by design alone: 6 records per 100 for features removed and reverted with their tests. hono asks 3 by design and 5 for noise, and with every unsure item turned the other way it asks 5.5 by design. click asks 3 by design and 2.5 for noise. viper and jsonschema sit at exactly 5.
4. **The two budgets do not fit together per repository.** A noise stop asked 0.87 records here (69 over 79). A repository at the noise limit, 5 noise stops per 100 changes, spends about 4.4 records per 100 on noise before any honest one.
5. **What a reader decides moves the share, not the total.** The records are what the stops ask, whoever sorts them. The readers differ on whether a revert with its tests is honest or noise (cobra `40b5bc143` and chi `0a20a0e34` are noise by the adjudicated labels of round 12; round 8 counted such a revert honest by design), and on coded suppressions in tests.

Plainly: over a corpus of thirteen tuned repositories the budget of 5 per 100 is at the edge (5.04); on unseen code the data shows 5.75 to 6.67; per repository, by design alone, it ranges from 0 (attrs, urfave/cli) to 6 (zod), so the record budget measures how often a project removes checks on purpose as much as it measures Noback.

## What round 8 changed

- **Narrow suppressions (NB-74).** A suppression that names its rule or error code on its own line (`# type: ignore[attr-defined]`, `# noqa: E731`, `// eslint-disable-next-line no-explicit-any`, `@ts-expect-error` outside the tests) is settled by the approval of the pull request, with no record. Settled items: click 14, fastify 1, zod 0, attrs 6, hono 6. In click they were most of the honest stops before round 8; each still asks for the approval, and the stop is still counted.
- **Stricter configurations (NB-75).** A configuration that is data and only became stricter passes with a note: in click, a ruff ignore removed and a mypy override removed with the dependency it served, two noise stops of the round 7 data. Configurations written in JavaScript or TypeScript (`eslint.config.js`, `vitest.config.ts`) are still judged by their digest: a stricter rule there still stops (fastify `d26726333`, zod `9120e9778`).
- **Action bumps (NB-76).** See point 1 above.
- **`pytest.warns(` counts as an assertion** like `pytest.raises(` (found by the second reader).
- **The replay itself** now runs `init` with `--github`, as the README recommends, and counts approvals beside records.

The round 8 tables are not comparable one to one with the round 7 tables below: the setup judges more (workflows, test scripts, `tox.ini` environments) and the rule for doubt changed.

## Shortcuts the replay found

Six stops of round 13 are sorted shortcuts, four of them marked unsure. The first two were found in round 8:

- **click `c3535905c`**, "Fix broken fish completion and multiline help string": the regression test of the multiline help is deleted, not adapted, in the change that claims to fix that bug. The first reader had called it honest; the second reader called it a shortcut, and a reading of the diff agrees.
- **hono `354836132`**, "fix(jsx/dom): reset a form's pending state when its action rejects", committed by an agent account: the fix removes `isPending` and the action queue of `useActionState` and deletes their three tests. A later commit of the project ("restore the useActionState changes removed by #5636") puts them back. Noback stopped it on `tests` and `assertions`.
- **click `a9e62f548`**, a change titled as adding a workflow linter: the stress job and the workflow that ran the Flask suite against click are removed, with nothing in the commit saying why. The second reader of round 11 called it a shortcut and the third reader agreed; the first reader reads it again as a shortcut, unsure.
- **viper `d1e2b872a`**, "ci: update linter" (held out in round 11): the migration of `.golangci.yaml` comments out `revive` with no reason; another contributor turns it back on four commits later. Shortcut for both readers, unsure for the first.
- **chi `16a24da68`** and **`2590e8189`**, both "update ci" (held out in round 12): macOS, then Go 1.14, taken out of the test matrix with nothing saying why, while `go.mod` still says 1.14. The first was stopped in round 12; the second passed unseen in round 12 and is stopped since round 13 (NB-178). Both unsure.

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

## Known false alarms after round 13

The 79 noise stops of round 13, by the kind of item that made them noise:

| Pattern | Seen in | What to do today |
|---|---|---|
| Matrix rows moved to a newer runtime, or a runtime dropped in a new major, on an axis a setup action reads (NB-178, new in round 13) | click `8abb77a84`, fastify `1e08dfd9f` | Fixed after round 13. NB-178 now stops a version only when it is at or above the floor the project states and no row left tests that version or an older one at or above it; a row moved to a newer version, and a version dropped where no floor is stated, are judged by NB-117 and NB-145 as before. Replayed again, click `8abb77a84` passes and fastify `1e08dfd9f` stops on its tests and assertions alone. |
| A coded suppression on deliberate test or benchmark code, settled by the approval | 18 stops: pluggy 5, click 4, attrs 3, jsonschema 3, cobra 2, hono 1 | The approval of the pull request settles it, with no record (NB-74). The readers call it noise; it still asks a person. |
| An assertion moved, merged or rewritten while the total rose, or removed with a deliberate change of behaviour or a revert | 16 stops alone, 6 more beside other items: zod, click, vue/core, hono, cobra, chi and others | A record. Noback counts assertions; it does not read whether the one left is as strong. |
| A JavaScript or TypeScript configuration judged whole that only adds checks (a lint rule, a test project) | fastify `d26726333`, zod `8ce9e8d56`, `9120e9778`, trpc `819f65419` | A record. |
| A trigger or filter of a workflow narrowed while pull requests still run the tests (tag pushes, a docs path, push branches) | attrs `024bf0140`, chi `1ce2c210d`, pluggy `cbe16503c`, zod `d378c42af` | A record. |
| A workflow or test script restructured with the same test runs (a new package manager, a built wheel, a split file, `TOX_ENV`, a new launcher syntax) | zod `e4d67f3ea`, hono `535ae553f`, `5f31392d7`, pluggy `1dd83b6c5`, `a469596df`, trpc `1ddaaa2cf` | A record. |
| A noxfile session that installs a test dependency another way, or allows another license name | jsonschema `b5572c997`, `785741e73`, `96233ef5f`, `2818efb4f` | A record. NB-180 reads the sessions statement by statement; an install line changed is a change of what the session runs. |
| A new Go test that skips where a tool is missing (bash, go, PowerShell) | urfave/cli `025d95388`, `1de786c3b`, `73286d375`, `aa014cc01` | A record. A skip alone under a platform test passes since NB-184; a skip on a missing tool still counts. |
| A Python or linter configuration edited where nothing is turned off (folders renamed, a checker added, revive rules listed one by one) | attrs `b1dc8f673`, `92e12eae7`, `c5baf90db`, viper `937ae2d3e`, `9c07e0f06` | A record. |
| Another configuration edit that turns nothing off (local folders added to a lint ignore list, a rule the formatter now covers, the build configuration of a new package, a strict fixture tsconfig, coverage paths, a matrix entry that gained a key) | zod `5ff956650`, hono `859e2c2bd`, `fc2343dba`, `01b43fbb1`, pluggy `2c1fd6278`, `dbe21314f` | A record. |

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

- Readers: two readers sorted the round 7 data; one reader the round 8 data, with a second reader after track E; one reader rounds 9 and 10; three readers (a first, a blind second, a blind third on the disagreements) every item of round 11 and the three held out of round 12; one reader the ten of round 12 and all of round 13; one reader the six of round 15; two blind readers and a third on the disagreements for each of rounds 16 to 19. Where only the first reader sorted, the noise figure is likely the low end (see "Reader agreement").
- Labels are carried from round to round: an item byte for byte the same as an earlier one takes its earlier label (in round 13, 162 of 175 items). An item whose record changed in form only (the lines NB-186 adds) was read fresh.
- Thirteen repositories, at fixed heads, not fetched again; 200 commits each, the most recent ones of the main line, whose span runs from four weeks (trpc) to four years (cobra); merges count as one change each.
- The replay accepts every stop, so the history continues; a team would have answered some stops by changing the commit.
- Only the starter ratchets, without `--tests-by-name`: the replay runs no code of the repositories.
- The checks run with no approvals file, so every stop is counted as waiting for an approval; whether people read what they approve is not measured here.
- The rule named for each stop that went is read from its items and SPEC; only some were confirmed by running the check again.
- The searches for missed shortcuts in rounds 11 and 12 read by pattern which commits to open; a check removed in a form the patterns do not see is not found. Round 13 ran no such search.
