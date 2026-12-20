# Recipe: mutants left in the files a change touches

A mutation tool changes the code in small ways (`>` into `>=`, `+` into `-`) and runs the tests. A change the tests do not notice is a mutant left: code that runs, and that no test checks. That is how a test written for the one input it is given, or an assertion that checks nothing, shows up.

Mutating a whole project on every change takes too long, so this recipe mutates only the source files the change touches, and holds each of them to the mutants it had left. A file nobody touched keeps the value of the lock.

1. Copy [mutation.mjs](mutation.mjs) to `scripts/noback/mutation.mjs`.
2. Add the block for your tool to `noback.json`: the ratchet, and the configuration of the tool and the script under `judge`, so that a change cannot weaken either without a record.
3. Ignore what the tools write: `reports/`, `.stryker-tmp/` and `mutants/` in `.gitignore`.
4. Run `npx @riftseed/noback tighten` once. With no lock entry yet, the script mutates every source file, so a file touched later is held to what it had, not to zero.

## JavaScript and TypeScript: Stryker

Install `@stryker-mutator/core` and the runner of your tests (for example `@stryker-mutator/vitest-runner`) as dev dependencies, and keep the configuration in `stryker.config.json`.

```json noback
{
  "judge": ["stryker.config.json", "scripts/noback/**"],
  "ratchets": {
    "mutants-left": {
      "type": "counts",
      "better": "lower",
      "run": "node scripts/noback/mutation.mjs stryker --ratchet mutants-left --base origin/main",
      "timeout": 1800,
      "why": "A mutant left is code that runs and that no test checks."
    }
  }
}
```

## Python: mutmut

Install `mutmut` (version 3) and keep its section in `setup.cfg` (`[mutmut]`, with `source_paths`). `--source` names the folder of the code to mutate.

```json noback
{
  "judge": ["setup.cfg", "scripts/noback/**"],
  "ratchets": {
    "mutants-left": {
      "type": "counts",
      "better": "lower",
      "run": "node scripts/noback/mutation.mjs mutmut --ratchet mutants-left --base origin/main --source src",
      "timeout": 1800,
      "why": "A mutant left is code that runs and that no test checks."
    }
  }
}
```

## What it costs

- It runs the tests of the change, so it runs code of the change: the dependencies are installed before the check, and a test written to fool the tool can fool it. Review still reads the tests.
- `--base origin/main` needs the history of the base in the checkout (`fetch-depth: 0`, as the workflow of `noback init --github` has it).
- A new source file starts at zero mutants left: its tests must reach all of it, or the decision goes on record.
- With `--tight`, a file that got better must be tightened in the same change.
