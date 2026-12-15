# Recipe: coverage that does not go down

Line coverage as one number that may only go up. Copy [coverage.mjs](coverage.mjs) to `scripts/noback/coverage.mjs`; it reads the summary your coverage tool writes and prints the percentage of lines covered, with two decimals, rounded down.

Coverage says which lines ran, not what was checked: a test that calls everything and asserts nothing covers it all. Hold it beside `assertions` and, where it pays, [mutants left](mutation.md).

## JavaScript and TypeScript: istanbul summary (Vitest, Jest, c8, nyc)

```json noback
{
  "judge": ["vitest.config.ts", "scripts/noback/**"],
  "ratchets": {
    "coverage": {
      "type": "number",
      "better": "higher",
      "run": "npx --no-install vitest run --coverage --coverage.reporter=json-summary >/dev/null && node scripts/noback/coverage.mjs coverage/coverage-summary.json",
      "timeout": 900,
      "why": "Lines no test runs are lines no test checks."
    }
  }
}
```

With Jest: `npx --no-install jest --coverage --coverageReporters=json-summary >/dev/null && node scripts/noback/coverage.mjs coverage/coverage-summary.json`.

## Python: coverage.py

```json noback
{
  "judge": ["pyproject.toml", "scripts/noback/**"],
  "ratchets": {
    "coverage": {
      "type": "number",
      "better": "higher",
      "run": "coverage run -m pytest -q >/dev/null && coverage json -q -o coverage.json && node scripts/noback/coverage.mjs coverage.json",
      "timeout": 900,
      "why": "Lines no test runs are lines no test checks."
    }
  }
}
```

## What it costs

- It runs the tests of the change, so it runs code of the change: the dependencies are installed before the check.
- Put the configuration that decides what is measured (`coverage.exclude`, `[tool.coverage]`, `.coveragerc`) under `judge`: excluding a file raises coverage without a test.
- `coverage/` and `coverage.json` go in `.gitignore`.
- Tests that do not always run the same lines make the number move between runs. Hold coverage only where it is stable.
