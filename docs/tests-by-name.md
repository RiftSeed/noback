# Tests by name

The starter ratchet `tests` counts test declarations, so it sees a test that goes away, not which one. `npx @riftseed/noback init --tests-by-name` holds the tests by name as well, through your test runner.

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

Without the flag, `init` only names the runner it found, because this measure costs something the starter does not: the runner loads the test files of the change, so it runs code of the change (see the limits in the README), and CI must install the dependencies before the check.

With the flag, `init --github` writes a workflow of two jobs (NB-216). The job `tests-listed` checks out the change, installs what the runners need and runs `noback list-tests`, which runs each listing command once and writes the outputs to a file, uploaded as the artifact `noback-listings`. The job `noback`, the status check, needs it, downloads the file and runs `noback check --listings <file>`: it runs no install and no command of the change. An install and a listing run code of the change (a pnpm hook file, a `yarnPath`, the build of a Python project, the test files the runner loads); in the job of the check that code could rewrite the action or a program the check calls before the check runs, while in a job of its own it only changes what it prints, which the check reads as a value. A listing that failed fails the check. The install is read from the files of the repository, every action pinned by its major version, and `init` prints the one it chose:

| Found | Install in `tests-listed` |
|---|---|
| `pnpm-lock.yaml`, or `packageManager` pnpm | `pnpm/action-setup`, `pnpm install --frozen-lockfile --ignore-scripts` |
| `bun.lock` or `bun.lockb` | `oven-sh/setup-bun`, `bun install --frozen-lockfile --ignore-scripts` |
| `yarn.lock` of Yarn 2 or later | `corepack enable`, `yarn install --immutable --mode=skip-build` |
| `yarn.lock` of Yarn 1 | `yarn install --frozen-lockfile --ignore-scripts` |
| `package-lock.json`, or no lockfile | `npm ci --ignore-scripts`, or `npm install --ignore-scripts` |
| `uv.lock` | `astral-sh/setup-uv`, `uv sync --locked` with the test extras and groups, `.venv/bin` on the path |
| pytest otherwise | `actions/setup-python` (`.python-version`, or `3.x`), one `pip install` of the test requirements, the project with its test extras, and pytest when none of them names it |
| Go | `actions/setup-go` with `go-version-file` |
| Cargo | nothing: the runner image holds a Rust toolchain |

A test moved to another file, retitled, or turned into a table passes with a note that names the old id and the new one, when its body reads the same at the base and in the change (NB-222): comments, the space outside strings, the kind of quote and the title do not count, the indent of Python counts relative to the `def`. A row of a table covers a test that went when its name spells the old one: a `t.Run` row of `TestA` for `TestA_B`, a parametrized id, an `it.each` title (NB-224). The new id must be in the listing of the change. A test whose body changed with its name is one removed and one added: it needs a record. Cargo names no file, so its tests are never paired. A name built from a memory address (`0x7f...`), which changes from run to run, is an error. The count `tests` stays beside it: it runs no code, so a change that makes the runner list fewer files is still seen.

To add it later, add the ratchet to `noback.json` and run `npx @riftseed/noback tighten`: a new ratchet only adds protection, so it needs no record.
