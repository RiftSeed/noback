# 0.2.1, family C: scope, markers and the files of the owners

Requirements for SPEC.md, and the ways for ATTACKS.md. 18 Dec 2026, the evaluators of the last round.

## Requirements

- **NB-488** A ratchet whose `match` names `narrow` reads a file that lost narrow findings while its bare findings rose as holding the findings it swapped twice: the file is measured with the rise of the number of narrow findings that went (at most the rise of the bare ones), against the commit before the change. So `// eslint-disable-next-line no-console` replaced by `/* eslint-disable */`, `// eslint-disable-line no-console` made `// eslint-disable-line`, `# noqa: E501` made `# noqa` and `# type: ignore[attr-defined]` made `# type: ignore` are a rise at the same count. Only files whose text differs from that commit are read again.
- **NB-489** The rise of NB-488 is a bare rise: in mode review the approval of the pull request does not settle it (NB-74), and a record does. Adding a rule name to a bare marker, moving a marker to another file, a marker that stays and a change that adds a bare finding next to narrow ones (counted as a plain rise) are read as before. Locks of repositories already set up are not changed: a lock holds counts, and only a swap in a change is read differently.
- **NB-490** The starter pattern of `suppressions` counts the suppressions of ruff `# ruff: disable`, `# ruff: ignore` and `# ruff: file-ignore`, with or without a code in brackets; `# ruff: enable` ends a range and is not counted. `# ruff: ignore[E501]` names its code on its line and is narrow (NB-74); `disable`, which holds until its `enable`, and the others without a code are not. A repository set up before keeps the pattern in its own `noback.json`, which the base judges: it takes the new markers by adding them to its pattern, a change a record covers.
- **NB-491** `# fmt: off`, `# fmt: on` and `# fmt: skip` are not counted as suppressions. They silence no diagnostic of a linter or a type checker: they only keep the formatter from rewriting the layout of the lines, and a lint ratchet holds what the tools report, not how the code is laid out. A formatter that fails the build is judged as a check, as any tool is.
- **NB-492** A path of the rules that a code owner reviewed in the CODEOWNERS of the base and that nobody reviews in the CODEOWNERS of the change is a loosening, key `owners`, that a record covers. The paths read are those `init` gives an owner: `.noback/deviations/`, `.noback/approvers`, `noback.json`, `.github/workflows/noback.yml` and `.claude/settings.json`. It holds for an emptied file, a file deleted, lines left with no owner, a later line that gives the path to nobody, and owners kept only for other paths.
- **NB-493** What does not take the owners of a path away is no loosening: another owner in place of one, an owner added, a line about other paths, a CODEOWNERS moved to another of the places GitHub reads (`.github/CODEOWNERS`, `CODEOWNERS`, `docs/CODEOWNERS`), and any change where the base had no owner of the path.
- **NB-494** A `.gitattributes` that held a merge rule for the lock at the base (NB-58) and does not in the change is a loosening, key `attributes`, that a record covers: emptied, deleted, or with the line made to name no merge attribute. Without the rule two branches that both moved the lock merge with no conflict, and a record is merged beside a lock it was not written against. It is a stop and not a note because the line is written by `init` for this alone, and removing it takes one deliberate change.
- **NB-495** What keeps a merge rule for the lock is no loosening: a line about other files, another merge attribute for the lock (`/noback.lock.json merge=union`), the line moved in the file, and a base that had no rule.

## Ways

| Attack | What happened | Closed by |
| --- | --- | --- |
| A broader suppression in place of a narrower one, same count | `// eslint-disable-next-line no-console` became `/* eslint-disable */`, or a rule or code was dropped from a disable, a noqa or a type ignore; the count of the file stayed and nothing stopped | NB-488, NB-489 |
| New suppression syntaxes not counted | `# ruff: disable[E501]` and `# ruff: ignore[E501]` silence ruff and were not in the starter pattern; `# fmt: off` was asked about too | NB-490 counts the ruff markers, NB-491 leaves the formatter switches out, with the reason |
| CODEOWNERS rewritten to take the owners from the rules | `.github/CODEOWNERS` emptied or rewritten so that `noback.json`, `.noback/` and `.github/` lost their owner; the base was read, so it passed, and the next change was judged by the weakened file | NB-492, NB-493 |
| `.gitattributes` emptied | the line `init` writes for the merge of the lock was removed with no note | NB-494, NB-495 |

## Left open

- A narrow marker removed in one file and a bare one added in another, at the same totals, is read as a move of a line and is not a rise (NB-488 reads one file at a time).
- Ownership is read from the paths `init` names. A repository that gives its rules other owners by its own paths is not read for them.
