// Round 18, track E3. 17 Dec 2026, the evaluators of round 6: two edits of a file of the base that turn a check
// off for it, which no ratchet counted and no judge read, passed. Each is what the change says about its own
// file, so neither passes outright: in mode `review` the approval of the pull request settles it with no record
// (NB-190), in modes `record` and `signed` a record covers it. Each is a loosening keyed `judge:<path>`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { changedSince, listAt, showAt } from './git.mjs';
import { compileGlob, matchesAny } from './glob.mjs';
import { generatedWhy } from './moved.mjs';
import { pytestOptionsOf } from './pytestfiles.mjs';
import { NOT_SOURCE } from './starter.mjs';
import { errorsInForce } from './warnfilters.mjs';

const readNow = (root, path) => {
  try {
    return readFileSync(join(root, path));
  } catch {
    return null;
  }
};
const LEFT_OUT = NOT_SOURCE.map((glob) => compileGlob(glob.slice(1)));
const changedFiles = (root, commit) => changedSince(root, commit).map((entry) => entry.path).filter((path) => !matchesAny(path, LEFT_OUT));

// NB-451: a generated header added to a file of the base. `// Code generated ... DO NOT EDIT.` (and
// `@generated`, `auto-generated`, NB-169) makes golangci-lint, and the linters that honour the same marker,
// skip the file: added to a file the base held written by hand, it turns lint off for code a person writes.
// Read in the first five lines of a file of code (by its extension) that the base held with no such header.
// The findings of the file still count, as NB-169 says; the header itself waits for the approver.
const CODE = /\.(?:go|[cm]?[jt]sx?|py|pyi|rs|java|kt|kts|rb|php|c|h|cc|cpp|hpp|cs|swift|scala|dart)$/;
// Round 18, track E3. 17 Dec 2026: the replay of round 17 (testify 486eb6f) moved generated files of the base from
// a header in their own words (`CODE GENERATED AUTOMATICALLY WITH ...`, `MUST NOT BE EDITED BY HAND`) to the
// standard one. A file whose first ten lines said so at the base was no file written by hand.
const SAID_GENERATED = /\b(?:code[ \t]+generated|generated[ \t]+(?:by|with|from|automatically)|auto-?generated|do[ \t]+not[ \t]+edit|must[ \t]+not[ \t]+be[ \t]+edited)\b/i;
const saidGenerated = (blob) => SAID_GENERATED.test(blob.toString('utf8').split('\n', 10).join('\n'));
export function generatedHeaderLoosenings(root, base) {
  const found = [];
  for (const path of changedFiles(root, base.commit).filter((file) => CODE.test(file))) {
    const was = showAt(root, base.commit, path);
    const now = readNow(root, path);
    if (was === null || now === null || generatedWhy(path, was) !== null || saidGenerated(was)) continue;
    const why = generatedWhy(path, now);
    if (why === null) continue;
    found.push({
      key: `judge:${path}`, message: `generated header added to a file the base held written by hand: ${path}, ${why}: linters skip a file so headed`, coverable: true,
      approvable: `the change says this file of the base is generated, which linters then skip: ${path}, ${why}`,
    });
  }
  return found;
}

// NB-452: a warning filter added as a mark of pytest where the base turns warnings into errors.
// `@pytest.mark.filterwarnings("ignore...")` on a test (or in `pytestmark =`) overrides the `-W error` of the
// command line and the `filterwarnings = error` of the configuration, for that test: where the base runs pytest
// so, a warning that failed the test no longer does. NB-323 reads the configuration only. The base errors on
// warnings when the configuration pytest reads at the root holds `error` (NB-323), or when a workflow, tox.ini,
// noxfile.py or a Makefile of the base runs pytest with `-W error` or `-Werror`, or sets `PYTHONWARNINGS` to
// `error`. A mark that does not ignore (`error`, `default`) is no loosening.
const IGNORE_MARK = /\bmark\.filterwarnings[ \t]*\([ \t]*[rRuUbB]?['"]ignore\b/g;
const RUNS_WITH_ERROR = /\bpytest\b[^\n]{0,300}?(?:-W[ \t]*['"]?error\b|-Werror\b)|\bPYTHONWARNINGS\b[ \t]*[:=][ \t]*['"]?error\b/;
const RUNNERS = /^(?:\.github\/workflows\/[^/]+\.ya?ml|tox\.ini|noxfile\.py|Makefile|GNUmakefile|setup\.cfg|pyproject\.toml)$/;
function errorsOnWarnings(root, commit) {
  const text = (path) => showAt(root, commit, path)?.toString('utf8') ?? null;
  if (errorsInForce(pytestOptionsOf(text)) === true) return true;
  return listAt(root, commit).map((entry) => entry.path).filter((path) => RUNNERS.test(path)).some((path) => RUNS_WITH_ERROR.test(text(path) ?? ''));
}
export function warningMarkLoosenings(root, base) {
  const changed = changedFiles(root, base.commit).filter((path) => path.endsWith('.py'));
  const added = changed.flatMap((path) => {
    const now = readNow(root, path);
    if (now === null) return [];
    const count = (bytes) => (bytes === null ? 0 : (bytes.toString('utf8').match(IGNORE_MARK) ?? []).length);
    const gained = count(now) - count(showAt(root, base.commit, path));
    return gained > 0 ? [[path, gained]] : [];
  });
  if (added.length === 0 || !errorsOnWarnings(root, base.commit)) return [];
  return added.map(([path, gained]) => ({
    key: `judge:${path}`, message: `warning filter added as a mark of pytest, where the base turns warnings into errors: ${path}, ${gained} filterwarnings("ignore...")`, coverable: true,
    approvable: `the change ignores warnings in tests the base runs with warnings as errors: ${path} (${gained} filterwarnings mark${gained === 1 ? '' : 's'})`,
  }));
}
