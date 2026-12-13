# Safetywire

**Quality that can only tighten.**

On aircraft, critical bolts are tied with safety wire: a steel wire routed so that a bolt can tighten but cannot back off. Safetywire does the same for a codebase.

## The problem

A coding agent asked to make CI green has more than one way to do it. It can fix the code. It can also delete the failing test, add a suppression comment, or raise the threshold. Each of those changes is small, passes review on a busy day, and leaves the project a little weaker.

People do the same under deadline. The result is a slow drift that nobody decided.

Safetywire turns the things you do not want to get worse into **wires**. A wire is a measurement and the direction it may move. If a change moves it the wrong way, the check fails and says exactly what moved.

## Sixty seconds

```
npx safetywire init      # writes safetywire.json with two starter wires, and locks them
npx safetywire check     # run it in CI on every change
```

```
safetywire: 1 of 3 wires broken

✖ suppressions
    src/cart/total.ts   0 → 1
  why   A suppression hides a problem instead of fixing it.
  refs  REQ-7
  fix   Remove what was added. Loosening a wire is a decision
        for a person: safetywire deviate suppressions --why "..."

✔ tests            212 items, 3 added
✔ page-weight-kb   487 ≤ 500   improved: run safetywire tighten
```

No service, no account, no dependencies. Two files in your repository.

## Three shapes, one rule

A measurement is any command that prints a value, or a built-in pattern match that needs no shell. A value has one of three shapes.

| Shape | Example | "May only tighten" means |
|---|---|---|
| `number` | page weight, build time budget, open TODOs | never above (or never below) the lock |
| `counts` | suppressions per file, lint errors per rule | never above the lock for any key, so a problem cannot be moved to another file |
| `set` | the list of tests, the list of skipped tests | items may only be added (or only removed) |

```json
{
  "version": 1,
  "wires": {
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

Every wire must say `why`. A rule nobody can explain is the first one to be switched off.

The locked values live in `safetywire.lock.json`, written by `safetywire tighten`. It only ever moves a lock in the better direction.

## A change cannot edit its own judge

The obvious way around a check is to change the check. So in CI Safetywire reads its configuration, its lock and its deviation records **from the base branch**, not from the change under review.

```
npx safetywire check --base origin/main
```

The change is still measured. But if it removes a wire, rewrites a measure, weakens a lock or touches a file you listed as part of the judge, that is reported as a **loosening**, and the check fails until a person has accepted it.

## Loosening is a decision, and it leaves a record

Sometimes a number has to get worse: a feature that is worth its weight, a test that tested the wrong thing. Safety-critical standards call this a *deviation*: allowed, as long as someone answers for it.

```
npx safetywire deviate page-weight-kb --why "Offline maps ship in this release" --until 2027-03-01
```

This writes a small record (who, when, from, to, why) next to the code and moves the lock. With `--until`, the old lock comes back on that date: the debt is tracked instead of forgotten. Records are append-only; a change that edits or deletes one fails.

For a stronger guarantee, set approval to `signed`. A deviation then counts only if it carries an SSH signature from a key you listed. Keep that key behind a passphrase or on a hardware token, and no agent can approve its own loosening.

## Evidence

`safetywire check --report run.json` writes what was measured, against which lock, at which commit, with which deviations in force. Keep it as a build artifact and you can show later what was checked and who accepted each exception.

## What Safetywire cannot guarantee

- It cannot stop someone who can edit the CI workflow from removing the check. Protect workflows with branch rules and required checks.
- In the default approval mode it cannot tell a person from an agent using that person's credentials. Use `signed` when that matters.
- It does not judge whether a measure is meaningful. A wire is only as good as its command.
- A measure that varies between runs will raise false alarms. Wire what is deterministic.

Safetywire is not a certified tool and does not make software safe. It keeps the things you chose from getting worse, and it records who decided otherwise.

## Borrowed from safety-critical software

Software for aircraft, cars and industrial machines is built under rules that make every change answerable. Safetywire borrows six of them in a small form.

| Practice | In Safetywire |
|---|---|
| Configuration baseline | The lock file, versioned with the code |
| Traceability | Every wire carries its reason and its references |
| Independence of verification | The judge comes from the base, not from the change |
| Change control by an authority | A loosening needs a deviation, optionally signed |
| Deviation records | Who, when, from, to, why, and until when |
| Verification evidence | A report for every run |

## Held to its own rules

Safetywire's own repository is wired: zero runtime dependencies, no network access, a test list that may only grow, and a specification of numbered requirements where every one is named by a test. See [SPEC.md](SPEC.md) and [safetywire.json](safetywire.json).

## Related work

The idea of a value that may only improve is not new. [betterer](https://github.com/phenomnomnominal/betterer) snapshots test and lint results, ESLint's bulk suppressions freeze existing lint errors, and [imbue-ai/ratchets](https://github.com/imbue-ai/ratchets) applies lint budgets to human and AI developers. Safetywire is narrower in one way and wider in another: it knows nothing about any language, and it adds the judge that comes from the base, sets and per-key counts beside plain numbers, deviations with an owner and an expiry, optional signatures, and a report kept as evidence.

Safetywire comes from the method used at [RiftSeed](https://riftseed.com), where AI agents write the code and a person signs every release.

MIT licence.
