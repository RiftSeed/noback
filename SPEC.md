# Noback specification, v0.1

Noback stops a change when a measured property of a repository gets worse.
Every requirement below has an identifier. Every identifier is named by at least
one test, and Noback checks that on its own repository.

## Terms

- **Ratchet**: a named measurement plus the direction in which it may move.
- **Value**: what a measurement returns. One of three shapes: `number`, `set`, `counts`.
- **Lock**: the value a ratchet is held to, stored in `noback.lock.json`.
- **Judge**: everything that decides the verdict: `noback.json`, the lock,
  the deviation records and the files matched by `judge` globs.
- **Loosening**: any change that makes the judge weaker.
- **Deviation**: a record that a person accepted one loosening, with a reason.

## Files

`noback.json` (written by people):

```json
{
  "version": 1,
  "judge": ["scripts/measure/**"],
  "approval": { "mode": "record" },
  "ratchets": {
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

`noback.lock.json` (written by the tool): `{ "ratchets": { "<name>": <value> }, "version": 1 }`, keys sorted.
`.noback/deviations/*.json` (written by `deviate`, never edited afterwards).

## Requirements

### Values and order

- **NB-01** A `number` ratchet parses the trimmed stdout of its measure as exactly one finite number. Anything else is a measure error.
- **NB-02** A `set` ratchet takes the non-empty trimmed lines of stdout, without duplicates, sorted.
- **NB-03** A `counts` ratchet accepts either a JSON object of non-negative integers, or lines in `uniq -c` form (`<count> <key>`). Keys with count 0 are dropped.
- **NB-04** Order. `number`: with `better: lower` a value holds when it is ≤ the lock; with `higher`, ≥. `counts`: the same rule for every key, a missing key counting as 0. `set`: with `lower` the value must be a subset of the lock; with `higher`, a superset.
- **NB-05** A slipped ratchet reports exactly what got worse: the two numbers; or each key with its two counts; or the items added or removed. At most 20 entries are printed, and the total is stated whenever more than one entry is worse.

### Measures

- **NB-06** `run` executes a shell command from the repository root and parses its stdout. A non-zero exit status or a timeout (default 300 s, `timeout` in seconds per ratchet) is a measure error.
- **NB-07** `match` needs no shell: it counts the matches of a regular expression in the files tracked by git whose path matches one of the `in` globs (`**`, `*`, `?`). On a `counts` ratchet it yields one count per file; on a `number` ratchet, the total. No file is skipped because of its content or its encoding: every matching file is read as bytes and searched as UTF-8; a file that contains a NUL byte is searched as UTF-16 too, in both byte orders, and the matches add up. Glob wildcards match any character of a path, line separators included, and matching a path against a glob takes time proportional to the product of their lengths, whatever the glob. The search runs in a child process under the ratchet's `timeout`; a timeout is a measure error. A `match` whose globs reach no file is a measure error. A submodule is not searched, and the output names each one a glob reached.
- **NB-31** `match` and symbolic links. A tracked link to a regular file inside the repository is read through and counted under the link's path. A link to a directory, a broken link, or a link that resolves outside the repository is a measure error.
- **NB-08** A ratchet has exactly one of `run` or `match`.

### Fail closed

- **NB-09** Exit status: 0 when every ratchet holds, 1 when a ratchet has slipped or a loosening is not covered, 2 for any error (invalid configuration, measure error, missing lock entry, git failure). An error never counts as a pass.
- **NB-10** The configuration is strict: an unknown field at any level, a missing `why`, or an unknown `type`, `better` or `mode` is an error. A configuration with no ratchets is an error. A ratchet name has 1 to 64 characters from `A-Z a-z 0-9 . _ -`; `why` and `refs` contain no control character. A typo cannot switch a ratchet off.

### Commands

- **NB-11** `check` measures every ratchet and compares it with the lock. A value better than the lock passes and is reported as improved.
- **NB-12** `tighten` sets the lock of every ratchet that is no worse than its lock to the measured value. It never loosens: a ratchet that is worse is left untouched and the command exits 1. A ratchet with no lock entry is locked at its measured value.
- **NB-13** The lock file is deterministic: sorted keys, sorted sets, two-space indentation, final newline. Running `tighten` twice yields identical bytes.
- **NB-14** `init` writes a starter `noback.json` with two `match` ratchets (suppressions, `@ts-nocheck` included, and skipped tests), then locks them. It refuses to overwrite an existing file. It measures before it writes: when a measure fails, no file is left behind.

### The judge comes from the base

- **NB-15** `check --base <ref>` reads the configuration, the lock and the deviations from the commit that `<ref>` names, through git. The working tree is only measured. That commit must be an ancestor of `HEAD`: a branch that is behind its base is an error, and the message says to merge the base first. Under GitHub Actions, when `GITHUB_BASE_REF` is set and `--base` is absent, the base is `origin/$GITHUB_BASE_REF`. When a file is read from the base, only "this path does not exist at that commit" counts as absent; any other git failure is an error.
- **NB-32** A change may not judge itself in CI. When the environment variable `CI` is set to anything but an empty string or `false`, `check` exits 2 if no base is given or if the base resolves to the same commit as `HEAD`, unless `--no-base` is passed. Whenever the judge is the working tree, which includes a base commit that has no `noback.json`, the first line of the output and the report field `judge` say so.
- **NB-16** A ratchet that exists only in the working tree is judged by the working tree's configuration and lock: adding a ratchet is always allowed.
- **NB-17** With a base, these are loosenings: a ratchet removed; a ratchet whose `type`, `better`, `run`, `match` or `timeout` changed; a lock entry weaker than the base's; a changed, added or deleted file matched by the base's `judge` globs; a change to `approval` or `judge`. Each uncovered loosening is printed and the exit status is 1. A ratchet that exists in the base configuration but has no entry in the base lock is an error.
- **NB-18** Deviation records are append-only: with a base, a record that exists in the base and is changed or deleted in the working tree is an uncovered loosening that no deviation can cover.

### Deviations

- **NB-19** `deviate <ratchet> --why <text>` measures the ratchet, writes a record `{ id, repo, covers, ratchet, from, to, why, refs, by, at, until }` named `<id>.json` and sets the lock to the measured value. `--why` is mandatory and must be at least 10 characters. `by` is the git identity; `at` is an ISO timestamp. Optional: `--until YYYY-MM-DD`, `--refs a,b`.
- **NB-20** `deviate --judge --base <ref> --why <text>` writes one record covering every loosening of the judge that is not a lock entry (`covers` lists them, for example `judge:scripts/measure/x.mjs`, `ratchet-removed:tests`, `ratchet-changed:page-weight-kb`, `approval`). `--until` is not accepted with `--judge`.
- **NB-21** A loosening is covered when a record that is new in the working tree lists it in `covers` (`lock:<ratchet>` for a lock entry) and satisfies the base's approval mode.
- **NB-33** A record covers exactly what was accepted. Each entry of `covers` is `{ item, digest }`, where `digest` is the SHA-256 of the accepted content in canonical form: the lock value for `lock:<ratchet>`; the file's bytes for `judge:<path>`; the ratchet's `type`, `better`, `run`, `match` and `timeout` for `ratchet-changed:<ratchet>`; the `approval` object; the `judge` array; and the literal `absent` for a removed ratchet or a deleted file. At check time the digest is recomputed from the working tree, and an entry whose digest differs covers nothing.
- **NB-34** A record cannot be reused. A record whose `id` differs from its file name, or whose `id` already exists in the base, covers nothing, and the output names it as invalid.
- **NB-35** A record belongs to one repository. `repo` is the identifier of the repository where the decision was taken: the SHA of its first commit (the lowest one when there are several). A record whose `repo` differs from the identifier of the repository being checked covers nothing, and the output names it as invalid. A shallow clone has no reliable first commit: reading the identifier there is an error.
- **NB-22** A deviation with `until` in the past whose ratchet is still worse than `from` makes that ratchet slip, and the message names the record and the value to return to. The current date can be set with `NOBACK_TODAY` (tests).
- **NB-23** Approval mode `signed`: `approval` is `{ "mode": "signed", "signers": "<path>" }`, where the path is an OpenSSH `allowed_signers` file read from the base. A record satisfies it only with a sibling `<record>.sig` that `ssh-keygen -Y verify` accepts for namespace `noback` and for the principal in the record's `by` email. `deviate --sign --key <private key>` produces it. Mode `record` needs no signature.

### Evidence

- **NB-24** `--report <file>` writes JSON with `schema: "noback.report/1"`, tool version, timestamp, head commit, base commit, whether the tree is dirty, and for every ratchet its type, direction, reason, references, verdict, lock, measured value and difference; plus loosenings, deviations in force and the exit status. Key order is stable.
- **NB-25** When `GITHUB_STEP_SUMMARY` is set, `check` appends a Markdown table of the ratchets to it, and prints one `::error` line per slipped ratchet.
- **NB-36** Text that comes from the repository (names, keys, items, file paths, reasons, references) cannot forge output. Control characters, line separators included, are printed escaped (`\n`, `\x1b`) in the terminal output, in `::error` lines and in the step summary; in the step summary Markdown table syntax is escaped as well.
- **NB-26** `--json` prints the report to stdout and nothing else.

### The tool itself

- **NB-27** No runtime dependencies: `dependencies`, `optionalDependencies`, `peerDependencies` and `bundledDependencies` in `package.json` are empty or absent.
- **NB-28** No network and no code built at run time. This is a lint against accidents, not a sandbox: the files under `src/` and `bin/` contain no module specifier `http`, `https`, `http2`, `net`, `dgram`, `tls` or `dns` in any quote style, and none of the words `fetch`, `eval`, `Function`, `globalThis`, `require`, nor `import` followed by `(`.
- **NB-29** Traceability: every `NB-nn` identifier in this file starts the title of at least one test. The titles are those the test runner registers when the test files are loaded: a test that is commented out, skipped or marked todo does not count.
- **NB-30** Noback holds its own repository to NB-27, NB-28 and NB-29 with ratchets in its own `noback.json`. Its test list and the list of requirement identifiers in this file may only grow. Its CI runs the copy of the tool taken from the base commit, never the copy under review.
- **NB-37** The repository is a composite GitHub Action (`action.yml`): it runs `check` from the action's own copy of the tool, with the base commit of the pull request or the commit before the push as `--base`, and an optional report path.

## What Noback cannot guarantee

- It must be run from a copy the change cannot edit: a released version, or the base commit. A tool run from the tree under review can be rewritten by that tree.
- It measures only what the globs and commands cover. Code moved outside a glob is no longer measured; prefer broad globs.
- It cannot tell a real test from an empty one. That is what review is for.
- A record signed for one repository is valid in another that shares its first commit (a fork) and lists the same signer.
- GitHub reports the base of a pull request as it was when the pull request was last updated. A lock tightened on the base branch after that moment judges the next update, not this one.
- It cannot stop someone who can edit the CI workflow from removing the check. Protect workflows with branch rules and required checks.
- In mode `record` it cannot tell a person from an agent using that person's credentials. Mode `signed` moves the decision to a key; keep that key where an agent cannot use it (a passphrase, a hardware key).
- It does not judge whether a measure is meaningful. A ratchet is only as good as its command.
- A measure that varies between runs will produce false alarms. Ratchet only what is deterministic.
