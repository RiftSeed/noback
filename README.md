# Noback

**What got better does not go back.**

The screw that moves an aircraft's flaps carries a no-back: a brake that lets the motor drive the surface and stops the air from pushing it back. Noback is the same part for a codebase. Work moves it forward; pressure cannot move it back.

## The problem

A coding agent asked to make CI green has more than one way to do it. It can fix the code. It can also delete the failing test, add a suppression comment, or raise the threshold. Each of those changes is small, passes review on a busy day, and leaves the project a little weaker.

People do the same under deadline. The result is a slow drift that nobody decided.

Noback turns the things you do not want to get worse into **ratchets**. A ratchet is a measurement and the one direction it may move. If a change moves it the other way, the check fails and says exactly what moved.

## Sixty seconds

```
npx noback init      # writes noback.json with two starter ratchets, and locks them
npx noback check     # run it in CI on every change
```

`init` measures the repository as it is today and tells you what it found:

```
wrote noback.json and noback.lock.json

  skipped-tests   3 in 2 files
  suppressions    12 in 5 files

next: commit both files, then run "noback check --base <your main branch>" on every change
```

From that moment a change that adds one more is stopped, and says where:

```
noback: 1 of 3 ratchets slipped

✖ suppressions
    src/cart/total.ts   0 → 1
  why   A suppression hides a problem instead of fixing it.
  refs  REQ-7
  fix   Undo it, or record a decision: noback deviate suppressions --why "..."

✔ page-weight-kb   487 ≤ 500   improved: run noback tighten
✔ tests            4 items, 1 added
```

No service, no account, no dependencies. Two files in your repository.

## Install

Noback needs Node 22 or later and git. It has no dependencies, and it is tested on Linux, macOS and Windows.

```
npm install --save-dev noback    # or use npx, as above, without installing
```

In any CI system, clone the full history (many systems clone only the last commit unless told otherwise), fetch the main branch, and run the check before any step that runs code of the change:

```
git fetch origin main
npx noback check --base origin/main
```

A `run` measure is started by the system shell (`sh`, or `cmd.exe` on Windows). Write it as `node scripts/measure/x.mjs` and it runs the same on every machine.

On GitHub there is an action that does this: see [A change cannot edit its own judge](#a-change-cannot-edit-its-own-judge).

## Three shapes, one rule

A measurement is any command that prints a value, or a built-in pattern match that needs no shell. A value has one of three shapes.

| Shape | Example | "One direction" means |
|---|---|---|
| `number` | page weight, build time budget, open TODOs | never above (or never below) the lock |
| `counts` | suppressions per file, lint errors per rule | never above the lock for any key, so a problem cannot be moved to another file; a file that is renamed, merged into another, or split into new ones is not a slip |
| `set` | the list of tests, the list of skipped tests | items may only be added (or only removed) |

```json
{
  "version": 1,
  "ratchets": {
    "suppressions": {
      "type": "counts",
      "better": "lower",
      "match": { "pattern": "eslint-disable|@ts-ignore", "in": ["src/**"] },
      "why": "A suppression hides a problem instead of fixing it.",
      "refs": ["REQ-7"]
    },
    "tests": {
      "type": "set",
      "better": "higher",
      "run": "node scripts/measure/list-tests.mjs",
      "why": "A test may be added, never silently removed."
    },
    "page-weight-kb": {
      "type": "number",
      "better": "lower",
      "run": "node scripts/measure/page-weight.mjs",
      "why": "Heavier pages load slowly on phones."
    }
  }
}
```

Every ratchet must say `why`. A rule nobody can explain is the first one to be switched off.

The locked values live in `noback.lock.json`, written by `noback tighten`. It only ever moves a lock in the better direction.

## A change cannot edit its own judge

The obvious way around a check is to change the check. So in CI Noback reads its configuration, its lock and its deviation records **from the base branch**, not from the change under review.

```
npx noback check --base origin/main
```

The change is still measured. But if it removes a ratchet, rewrites a measure, weakens a lock or touches a file you listed as part of the judge, that is reported as a **loosening**, and the check fails until a person has accepted it. The base must be an ancestor of the change: a branch that is behind its base is asked to merge the base first.

```
noback: 2 of 3 ratchets slipped, 1 loosening not covered

✖ loosening not covered: lock:suppressions
  the lock entry is weaker than in the base
  fix   Restore it, or record a decision: noback deviate suppressions --why "..."
```

In CI, a run with no base fails instead of passing quietly. On GitHub the action takes the base from the pull request, and runs a released copy of the tool that the change cannot touch:

```yaml
- uses: actions/checkout@v7
  with: { fetch-depth: 0 }
- uses: actions/setup-node@v7
  with: { node-version: 22 }
# before any step that runs code of the change
- uses: RiftSeed/noback@v0.1.0
  with: { report: noback-report.json }
```

## Loosening is a decision, and it leaves a record

Sometimes a number has to get worse: a feature that is worth its weight, a test that tested the wrong thing. Safety-critical standards call this a *deviation*: allowed, as long as someone answers for it.

```
npx noback deviate page-weight-kb --why "Offline maps ship in this release" --until 2027-03-01
```

This writes a small record (who, when, from, to, why) next to the code and moves the lock. With `--until`, the old lock comes back on that date: the debt is tracked instead of forgotten.

A record states what it replaced and what it accepted, both by digest, and the repository it was written for. It cannot be copied to another value, another moment or another repository, and it covers nothing once either side changes. Records are append-only: a change that edits or deletes one fails.

For a stronger guarantee, set approval to `signed`. A deviation then counts only if it carries an SSH signature from a key you listed. Keep that key behind a passphrase or on a hardware token, and no agent can approve its own loosening.

## Evidence

`noback check --report run.json` writes what was measured, against which lock, at which commit, with which deviations in force. Keep it as a build artifact and you can show later what was checked and who accepted each exception.

## It fails closed

A measure that exits with an error, a typo in the configuration, a missing lock entry, a git failure: each one stops the check with exit status 2. Nothing passes by accident, and an empty configuration is an error.

## What Noback cannot guarantee

The line to remember: a `match` ratchet runs no code of the change, so the change cannot lie to it. A `run` ratchet is as honest as the command it runs.

- It must be run from a copy the change cannot edit: a released version, or the base commit. A tool run from the tree under review can be rewritten by that tree.
- For per-file counts measured with `match`, a file that git no longer tracks frees what the lock held for it, and other files may take it. Noback cannot tell a moved file from a deleted one and an unrelated change of the same size, nor from a file moved to where no glob reaches. What it guarantees then is the total against the lock, over the files the globs reach. Whatever is better than the lock is slack that such a change can spend: run `tighten` after every improvement.
- It measures only what the globs and commands cover. Code moved outside a glob is no longer measured, and so is a directory replaced by a link to one that no glob reaches (the link is named in the output); prefer broad globs.
- A `match` ratchet runs no code of the change. A `run` ratchet does: it is as honest as the command it runs and the files that command reads. List those files under `judge`, so that editing one is a loosening.
- A step that executes code of the change before the check (a build, the tests) can alter what the check will measure. Run the check first, or in a job of its own.
- It cannot tell a real test from an empty one, and its own list of tests comes from loading the test files of the change. A change written to lie to that loader is a matter for review.
- The action judges a push by the commit before it. On a branch anyone can push to, a loosening rejected in one push is the base of the next, and the first push of a new branch is judged by its own tree. Use it on pull requests and on protected branches.
- A record signed for one repository is valid in another that shares its first commit (a fork) and lists the same signer.
- GitHub reports the base of a pull request as it was when the pull request was last updated. A lock tightened on the base branch after that moment judges the next update, not this one.
- It cannot stop someone who can edit the CI workflow from removing the check. Protect workflows with branch rules and required checks.
- In mode `record` it cannot tell a person from an agent using that person's credentials. Mode `signed` moves the decision to a key; keep that key where an agent cannot use it (a passphrase, a hardware key).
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
| Change control by an authority | A loosening needs a deviation, optionally signed |
| Deviation records | Who, when, from, to, why, and until when |
| Verification evidence | A report for every run |

## Held to its own rules

Noback's own repository runs under Noback: zero runtime dependencies, a lint against network modules and code built at run time, a test list that may only grow, and a specification of numbered requirements where every one is named by a test. Its CI runs the copy of the tool from the base commit, not the copy under review, before any step that runs code of the change. See [SPEC.md](SPEC.md) and [noback.json](https://github.com/RiftSeed/noback/blob/main/noback.json).

Before its first release it went through three hostile reviews. Every way in that was found is listed in [ATTACKS.md](ATTACKS.md), with the requirement that now closes it.

## Related work

The idea of a value that may only improve is not new. [betterer](https://github.com/phenomnomnominal/betterer) snapshots test and lint results, ESLint's bulk suppressions freeze existing lint errors, and [imbue-ai/ratchets](https://github.com/imbue-ai/ratchets) applies lint budgets to human and AI developers. Noback is narrower in one way and wider in another: it knows nothing about any language, and it adds the judge that comes from the base, sets and per-key counts beside plain numbers, deviations with an owner and an expiry, optional signatures, and a report kept as evidence.

Noback comes from [RiftSeed](https://riftseed.com), where AI agents write the code and a person signs every release.

MIT licence.
