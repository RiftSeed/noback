# Safetywire specification, v0.1

Safetywire stops a change when a measured property of a repository gets worse.
Every requirement below has an identifier. Every identifier is named by at least
one test, and Safetywire checks that on its own repository.

## Terms

- **Wire**: a named measurement plus the direction in which it may move.
- **Value**: what a measurement returns. One of three shapes: `number`, `set`, `counts`.
- **Lock**: the value a wire is held to, stored in `safetywire.lock.json`.
- **Judge**: everything that decides the verdict: `safetywire.json`, the lock,
  the deviation records and the files matched by `judge` globs.
- **Loosening**: any change that makes the judge weaker.
- **Deviation**: a record that a person accepted one loosening, with a reason.

## Files

`safetywire.json` (written by people):

```json
{
  "version": 1,
  "judge": ["scripts/measure/**"],
  "approval": { "mode": "record" },
  "wires": {
    "suppressions": {
      "type": "counts",
      "better": "lower",
      "match": { "pattern": "eslint-disable|@ts-ignore|@ts-expect-error", "in": ["src/**"] },
      "why": "A suppression hides a problem instead of fixing it.",
      "refs": ["REQ-7"]
    },
    "page-weight-kb": {
      "type": "number",
      "better": "lower",
      "run": "node scripts/measure/page-weight.mjs",
      "why": "Heavier pages load slowly on phones."
    },
    "tests": {
      "type": "set",
      "better": "higher",
      "run": "node scripts/measure/list-tests.mjs",
      "why": "A test may be added, never silently removed."
    }
  }
}
```

`safetywire.lock.json` (written by the tool): `{ "version": 1, "wires": { "<name>": <value> } }`.
`.safetywire/deviations/*.json` (written by `deviate`, never edited afterwards).

## Requirements

### Values and order

- **SW-01** A `number` wire parses the trimmed stdout of its measure as exactly one finite number. Anything else is a measure error.
- **SW-02** A `set` wire takes the non-empty trimmed lines of stdout, without duplicates, sorted.
- **SW-03** A `counts` wire accepts either a JSON object of non-negative integers, or lines in `uniq -c` form (`<count> <key>`). Keys with count 0 are dropped.
- **SW-04** Order. `number`: with `better: lower` a value holds when it is ≤ the lock; with `higher`, ≥. `counts`: the same rule for every key, a missing key counting as 0. `set`: with `lower` the value must be a subset of the lock; with `higher`, a superset.
- **SW-05** A broken wire reports exactly what got worse: the two numbers; or each key with its two counts; or the items added or removed. At most 20 entries are printed and the total is always stated.

### Measures

- **SW-06** `run` executes a shell command from the repository root and parses its stdout. A non-zero exit status or a timeout (default 300 s, `timeout` in seconds per wire) is a measure error.
- **SW-07** `match` needs no shell: it counts the matches of a regular expression in the files tracked by git whose path matches one of the `in` globs (`**`, `*`, `?`). On a `counts` wire it yields one count per file; on a `number` wire, the total. No file is skipped because of its content: every matching file is read as bytes and searched, NUL bytes included. Glob wildcards match any character of a path, line separators included. The search runs in a child process under the wire's `timeout`; a timeout is a measure error.
- **SW-31** `match` and symbolic links. A tracked link to a regular file inside the repository is read through and counted under the link's path. A link to a directory, a broken link, or a link that resolves outside the repository is a measure error.
- **SW-08** A wire has exactly one of `run` or `match`.

### Fail closed

- **SW-09** Exit status: 0 when every wire holds, 1 when a wire is broken or a loosening is not covered, 2 for any error (invalid configuration, measure error, missing lock entry, git failure). An error never counts as a pass.
- **SW-10** The configuration is strict: an unknown field at any level, a missing `why`, or an unknown `type`, `better` or `mode` is an error. A configuration with no wires is an error. A typo cannot switch a wire off.

### Commands

- **SW-11** `check` measures every wire and compares it with the lock. A value better than the lock passes and is reported as improved.
- **SW-12** `tighten` sets the lock of every wire that is no worse than its lock to the measured value. It never loosens: a wire that is worse is left untouched and the command exits 1. A wire with no lock entry is locked at its measured value.
- **SW-13** The lock file is deterministic: sorted keys, sorted sets, two-space indentation, final newline. Running `tighten` twice yields identical bytes.
- **SW-14** `init` writes a starter `safetywire.json` with two `match` wires (suppressions and skipped tests), then locks them. It refuses to overwrite an existing file.

### The judge comes from the base

- **SW-15** `check --base <ref>` reads the configuration, the lock and the deviations from the merge base of `HEAD` and `<ref>`, through git. The working tree is only measured. Under GitHub Actions, when `GITHUB_BASE_REF` is set and `--base` is absent, the base is `origin/$GITHUB_BASE_REF`. When a file is read from the base, only "this path does not exist at that commit" counts as absent; any other git failure is an error.
- **SW-32** A change may not judge itself in CI. When the environment variable `CI` is set to anything but an empty string or `false`, `check` exits 2 if no base is given or if the base resolves to the same commit as `HEAD`, unless `--no-base` is passed. Whenever the judge is the working tree, the first line of the output and the report field `judge` say so.
- **SW-16** A wire that exists only in the working tree is judged by the working tree's configuration and lock: adding a wire is always allowed.
- **SW-17** With a base, these are loosenings: a wire removed; a wire whose `type`, `better`, `run`, `match` or `timeout` changed; a lock entry weaker than the base's; a changed, added or deleted file matched by the base's `judge` globs; a change to `approval` or `judge`. Each uncovered loosening is printed and the exit status is 1. A wire that exists in the base configuration but has no entry in the base lock is an error.
- **SW-18** Deviation records are append-only: with a base, a record that exists in the base and is changed or deleted in the working tree is an uncovered loosening that no deviation can cover.

### Deviations

- **SW-19** `deviate <wire> --why <text>` measures the wire, writes a record `{ id, covers, wire, from, to, why, refs, by, at, until }` named `<id>.json` and sets the lock to the measured value. `--why` is mandatory and must be at least 10 characters. `by` is the git identity; `at` is an ISO timestamp. Optional: `--until YYYY-MM-DD`, `--refs a,b`.
- **SW-20** `deviate --judge --base <ref> --why <text>` writes one record covering every loosening of the judge that is not a lock entry (`covers` lists them, for example `judge:scripts/measure/x.mjs`, `wire-removed:tests`, `wire-changed:page-weight-kb`, `approval`). `--until` is not accepted with `--judge`.
- **SW-21** A loosening is covered when a record that is new in the working tree lists it in `covers` (`lock:<wire>` for a lock entry) and satisfies the base's approval mode.
- **SW-33** A record covers exactly what was accepted. Each entry of `covers` is `{ item, digest }`, where `digest` is the SHA-256 of the accepted content in canonical form: the lock value for `lock:<wire>`; the file's bytes for `judge:<path>`; the wire's `type`, `better`, `run`, `match` and `timeout` for `wire-changed:<wire>`; the `approval` object; the `judge` array; and the literal `absent` for a removed wire or a deleted file. At check time the digest is recomputed from the working tree, and an entry whose digest differs covers nothing.
- **SW-34** A record cannot be reused. A record whose `id` differs from its file name, or whose `id` already exists in the base, covers nothing, and the output names it as invalid.
- **SW-22** A deviation with `until` in the past whose wire is still worse than `from` breaks that wire, and the message names the record and the value to return to. The current date can be set with `SAFETYWIRE_TODAY` (tests).
- **SW-23** Approval mode `signed`: `approval` is `{ "mode": "signed", "signers": "<path>" }`, where the path is an OpenSSH `allowed_signers` file read from the base. A record satisfies it only with a sibling `<record>.sig` that `ssh-keygen -Y verify` accepts for namespace `safetywire` and for the principal in the record's `by` email. `deviate --sign --key <private key>` produces it. Mode `record` needs no signature.

### Evidence

- **SW-24** `--report <file>` writes JSON with `schema: "safetywire.report/1"`, tool version, timestamp, head commit, base commit, whether the tree is dirty, and for every wire its type, direction, reason, references, verdict, lock, measured value and difference; plus loosenings, deviations in force and the exit status. Key order is stable.
- **SW-25** When `GITHUB_STEP_SUMMARY` is set, `check` appends a Markdown table of the wires to it, and prints one `::error` line per broken wire.
- **SW-26** `--json` prints the report to stdout and nothing else.

### The tool itself

- **SW-27** No runtime dependencies: `dependencies`, `optionalDependencies`, `peerDependencies` and `bundledDependencies` in `package.json` are empty or absent.
- **SW-28** No network: the source imports no `http`, `https`, `http2`, `net`, `dgram`, `tls` or `dns` module, never calls `fetch`, and contains no dynamic `import(`, `eval(` or `new Function`.
- **SW-29** Traceability: every `SW-nn` identifier in this file appears in the title of at least one test.
- **SW-30** Safetywire holds its own repository to SW-27, SW-28 and SW-29 with wires in its own `safetywire.json`. Its test list and the list of requirement identifiers in this file may only grow. Its CI runs the copy of the tool taken from the base commit, never the copy under review.

## What Safetywire cannot guarantee

- It must be run from a copy the change cannot edit: a released version, or the base commit. A tool run from the tree under review can be rewritten by that tree.
- It measures only what the globs and commands cover. Code moved outside a glob is no longer measured; prefer broad globs.
- It cannot tell a real test from an empty one. That is what review is for.
- It cannot stop someone who can edit the CI workflow from removing the check. Protect workflows with branch rules and required checks.
- In mode `record` it cannot tell a person from an agent using that person's credentials. Mode `signed` moves the decision to a key; keep that key where an agent cannot use it (a passphrase, a hardware key).
- It does not judge whether a measure is meaningful. A wire is only as good as its command.
- A measure that varies between runs will produce false alarms. Wire only what is deterministic.
