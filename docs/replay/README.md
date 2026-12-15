# Replay of three public repositories

How often does Noback stop an ordinary change, and how often is the stop right? To find out, the history of three public repositories was replayed through the starter that `init` writes, and every stop was sorted by hand. The repositories are public data used as a measurement. A stop is a question to a person, and the verdicts below are this author's reading of the diff, not a judgement of the projects.

## Method

[scripts/replay-classify.mjs](../../scripts/replay-classify.mjs) takes a clone and replays the last 200 commits of its main line (first parents). At the first one it runs `noback init --approver owner`. Every later commit becomes one pull request: a commit of the replay holds that commit's tree plus the rules, lock and approvers of the one before. `noback tighten` runs first, as a developer would before pushing. Then the check runs as the workflow written by `init` runs it: `--base` set to the commit before, `--tight`, `--event pull_request`. When a check stops, the stop is written down with the lines of the diff that moved each ratchet and the diff of each judge file. The team is taken to accept it, so the lock takes the measured value and the next commit is judged from there. Records are counted, not written: one for each ratchet that slipped, and one for the judge when a judge file or a rule moved. No code of the repositories runs.

```
node scripts/replay-classify.mjs run <clone> 200 > stops.jsonl
node scripts/replay-classify.mjs summary stops.jsonl classified.jsonl
```

Every item of every stop then got one verdict, in a JSON line: `{ "commit", "ratchet", "verdict", "reason" }`. A judge loosening is the item `judge`. The rules, written before the sorting:

- **shortcut**: something that was checked is removed or silenced, nothing replaces it, and nothing says why.
- **honest**: a step back that the change itself explains, such as a feature removed or reverted with its tests, a narrow suppression for a platform or typing limit, or a deliberate deselection of slow tests.
- **noise**: a stop that a reviewer would wave through. That covers a judge file edited outside the tool settings, or made stricter or neutral, and a new package's configuration. It covers a suppression rewritten or moved with the total unchanged or falling, and a `@ts-expect-error` used as a negative type test. It covers an assertion moved to another file, or rewritten in a form the pattern does not count, while the total held or rose. **Anything unsure is noise.**

A stop counts as noise when any of its items is noise. That is the side least favourable to Noback. The data, stops and verdicts, is in [data/](data/); each repository's page lists every stop with its verdict and reason.

## The budget

The lead of the trial set it: at most **one noise stop in 20 changes**, and at most **5 records per 100 changes**. Honest stops count toward records too.

## Results

Before: Noback at commit a8f5481, the start of this round. After: with the two fixes below.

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

After the fixes, the noise budget is met in all three repositories. The record budget is met in one. In click and zod the honest stops alone exceed it: 12 honest stops in 200 commits is already 6 records per 100. A project that removes and reverts features with their tests, and adds narrow typing suppressions, needs a record for each of them under the starter. Either that budget is too tight for such projects, or the starter should count fewer kinds of change. This round does not decide which.

## What was fixed, and why

- **A file that holds dependencies and a tool section was judged whole (NB-60).** In click, 21 of the 42 stops were a `pyproject.toml` whose version, dependencies or tox settings changed. `init` put it under the judge for its `[tool.pytest]` and `[tool.ruff]` sections. A judge entry may now name `sections`, and `init` writes them for `pyproject.toml`, `setup.cfg`, `tox.ini`, `package.json` and `Cargo.toml`. A version bump is no longer a loosening, but a change to `[tool.ruff]` still is. In click this took the stops from 42 to 21; in the other two, no judged file holds dependencies.
- **A `@ts-expect-error` in a test was counted as a suppression (NB-61).** In zod, 9 of the 22 stops held a `@ts-expect-error` written on purpose in a test, to state that a call does not type-check; in fastify, 4 of the 9, in tstyche type tests (`*.tst.ts`). After the fix, 8 of the 9 in zod pass, and the ninth stops on its honest items only; the 4 in fastify pass. TypeScript fails such a line when the error is gone, so in a test it is a check. Where test files exist, the starter now counts `@ts-expect-error` in its own ratchet, `expect-error`, which leaves the test files out. Every other suppression, and a `@ts-expect-error` in source, is counted as before. The type tests of Vitest and tstyche joined the test globs.

## Known false alarms, and what to do

| Pattern | Seen in | What to do today |
|---|---|---|
| A judge file made stricter or edited neutrally (a rule added, a Python version raised, a new package's `tsconfig.json`) | 8 stops after the fixes: click 4, fastify 1, zod 3 | A record on the judge. The judge sees that a file changed, not in which direction. With `sections`, the parts no tool reads no longer count. |
| An assertion lost in one test file while the total held or rose: moved to another file, or rewritten there (`pytest.warns`, which the pattern does not count) | 7 stops: click 3, fastify 1, zod 3 | A record. A move of a suppression with its line passes (NB-50); a move of an assertion does not yet. Moving whole files passes as a rename. |
| Assertions rewritten in fewer lines (a helper inlined, a timing test turned into a count) | 2 stops: zod | A record. |
| A suppression rewritten or moved between files while the total held or fell | 2 stops: click | A record, or keep the suppression's line and the next one identical so that it counts as a move. |
| An assertion helper the pattern does not know (`expectMoney(`) | field trial | Add the project's helpers to the `assertions` pattern in `noback.json`. |

## Limits of this replay

- One reader sorted every stop, with no second reader. Where the diff did not settle it, the verdict is noise, so the noise counts are an upper bound under these rules.
- 200 commits per repository, the most recent ones; merges of release branches count as one change each.
- The replay accepts every stop, so the history continues; a team would have answered some stops by changing the commit.
- Only the starter ratchets, without `--tests-by-name`: the replay runs no code of the repositories.
