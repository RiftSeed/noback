# Noback with coding agents

Noback holds the line in CI: the check reads its rules from the base branch, so a change cannot rewrite what it is judged by, and a step back waits for a person. The guards below act earlier, on the agent's machine. They save a round trip; they decide nothing.

## Claude Code: a PreToolUse hook

[agents/noback-guard.mjs](agents/noback-guard.mjs) is a small Node script with no dependency. Before each call it refuses:

- `Edit`, `Write`, `MultiEdit` and `NotebookEdit` on `.noback/**`, `noback.json`, `noback.lock.json`, every file under `judge` (optional globs included), the signers and approvers files, the hook itself and `.claude/settings.json`;
- a `Bash` command that runs `noback deviate`, or that writes, moves or removes one of those files (`>`, `sed -i`, `rm`, `mv`, `cp`, `git checkout -- <file>` and the like).

A JSON file judged only by `sections`, such as a `package.json` judged by its test scripts, is read as the check reads it: an edit that leaves those sections as they are passes (a dependency added or bumped), and one that changes them is refused. A workflow judged by its test steps is read by plain line rules that keep more than the check reads: an edit outside the triggers, the env of the file and the jobs that run a test, type or lint command (an action bumped, a cache step, another job) passes, and one inside them is refused. The pre-commit hook below reads both the same way.

Any other call passes in silence. A refusal goes back to the agent with the reason, so it can tell the person what got worse and ask. An input the hook cannot read blocks the call.

Copy the script to `.claude/hooks/noback-guard.mjs` and add this to `.claude/settings.json`:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Edit|Write|MultiEdit|NotebookEdit|Bash",
        "hooks": [{ "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR\"/.claude/hooks/noback-guard.mjs" }]
      }
    ]
  }
}
```

Commit both files, and put `.claude/` under your CODEOWNERS lines, so that a change to the guard is reviewed like a change to the rules. `noback init` writes that line when `.claude/hooks/noback-guard.mjs` is already in the repository, and prints it when a CODEOWNERS file exists.

## Codex and other agents: a git pre-commit hook

Agents without a hook of their own still commit through git. The same script, with `--staged`, refuses a commit that changes one of those files:

```sh
# .git/hooks/pre-commit (make it executable)
#!/bin/sh
exec node .claude/hooks/noback-guard.mjs --staged
```

This is a speed bump, not a boundary. `git commit --no-verify` skips it, the hook lives outside the repository, and an agent that can run any command can write a file in a way no list foresees. The same holds for the Claude Code hook. What cannot be skipped is the check in CI with `--base`, and a person who reviews the records.

## What no guard and no ratchet catches

A ratchet sees a measure move. Some shortcuts move none:

- special-casing: code that returns the expected answer for the input the test uses;
- a tautological test: `expect(result).toEqual(result)`, or a test that asserts nothing that can fail;
- a test rewritten to expect the wrong behaviour, with the same number of assertions.

These are caught only by review, by mutation testing ([recipes/mutation.md](recipes/mutation.md)), or by tests the agent never saw: a suite kept outside its reach and run in CI.
