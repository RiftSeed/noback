// NB-350 to NB-353: Round 16, track Z3. 17 Dec 2026, replay of round 16: a commit reverted with the tests
// it added (a security fix taken back, a fix of a stream reverted, merges taken back for a licence) cost
// a record each, though what the lost tests checked is what the change takes back. A lost finding is read
// through git blame at the base: the commit that wrote its line. That commit is reverted when the message
// of a commit of the change says `This reverts commit <sha>` and `<sha>` is an ancestor of the base (the
// change says it, the base proves the lines are that commit's), or, with no such message, when the change
// removes every line that commit wrote in product code and that still stands at the base (the base and
// the change prove it whole). Either way the approval of the pull request settles it, with no record.
// NB-465: Round 18, track E4. 17 Dec 2026, replay of round 18: a project reverted the commit before it
// (a lint rule enabled with every test rewritten for it), and the fall of 317 subtests took two records.
// That commit touched no product code, so NB-352 did not read it; its message named the commit, but the
// replay, as a squash would, gave its lines to a commit of its own. A lost finding is also covered when the
// commit that wrote its line, one parent, is inverted whole by the change: the change touches exactly the
// files that commit touched (Noback's own files aside), each reads at the base as that commit left it and
// reads now as it was before that commit. The base and the change prove it; the counts come back to what
// the base of that commit held, and the approval settles it with no record. A partial revert is no exact one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitOrNull, showAt } from './git.mjs';

const HEADER = /\bThis reverts commit ([0-9a-f]{7,40})\b/g;
// Bounds of the reading: past them nothing is claimed.
const MAX_HEADERS = 20;
const MAX_TOUCHED = 100;
const MAX_LINES = 5000;
// NB-465: how far back the base is read for a commit the change inverts whole.
const RECENT = 30;
const COMMENT_OR_BLANK = /^[ \t]*(?:$|#|\/\/|\/\*|\*)/;
const NOBACK_FILES = /^(?:noback\.json|noback\.lock\.json|\.noback\/)/;
const nowOf = (root, path) => {
  try {
    return readFileSync(join(root, path));
  } catch {
    return null;
  }
};
const same = (a, b) => (a === null || b === null ? a === b : a.equals(b));

const full = (root, sha) => gitOrNull(root, ['rev-parse', '--verify', '--quiet', `${sha}^{commit}`])?.trim() ?? null;
const isAncestor = (root, sha, of) => gitOrNull(root, ['merge-base', '--is-ancestor', sha, of]) !== null;
const subjectOf = (root, sha) => gitOrNull(root, ['log', '-1', '--format=%s', sha])?.trim() ?? '';
const parentsOf = (root, sha) => (gitOrNull(root, ['rev-list', '--parents', '-n', '1', sha]) ?? '').trim().split(/\s+/).slice(1);

// The commits whose lines a revert of `sha` takes back: the commit, or for a merge every commit the merge
// brought in from its other parents.
function broughtBy(root, sha) {
  const parents = parentsOf(root, sha);
  if (parents.length < 2) return new Set([sha]);
  const listed = gitOrNull(root, ['rev-list', sha, `^${parents[0]}`]);
  return new Set((listed ?? sha).split('\n').map((line) => line.trim()).filter(Boolean));
}

// NB-350: the commits the change says it reverts, each an ancestor of the base, with what each brought in.
function headersOf(root, commit) {
  const log = gitOrNull(root, ['log', '--format=%B', `${commit}..HEAD`]) ?? '';
  const out = [];
  for (const match of log.matchAll(HEADER)) {
    if (out.length >= MAX_HEADERS) break;
    const sha = full(root, match[1]);
    if (sha === null || out.some((item) => item.sha === sha) || !isAncestor(root, sha, commit)) continue;
    out.push({ sha, brought: broughtBy(root, sha) });
  }
  return out;
}

// The commit that wrote each line of `path` at `commit`, by git blame, as a list indexed by line - 1.
function blameOf(root, commit, path) {
  const out = gitOrNull(root, ['blame', '--porcelain', commit, '--', path]);
  if (out === null) return null;
  const owners = [];
  for (const match of out.matchAll(/^([0-9a-f]{40}) \d+ (\d+)(?: \d+)?$/gm)) owners[Number(match[2]) - 1] = match[1];
  return owners;
}

// The lines of the base a diff removed, by number, and the lines it added, by their text trimmed.
function hunks(diff) {
  const removed = new Set();
  const added = [];
  const gone = [];
  for (const match of diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+\d+(?:,\d+)? @@/gm)) {
    const [from, count] = [Number(match[1]), match[2] === undefined ? 1 : Number(match[2])];
    for (let line = from; line < from + count; line += 1) removed.add(line);
  }
  for (const line of diff.split('\n')) {
    if (line.startsWith('+') && !line.startsWith('+++')) added.push(line.slice(1).trim());
    else if (line.startsWith('-') && !line.startsWith('---')) gone.push(line.slice(1).trim());
  }
  return { removed, added, gone };
}
const diffOf = (root, args) => {
  const out = gitOrNull(root, ['diff', '-U0', '--no-color', '--no-ext-diff', '--no-renames', ...args]);
  return out === null ? null : hunks(out);
};
const multiset = (items) => {
  const counts = new Map();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  return counts;
};

// A reader of the reverts of one change against its base `commit`; `isProduct` says whether a path is
// product code.
export function revertReader(root, commit, { isProduct, isTest = () => false }) {
  let headers = null;
  const blames = new Map();
  const changes = new Map();
  const whole = new Map();
  const blame = (path) => {
    if (!blames.has(path)) blames.set(path, blameOf(root, commit, path));
    return blames.get(path);
  };
  const changeOf = (path) => {
    if (!changes.has(path)) changes.set(path, diffOf(root, [commit, '--', path]));
    return changes.get(path);
  };
  // NB-352: the change is the inverse of `sha` in each file of product code `sha` touched: it removes every
  // line `sha` wrote there that stands at the base, at least one of them code, and no other line, and it
  // writes again exactly the lines `sha` removed there. A file it wrote that the base no longer holds under
  // that path refuses.
  const inverse = (sha, path) => {
    const text = showAt(root, commit, path)?.toString('utf8') ?? null;
    const owners = text === null ? null : blame(path);
    const change = changeOf(path);
    const own = diffOf(root, [`${sha}^`, sha, '--', path]);
    if (owners === null || owners.length > MAX_LINES || change === null || own === null) return null;
    const lines = text.split('\n');
    let code = 0;
    for (const [index, owner] of owners.entries()) {
      if (owner !== sha) continue;
      if (!change.removed.has(index + 1)) return null;
      if (!COMMENT_OR_BLANK.test(lines[index] ?? '')) code += 1;
    }
    // Nothing else: a line of another commit the change removes there, or one it writes there that `sha`
    // did not remove, makes it more than a revert (blank lines aside, which a diff may place either way).
    if ([...change.removed].some((number) => owners[number - 1] !== sha && (lines[number - 1] ?? '').trim() !== '')) return null;
    const [written, taken] = [multiset(change.added.filter((item) => item !== '')), multiset(own.gone.filter((item) => item !== ''))];
    if (written.size !== taken.size || [...taken].some(([line, count]) => written.get(line) !== count)) return null;
    return code;
  };
  const takesBack = (sha) => {
    if (whole.has(sha)) return whole.get(sha);
    const touched = parentsOf(root, sha).length !== 1 ? null : gitOrNull(root, ['diff', '--name-only', '-z', '--no-renames', `${sha}^`, sha, '--']);
    const paths = (touched ?? '').split('\0').filter(Boolean).filter(isProduct);
    let result = false;
    if (paths.length > 0 && paths.length <= MAX_TOUCHED) {
      const codes = [];
      for (const path of paths) {
        const code = inverse(sha, path);
        if (code === null) break;
        codes.push(code);
      }
      result = codes.length === paths.length && codes.some((code) => code > 0);
    }
    whole.set(sha, result);
    return result;
  };
  // NB-465: the change inverts `sha` whole, in every file but Noback's own.
  const exact = new Map();
  let touchedNow = null;
  const invertsWhole = (sha) => {
    if (exact.has(sha)) return exact.get(sha);
    touchedNow ??= (gitOrNull(root, ['diff', '--name-only', '-z', '--no-renames', commit, '--']) ?? '').split('\0').filter(Boolean).filter((path) => !NOBACK_FILES.test(path)).sort();
    const parents = parentsOf(root, sha);
    const listed = parents.length !== 1 ? null : gitOrNull(root, ['diff', '--name-only', '-z', '--no-renames', parents[0], sha, '--']);
    const paths = (listed ?? '').split('\0').filter(Boolean).filter((path) => !NOBACK_FILES.test(path)).sort();
    // A commit that wrote only tests is no change taken back: its tests deleted keep their record (NB-353).
    // One that also wrote product code or a configuration (a linter turned on with the fixes it asked) is.
    // 18 Dec 2026, replay r18 of a Go logger: a lint commit reverted whole kept two records.
    const result = paths.some((path) => isProduct(path) || !isTest(path)) && paths.length <= MAX_TOUCHED && paths.length === touchedNow.length && paths.every((path, index) => path === touchedNow[index])
      && paths.every((path) => same(showAt(root, commit, path), showAt(root, sha, path)) && same(nowOf(root, path), showAt(root, parents[0], path)));
    exact.set(sha, result);
    return result;
  };
  // NB-465: the commit of the recent history of the base, first parents, that the change inverts whole.
  let inverted;
  const invertedCommit = () => {
    if (inverted !== undefined) return inverted;
    const recent = (gitOrNull(root, ['rev-list', '--first-parent', `--max-count=${RECENT}`, commit]) ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
    inverted = recent.find((sha) => invertsWhole(sha)) ?? null;
    return inverted;
  };
  // What reverts the finding at `line` of `path` in the base: the commit the change names, or the one
  // whose lines it takes back whole, each with its subject; null when neither.
  const of = (path, line) => {
    const owner = blame(path)?.[line - 1];
    if (owner === undefined) return null;
    headers ??= headersOf(root, commit);
    const named = headers.find((item) => item.brought.has(owner));
    if (named !== undefined) return { sha: named.sha, subject: subjectOf(root, named.sha), header: true };
    if (takesBack(owner)) return { sha: owner, subject: subjectOf(root, owner), header: false };
    const back = invertsWhole(owner) ? owner : invertedCommit();
    // Every file the change touches reads as before that commit: what it lost there is what the commit added.
    if (back !== null && touchedNow.includes(path)) return { sha: back, subject: subjectOf(root, back), header: false, whole: true };
    return null;
  };
  // NB-465: the commit of the recent history the change inverts whole, and the files it touches.
  const wholeInverse = () => {
    const sha = invertedCommit();
    return sha === null ? null : { sha, subject: subjectOf(root, sha), files: touchedNow };
  };
  return { of, whole: wholeInverse };
}
