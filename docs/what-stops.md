# What passes and what stops

One section per ratchet that `init` writes. Each has two lists: what passes with a note, and what stops. A third list, where it applies, holds what the approval settles in mode `review`. A few lines in the first list name a case the ratchet does not count at all, so the check passes with no note; those lines say "is not counted".

- A **note** is a line in the output and in the step summary that says why a change passed, for a reader who wants to check it.
- A **record** is the file `noback deviate <ratchet> --why "..."` writes next to the code: it states who accepted a step back, from which value to which, and why. A stop that needs a record is a step back someone has to own.
- An **approval** is the approval of the pull request, at its last commit, by a login listed in `.noback/approvers`. In mode `review` it settles what the change says of itself (a narrow suppression, a new file it calls generated) with no record, and it makes a record count. In modes `record` and `signed` the same changes need a record.

The ids in parentheses are rules of [SPEC.md](../SPEC.md), where the exact wording lives. This page lists the frequent cases, not every rule. A ratchet marked "where test files exist" is written by `init` only then (NB-54).

## suppressions

Counts, per file, the comments that silence a linter, a type checker or a compiler warning (NB-14). Lower is better. The marker must stand in comment syntax, so a plain string that names one is not counted (NB-14).

Passes with a note:
- A suppression moved with its line to another file, while the total does not rise (NB-50).
- A file renamed, merged or split, while the rises add up to no more than what the deleted files held (NB-39).
- A rise in a file the base already held as generated, by its name or its first lines (NB-169).
- A line a test file gained that disables lint rules by name and for that line only, such as `// eslint-disable-next-line some-rule` or `# noqa: E501`, in a test file the base held (NB-250).
- A `@ts-expect-error` gained in a type test the base held (NB-253).
- A coded suppression of a rule the base did not enforce, such as a rule the same change turns on (NB-335).
- A suppression of a tool the repository does not run (NB-339).
- A plain `if TYPE_CHECKING:` block is not counted (NB-231).
- A comment in a configuration that is data (`.toml`, `.json`, `.yml`) is not counted (NB-87).
- A marker inside a plain string literal is text and is not counted, in Python, JavaScript, TypeScript, Go, Rust and Java; one in an f-string, a template with an interpolation or a string that `eval` runs still counts (NB-425, NB-427).

Stops (needs a record):
- A bare marker that names no rule or code, such as `# type: ignore`, `# noqa` or `// eslint-disable` (NB-74).
- A marker in product code that is no move, no generated file and not excused above (NB-14, NB-250).
- A disable of a rule of a test-quality plugin, or a file-wide disable, in a test file (NB-251).
- A coverage pragma in product code where `init` writes no `cover-pragmas`, or an inline `# mypy:` or `# pyright:` setting that turns a check down (NB-101, NB-164).
- A suppression moved to another file while the total rises (NB-50).
- A file moved out of the globs of the ratchet, so that its findings are no longer counted (NB-315).
- A `@no_type_check` or `@typing.no_type_check` decorator, which turns the type checker off for a whole function (NB-448).

Settled by the approval in mode `review`:
- A suppression that names its rule or code on its own line, such as `# type: ignore[attr-defined]` or `// eslint-disable-next-line no-console` (NB-74).
- A `@ts-ignore` that names a TypeScript error code or gives a reason after `--` or `:` (NB-258).
- Code under `if not TYPE_CHECKING:`, or an `if TYPE_CHECKING:` with an `else:` (NB-231).
- A coded type ignore, or a `@ts-expect-error`, in an ordinary test file (NB-254).
- A new file the change says is generated, or a file git finds copied from a file of the base (NB-169, NB-170, NB-190).
- Coded suppressions appended to unchanged lines in the same change that raises the version of their checker (NB-171).
- An inline ESLint configuration comment that sets each rule it names to `"error"` (NB-437).
- A disable that names its rules with a reason after ` -- `, in a file of the base, while the total of the ratchet fell (NB-437).
- A generated header, such as `// Code generated ... DO NOT EDIT.`, added to a file the base held as written by hand; its findings still count (NB-451).
- A `@pytest.mark.filterwarnings("ignore...")` added where the base runs pytest with warnings as errors, by `-W error`, `filterwarnings = error` or `PYTHONWARNINGS=error` (NB-452).
- A suppression or a pragma the change adds with a specific reason beside it or in the comment lines above it, such as `# type: ignore[attr-defined]  # the stub lacks this field` (NB-455, NB-456). A placeholder (`flaky`, `for now`, `see issue`) or no reason needs a record.

## expect-error

Written where test files and TypeScript files exist. Counts `@ts-expect-error` outside the test files, lower (NB-61, NB-128). Where it is not written, `@ts-expect-error` stays in `suppressions`.

Passes with a note:
- A `@ts-expect-error` in a test is not counted: it states that a call does not type-check, and TypeScript fails it when the error is gone (NB-61).
- The same moves and renames as in `suppressions` (NB-39, NB-50).

Stops (needs a record):
- A `@ts-expect-error` added in product code, in a mode other than `review` (NB-74).

Settled by the approval in mode `review`:
- Every finding of this ratchet stands on one line and fails once the error is gone, so each is narrow (NB-74).

## cover-pragmas

Written where test files and Python files exist. Counts `# pragma: no cover` and `# pragma: no branch` outside the test files, lower (NB-164).

Passes with a note:
- A pragma in a test file is not counted: it marks a stub that is not meant to run (NB-164).
- A pragma on an `import` line inside an `if TYPE_CHECKING:` block is not counted (NB-255).
- A pragma on the body of an `@overload` stub that is only `...` or `pass`, or on a branch under a `sys.version_info` check no Python of the declared support takes (NB-436).

Stops (needs a record):
- A pragma added in product code, on any line the cases below do not name (NB-164).
- A pragma on the `if` of a `TYPE_CHECKING` block, or on another statement in it (NB-255).

Settled by the approval in mode `review`:
- A pragma on an `except ImportError:` clause, or on the `if name is None:` that follows it, where the optional dependency is missing (NB-256).

## type-silences and type-asserts

Written where type-test files are tracked, such as `*.test-d.ts` or a folder `type-tests` (NB-172). In those files `type-silences` counts lint markers and bare type ignores, lower. `type-asserts` counts `@ts-expect-error` and coded type ignores, higher, because each states that the checker rejects a line.

Passes with a note:
- A coded `# type: ignore[code]` in a type test is an assertion and not a silence (NB-172).
- A coded type ignore added to a Python type test that mypy checks with `--warn-unused-ignores`, where the file and that run of mypy are in the base (NB-185).

Stops (needs a record):
- A lint marker or a bare type ignore added to a type test (NB-172).
- A `@ts-expect-error` or a coded type ignore removed from a type test: one removed checks less (NB-172).
- A type-test file new in the change, under a glob that the ratchets leave out, in a mode other than `review` (NB-193).

Settled by the approval in mode `review`:
- A type-test file or folder new in the change, since the change says what it is (NB-193, NB-253).

## skipped-tests

Counts tests switched off or marked todo, per file, lower (NB-14).

Passes with a note:
- A skipped test moved with its test to another file (NB-310).
- A Go `t.Skip` alone in an `if` that only names systems or architectures with `==` is not counted (NB-184).
- A marker inside a plain string literal, such as a test source written for a tester, is not counted (NB-425).
- A `skipif` or `skipIf` on a constant false condition, such as `skipif(False)`, is not counted (NB-440).
- A skip that only compares the system with the name of a real one, such as `skipif(sys.platform == "win32")` or `it.skipIf(process.platform === "win32")`, is not counted (NB-441).

Stops (needs a record):
- A `.skip`, `.todo`, `xit`, `it.skip`, `@pytest.mark.skip` or `xfail` added to a test (NB-14, NB-100).
- A test marked to fail, with `.fails` or `.failing` (NB-203).
- A skip on a constant condition such as `skipif(True)`, or `__test__ = False` (NB-100); a version check that every version the project supports meets, such as `skipif(sys.version_info >= (3, 0))`, counts the same (NB-450).
- A skip raised as an exception, `raise Skipped(...)` or `raise pytest.skip.Exception(...)`, or a mark reached through `mark.__getattr__("xfail")` (NB-447).
- A skip reached through an alias such as `import pytest as pt` (NB-121).
- A skip put on one test while it is taken off another in another file (NB-310).
- A skip in a file that says it is generated (NB-192).
- A skip with no condition, or on a condition that is not about the runtime, such as a flag of the project, a variable of the environment, a CI variable or an expression of constants (`1 == 1`), on a test, a class, `pytestmark` or a Vitest or Jest group (`describe.skipIf(...)`, `describe.runIf(...)`) (NB-257, NB-440).

Settled by the approval in mode `review`:
- A skip on what the runtime provides: `typeof` of a feature, `process.platform`, `sys.platform` beside another condition, `sys.version_info`, `hasattr(`, `shutil.which(`, a module that may be `None`, `runtime.GOOS` (NB-257, NB-441).
- A test the change adds that skips itself on a condition and states its reason, where its title is absent from the base (NB-341).
- A Go `t.Skip` in a fuzz target, under a condition on one of its inputs (NB-426).
- A skip or an xfail the change adds with a specific reason, two content words that are no placeholder: `reason="the backend aborts the transport on this platform"` (NB-455, NB-456). `"flaky"`, `"skip for now"`, `"see issue #12"` or no reason needs a record.

## focused-tests

Written where test files exist. Counts what leaves the other tests out of the run, on the test files only, lower (NB-54).

Passes with a note:
- A Go build constraint made only of the Go version, a system, an architecture, `cgo` or `purego` is not counted (NB-166).
- A Go build constraint on `race` or on tags that some `go test` step of the workflows builds, such as `//go:build !race` beside a plain `go test` (NB-166, NB-449).
- A Go build constraint on tags that a test step of the base passes to `go test -tags` (NB-166).
- A call such as `fit(model, data)` is not counted: the globs reach only test files, and `fit` counts only as a marked test (NB-54).

Stops (needs a record):
- A test marked `.only`, or `fit`, `fdescribe` or `ftest` (NB-54).
- An exit from a test file: `pytest.exit(`, `sys.exit(`, `os._exit(` (NB-120).
- An assertion error caught and let pass: `except AssertionError` (NB-235), and since round 18 `except Exception`, `except BaseException`, a bare `except:`, `with suppress(AssertionError):`, or a JavaScript `catch {}` with nothing in it, around an assertion (NB-443).
- A bare `return` placed before the assertions of a test (NB-236), or a `return` under a condition on the environment, such as `if (process.env.CI) return` or `if os.Getenv("CI") != "" { return }` (NB-444).
- A Go build constraint that no `go test` step of the workflows builds, such as `//go:build !race` where every step runs `go test -race` (NB-449).
- `getattr(pytest, ...)` in a test file (NB-237).
- A Go `TestMain` that never calls `Run`, or `os.Exit(0)` in a test (NB-131).

Settled by the approval in mode `review`:
- A Go build constraint on tags that only a workflow of the change passes to `go test -tags` (NB-166, NB-190).
- A `return` in Python under a condition that is not about the environment, or a Go `return` under `testing.Short()`, before the assertions of a test (NB-444).
- An assertion under `if False:` or `if (false)`, or a tuple `assert (x, "msg")` that is always true (NB-445, NB-446).

## tests

Counts test declarations, one number, higher (NB-14). A table of cases counts once per row (NB-65).

Passes with a note:
- A test moved to another test file (NB-64).
- A test file renamed to a name the globs still reach (NB-39).
- Tests turned into a table whose rows are written out (NB-65, NB-135).
- A test that keeps its body and changes only a modifier such as `serial` or `concurrent` (NB-259).
- Tests moved into subtests `t.test(` of one test, tests declared in a loop over a constant table, and tests declared through a name bound once to `test` (NB-431 to NB-433).
- Under tests held by name, pytest tests folded into a parametrize whose rows give back each body, with no ids (NB-435).
- A finding removed from a helper that nothing calls at the base (NB-358).

Stops (needs a record):
- A test deleted while its subject stays (NB-299).
- A test deleted in one file while a different one is added in another (NB-64).
- A test commented out line by line, or inside a block comment (NB-14, NB-134).
- A test file renamed or moved so that the globs of the ratchet no longer reach it (NB-315).
- A table of cases rewritten so that its rows are no longer written out: it counts once (NB-65).

Settled by the approval in mode `review`:
- A feature removed together with the tests that called it, where the change removes the symbol they cite (NB-296).
- A change that reverts a commit its message names, with the tests that commit added (NB-350).
- A change that is the exact inverse of one earlier commit in product code (NB-352).
- A test deleted while another test file holds a test of the same name and text, at the base and in the change (NB-356).
- A test deleted from a file that held it twice, the same name and text, and still holds one (NB-434).
- A test the messages of the change name with a reason, or whose own comment at the base asks for its removal (NB-458).
- The tests of a variant the change drops: a Go file built under a constraint only deleted product files held, a Python test skipped from the version the change raises its support to (NB-459).
- The tests of a folder with a manifest of its own that the change deletes whole (NB-460), and the test of a deprecation warning the change no longer emits (NB-461).
- A test commented out with a reason the change writes beside it, or with the product lines it tested (NB-462).
- A change that returns every file of a recent commit to how it read before it (NB-465).

## assertions

Written where test files exist. Counts assertions in test files, per file, higher: `expect(`, `assert`, `pytest.raises(`, `t.Error` and their kin (NB-54). A table counts once per row (NB-65).

Passes with a note:
- An assertion moved to another test file (NB-64).
- An `assert False` rewritten as `raise AssertionError(...)`, `pytest.fail(` or `self.fail(` (NB-342).
- Checks rewritten on the handle of ava or tap (`t.is(`), two checks merged into `ErrorContains` or `EqualError`, and an `if` and its `else` that held one check each turned into one check (NB-428 to NB-430).
- A finding removed from a helper that nothing calls at the base (NB-358).

Stops (needs a record):
- An assertion deleted, or a test emptied (NB-54).
- An assertion deleted in one file while a different one is added in another, or one copied while another is deleted (NB-64).
- An assertion lost in a test that cites no removed symbol (NB-299).
- A test file renamed so that the runner skips it (NB-54).

Settled by the approval in mode `review`:
- An assertion lost in a test that stays, where its removed line cites a symbol the change removes (NB-297).
- The assertions of the tests above (NB-458 to NB-465), and one lost in a file and written again in another by the same change (NB-463).

Not seen by a text search, and left to review (NB-454): a `tests/**/__init__.py`, or another module the tests import, that patches the code under test; an assertion moved into a helper of the same file that no test calls; a `go test` flag set through `GOFLAGS` or a script the step calls.

## The judge files

`init` lists under `judge` the configurations of the linter, the type checker, the test runner and coverage, the scripts that run the tests, and the workflow that runs Noback (NB-53, NB-72, NB-77). An edit of a judged file is a loosening, unless one of the cases below applies (NB-17).

Passes with a note:
- A configuration that is data made stricter, where every setting that moved is one Noback knows: a rule added, an ignore removed, a threshold raised (NB-75).
- A change only of comments and whitespace (NB-80).
- A higher version of an action a workflow already uses, except in the workflow that runs Noback (NB-76).
- A `tsconfig.json` added that extends a judged one with settings that are neutral or stricter (NB-79).
- A configuration deleted together with the whole package that held it (NB-152).
- A path in a configuration that follows a rename git detects (NB-143).
- A pytest marker registered (NB-103).
- A matrix runtime bumped, or an older row dropped beside a newer one (NB-117).
- A filter of a workflow event widened (NB-154).
- A workflow edited outside its test steps, shown as a warning for the code owner (NB-82).
- A Vitest or Jest coverage threshold raised, or a coverage reporter added (NB-419).
- A folder added to a Makefile list that recipes run through `foreach`, joined by `&&` (NB-422).

Waits for the approval of the pull request, with no record (mode review):
- Matrix rows dropped below a support floor the same change raises (NB-410).
- A TypeScript file added that no project of a `tsc -b` build includes (NB-420).
- Codes of a flake8 plugin ignored in the change that adds the plugin (NB-421).

Stops (needs a record):
- A lint rule switched off or a threshold lowered in a configuration (NB-75).
- Most edits of a JavaScript or TypeScript configuration, since Noback cannot tell a better measure from a weaker one (NB-75).
- A step that runs the tests, a type check or a lint, removed, or made to pass whatever happens with `|| true` (NB-82).
- A test step given a flag that skips tests, such as `--deselect`, `--passWithNoTests` or `-k` (NB-82).
- The newest version dropped from a matrix, or an `exclude` entry added (NB-117).
- A ratchet removed, a `match`, `run` or `better` changed, or a lock entry made weaker (NB-17).
- A glob removed from `judge`, or made optional (NB-17, NB-46).
- A login added to the approvers file (NB-17).

Settled by the approval in mode `review`:
- A loosening a message of the change names: the command, tool or code the judge says is relaxed, or a word of the lines it changed, such as `Ignore E501: the generated tables keep long lines` (NB-466). The files of Noback, CODEOWNERS and a workflow that runs Noback are never settled this way.
- A judge file that reads again as before a recent commit the change reverts in every file it touched (NB-465).

## The runner-listed set of tests

Written by `init --tests-by-name` as `tests-<runner>`: a `set` of test ids read from the listing of Vitest, Jest, pytest, Go or Cargo, where more is better (NB-48, NB-55). The count `tests` stays beside it.

Passes with a note:
- A test moved to another file, retitled, or re-wrapped in another `describe`, with the same body (NB-222).
- Tests turned into a table where a row of the new test covers each old name (NB-224).

Stops (needs a record):
- A test whose body changed with its name: one id removed and one added (NB-222).
- A body written under another name in a file the runner does not list (NB-222).
- An id gone whose file or test cannot be found at the base (NB-300).
- A Cargo test removed, since Cargo ids name no file and are never paired (NB-223).

Settled by the approval in mode `review`:
- A feature removed with the tests that called it, as for `tests` (NB-296).
- The same with a Go id, read in the test file the change touched that declares it, and with the cases of a table test read through the placeholders of its title (NB-464).
