# Records in detail

The README says what a record is and how to write one. This page has the rules of end dates, and what to do when a record no longer fits its change.

## End dates

`noback deviate <ratchet> --why "..." --until YYYY-MM-DD` writes a record with an end date: the debt is tracked instead of forgotten.

- The day after the date, the whole value is due back to where the record started. If another decision was taken on the same ratchet in the meantime, the check asks about it again on that day.
- The same command answers, once the date has passed. It writes a renewal: a record that names the one it takes the place of, and a decision like the first. With `--until` it sets a new date; without it, the value is accepted for good.
- A renewal moves the date and never the value: when it lapses, what the first record asked back is still due. No other decision on the same ratchet moves a deadline.
- When the date has passed, the message lists what the record owes, and apart what a record still in force covers, which is due on that day too; then the exact step that pays it back and the exact command that renews it.
- A lapsed deadline stops the push to the base branch, and a pull request that changes that ratchet: its value, its lock entry, its rule, or a record on it. Any other pull request passes, with a warning that names who wrote the record and the command that renews it, so that unrelated work is not held hostage while the debt stays visible. The event comes from `--event`, or `GITHUB_EVENT_NAME` in the action; with none, or one this version does not know, the check is as strict as on a push.
- Several ratchets that one honest change makes worse (a feature removed with its tests) take one command: `noback deviate tests assertions --why "..."` writes one record for each, with the same reason.
- A date needs a debt. On a per-file count it is judged by the total, so a step that only moves findings from one file to another is recorded without `--until`. To keep a date on new findings while another file was cleaned, land the cleanup first, with `noback tighten`, in a change of its own.

## Records that are refused

Records are append-only: a change that edits or deletes one fails. So does a change that brings a record that is not valid: one with an end date whose values are not the ones its lock entry replaced and accepted, or on which nothing would be due back, a renewal that is not the step the change takes, a copy, one dated in the future, one without the signature the repository asks for. The output names it with the reason. A new record that covers nothing fails the check too: a record can never be removed once it is merged, so one that does nothing is deleted before.

## A record that no longer fits its change

A record that no longer fits its own change (a `tighten` after a `deviate` on the same ratchet, or a deviation whose date passed before the change was merged) is named by the check, with the steps: delete it, take the lock of the base again (`git checkout <base> -- noback.lock.json`), run `noback deviate` once. The lock is one file, so taking it from the base takes back every ratchet: delete the other records of the same change on a ratchet too, run `noback deviate` once for each ratchet they covered, with the same `--until` if it had one, and run `noback tighten` again if the change had tightened.
