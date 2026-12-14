# Changelog

## 0.1.0

The first release.

- Ratchets of three shapes: `number`, `counts`, `set`, each with the one direction it may move.
- Two kinds of measure: `match`, a built-in text search that runs no code of the change, and `run`, any command that prints a value.
- `check --base <ref>` reads the rules, the lock and the deviation records from the base commit, so a change cannot edit its own judge.
- `deviate` records a decision to accept a worse value: who, when, from, to, why, until when. Records are append-only and can require an SSH signature.
- `tighten` moves the lock to what is measured now and never loosens it.
- A file that is renamed, merged into another, or split into new ones is not a slip.
- A tracked link to a directory and a submodule are named and not searched.
- A JSON report of every check, a GitHub step summary and annotations, and a composite GitHub action.
- Fails closed: any error exits with status 2.
- Forty numbered requirements in [SPEC.md](SPEC.md), each named by a test. The ways around it that reviews found are listed in [ATTACKS.md](ATTACKS.md).
