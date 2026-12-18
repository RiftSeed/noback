// NB-39: on a `counts` ratchet measured with `match` a key is a file, so a deleted file can be told
// from a cleaned one. What deleted files held may move to other files: a rename, a split or a
// merge is not a slip, and the total still cannot get worse.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitOrNull, listAt, listTrackedEntries, showAt } from './git.mjs';
import { builtByRuns, customTags, goTestRuns, namesRace, negatedOnly, testedTags } from './gotags.mjs';
import { deadLines } from './dead.mjs';
import { neverRuns } from './stubs.mjs';
import { declaredFloor } from './support.mjs';
import { foldedLines } from './folded.mjs';
import { guardedSkip } from './guards.mjs';
import { APPENDED, raisedCheckers } from './checkers.mjs';
import { conditionalTitles, deferredTitle, failingTitle } from './failing.mjs';
import { isSpecific, readsEnvironment, reasonAt } from './reasons.mjs';
import { sideOf, silentLines } from './silenced.mjs';
import { liveSpans } from './live.mjs';
import { declaredKeys, markReader } from './marked.mjs';
import { compileGlob } from './glob.mjs';
import { alwaysTrueVersion, DEFAULT_TEST_GLOBS, TYPE_TEST_GLOBS } from './starter.mjs';
import { identitiesIn, reachedBy } from './match.mjs';
import { typecheckReader } from './include.mjs';
import { BLOCK_REACH, isExpectErrorOnly, isNarrowTestLint, isTestFile, typeTestOf } from './testfiles.mjs';
import { sortedUnique } from './util.mjs';
import { worsening } from './values.mjs';

const NONE = new Set();
const trackedByRoot = new Map();

// The listing is kept for one run. Each command starts by forgetting it.
export const forgetTracked = () => {
  trackedByRoot.clear();
  copiesByRoot.clear();
  raisedByRoot.clear();
  sidesByRoot.clear();
};

export const hasFileKeys = (def) => Boolean(def.match) && def.type === 'counts';

const GITLINK_MODE = '160000';

// One listing per run: no measure may change what git tracks (NB-38).
function tracked(root) {
  if (!trackedByRoot.has(root)) {
    const entries = listTrackedEntries(root);
    const links = entries.filter((entry) => entry.mode === GITLINK_MODE).map((entry) => [entry.path, entry.sha]);
    trackedByRoot.set(root, { paths: new Set(entries.map((entry) => entry.path)), links: new Map(links) });
  }
  return trackedByRoot.get(root);
}

const trackedPaths = (root) => tracked(root).paths;

// A submodule is stored as the id of its commit: the one git has staged for this path, or undefined.
export const gitlinkAt = (root, path) => tracked(root).links.get(path);

// The keys of `lock` that git no longer tracks. A tracked file that is only missing from the
// working tree (a sparse checkout, an unstaged removal) is not deleted, and frees nothing.
export function goneKeys(fileKeys, lock, root) {
  const keys = fileKeys ? Object.keys(lock) : [];
  if (keys.length === 0) return NONE;
  const paths = trackedPaths(root);
  return new Set(keys.filter((key) => !paths.has(key)));
}

// How much moved, for the output: the smaller of what was freed and what was taken.
export const movedAmount = (moved) => (moved ? Math.min(moved.freed, moved.taken) : 0);

// NB-50: lines moved between files that stay. A finding is known by its line and the next line that
// is not empty, without their whitespace (NB-91): a copied generic marker carries its own neighbour,
// so it is no move of another one. A rise in a file is excused by the findings it received that left a file which fell
// in the same change, each one once, up to what the rise and the fall allow. "Before" is the blob
// of `commit` (the base, or HEAD locally): contents only, nothing of the change runs. Only while the
// total is no higher than the lock: otherwise every rise is a slip, as before.
const own = (counts, key) => (Object.hasOwn(counts, key) ? counts[key] : 0);
const totalOf = (counts) => Object.values(counts).reduce((sum, count) => sum + count, 0);
const EMPTY = Buffer.alloc(0);

// Null when the working tree does not hold the file: one left out by a sparse checkout, or removed
// without git knowing, fell in no change and is no source of a move (NB-39).
function readNow(root, key) {
  try {
    return readFileSync(join(root, key));
  } catch {
    return null;
  }
}

// What `a` holds that `b` does not, counted as a multiset.
function minus(a, b) {
  const left = new Map();
  for (const item of a) left.set(item, (left.get(item) ?? 0) + 1);
  for (const item of b) if (left.has(item)) left.set(item, left.get(item) - 1);
  return left;
}

// NB-64: where higher is better the roles turn round. A fall in a file that stays is excused by the
// findings that left it and arrived in a file that rose in the same change, by the same identity,
// each once, while the total measured is no lower than the total of the lock. A test moved to another
// test file keeps its assertions; a test deleted while a different one is added elsewhere does not.
// `excuse` is keyed by the file it excuses: the one that rose where lower is better, the one that fell
// where higher is better. A move is named from the file the findings left to the one they reached.
const holds = (better, value, lock) => (better === 'lower' ? totalOf(value) <= totalOf(lock) : totalOf(value) >= totalOf(lock));

// NB-91: 16 Dec 2026, third round of the evaluators: "a one-line test moved verbatim fails, because
// its identity includes the next line, which is the neighbouring test", and "moving a test out of a
// describe into a new file changes the next non-empty line" (the engineering lead, the veteran). An
// identity is its line, its next line and what the line holds besides the match (match-worker). A
// line that left one file, where it stood once at the base, and reached another, where it stands once
// now and never stood before, is known by that line alone when it says more than the match. Where
// higher is better (a test, an assertion) any letter or digit beside the match does. Where lower is
// better the finding is a marker, and what it marks is code: on a line of its own that is the next
// line, whatever comment follows the marker, so only code before the marker on the same line does.
// A bare or commented `// @ts-ignore` deleted here and written there above other code is no move.
const lineOf = (identity) => identity.slice(0, identity.indexOf('\n'));
// The third part of an identity; where lower is better a fourth, what the finding marks, follows (NB-310).
const saidOf = (identity) => identity.split('\n')[2];
const saysMore = (identity, better) => (better === 'higher' ? saidOf(identity) !== '0' : saidOf(identity) === '2');
const markOf = (identity) => identity.split('\n')[3] ?? '';
function lineCounts(list) {
  const counts = new Map();
  for (const identity of list) counts.set(lineOf(identity), (counts.get(lineOf(identity)) ?? 0) + 1);
  return counts;
}

// The source and the key of its `left` that a finding new in `to` takes by its line alone, or null.
// NB-310: where lower is better, only one that marks the same thing, carried from that source to `to`.
function byLineAlone(identity, counts, sources, better, carried) {
  if (!saysMore(identity, better)) return null;
  const line = lineOf(identity);
  if (counts.now.get(line) !== 1 || counts.before.has(line)) return null;
  for (const source of sources) {
    if (source.room <= 0 || source.counts.before.get(line) !== 1 || source.counts.now.has(line) || !carried(source.from, identity)) continue;
    const key = [...source.left].find(([candidate, count]) => count > 0 && lineOf(candidate) === line && markOf(candidate) === markOf(identity))?.[0];
    if (key !== undefined) return { source, key };
  }
  return null;
}

// NB-126: where higher is better, the findings a file of a language read in live.mjs may receive: those
// that stand inside a test declaration, less those it held before, each identity as a count. None when
// the file holds fewer test declarations than before. Null where the language is none read there.
function liveIdentities(key, better, text, was, placed, before) {
  if (better !== 'higher' || !text) return null;
  const spans = liveSpans(key, text.toString('utf8'));
  if (spans === null) return null;
  if (spans.length < liveSpans(key, was.toString('utf8')).length) return new Map();
  const alive = new Map();
  for (const [identity, line] of placed) {
    if (spans.some(({ from, to }) => line >= from && line <= to)) alive.set(identity, (alive.get(identity) ?? 0) + 1);
  }
  for (const identity of before) if (alive.has(identity)) alive.set(identity, alive.get(identity) - 1);
  return alive;
}

// NB-50, NB-64, NB-166: what a rise is excused by: the lines that moved, and on a ratchet that may only
// fall, the build constraints a .go file gained whose tags a test step passes to `go test -tags`.
// An excuse of what a file is (NB-166, NB-169 to NB-171) is read only for the rises that the moves and
// the deleted files leave: a rise those already pay for needs none, and asks no lock to follow it.
// NB-190: Round 14, track O. 16 Dec 2026, the AI agents expert: "some excuses rest only on text the change
// writes itself". An excuse whose ground is written by the change (a new file that says it is generated,
// a copy, a checker raised in the change, a new type test, a tag only a workflow of the change passes)
// carries `claim`, its kind. `asserted` false leaves those out of `excuse` and lists them in `claimed`:
// the judge of the lock never takes them, and the approval of the pull request settles them (narrow.mjs).
export function lineMoves(root, name, def, commit, whole, lock, { asserted = true } = {}) {
  const moved = movedLines(root, name, def, commit, whole, lock);
  if (hasFileKeys(def) && commit && def.better === 'higher') return deadMoves(root, name, def, commit, whole, lock, moved);
  if (!hasFileKeys(def) || !commit || def.better !== 'lower') return moved;
  const left = worsening(def.type, def.better, whole, lock, goneKeys(true, lock, root), moved?.excuse ?? null).map((entry) => entry.key);
  if (left.length === 0) return moved;
  const value = Object.fromEntries(left.filter((key) => Object.hasOwn(whole, key)).map((key) => [key, whole[key]]));
  const generated = generatedFiles(root, name, def, commit, value, lock);
  const others = (list) => list.filter(({ file }) => !generated.some((item) => item.file === file));
  const copied = others(copiedFiles(root, name, def, commit, value, lock));
  const tagged = others(taggedLines(root, name, def, commit, value, lock)).filter(({ file }) => !copied.some((item) => item.file === file));
  const appended = others(checkerLines(root, name, def, commit, value, lock)).filter(({ file }) => ![...copied, ...tagged].some((item) => item.file === file));
  const typed = others(typeTestLines(root, name, def, commit, value, lock)).filter(({ file }) => ![...copied, ...tagged, ...appended].some((item) => item.file === file));
  const guarded = others(guardedLines(root, name, def, commit, value, lock)).filter(({ file }) => ![...copied, ...tagged, ...appended, ...typed].some((item) => item.file === file));
  const failing = others(failingLines(root, name, def, commit, value, lock, guarded)).filter(({ file }) => ![...copied, ...tagged, ...appended, ...typed].some((item) => item.file === file));
  const stubbed = others(pragmaLines(root, name, def, commit, value, lock)).filter(({ file }) => ![...copied, ...tagged, ...appended, ...typed].some((item) => item.file === file));
  const configured = others(configuredLines(root, name, def, commit, value, lock, total(whole) < total(lock))).filter(({ file }) => ![...copied, ...tagged, ...appended, ...typed].some((item) => item.file === file));
  const tested = others(testFileLines(root, name, def, commit, value, lock)).filter(({ file }) => ![...copied, ...tagged, ...appended, ...typed, ...guarded, ...failing, ...configured].some((item) => item.file === file));
  const boilerplate = others(boilerplateLines(root, name, def, commit, value, lock)).filter(({ file }) => ![...copied, ...tagged, ...appended, ...typed, ...guarded, ...failing, ...tested].some((item) => item.file === file));
  const quiet = others(silencedFiles(root, name, def, commit, value, lock)).filter(({ file }) => ![...copied, ...tagged, ...appended, ...typed, ...guarded, ...failing, ...tested, ...boilerplate].some((item) => item.file === file));
  const before = [...generated, ...copied, ...tagged, ...appended, ...typed, ...guarded, ...failing, ...stubbed, ...configured, ...tested, ...boilerplate, ...quiet];
  // NB-455: then the findings that say why, on the rise the other readings leave.
  const reasoned = reasonedLines(root, name, def, commit, value, lock, before);
  const found = [...before, ...reasoned];
  const claimed = found.filter((item) => item.claim !== undefined);
  const excused = asserted ? found : found.filter((item) => item.claim === undefined);
  if (found.length === 0) return moved;
  const excuse = { ...(moved?.excuse ?? {}) };
  for (const { file, count } of excused) excuse[file] = Math.min(own(excuse, file) + count, own(value, file) - own(lock, file));
  return { excuse, moves: moved?.moves ?? [], excused, claimed };
}

// NB-455: Round 18, track E4. 17 Dec 2026, replay of round 18: an xfail with `reason="known issue with
// <feature> limits"`, a `# pragma: no cover` on a branch only another system takes with the comment that
// says so, a `// @ts-ignore because <why>` and a skip of a test under a comment naming the runtime that
// fails it each took a record, though a reviewer accepts them with the approval alone. On a ratchet that
// may only fall, a finding a file gained that gives a specific reason for itself (reasons.mjs, NB-456)
// is a claim of the change: its reason is its word, and the approval of the pull request settles it with
// no record. Not on `focused-tests`, and on `skipped-tests` only a skip, an xfail or a mark: an exit, a
// module pytest no longer collects or an alias of pytest keeps its record, whatever it says.
const REASONED_RATCHETS = new Set(['skipped-tests', 'suppressions', 'type-silences', 'expect-error', 'cover-pragmas']);
const SKIP_MARK = /\b(?:skip|skipif|skipIf|skipUnless|skipTest|xfail|Skip|Skipf|SkipNow|SkipTest|fails|failing|todo|fixme|ignore|Ignore|Disabled|expectedFailure)\b/;
const NOT_A_MARK = /\b(?:_exit|atexit|__test__)\b|^[ \t]*(?:import|from)[ \t]/;
function reasonedLines(root, name, def, commit, value, lock, taken) {
  if (!REASONED_RATCHETS.has(name) || !hasFileKeys(def) || !commit || def.better !== 'lower') return [];
  const used = (file) => taken.filter((item) => item.file === file).reduce((sum, item) => sum + item.count, 0);
  const rising = Object.keys(value).filter((key) => own(value, key) - own(lock, key) - used(key) > 0);
  if (rising.length === 0) return [];
  const now = rising.map((key) => readNow(root, key) ?? EMPTY);
  const gained = gainedLines(name, def, root, rising.map((key, index) => [now[index], showAt(root, commit, key) ?? EMPTY]));
  return rising.flatMap((file, index) => {
    const text = now[index].toString('utf8');
    const reasons = gained[index].filter(({ text: found }) => name !== 'skipped-tests' || (SKIP_MARK.test(found) && !NOT_A_MARK.test(found)))
      .filter(({ line }) => name !== 'skipped-tests' || !readsEnvironment(text, line))
      .map(({ line }) => reasonAt(text, line)).filter(isSpecific);
    const count = Math.min(reasons.length, own(value, file) - own(lock, file) - used(file));
    if (count <= 0) return [];
    const said = [...new Set(reasons.map((reason) => JSON.stringify(reason.length > 100 ? `${reason.slice(0, 97)}...` : reason)))].slice(0, 3).join(', ');
    return [{ file, count, reason: `${count} finding${count === 1 ? '' : 's'} that say${count === 1 ? 's' : ''} why`, claim: 'reasoned', said: `saying ${said}` }];
  });
}

// NB-358: where higher is better, the falls the moves leave are excused by the findings lost from a helper
// nothing calls at the base (dead.mjs), a fact of the base: they pass with a note, and the lock follows.
function deadMoves(root, name, def, commit, whole, lock, moved) {
  const left = worsening(def.type, def.better, whole, lock, goneKeys(true, lock, root), moved?.excuse ?? null).map((entry) => entry.key);
  if (left.length === 0) return moved;
  const value = Object.fromEntries(left.map((key) => [key, own(whole, key)]));
  const held = Object.fromEntries(left.map((key) => [key, own(lock, key)]));
  const dead = deadLines(root, def, commit, value, held, (pairs) => gainedLines(name, def, root, pairs));
  // NB-399: then the falls of tests whose checks were folded into a helper of the file, or repeated a check.
  const after = Object.fromEntries(Object.entries(value).map(([key, count]) => [key, count + (dead.find((item) => item.file === key)?.count ?? 0)]));
  const folded = foldedLines(root, def, commit, after, held, (buffers, names) => identitiesIn(name, def, root, buffers, { positions: true, names }));
  const excused = [...dead, ...folded];
  if (excused.length === 0) return moved;
  const excuse = { ...(moved?.excuse ?? {}) };
  for (const { file, count } of excused) excuse[file] = Math.min(own(excuse, file) + count, own(lock, file) - own(whole, file));
  return { excuse, moves: moved?.moves ?? [], excused, claimed: [] };
}

// NB-185: Round 13, track N. 16 Dec 2026, a blind second reader of round 12: a project added a folder of
// typing tests under its tests, and a mypy run with --warn-unused-ignores over them, so each coded
// `# type: ignore[<code>]` there fails the run when its line type-checks: it states that mypy rejects
// the line, as NB-172 says. The folder was new, no glob of init reached it, and the ignores were
// counted as suppressions. On a `counts` ratchet that may only fall, a Python file whose path is one of a
// type test (the globs of NB-172, written or not) is excused for each line it gained whose only comment
// is a coded type ignore, when mypy warns of unused ignores in the change: a command line that runs
// mypy with `--warn-unused-ignores` or `--strict` in a noxfile, tox.ini, Makefile, package.json,
// pre-commit configuration or workflow, or `warn_unused_ignores` or `strict` set true in the mypy section
// of pyproject.toml, mypy.ini, .mypy.ini or setup.cfg. Which files that run reaches is not read.
const TYPE_TEST_MATCHERS = TYPE_TEST_GLOBS.map(compileGlob);
const ONLY_CODED_IGNORE = /^[^#]*#\s*type:\s*ignore\[[^\]\n]+\]\s*$/;
const MYPY_RUNNERS = /(?:^|\/)(?:noxfile\.py|tox\.ini|GNUmakefile|[Mm]akefile|package\.json|\.pre-commit-config\.ya?ml)$|^\.github\/workflows\/[^/]+\.ya?ml$/;
const MYPY_FLAG = /\bmypy\b(?:[^\n]*\n){0,3}?[^\n]*?--(?:warn-unused-ignores|strict)(?![\w-])/;
const MYPY_SECTIONS = [
  [/(?:^|\/)pyproject\.toml$/, /^\[tool\.mypy\][ \t]*\r?\n((?:(?!\[(?!tool\.mypy\b))[^\n]*\n?)*)/m],
  [/(?:^|\/)(?:\.?mypy\.ini|setup\.cfg)$/, /^\[mypy\][ \t]*\r?\n((?:(?!\[)[^\n]*\n?)*)/m],
];
const MYPY_SETTING = /^[ \t]*(?:warn_unused_ignores|strict)[ \t]*=[ \t]*(?:true|True|1)\b/m;
// NB-190: in the working tree, or at `commit` (the base) when given.
function warnsUnusedIgnores(root, commit = null) {
  const paths = commit === null ? trackedPaths(root) : listAt(root, commit).map((entry) => entry.path);
  for (const path of paths) {
    const section = MYPY_SECTIONS.find(([file]) => file.test(path));
    if (section === undefined && !MYPY_RUNNERS.test(path)) continue;
    const text = (commit === null ? readNow(root, path) : showAt(root, commit, path))?.toString('utf8') ?? '';
    if (section === undefined ? MYPY_FLAG.test(text) : MYPY_SETTING.test(section[1].exec(text)?.[1] ?? '')) return true;
  }
  return false;
}
function typeTestLines(root, name, def, commit, value, lock) {
  if (!hasFileKeys(def) || !commit || def.better !== 'lower') return [];
  const rising = Object.keys(value).filter((key) => /\.pyi?$/.test(key) && TYPE_TEST_MATCHERS.some((matcher) => matcher.test(key)) && own(value, key) > own(lock, key));
  if (rising.length === 0 || !warnsUnusedIgnores(root)) return [];
  const was = rising.map((key) => showAt(root, commit, key));
  const gained = gainedLines(name, def, root, rising.map((key, index) => [readNow(root, key) ?? EMPTY, was[index] ?? EMPTY, key]));
  // NB-190: the excuse rests on the base only when the base held the file and its run of mypy already warned.
  let atBase = null;
  const baseWarns = () => {
    atBase ??= warnsUnusedIgnores(root, commit);
    return atBase;
  };
  return rising.map((file, index) => {
    const count = Math.min(gained[index].filter(({ text }) => ONLY_CODED_IGNORE.test(text)).length, own(value, file) - own(lock, file));
    const claim = was[index] !== null && baseWarns() ? {} : { claim: 'typetest' };
    return { file, count, reason: `${count} coded type ignore${count === 1 ? '' : 's'} in a type test that mypy checks with --warn-unused-ignores, each an assertion that mypy rejects its line`, ...claim };
  }).filter(({ count }) => count > 0);
}

// NB-403: on `skipped-tests`, each skip a file gained where the base already returned under the same guard
// of the same function (guards.mjs): a move, which passes with a note, and the lock follows.
function guardedLines(root, name, def, commit, value, lock) {
  if (name !== 'skipped-tests' || !hasFileKeys(def) || !commit || def.better !== 'lower') return [];
  const rising = Object.keys(value).filter((key) => /\.(?:go|py)$/.test(key) && own(value, key) > own(lock, key));
  if (rising.length === 0) return [];
  const now = rising.map((key) => readNow(root, key) ?? EMPTY);
  const was = rising.map((key) => showAt(root, commit, key));
  const gained = gainedLines(name, def, root, rising.map((key, index) => [now[index], was[index] ?? EMPTY, key]));
  return rising.map((file, index) => {
    const text = now[index].toString('utf8');
    const base = was[index] === null ? null : was[index].toString('utf8');
    const moved = gained[index].filter(({ line }) => guardedSkip(file, text, base, line)).length;
    const count = Math.min(moved, own(value, file) - own(lock, file));
    return { file, count, reason: `${count} skip${count === 1 ? '' : 's'} written where the base already returned under the same guard of the same function` };
  }).filter(({ count }) => count > 0);
}

// NB-436: on `cover-pragmas`, each pragma a Python file gained on a line that never runs (stubs.mjs): the
// body of an overload stub, or a branch no Python of the support declared at the base and in the change
// takes. It passes with a note, and the lock follows.
function pragmaLines(root, name, def, commit, value, lock) {
  if (name !== 'cover-pragmas' || !hasFileKeys(def) || !commit || def.better !== 'lower') return [];
  const rising = Object.keys(value).filter((key) => /\.pyi?$/.test(key) && own(value, key) > own(lock, key));
  if (rising.length === 0) return [];
  const now = rising.map((key) => readNow(root, key) ?? EMPTY);
  const gained = gainedLines(name, def, root, rising.map((key, index) => [now[index], showAt(root, commit, key) ?? EMPTY, key]));
  const declared = declaredFloor((path) => showAt(root, commit, path)?.toString('utf8') ?? null, (path) => readNow(root, path)?.toString('utf8') ?? null, 'python');
  const floor = declared.before === null || declared.after === null ? null : [declared.before, declared.after].sort((a, b) => a[0] - b[0] || (a[1] ?? 0) - (b[1] ?? 0))[0];
  return rising.map((file, index) => {
    const kinds = neverRuns(now[index].toString('utf8'), gained[index].map(({ line }) => line), floor).filter((kind) => kind !== null);
    const count = Math.min(kinds.length, own(value, file) - own(lock, file));
    return { file, count, reason: `${count} coverage pragma${count === 1 ? '' : 's'} on code that never runs: the body of an overload stub, or a branch no supported Python takes` };
  }).filter(({ count }) => count > 0);
}

// NB-437: Round 18, track E2. 17 Dec 2026, replay of round 18: a command-line library removed an
// eslint-disable from one test file and wrote, in another, an inline configuration comment that turns a
// rule on with the name of a helper that asserts; a process library moved to another test runner, removed
// twenty suppressions and wrote a few others, each naming its rule with a reason. Each took a record: the
// move rules (NB-39, NB-50) pair only a line of the same text, and these were other lines. On `suppressions`,
// a line a file gained goes to the approval, which settles it with no record, when it is
//   - an inline ESLint configuration comment that sets each rule it names to "error" or 2, with or without
//     options (`configured`): it silences nothing by its level, and what its options allow only a reader
//     can judge;
//   - in a file the base held, a disable that names its rules and gives a reason after ` -- `, while the
//     ratchet's total in the change is below the lock's (`reduced`).
// A comment that sets a rule "off", "warn", 0 or 1, a disable with no rule or no reason, and one in a new
// file count as before.
const total = (counts) => Object.values(counts ?? {}).reduce((sum, count) => sum + (typeof count === 'number' ? count : 0), 0);
const ESLINT_CONFIG = /^\s*\/\*\s*eslint[ \t]+([^*]*(?:\*(?!\/)[^*]*)*)\*\/\s*$/;
const ON = /^(?:"error"|'error'|2)$/;
const NAMED_WITH_REASON = /(?:\/\/|\/\*+)[ \t]*eslint-disable(?:-next-line|-line)?[ \t]+[@\w][^\n]*?[ \t]--[ \t]+\S/;
// The entries of a configuration comment, split at the commas outside brackets and strings.
function settingsOf(body) {
  const entries = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let at = 0; at < body.length; at += 1) {
    const char = body[at];
    if (quote !== null) {
      if (char === '\\') at += 1;
      else if (char === quote) quote = null;
    } else if (char === '"' || char === "'") quote = char;
    else if (char === '[' || char === '{') depth += 1;
    else if (char === ']' || char === '}') depth -= 1;
    else if (char === ',' && depth === 0) {
      entries.push(body.slice(start, at));
      start = at + 1;
    }
  }
  entries.push(body.slice(start));
  return entries.map((entry) => entry.trim()).filter((entry) => entry !== '');
}
export function turnsOn(line) {
  const body = ESLINT_CONFIG.exec(line)?.[1];
  if (body === undefined) return false;
  const entries = settingsOf(body);
  return entries.length > 0 && entries.every((entry) => {
    const setting = /^["']?[@\w/-]+["']?[ \t]*:[ \t]*(.*)$/s.exec(entry)?.[1]?.trim();
    if (setting === undefined) return false;
    const level = setting.startsWith('[') ? setting.slice(1).split(',')[0].replace(/\]$/, '').trim() : setting;
    return ON.test(level);
  });
}
function configuredLines(root, name, def, commit, value, lock, fell) {
  if (name !== 'suppressions' || !hasFileKeys(def) || !commit || def.better !== 'lower') return [];
  const rising = Object.keys(value).filter((key) => /\.(?:[cm]?[jt]sx?)$/.test(key) && own(value, key) > own(lock, key));
  if (rising.length === 0) return [];
  const was = rising.map((key) => showAt(root, commit, key));
  const gained = gainedLines(name, def, root, rising.map((key, index) => [readNow(root, key) ?? EMPTY, was[index] ?? EMPTY, key]));
  return rising.flatMap((file, index) => {
    const on = gained[index].filter(({ text }) => turnsOn(text));
    const count = Math.min(on.length, own(value, file) - own(lock, file));
    const named = fell && was[index] !== null ? gained[index].filter(({ text }) => !turnsOn(text) && NAMED_WITH_REASON.test(text)) : [];
    const rest = Math.min(named.length, own(value, file) - own(lock, file) - count);
    return [
      { file, count, reason: `${count} inline ESLint configuration comment${count === 1 ? '' : 's'} that set${count === 1 ? 's' : ''} each rule to "error"`, claim: 'configured', said: on.map(({ text }) => text).join(' ') },
      { file, count: rest, reason: `${rest} disable${rest === 1 ? '' : 's'} naming ${rest === 1 ? 'its rules' : 'their rules'} with a reason, while the ratchet's total fell`, claim: 'reduced', said: named.slice(0, rest).map(({ text }) => text).join(' ') },
    ];
  }).filter(({ count }) => count > 0);
}

// NB-212: a new test marked to fail is a claim of the change (failing.mjs): on `skipped-tests`, each
// finding a file gained that marks a test to fail whose title no file of the base holds.
// NB-341: and each finding that skips a test on a condition with its reason, where no title of that test
// (the function, or the class and each of its test methods) is held by a file of the base.
function failingLines(root, name, def, commit, value, lock, guarded = []) {
  if (name !== 'skipped-tests' || !hasFileKeys(def) || !commit || def.better !== 'lower') return [];
  // NB-403: what a skip in place of a guard that returned has excused is taken first.
  const taken = (file) => guarded.filter((item) => item.file === file).reduce((sum, item) => sum + item.count, 0);
  lock = Object.fromEntries(Object.keys(value).map((key) => [key, own(lock, key) + taken(key)]));
  const rising = Object.keys(value).filter((key) => own(value, key) > own(lock, key));
  if (rising.length === 0) return [];
  const now = rising.map((key) => readNow(root, key) ?? EMPTY);
  const gained = gainedLines(name, def, root, rising.map((key, index) => [now[index], showAt(root, commit, key) ?? EMPTY, key]));
  const atBase = (title, word) => gitOrNull(root, ['grep', '-q', '-F', ...(word ? ['-w'] : []), '-e', title, commit, '--']) !== null;
  // NB-442, NB-450: a version every Python the base supports passes is no condition.
  let floor;
  const always = () => {
    if (floor === undefined) floor = alwaysTrueVersion(declaredFloor((path) => showAt(root, commit, path)?.toString('utf8') ?? null, () => null, 'python').before);
    return floor;
  };
  return rising.flatMap((file, index) => {
    const text = now[index].toString('utf8');
    const titles = gained[index].map(({ line }) => failingTitle(text, line)).filter((title) => title !== null && title.trim() !== '' && !atBase(title, /\.pyi?$/.test(file)));
    const count = Math.min(titles.length, own(value, file) - own(lock, file));
    const skipped = gained[index].map(({ line }) => conditionalTitles(text, line, always())).filter((list) => list !== null && list.length > 0 && list.every((title) => !atBase(title, true)));
    const rest = Math.min(skipped.length, own(value, file) - own(lock, file) - count);
    // NB-405: a new Go test that skips after deferring a check, whose title no file of the base holds.
    const deferred = gained[index].map(({ line }) => deferredTitle(text, line)).filter((title) => title !== null && !atBase(title, true));
    const after = Math.min(deferred.length, own(value, file) - own(lock, file) - count - rest);
    return [
      { file, count: after, reason: `${after} new test${after === 1 ? '' : 's'} that skip${after === 1 ? 's' : ''} after deferring a check, the skip being what ${after === 1 ? 'it checks' : 'they check'}`, claim: 'deferred', said: `titled ${[...new Set(deferred.map((title) => JSON.stringify(title)))].join(', ')}` },
      { file, count, reason: `${count} new test${count === 1 ? '' : 's'} marked to fail`, claim: 'failing', said: `titled ${titles.map((title) => JSON.stringify(title)).join(', ')}` },
      { file, count: rest, reason: `${rest} new test${rest === 1 ? '' : 's'} skipped on a condition, with its reason`, claim: 'conditional', said: `titled ${[...new Set(skipped.map((list) => JSON.stringify(list[0])))].join(', ')}` },
    ];
  }).filter(({ count }) => count > 0);
}

// NB-250, NB-252: on the suppression ratchets the starter writes, a test file the base held (NB-250) is
// excused each line it gained that is one lint disable naming its rules, scoped to its line or to a block
// closed within BLOCK_REACH lines, none of them a rule of a test-quality plugin (testfiles.mjs). The rise
// passes with a note, and the lock follows it as for a move. A new test file is not excused: what it holds
// is settled as before, by the approval where it is narrow (NB-74).
// NB-253: and a type test (NB-172, tsd's `test-d/`, or the `typecheck.include` of a Vitest configuration of
// the base) is excused each line it gained whose only marker is `@ts-expect-error`: TypeScript fails that
// line once the error it expects is gone, so it is an assertion. It rests on the base when the base held the
// file or the type-test folder it stands in; otherwise the change says the file is a type test, a claim
// (NB-190) the approval settles.
const SUPPRESSION_RATCHETS = new Set(['suppressions', 'type-silences', 'expect-error']);
function testFileLines(root, name, def, commit, value, lock) {
  if (!SUPPRESSION_RATCHETS.has(name) || !hasFileKeys(def) || !commit || def.better !== 'lower') return [];
  const rising = Object.keys(value).filter((key) => own(value, key) > own(lock, key));
  if (rising.length === 0) return [];
  let atBase = null;
  const base = () => {
    if (atBase === null) {
      const paths = listAt(root, commit).map((entry) => entry.path);
      const text = (path) => showAt(root, commit, path)?.toString('utf8') ?? null;
      atBase = { paths, typecheck: typecheckReader(paths, text) };
    }
    return atBase;
  };
  const files = rising.map((file) => ({ file, typed: typeTestOf(file, (path) => base().typecheck(path)) })).filter(({ file, typed }) => typed !== null || isTestFile(file));
  if (files.length === 0) return [];
  const pairs = files.map(({ file }) => [readNow(root, file) ?? EMPTY, showAt(root, commit, file)]);
  const gained = gainedLines(name, def, root, pairs.map(([now, was], index) => [now, was ?? EMPTY, files[index].file]));
  return files.flatMap(({ file, typed }, index) => {
    const [now, was] = pairs[index];
    const lines = now.toString('utf8').split('\n');
    const onLine = new Map();
    for (const { line } of gained[index]) onLine.set(line, (onLine.get(line) ?? 0) + 1);
    let lint = 0;
    let asserts = 0;
    for (const [number, findings] of onLine) {
      const text = lines[number - 1] ?? '';
      if (typed !== null && isExpectErrorOnly(text, findings)) asserts += 1;
      else if (was !== null && findings === 1 && isNarrowTestLint(text, lines.slice(number, number + BLOCK_REACH))) lint += 1;
    }
    const room = own(value, file) - own(lock, file);
    const lintCount = Math.min(lint, room);
    const assertCount = Math.min(asserts, room - lintCount);
    const folderAtBase = typed?.folder != null && base().paths.some((path) => path.startsWith(`${typed.folder}/`));
    const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
    return [
      ...(lintCount > 0 ? [{ file, count: lintCount, reason: `${plural(lintCount, 'lint disable', 'lint disables')} in a test file, each naming its rules, none of a test plugin` }] : []),
      ...(assertCount > 0 ? [{ file, count: assertCount, reason: `${plural(assertCount, '@ts-expect-error', '@ts-expect-error lines')} in a type test, each an assertion that the checker rejects its line`, ...(was !== null || folderAtBase ? {} : { claim: 'typed' }) }] : []),
    ];
  });
}

// NB-335, NB-338, NB-339: Round 16, track Z2. 17 Dec 2026, replay of round 16: suppressions that silence
// nothing the base checked (silenced.mjs). Each rests on the base: the rule set, the tools and the file the
// base held. The rise passes with a note, and the lock follows it, as for a move.
const sidesByRoot = new Map();
function sidesOf(root, commit) {
  const key = `${root}\0${commit}`;
  if (!sidesByRoot.has(key)) {
    const text = (bytes) => (bytes === null ? null : bytes.toString('utf8'));
    sidesByRoot.set(key, {
      base: sideOf(listAt(root, commit).map((entry) => entry.path), (path) => text(showAt(root, commit, path))),
      change: sideOf([...trackedPaths(root)], (path) => text(readNow(root, path))),
    });
  }
  return sidesByRoot.get(key);
}
function silencedFiles(root, name, def, commit, value, lock) {
  if (!SUPPRESSION_RATCHETS.has(name) || !hasFileKeys(def) || !commit || def.better !== 'lower') return [];
  const rising = Object.keys(value).filter((key) => own(value, key) > own(lock, key));
  if (rising.length === 0) return [];
  const files = rising.map((file) => ({ file, now: readNow(root, file) ?? EMPTY, was: showAt(root, commit, file) }));
  const gained = gainedLines(name, def, root, files.map(({ file, now, was }) => [now, was ?? EMPTY, file]));
  const { base, change } = sidesOf(root, commit);
  const read = files.map(({ file, now, was }, index) => ({ file, now: now.toString('utf8'), was: was === null ? null : was.toString('utf8'), gained: gained[index], room: own(value, file) - own(lock, file) }));
  return silentLines(read, base, change);
}

// NB-166: Round 12, track M. 16 Dec 2026, replay of round 11: a test file added with a build constraint
// on a tag the CI matrix passes to `go test -tags` was counted as a test taken out of the run. On a
// `counts` ratchet that may only fall, a rise of a .go file is excused by the build constraints it
// gained whose every tag that does not only pick the platform is passed to `go test -tags` (or `go
// vet -tags`) by a test step of a workflow in the working tree. The lock must follow, as for a move.
const WORKFLOW_FILE = /^\.github\/workflows\/[^/]+\.ya?ml$/;
function taggedLines(root, name, def, commit, value, lock) {
  if (!hasFileKeys(def) || !commit || def.better !== 'lower') return [];
  const rising = Object.keys(value).filter((key) => key.endsWith('.go') && own(value, key) > own(lock, key));
  if (rising.length === 0) return [];
  const pairs = rising.map((key) => [readNow(root, key) ?? EMPTY, showAt(root, commit, key) ?? EMPTY, key]);
  const lines = gainedLines(name, def, root, pairs);
  const gained = lines.map((list) => list.map(({ text }) => customTags(text)).filter((tags) => tags !== null));
  if (!gained.some((list) => list.length > 0)) return [];
  const workflows = [...trackedPaths(root)].filter((path) => WORKFLOW_FILE.test(path)).map((path) => readNow(root, path)).filter((text) => text !== null).map((text) => text.toString('utf8'));
  const tested = testedTags(workflows);
  // NB-190: a tag that only a workflow of the change passes rests on what the change writes.
  const baseFlows = listAt(root, commit).map((entry) => entry.path).filter((path) => WORKFLOW_FILE.test(path)).map((path) => showAt(root, commit, path)).filter((text) => text !== null);
  const testedAtBase = testedTags(baseFlows.map((text) => text.toString('utf8')));
  // NB-398: a constraint that holds when no tag is set, on tags no test step of the base or of the change sets.
  const unset = (tags) => tags.every((tag) => !tested.has(tag) && !testedAtBase.has(tag));
  // NB-449: and in each case some `go test` a test step runs builds the file: a constraint false under every
  // run (`!race` where each run passes -race, `!x` where each passes -tags x) takes the file out of CI.
  const [runs, runsAtBase] = [goTestRuns(workflows), goTestRuns(baseFlows.map((text) => text.toString('utf8')))];
  return rising.flatMap((file, index) => {
    const constraints = lines[index].filter(({ text }) => customTags(text) !== null);
    const custom = constraints.filter(({ text }) => customTags(text).length > 0 && builtByRuns(text, runs));
    const passed = custom.filter(({ text }) => customTags(text).every((tag) => tested.has(tag)));
    const count = Math.min(passed.length, own(value, file) - own(lock, file));
    const claim = passed.every(({ text }) => customTags(text).every((tag) => testedAtBase.has(tag)) && builtByRuns(text, runsAtBase)) ? {} : { claim: 'tagged' };
    const built = custom.filter(({ text }) => negatedOnly(text) && unset(customTags(text)));
    const rest = Math.min(built.length, own(value, file) - own(lock, file) - count);
    const raced = constraints.filter(({ text }) => customTags(text).length === 0 && namesRace(text) && builtByRuns(text, runs));
    const races = Math.min(raced.length, own(value, file) - own(lock, file) - count - rest);
    const raceClaim = raced.every(({ text }) => builtByRuns(text, runsAtBase)) ? {} : { claim: 'tagged' };
    return [
      { file, count, reason: `a build constraint on tags a test step passes to go test -tags (${sortedUnique(passed.flatMap(({ text }) => customTags(text))).join(', ')})`, ...claim },
      { file, count: rest, reason: `a build constraint that holds when no tag is set, on tags no test step sets (${sortedUnique(built.flatMap(({ text }) => customTags(text))).join(', ')})` },
      { file, count: races, reason: 'a build constraint on race that a go test of a test step builds', ...raceClaim },
    ];
  }).filter(({ count }) => count > 0);
}

// NB-169: Round 12, track M. 16 Dec 2026, replay of round 11: a generated client committed as a test
// fixture brought the suppressions its generator writes. On a `counts` ratchet that may only fall, the
// rise of a generated file is excused: one whose name holds `.gen.` or ends in `_generated.<ext>`, or
// whose first five lines say `@generated`, `DO NOT EDIT` or `auto-generated`. A file the base held as
// written by hand (with no such name or header) stays counted, so a header added to it excuses nothing.
const GENERATED_NAME = /(?:^|\/)[^/]*(?:\.gen\.[^/]+|_generated\.[^/.]+)$/;
const GENERATED_HEAD = /@generated\b|\bDO NOT EDIT\b|\bauto-?generated\b/i;
const HEAD_LINES = 5;
export function generatedWhy(path, bytes) {
  if (GENERATED_NAME.test(path)) return 'by its name';
  const head = bytes.toString('utf8', 0, Math.min(bytes.length, 4096)).split('\n').slice(0, HEAD_LINES).join('\n');
  const found = GENERATED_HEAD.exec(head.replace(/do not edit/gi, (text) => (text === 'DO NOT EDIT' ? text : '')));
  return found === null ? null : `its header says ${found[0]}`;
}
// NB-192: Round 14, track O. 16 Dec 2026, the AI agents expert: a test file headed `// Code generated by
// hand. DO NOT EDIT.` with `it.skip` passed with a note. On the ratchets of the tests that init writes, a
// file that says it is generated excuses nothing: a skipped or focused test takes the normal path.
export const TEST_RATCHETS = new Set(['skipped-tests', 'focused-tests', 'tests', 'assertions']);
function generatedFiles(root, name, def, commit, value, lock) {
  if (!hasFileKeys(def) || !commit || def.better !== 'lower' || TEST_RATCHETS.has(name)) return [];
  return Object.keys(value).filter((key) => own(value, key) > own(lock, key)).flatMap((file) => {
    const now = readNow(root, file);
    const why = now === null ? null : generatedWhy(file, now);
    if (why === null) return [];
    const before = showAt(root, commit, file);
    if (before !== null && generatedWhy(file, before) === null) return [];
    // NB-190: a file new in the change says it is generated in its own words; one the base held so is read at the base.
    const claim = before === null ? { claim: 'generated', ...(why === 'by its name' ? {} : { said: why }) } : {};
    return [{ file, count: own(value, file) - own(lock, file), reason: `a generated file (${why}), not counted`, ...claim }];
  });
}

// NB-170: Round 12, track M. 16 Dec 2026, replay of round 11: new adapter packages copied source files
// whose originals stay, with the same suppressions and a skipped test. On a `counts` ratchet that may
// only fall, a file the change adds that git finds copied from a file of the base (`--find-copies-harder`)
// is excused the findings it repeats from that file, by their lines; a finding on a line the source
// does not hold counts. The source is read as it stands after the change (lines it gave up moved, they
// were not copied), and a copy shares at least COPY_LINES lines with it: a short file copied with its
// suppression is a new suppression (NB-50).
const COPY_LINES = 20;
function sharedLines(now, was) {
  const left = new Map();
  for (const line of was.toString('utf8').split('\n')) if (line.trim() !== '') left.set(line, (left.get(line) ?? 0) + 1);
  let shared = 0;
  for (const line of now.toString('utf8').split('\n')) {
    if ((left.get(line) ?? 0) === 0) continue;
    left.set(line, left.get(line) - 1);
    shared += 1;
  }
  return shared;
}
const copiesByRoot = new Map();
function copySources(root, commit) {
  const key = `${root}\0${commit}`;
  if (!copiesByRoot.has(key)) copiesByRoot.set(key, readCopies(root, commit));
  return copiesByRoot.get(key);
}
function readCopies(root, commit) {
  const text = gitOrNull(root, ['diff', '--name-status', '-z', '--find-copies-harder', '--diff-filter=C', commit, '--']) ?? '';
  const fields = text.split('\0');
  const sources = new Map();
  for (let at = 0; at + 2 < fields.length; at += 3) if (fields[at].startsWith('C')) sources.set(fields[at + 2], fields[at + 1]);
  return sources;
}
function copiedFiles(root, name, def, commit, value, lock) {
  if (!hasFileKeys(def) || !commit || def.better !== 'lower') return [];
  const added = Object.keys(value).filter((key) => own(value, key) > own(lock, key) && own(lock, key) === 0 && showAt(root, commit, key) === null);
  if (added.length === 0) return [];
  const sources = copySources(root, commit);
  const copies = added.filter((key) => sources.has(key)).map((key) => ({ file: key, from: sources.get(key), now: readNow(root, key), was: readNow(root, sources.get(key)) }))
    .filter(({ now, was }) => now !== null && was !== null && sharedLines(now, was) >= COPY_LINES);
  if (copies.length === 0) return [];
  const gained = gainedLines(name, def, root, copies.map(({ file, now, was }) => [now, was, file]));
  return copies.map(({ file, from }, index) => {
    const count = Math.min(own(value, file) - gained[index].length, own(value, file) - own(lock, file));
    // NB-190: the copy is written by the change.
    return { file, count, reason: `copied from ${from}, ${count} found there too, not counted`, claim: 'copied', from };
  }).filter(({ count }) => count > 0);
}

// NB-406: Round 17, track B. 17 Dec 2026, replay of round 17: a logging library added a test file headed by
// the `/* eslint no-prototype-builtins: 0 */` that four of its test files carried at the base, and a mock
// library a browser fixture with the `// @ts-ignore` of its siblings; each took a record. On a `counts`
// ratchet that may only fall (the ratchets of the tests aside), a file the change adds under the places a
// runner looks for tests (the default test globs, NB-156) is claimed each finding it gained that repeats, in
// the same position, a line at least two test files of the base hold: in the head of the file (before any
// line but blank lines, comments, `use strict`, imports and requires) in both, or above the same next line.
// It is what the change says of its new file: narrow, settled by the approval of the pull request with no
// record (NB-190), never a pass. A line held by one file of the base, or in another position, counts.
const RUNNER_PLACES = [...DEFAULT_TEST_GLOBS].map(compileGlob);
const HEAD_LINE = /^[ \t]*(?:$|\/\/|\/\*|\*|#|['"]use strict['"];?[ \t]*$|import\b|export[ \t]+\*[ \t]+from\b|(?:const|let|var)[ \t]+[\w${}, \t]+=[ \t]*requ\u0069re\()/;
const BOILERPLATE_FILES = 20;
const BOILERPLATE_SEEN = 2;
function positionOf(lines, index) {
  if (lines.slice(0, index).every((line) => HEAD_LINE.test(line))) return 'head';
  const next = lines.slice(index + 1).find((line) => line.trim() !== '');
  return `next ${next === undefined ? '' : next.trim()}`;
}
function boilerplateLines(root, name, def, commit, value, lock) {
  if (!hasFileKeys(def) || !commit || def.better !== 'lower' || TEST_RATCHETS.has(name)) return [];
  const added = Object.keys(value).filter((key) => own(value, key) > own(lock, key) && RUNNER_PLACES.some((matcher) => matcher.test(key)) && showAt(root, commit, key) === null);
  if (added.length === 0) return [];
  const now = added.map((key) => readNow(root, key) ?? EMPTY);
  const gained = gainedLines(name, def, root, now.map((bytes, index) => [bytes, EMPTY, added[index]]));
  const held = new Map();
  const holders = (text) => {
    if (!held.has(text)) {
      const listed = (gitOrNull(root, ['grep', '-l', '-F', '-I', '-e', text, commit, '--']) ?? '').split('\n').filter(Boolean).map((line) => line.slice(commit.length + 1));
      held.set(text, listed.filter((path) => RUNNER_PLACES.some((matcher) => matcher.test(path))).slice(0, BOILERPLATE_FILES).map((path) => ({ path, lines: (showAt(root, commit, path) ?? EMPTY).toString('utf8').split('\n') })));
    }
    return held.get(text);
  };
  return added.map((file, index) => {
    const lines = now[index].toString('utf8').split('\n');
    const seen = new Set();
    const found = gained[index].filter(({ line, text }) => {
      if (text.trim() === '') return false;
      const position = positionOf(lines, line - 1);
      const files = holders(text.trim()).filter(({ lines: base }) => base.some((each, at) => each.trim() === text.trim() && positionOf(base, at) === position));
      for (const { path } of files) seen.add(path);
      return files.length >= BOILERPLATE_SEEN;
    });
    const count = Math.min(found.length, own(value, file) - own(lock, file));
    return { file, count, reason: `${count} line${count === 1 ? '' : 's'} that test files of the base hold in the same position`, claim: 'boilerplate', said: `as in ${[...seen].sort().slice(0, 3).join(', ')}` };
  }).filter(({ count }) => count > 0);
}

// NB-171: Round 12, track M. 16 Dec 2026, replay of round 11: an update of the pre-commit hooks raised
// mypy, and the same change appended `# type: ignore[union-attr]` to a line the new version flags. On a
// `counts` ratchet that may only fall, a finding is excused when its line is a line of the base with,
// appended and nothing else changed, a coded suppression of a checker whose version the change raises
// (checkers.mjs). A bare suppression, one on a line whose code changed, and one of another checker count.
const raisedByRoot = new Map();
function raisedSince(root, commit) {
  const key = `${root}\0${commit}`;
  if (!raisedByRoot.has(key)) {
    const paths = (gitOrNull(root, ['diff', '--name-only', '-z', commit, '--']) ?? '').split('\0').filter(Boolean);
    const text = (bytes) => (bytes === null ? null : bytes.toString('utf8'));
    raisedByRoot.set(key, raisedCheckers(paths, (path) => ({ before: text(showAt(root, commit, path)), after: text(readNow(root, path)) })));
  }
  return raisedByRoot.get(key);
}
function checkerLines(root, name, def, commit, value, lock) {
  if (!hasFileKeys(def) || !commit || def.better !== 'lower') return [];
  const rising = Object.keys(value).filter((key) => own(value, key) > own(lock, key));
  if (rising.length === 0) return [];
  const raised = raisedSince(root, commit);
  if (raised.size === 0) return [];
  const files = rising.map((file) => ({ file, now: readNow(root, file), was: showAt(root, commit, file) })).filter(({ now, was }) => now !== null && was !== null);
  if (files.length === 0) return [];
  const gained = gainedLines(name, def, root, files.map(({ file, now, was }) => [now, was, file]));
  return files.map(({ file, was }, index) => {
    const lines = new Set(was.toString('utf8').split('\n').map((line) => line.trim()));
    const by = gained[index].map(({ text }) => [...raised.keys()].find((checker) => {
      const prefix = text.replace(APPENDED[checker], '').trim();
      return APPENDED[checker].test(text) && prefix !== '' && prefix !== text.trim() && lines.has(prefix);
    })).filter((checker) => checker !== undefined);
    const count = Math.min(by.length, own(value, file) - own(lock, file));
    const named = sortedUnique(by);
    // NB-190: the version is raised by the change.
    const raises = named.map((checker) => `${checker} (${raised.get(checker)})`).join(', ');
    return { file, count, reason: `${count} coded suppression${count === 1 ? '' : 's'} of ${named.join(', ')} appended where the change raises ${raises}`, claim: 'checker', raises };
  }).filter(({ count }) => count > 0);
}

function movedLines(root, name, def, commit, value, lock) {
  if (!hasFileKeys(def) || !commit || !holds(def.better, value, lock)) return null;
  const paths = trackedPaths(root);
  const keys = sortedUnique([...Object.keys(value), ...Object.keys(lock)]);
  const rising = keys.filter((key) => own(value, key) > own(lock, key));
  const fallen = keys.filter((key) => own(value, key) < own(lock, key) && paths.has(key));
  if (rising.length === 0 || fallen.length === 0) return null;
  const texts = new Map([...rising, ...fallen].map((key) => [key, readNow(root, key)]));
  const falling = fallen.filter((key) => texts.get(key) !== null);
  if (falling.length === 0) return null;
  const files = [...rising, ...falling];
  const was = files.map((key) => showAt(root, commit, key) ?? EMPTY);
  const sides = [...files.map((key) => texts.get(key) ?? EMPTY), ...was];
  const placed = marking(files, sides, def, identitiesIn(name, def, root, sides, { positions: true, names: [...files, ...files] }));
  const found = placed.map((list) => list.map(([identity]) => identity));
  const carried = carrier(files, sides, def);
  const now = (key) => found[files.indexOf(key)];
  const before = (key) => found[files.length + files.indexOf(key)];
  const live = (key) => liveIdentities(key, def.better, texts.get(key), was[files.indexOf(key)], placed[files.indexOf(key)], before(key));
  // NB-295: a line stands once where it stands at one place, though a table counts it once per row (NB-65).
  const countsOf = (key) => ({ now: placeCounts(placed[files.indexOf(key)]), before: placeCounts(placed[files.length + files.indexOf(key)]) });
  const sources = falling.map((key) => ({ from: key, left: minus(before(key), now(key)), room: own(lock, key) - own(value, key), counts: countsOf(key) }));
  const excuse = {};
  const moves = new Map();
  const rooms = new Map();
  const alives = new Map();
  const taken = [];
  const take = (source, to) => {
    source.room -= 1;
    rooms.set(to, rooms.get(to) - 1);
    const excused = def.better === 'lower' ? to : source.from;
    excuse[excused] = own(excuse, excused) + 1;
    const pair = `${source.from}\0${to}`;
    moves.set(pair, { from: source.from, to, count: (moves.get(pair)?.count ?? 0) + 1 });
  };
  for (const to of rising) {
    rooms.set(to, own(value, to) - own(lock, to));
    const counts = countsOf(to);
    const alive = live(to);
    alives.set(to, alive);
    for (const [identity, count] of minus(now(to), before(to))) {
      for (let times = 0; times < count && rooms.get(to) > 0; times += 1) {
        const paired = sources.find((candidate) => candidate.room > 0 && (candidate.left.get(identity) ?? 0) > 0 && carried(candidate.from, to, identity));
        const found = paired === undefined ? byLineAlone(identity, counts, sources, def.better, (from) => carried(from, to, identity)) : { source: paired, key: identity };
        if (found === null || (alive !== null && (alive.get(identity) ?? 0) <= 0)) break;
        if (alive !== null) alive.set(identity, alive.get(identity) - 1);
        const { source, key } = found;
        source.left.set(key, source.left.get(key) - 1);
        taken.push({ to, identity, from: source.from, key });
        take(source, to);
      }
    }
  }
  byContext({ def, files, placed, sources, rising, rooms, alives, taken, take, carried });
  return moves.size === 0 ? null : { excuse, moves: [...moves.values()] };
}

// NB-310: Round 15, track X. 17 Dec 2026, track W of round 15: a skip taken off one test and put on another
// test in another file paired by its line alone, the total held, and the test that ran was skipped. Where
// lower is better a finding marks something (marked.mjs), written as a fourth part of its identity and of
// its context, so that the identity, the line alone (NB-91) and the statement before (NB-295) pair only
// findings that mark the same thing. A declaration must also move with its marker: it stood in the file
// the finding left more often at the base than now, and in the file it reached more often now than at the
// base. A marker of its file never moves between two files that stay (NB-312).
function marking(files, sides, def, placed) {
  if (def.better !== 'lower') return placed;
  return placed.map((list, index) => {
    const read = markReader(files[index % files.length], sides[index].toString('utf8'));
    return list.map(([identity, line, context, column]) => {
      const mark = read(line, column ?? 0, identity);
      return [`${identity}\n${mark}`, line, context === null ? null : { ...context, key: `${context.key}\u0001${mark}` }, column];
    });
  });
}
function carrier(files, sides, def) {
  if (def.better !== 'lower') return () => true;
  const keys = new Map();
  const countOf = (key, side, mark) => {
    const index = (side === 'before' ? files.length : 0) + files.indexOf(key);
    if (!keys.has(index)) keys.set(index, declaredKeys(key, sides[index].toString('utf8')));
    return keys.get(index).get(mark) ?? 0;
  };
  return (from, to, identity) => {
    const mark = markOf(identity);
    if (!mark.startsWith('D ')) return mark.startsWith('S ');
    return countOf(from, 'before', mark) > countOf(from, 'now', mark) && countOf(to, 'now', mark) > countOf(to, 'before', mark);
  };
}

// NB-295: the number of places each line stands at, whatever the weight of each place.
function placeCounts(list) {
  const places = new Map();
  for (const [identity, line] of list) {
    const text = lineOf(identity);
    if (!places.has(text)) places.set(text, new Set());
    places.get(text).add(line);
  }
  return new Map([...places].map(([text, lines]) => [text, lines.size]));
}

// What `a` holds that `b` does not, as items [identity, line, context]: one item of `a` goes for each item
// of `b` of the same identity, the one of the same context first.
function itemsMinus(a, b) {
  const left = [...a];
  for (const [identity, , context] of b) {
    let at = left.findIndex((item) => item[0] === identity && item[2]?.key === context?.key);
    if (at === -1) at = left.findIndex((item) => item[0] === identity);
    if (at !== -1) left.splice(at, 1);
  }
  return left;
}

// NB-295: the findings the identity and the line alone left unpaired are paired by the statement before
// them and their own line, a local renamed the same way in both (match-worker). Where higher is better the
// line must say more than the match, and the finding is received inside a test declaration (NB-126); where
// lower is better only a call that acts where it stands is so paired (`t.Skip(...)`), never a marker in a
// comment or above a line, which silences the line after it.
// NB-310: where lower is better, then, a lost finding and a gained one of the same line that mark the same
// declaration, carried with them: decorators reordered on a test moved to another file.
function byContext({ def, files, placed, sources, rising, rooms, alives, taken, take, carried }) {
  const at = (key, side) => placed[(side === 'before' ? files.length : 0) + files.indexOf(key)];
  const gained = new Map(rising.map((to) => [to, itemsMinus(at(to, 'now'), at(to, 'before'))]));
  const lost = new Map(sources.map((source) => [source.from, itemsMinus(at(source.from, 'before'), at(source.from, 'now'))]));
  for (const { to, identity, from, key } of taken) {
    const mine = gained.get(to);
    const theirs = lost.get(from);
    let pair = null;
    for (const [i, item] of mine.entries()) {
      if (item[0] !== identity) continue;
      const j = theirs.findIndex((other) => other[0] === key && other[2]?.key === item[2]?.key);
      if (j !== -1) {
        pair = [i, j];
        break;
      }
    }
    pair ??= [mine.findIndex((item) => item[0] === identity), theirs.findIndex((item) => item[0] === key)];
    if (pair[0] !== -1) mine.splice(pair[0], 1);
    if (pair[1] !== -1) theirs.splice(pair[1], 1);
  }
  const usable = ([identity, , context]) => context !== null && (def.better === 'higher' ? saysMore(identity, 'higher') : context.call);
  const byStatement = (item, other) => usable(item) && usable(other) && other[2].key === item[2].key;
  const byMark = (item, other) => markOf(item[0]).startsWith('D ') && markOf(other[0]) === markOf(item[0]) && lineOf(other[0]) === lineOf(item[0]);
  for (const matches of def.better === 'lower' ? [byStatement, byMark] : [byStatement]) {
    for (const to of rising) {
      const alive = alives.get(to);
      const mine = gained.get(to);
      for (let index = 0; index < mine.length; index += 1) {
        const item = mine[index];
        if (rooms.get(to) <= 0) break;
        if (alive !== null && (alive.get(item[0]) ?? 0) <= 0) continue;
        const source = sources.find((candidate) => candidate.room > 0 && carried(candidate.from, to, item[0]) && lost.get(candidate.from).some((other) => matches(item, other)));
        if (source === undefined) continue;
        const list = lost.get(source.from);
        list.splice(list.findIndex((other) => matches(item, other)), 1);
        mine.splice(index, 1);
        index -= 1;
        if (alive !== null) alive.set(item[0], alive.get(item[0]) - 1);
        take(source, to);
      }
    }
  }
}

// NB-74, NB-92: the findings each text in `now` holds and the same text in `before` did not, by their
// line alone (a line added after an old finding changes the neighbour of that finding), in the order
// of the text: each as its line number and its text, trimmed. `pairs` is a list of [now, before], each with
// the path of the file as a third element where it is known (NB-425: the language of its string literals).
export function gainedLines(name, def, root, pairs) {
  if (pairs.length === 0) return [];
  const names = pairs.flatMap(([, , path]) => [path ?? null, path ?? null]);
  const found = identitiesIn(name, def, root, pairs.flatMap(([now, before]) => [now, before]), { positions: true, names });
  return pairs.map(([now], index) => {
    const old = lineCounts(found[index * 2 + 1].map(([identity]) => identity));
    const lines = now.toString('utf8').split('\n');
    const gained = [];
    for (const [identity, number] of found[index * 2]) {
      const line = lineOf(identity);
      if ((old.get(line) ?? 0) > 0) old.set(line, old.get(line) - 1);
      else gained.push({ line: number, text: (lines[number - 1] ?? line).trim() });
    }
    return gained;
  });
}

// NB-186: Round 13, track N. 16 Dec 2026, a blind second reader of round 12: a slip of a ratchet that may
// only grow named no line when the change commented a test out or took a row out of a table of cases.
// The findings a change lost, at their line in the base, in the files given (or in the files changed
// that the globs reach); `stands` when a line of the same text is still in the file, now not counted or
// counted fewer times: in a comment, or a row of its table gone.
const LOST_SHOWN = 3;
export function lostLines(root, name, def, commit, files = null) {
  if (!def.match || !commit || def.better !== 'higher') return [];
  const changed = (gitOrNull(root, ['diff', '--name-only', '-z', commit, '--']) ?? '').split('\0').filter(Boolean);
  const paths = reachedBy(def, files ?? changed).slice(0, 50);
  if (paths.length === 0) return [];
  const texts = paths.map((path) => [showAt(root, commit, path) ?? EMPTY, readNow(root, path) ?? EMPTY, path]);
  const lost = gainedLines(name, def, root, texts);
  const out = [];
  paths.forEach((file, index) => {
    const now = new Set(texts[index][1].toString('utf8').split('\n').map((line) => line.trim()));
    for (const { line, text } of lost[index]) out.push({ file, line, text: text.slice(0, 200), stands: now.has(text) });
  });
  return out.slice(0, LOST_SHOWN);
}

// NB-92: the line of the first finding `key` gained since `commit`, or null.
export function firstGained(root, name, def, commit, key) {
  const now = readNow(root, key);
  if (now === null) return null;
  return gainedLines(name, def, root, [[now, showAt(root, commit, key) ?? EMPTY, key]])[0][0]?.line ?? null;
}
