# Merging two branches that both moved the lock

The README has the three commands. This page says what they do, what is not settled yet on GitHub, and the merge driver for one clone.

## What merge-lock --resolve does

`merge-lock --resolve` reads the three versions of the lock that git keeps during a merge, so it works the same after `git merge main` and after `git merge origin/main`. Ratchet by ratchet, and file by file on a per-file count, it keeps the side that moved; where both moved, the less strict of the two. Then it measures, as `tighten` does, and moves the lock to what is measured where that is better. A record of your branch is written again against the lock of the base, with the same reason and end date, and the old file is removed; a record that the merged lock no longer needs is removed. It stages what it wrote. Settle the other conflicts first: it measures the merged files, so it refuses while one is left, and it leaves `noback.json` to you, since the rules of both sides are decisions.

It never takes a value worse than the lock of the base that a record of your branch did not accept. When the merge asks for more than your record accepted, or for a step back that no record covers, the lock keeps the entry of the base, the record goes, and the output names the ratchet and the command `noback deviate`: that is a decision again.

In mode `signed` it cannot sign for you. Before the commit, it prints the command that signs each record it wrote, then `git add .noback`.

## Why every change of the lock is a conflict

Without the line `noback.lock.json merge=binary` in `.gitattributes`, git merges two locks line by line. That is exact when they moved different ratchets, but a record merged beside a tightening of other files of the same ratchet stays bound to the lock it was written against, and the check of the base branch fails on it. With the line, two branches that both moved the lock stop on a conflict, which `merge-lock --resolve` settles.

## On GitHub

The merge button runs no merge driver of your own, and whether it honours `merge=binary` is not confirmed yet. Where it does not, a pull request whose lock merges line by line is merged without the steps of the README. Two settings keep the base branch green: a merge queue, which checks each pull request merged onto the ones before it, or the branch rule that asks for branches to be up to date before merging, so that the merge happens on your branch, with the line in force. On a push, a lock that is only behind what is measured, as two merged tightenings can leave it, is a warning and not a failure; a slip still fails. On a pull request, `--tight` asks only for what the change measures differently from its base.

## A merge driver, for one clone

The driver of the README lets git settle the merges where the two branches moved different ratchets. In a clone, it is two commands:

```
git config merge.noback.driver "npx @riftseed/noback merge-lock %O %A %B"
echo "noback.lock.json merge=noback" >> .git/info/attributes
```

A ratchet that both branches moved still stops on a conflict, for `--resolve`: the driver sees the three locks, not the records. Keep `merge=noback` out of `.gitattributes` itself: in a clone where the driver is not registered, git falls back to a merge line by line.
