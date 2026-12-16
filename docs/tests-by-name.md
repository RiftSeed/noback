# Tests by name

The starter ratchet `tests` counts test declarations, so it sees a test that goes away, not which one. `npx noback init --tests-by-name` holds the tests by name as well, through your test runner.

`init` finds the runner (Vitest, Jest, pytest, Go, Cargo) and adds a ratchet such as `tests-vitest`: a `set` whose `format` tells Noback how to read the runner's own listing, so the parser is part of the tool and a change cannot rewrite it.

| Runner | `run` | `format` |
|---|---|---|
| Vitest | `npx --no-install vitest list --json` | `vitest-list` |
| Jest | `npx --no-install jest --ci --json --passWithNoTests --testNamePattern='^$'` | `jest-json` |
| pytest | `python -m pytest --collect-only -q -o addopts="" -p no:randomly -p no:cacheprovider` | `pytest-collect` |
| Go | `go test -list . ./...` | `go-list` |
| Cargo | `cargo test --tests -q -- --list --format terse` | `cargo-list` |

The pytest command clears `addopts` (`-o addopts=""`): a `-q`, `-v`, `-k` or `-m` in the configuration of the project would change what the listing prints or which tests it holds. A `-k` or `-m` added to the configuration is seen by the judge instead (NB-102); `PYTEST_ADDOPTS` set in CI still reaches the listing, and the listing it changes is refused by name. When pytest collects no test at all it exits 5, and the check ends in a measure error (exit 2), never in a pass. Jest runs with `--passWithNoTests`, so a change that leaves no test names the tests that went.

In a monorepo (NB-137), where no Vitest or Jest is found at the root, `init` looks in each workspace member: the folders of the `packages` of `pnpm-workspace.yaml` and of the `workspaces` of `package.json`, net of the globs with `!`. Go is found in each folder of a `go.mod` whose module holds test files. The ratchet then lists each folder in turn, `cd packages/a && npx --no-install vitest list --json && cd ../..` or `go -C services/api test -list . ./...`, joined by `&&`, and the format reads one JSON document per folder. A runner found at the root lists from the root alone.

Without the flag, `init` only names the runner it found, because this measure costs something the starter does not: the runner loads the test files of the change, so it runs code of the change (see the limits in the README), and CI must install the dependencies before the check (`npm ci --ignore-scripts`, or the way the project installs). With names, a renamed test is one test removed and one added: it needs a record. A name built from a memory address (`0x7f...`), which changes from run to run, is an error. The count `tests` stays beside it: it runs no code, so a change that makes the runner list fewer files is still seen.

To add it later, add the ratchet to `noback.json` and run `npx noback tighten`: a new ratchet only adds protection, so it needs no record.
