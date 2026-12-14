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
- **Deviation**: a record that one loosening was accepted, with a reason and the name of who wrote it. Who that may be is set by `approval` and by the rules of the repository (NB-23, and the last section).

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

The report of a check is described by `schema/noback.report.1.json`, a JSON Schema.

## Requirements

### Values and order

- **NB-01** A `number` ratchet parses the trimmed stdout of its measure as exactly one finite number. Anything else is a measure error.
- **NB-02** A `set` ratchet takes the non-empty trimmed lines of stdout, without duplicates, sorted.
- **NB-03** A `counts` ratchet accepts either a JSON object of non-negative integers, or lines in `uniq -c` form (`<count> <key>`). Keys with count 0 are dropped.
- **NB-04** Order. `number`: with `better: lower` a value holds when it is ≤ the lock; with `higher`, ≥. `counts`: the same rule for every key, a missing key counting as 0. `set`: with `lower` the value must be a subset of the lock; with `higher`, a superset.
- **NB-05** A slipped ratchet reports exactly what got worse: the two numbers; or each key with its two counts; or the items added or removed. At most 20 entries are printed, and the total is stated whenever more than one entry is worse.

### Measures

- **NB-06** `run` executes a shell command from the repository root and parses its stdout. A non-zero exit status or a timeout is a measure error. `timeout` is a whole number of seconds from 1 to 3600 per ratchet, 300 when absent; any other value is a configuration error. The shell is the system's: `sh` on Linux and macOS, `cmd.exe` on Windows; a command such as `node scripts/measure/x.mjs` runs the same on all three. A command that prints nothing yields an empty set or no counts; where the lock held something, the output says so in a note, since a command that broke without a failing status looks the same.
- **NB-07** `match` needs no shell: it counts the matches of a regular expression in the files tracked by git whose path matches one of the `in` globs (`**`, `*`, `?`) and none of those that start with `!`. A glob after `!` leaves out the files it matches, wherever it stands in the list; a list with only such globs is a configuration error. Each glob without `!` must reach at least one tracked file: one that reaches none, among others that do, is a measure error that names it. `noback.json`, `noback.lock.json` and the files under `.noback/` are never searched, whatever the globs say: a reason written in a record names the very thing a ratchet counts. On a `counts` ratchet it yields one count per file; on a `number` ratchet, the total. The pattern is a JavaScript regular expression used with the flags `g` and `m`: `^` and `$` match at line boundaries. A pattern that matches the empty text is a configuration error: it would count positions, not findings. No file is skipped because of its content, its encoding or its name: every matching file is read as bytes and searched as UTF-8; a file that contains a NUL byte or starts with a UTF-16 byte order mark is searched again as UTF-16 and as UTF-32 in both byte orders and once more with its NUL bytes removed, and the count is the highest among these readings. A byte order mark is not part of the first line. A file name that is not valid UTF-8 is opened by its bytes and shown with the invalid bytes escaped. Glob wildcards match any character of a path, line separators included, and matching a path against a glob takes time proportional to the product of their lengths, whatever the glob; `?` matches one character, not one code unit. The search runs in a child process under the ratchet's `timeout`; a timeout is a measure error. A `match` whose globs reach no file is a measure error. A submodule is not searched, and the output names each one a glob reached.
- **NB-31** `match` and symbolic links. A tracked link to a regular file inside the repository is read through and counted under the link's path. A tracked link to a directory inside the repository is named in the output and in the report, not searched, and not counted as a file: git tracks the files behind it under their own paths, and there the globs reach them or not. A broken link, or a link that resolves outside the repository, is a measure error, and the message says how to leave it out.
- **NB-08** A ratchet has exactly one of `run` or `match`.

### Fail closed

- **NB-09** Exit status: 0 when every ratchet holds, 1 when a ratchet has slipped or a loosening is not covered, 2 for any error (invalid configuration, measure error, missing lock entry, git failure). An error never counts as a pass.
- **NB-10** The configuration is strict: an unknown field at any level, a missing `why`, or an unknown `type`, `better` or `mode` is an error. A configuration with no ratchets is an error. A ratchet name has 1 to 64 characters from `A-Z a-z 0-9 . _ -`; `why` and `refs` contain no control character. A typo cannot switch a ratchet off. A byte order mark in front of a JSON file is not part of it.

### Commands

- **NB-11** `check` measures every ratchet and compares it with the lock. A value better than the lock passes and is reported as improved. Counts with the same total under other keys pass and are not called improved: the output says so and names `tighten`.
- **NB-12** `tighten` sets the lock of every ratchet that is no worse than its lock to the measured value. It never loosens: a ratchet that is worse is left untouched and the command exits 1. A ratchet with no lock entry is locked at its measured value.
- **NB-13** The lock file is deterministic: sorted keys, sorted sets, two-space indentation, final newline. Running `tighten` twice yields identical bytes. A lock that holds the markers of a merge conflict is an error that says which file to take and to run `tighten`.
- **NB-14** `init` writes a starter `noback.json` with three `match` ratchets, then locks them: `suppressions` (comments that silence a linter, a type checker or a compiler warning; counts per file, lower), `skipped-tests` (tests switched off or marked todo; counts per file, lower) and `tests` (test declarations at the start of a line; one number, higher). They watch every tracked file but vendored code (`node_modules`, `vendor`, `third_party`), minified files and source maps, lock files of package managers, prose (`.md`, `.mdx`, `.rst`, `.txt`) and `noback.json` itself. They are text searches for the common spellings in JavaScript, TypeScript, Python, Go, Rust, Java and Ruby, to be adjusted to the project. It refuses to overwrite an existing file. It measures before it writes: when a measure fails, no file is left behind.

### The judge comes from the base

- **NB-15** `check --base <ref>` reads the configuration, the lock and the deviations from the commit that `<ref>` names, through git. A full SHA is that commit and a name that starts with `refs/` is that ref, whatever else is named like them. A name that exists as more than one of a branch, a remote branch and a tag is ambiguous and is an error, and so is a name of hexadecimal characters that is also a branch or a tag: it could be a short commit id, and the message names the two ways to say which. The working tree is only measured. That commit must be an ancestor of `HEAD`: a branch that is behind its base is an error, and the message says to merge the base first, or to pass the commit the branch now starts from when its history was rewritten. Under GitHub Actions, when `GITHUB_BASE_REF` is set and `--base` is absent, the base is exactly `refs/remotes/origin/$GITHUB_BASE_REF`. When a file is read from the base, only "this path does not exist at that commit" counts as absent; any other git failure is an error.
- **NB-32** A change may not judge itself in CI. When the environment variable `CI` is set to anything but an empty string or `false`, `check` exits 2 if no base is given or if the base resolves to the same commit as `HEAD`, unless `--no-base` is passed. Whenever the judge is the working tree, which includes a base commit that has no `noback.json`, the first line of the output and the report field `judge` say so.
- **NB-16** A ratchet that exists only in the working tree is judged by the working tree's configuration and lock: adding a ratchet is always allowed.
- **NB-38** The measures of the base run first, in a tree no measure of the change has touched: with a base, every ratchet of the base configuration is measured before any ratchet that exists only in the change. In CI (NB-32) `check` exits 2 when a tracked file differs from `HEAD` before the first measure, and in every mode it exits 2 when a tracked file changed while a measure ran: this is checked after every measure, and the error names the ratchet.
- **NB-39** Moved files. On a `counts` ratchet measured with `match` a key is a file, and a key of the lock that git no longer tracks belongs to a deleted file. A tracked file that is only missing from the working tree (a sparse checkout, a removal that is not staged) is not deleted. With `better: lower` the ratchet holds when the rises of all keys add up to no more than what the deleted files held; otherwise every rise is reported as in NB-05, with both sums. With `better: higher` the loss of a deleted file is no slip when the files that still exist rose by at least as much. A file that was cleaned and still exists frees nothing. The same rule compares the lock of a change with the lock of the base (NB-17), a value with a lapsed deviation (NB-22), and decides what `tighten` accepts (NB-12). So a file can be renamed, merged into another, or split into new files without a record, and the total cannot get worse; a part moved out of a file that stays is a rise in the file that receives it. A lapsed deviation is stricter: a file it let get worse comes back to where it was for as long as that file exists, and only the files already gone when the record was written free their counts; when one of the files it accepted is gone, the rule above applies. The output, the step summary and the report state how much moved; the report carries `moved` only on a ratchet where something did. Both sums are taken against the lock, not against the base. A `counts` ratchet measured with `run` has no such rule: its keys are not known to be files.
- **NB-40** Messages name the next step. A slipped ratchet and an uncovered loosening say how to undo the change and how a decision is recorded, and that an AI agent asks the person first. Outside a git repository the error says so. `init` in a repository where git tracks no file says to add files first; after it writes, it prints each starter ratchet with its value and the next step. `tighten` prints `tightened` with the old and the new value only for a lock that changed, and `unchanged` otherwise. An unknown command and an unknown ratchet list the valid ones. A base that names no commit is reported by its name. `deviate` ends with what to commit. `check` shows every deviation that has an end date and has not lapsed, with its ratchet and its reason. A lapsed deviation on counts or on a set lists only what is still worse than the value it started from. A count is said to be in files only for a `match` ratchet, in keys otherwise. `--help` states what each command does, the exit statuses and the two files.
- **NB-41** `check --tight` also exits 1 when the lock of the change does not state exactly what is measured, for any ratchet that did not slip, and names `tighten` as the fix. Without it a value better than the lock is slack: a test added without the lock can be removed later, and a count that went down can come back up. With it, on every change, what is added is held from that change on.
- **NB-17** With a base, these are loosenings: a ratchet removed; a ratchet whose `type`, `better`, `run`, `match` or `timeout` changed; a lock entry weaker than the base's; a changed, added or deleted file matched by the base's `judge` globs, whatever the edit, since Noback cannot tell a stricter measure from a weaker one; a glob removed from `judge`; a change to `approval`, except from mode `record` to mode `signed`; in mode `signed`, any change to the signers file. What makes the judge stricter is no loosening: a glob added to `judge`, and a list of signers where anyone could write a record. A glob the change adds and a signers file it sets must reach a tracked file of the change, or the check is an error. Each uncovered loosening is printed and the exit status is 1. A ratchet that exists in the base configuration but has no entry in the base lock is an error. A `judge` glob that reaches no tracked file in the tree that holds the judge is an error: a typo cannot switch the judge off.
- **NB-18** Deviation records are append-only: with a base, a record that exists in the base and is changed or deleted in the working tree is an uncovered loosening that no deviation can cover. Records, their signatures and judge files are compared, digested and verified as git stores them, not as a checkout wrote them: a checkout that converts line endings (the default of Git for Windows) alters nothing.

### Deviations

- **NB-19** `deviate <ratchet> --why <text>` measures the ratchet, writes a record `{ version, id, repo, covers, ratchet, from, to, why, refs, by, at, until }` named `<id>.json` and sets the lock to the measured value. `version` is the format of the record, 1; a record without the field is format 1, and a record of any other format is an error. `--why` is mandatory and must be at least 10 characters. `by` is the git identity; `at` is an ISO timestamp. Optional: `--until YYYY-MM-DD`, `--refs a,b`. With `--until`, `from` and `to` are the lock and the measured value, whole, because the old value is due back; without it, on counts and sets they keep only the keys and items that differ. `deviate` writes nothing and exits 2 when there is nothing to accept (the value is not worse than its lock and no lapsed deviation holds it back), when `--until` is in the past, and before the first commit.
- **NB-20** `deviate --judge --base <ref> --why <text>` writes one record covering every loosening of the judge that is not a lock entry (`covers` lists them, for example `judge:scripts/measure/x.mjs`, `ratchet-removed:tests`, `ratchet-changed:page-weight-kb`, `approval`). `--until` is not accepted with `--judge`.
- **NB-21** A loosening is covered when a record that is new in the working tree lists it in `covers` (`lock:<ratchet>` for a lock entry) and satisfies the base's approval mode, or when several such records lead from what the base holds to what the working tree holds, each starting where the one before ended (a decision taken more than once in one change). A covered loosening passes, and it is never silent: the output, the step summary and the report (`decisions`) name each such record with its author and its reason, and under GitHub Actions a `::warning` annotation asks for a review.
- **NB-33** A record covers exactly what was accepted. Each entry of `covers` is `{ item, was, digest }`: `was` is the SHA-256 of the content the decision replaced and `digest` the SHA-256 of the accepted content, both in canonical form (JSON without white space, object keys sorted the way JavaScript lists them: whole-number keys first in numeric order, then the others by UTF-16 code unit; sets sorted): the lock value for `lock:<ratchet>`; the file's bytes for `judge:<path>`; the ratchet's `type`, `better`, `run`, `match` and `timeout` for `ratchet-changed:<ratchet>`; the `approval` object; the `judge` array; and the literal `absent` for a removed ratchet or a deleted file. At check time `was` is recomputed from the base and `digest` from the working tree, and an entry where either differs covers nothing: a decision to go from one value to another is no decision about any other pair.
- **NB-34** A record cannot be reused. A record whose `id` differs from its file name, or whose `id` already exists in the base, covers nothing, and the output names it as invalid.
- **NB-35** A record belongs to one repository. `repo` is the SHA of a first commit of the repository where the decision was taken (the lowest one when there are several). A record covers something only when its `repo` is a first commit of the base: history added by the change cannot make a foreign record valid. Otherwise it covers nothing and the output names it as invalid. A shallow clone has no reliable first commit: reading it there is an error.
- **NB-22** A deviation with `until` in the past whose ratchet is still worse than `from` makes that ratchet slip, and the message names the record and the value to return to. A later record on the same ratchet that is in force takes its place: `deviate` on such a ratchet writes a renewal, which starts from the value the lapsed record started from, and when the renewal lapses that value is due again. A renewal counts only if it is in the base or passes every check of a new record, and it is shown as a decision of the change (NB-21). The current date can be set with `NOBACK_TODAY` (tests).
- **NB-23** Approval mode `signed`: `approval` is `{ "mode": "signed", "signers": "<path>" }`, where the path is an OpenSSH `allowed_signers` file read from the base. A record satisfies it only with a sibling `<record>.sig` that `ssh-keygen -Y verify` accepts for namespace `noback` and for the principal in the record's `by` email. `deviate --sign --key <private key>` produces it, and without `--sign` it writes nothing and says so. The signers file is part of the judge without being listed: a change to it is a loosening, which only a key already in the base can accept. A new record without a valid signature is named as invalid with the command that signs it. Mode `record` needs no signature: there a record makes a loosening visible, and who may write one is decided by the rules of the repository.

### Evidence

- **NB-24** `--report <file>` writes JSON with `schema: "noback.report/1"`, tool version, timestamp, head commit, base commit, whether the tree is dirty, and for every ratchet its type, direction, reason, references, verdict, lock, measured value and difference; plus loosenings (each with the records that cover it), the deviations in force (those of the base and the new ones that passed every check), the decisions of this change (NB-21), the ratchets whose lock is behind (NB-41), the records that cover nothing, the date used for expiries with its source (the clock or `NOBACK_TODAY`) and the exit status. `dirty` is true when `git status --porcelain` prints anything: a tracked file differs from `HEAD`, or an untracked file that is not ignored exists. Key order is stable. `schema/noback.report.1.json` is a JSON Schema of the report; within `/1` fields may be added, and none is removed or changes meaning.
- **NB-25** When `GITHUB_STEP_SUMMARY` is set, `check` appends a Markdown table of the ratchets to it, and prints one `::error` line per slipped ratchet and one `::warning` line per decision of the change.
- **NB-36** Text that comes from the repository (names, keys, items, file paths, reasons, references) cannot forge output. Control, format and unassigned characters and line separators are printed escaped (`\n`, `\x1b`, `\u202e`) in the terminal output, in `::error` lines and in the step summary. Such text never starts a line with `::` after the indentation: a leading colon is escaped. In the step summary every character of such text outside letters, digits, space and `. _ / -` is written as a numeric character reference, so that neither Markdown nor a link can come out of it.
- **NB-26** `--json` prints the report to stdout and nothing else.

### The tool itself

- **NB-27** No runtime dependencies: `dependencies`, `optionalDependencies`, `peerDependencies` and `bundledDependencies` in `package.json` are empty or absent.
- **NB-28** No network and no code built at run time. This is a lint against accidents, not a sandbox: the files under `src/` and `bin/` contain no module specifier `http`, `https`, `http2`, `net`, `dgram`, `tls` or `dns` in any quote style, no module specifier `vm`, and none of the words `fetch`, `eval`, `Function`, `globalThis`, `require`, `getBuiltinModule`, `binding`, `Reflect`, nor `import` followed by `(`.
- **NB-29** Traceability: every `NB-nn` identifier in this file starts the title of at least one test. The titles are those the test files register when they are loaded: a test that is commented out, skipped or marked todo does not count. One title is one line: a line break inside a title is escaped.
- **NB-30** Noback holds its own repository to NB-27, NB-28 and NB-29 with ratchets in its own `noback.json`. Its test list and the list of requirement identifiers in this file may only grow. The entry file of its tests is part of its judge. Its CI runs the copy of the tool taken from the base commit, and runs it before any step that executes code of the change. Only the first push of a branch, which has no base, runs the copy under review.
- **NB-37** The repository is a composite GitHub Action (`action.yml`): it runs `check` from the action's own copy of the tool, with the base commit of the pull request, of the merge group, or the commit before the push as `--base`, and an optional report path. A push that creates a branch has no commit before it: the action then runs `check --no-base` and says so in a notice.

## What Noback cannot guarantee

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
- In mode `record`, the default, anyone who can commit can write a record, an AI agent included: the tool prints the command. What that mode guarantees is that a loosening cannot be silent: it is a file in the change, named in the output and in an annotation. That a person decides is guaranteed only by a rule outside the record: a required review on `.noback/` and `noback.lock.json` (code owners), or mode `signed` with a key an agent cannot use (a passphrase, a hardware key).
- Without `--tight`, whatever is better than the lock is not held yet. A test added and never locked can be removed without a stop.
- A `set` knows items by name. A test that is renamed is one item removed and one added: it needs a record, or the rename and the lock go in the same reviewed change.
- The starter ratchets are text searches. They see a spelling, not what the code does: a test body emptied, an option object that skips a test, a lint rule switched off in a configuration file or a threshold lowered there are not seen. List such files under `judge`, and measure with `run` what a search cannot see.
- A file git does not track is not measured: `git add` comes before the check.
- It does not judge whether a measure is meaningful. A ratchet is only as good as its command.
- A measure that varies between runs will produce false alarms. Ratchet only what is deterministic.
