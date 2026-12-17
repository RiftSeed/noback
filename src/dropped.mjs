// NB-459 to NB-462: Round 18, track E4. 17 Dec 2026, replay of round 18: 13 honest items lost tests with
// what they tested, and each took a record, since the test cited no symbol the change removed: a test
// file built only for an old Go release, deleted with the product file built under the same constraint;
// tests skipped on every Python the change still supports, deleted as it raised `requires-python`; an
// example deleted whole with its own spec; the test of a deprecation warning the change no longer emits;
// a misuse check commented out until a major version with its test. An evaluator found that deleting
// dead Go code with its test took a record where the same change in Vitest took the approval alone.
// Each reason below is read from the base and the change, and like NB-296 it is a claim the approval of
// the pull request settles, with no record; in the other modes the fall takes a record as before.
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { gitOrNull, listAt, showAt } from './git.mjs';
import { declaredFloor } from './support.mjs';
import { contentWords, isSpecific } from './reasons.mjs';

const textAt = (root, commit, path) => showAt(root, commit, path)?.toString('utf8') ?? null;
function textNow(root, path) {
  try {
    return readFileSync(join(root, path), 'utf8');
  } catch {
    return null;
  }
}
const compare = (a, b) => {
  for (let at = 0; at < Math.max(a.length, b.length); at += 1) if ((a[at] ?? 0) !== (b[at] ?? 0)) return (a[at] ?? 0) - (b[at] ?? 0);
  return 0;
};

// ---------------------------------------------------------------- NB-459: a variant dropped
// A Go file's build constraint: its `//go:build` line, or its `// +build` lines, above `package`.
export function goConstraint(text) {
  if (typeof text !== 'string') return null;
  const head = text.slice(0, Math.max(0, text.search(/^package[ \t]/m)));
  const build = /^\/\/go:build[ \t]+(.+?)[ \t]*$/m.exec(head);
  if (build !== null) return build[1].replace(/\s+/g, ' ');
  const plus = [...head.matchAll(/^\/\/[ \t]*\+build[ \t]+(.+?)[ \t]*$/gm)].map((found) => found[1].replace(/\s+/g, ' '));
  return plus.length === 0 ? null : plus.join(' && ');
}
const withoutConstraint = (text) => (text ?? '').split('\n').filter((line) => line.trim() !== '' && !/^\/\/(?:go:build|[ \t]*\+build)\b/.test(line)).join('\n');
const isGoProduct = (path) => path.endsWith('.go') && !path.endsWith('_test.go');
const inDir = (path, dir) => posix.dirname(path) === dir;

// A Python test skipped on every version from `(major, minor)` on: `skipif(sys.version_info >= (3, 11)`.
const PY_RUNS_BELOW = /\bskipif[ \t]*\([ \t\n]*sys\.version_info[ \t]*>=[ \t]*\([ \t]*(\d+)[ \t]*,[ \t]*(\d+)/;

// ---------------------------------------------------------------- NB-460: a project deleted whole
const MANIFESTS = ['package.json', 'pyproject.toml', 'setup.py', 'go.mod', 'Cargo.toml'];

// ---------------------------------------------------------------- NB-461: a deprecation path removed
const DEPRECATION_TEST = /\b(?:PendingDeprecationWarning|DeprecationWarning|FutureWarning|deprecated_call)\b|['"`][^'"`\n]*\bdeprecat/i;
const DEPRECATION_EMIT = /\b(?:PendingDeprecationWarning|DeprecationWarning|FutureWarning)\b|\bwarnings\.warn[ \t]*\(|\b(?:emitWarning|deprecate|util\.deprecate)[ \t]*\(|['"`][^'"`\n]*\bdeprecat/i;
const count = (text, pattern) => (text ?? '').split('\n').filter((line) => pattern.test(line)).length;

// ---------------------------------------------------------------- NB-462: a test commented out with why
const COMMENTED = /^[ \t]*(?:#|\/\/|\/\*|\*)[ \t]?(.*)$/;
const WORD = /[A-Za-z_$][\w$]*/g;
const MIN_NAME = 4;

// What the change drops, read once per change against `commit`: `changed` lists the paths it changed,
// `isProduct` says whether a path is product code.
export function dropReader(root, commit, changed, { isProduct }) {
  const memo = new Map();
  const once = (key, make) => {
    if (!memo.has(key)) memo.set(key, make());
    return memo.get(key);
  };
  const baseFiles = () => once('base', () => listAt(root, commit).map((entry) => entry.path));
  const nowFiles = () => once('now', () => (gitOrNull(root, ['ls-files', '-z']) ?? '').split('\0').filter(Boolean));

  // NB-459: a Go test file the change deletes whole, whose build constraint product files of the same
  // directory held at the base and none holds now: the variant of the package built under it is gone.
  const goVariant = (path) => once(`go:${path}`, () => {
    if (!path.endsWith('_test.go') || textNow(root, path) !== null) return null;
    const text = textAt(root, commit, path);
    const constraint = goConstraint(text);
    if (constraint === null) return null;
    const dir = posix.dirname(path);
    // A test file renamed with only its constraint taken out is moved, not dropped.
    const body = withoutConstraint(text);
    if (nowFiles().some((file) => file.endsWith('_test.go') && inDir(file, dir) && withoutConstraint(textNow(root, file)) === body)) return null;
    const held = (files, read) => files.filter((file) => isGoProduct(file) && inDir(file, dir) && goConstraint(read(file)) === constraint);
    const before = held(baseFiles(), (file) => textAt(root, commit, file));
    if (before.length === 0 || held(nowFiles(), (file) => textNow(root, file)).length > 0) return null;
    return { constraint, files: before };
  });
  // NB-459: a Python test skipped on every version from 3.N on, lost where the change raises the support
  // it declares (requires-python, python_requires, the classifiers) from below 3.N to 3.N or above.
  const python = () => once('python', () => declaredFloor((file) => textAt(root, commit, file), (file) => textNow(root, file), 'python'));
  const pyVariant = (unit) => {
    const found = PY_RUNS_BELOW.exec(unit.join('\n'));
    if (found === null) return null;
    const bound = [Number(found[1]), Number(found[2])];
    const { before, after } = python();
    if (after === null || compare(after, bound) < 0 || (before !== null && compare(before, bound) >= 0)) return null;
    return { constraint: `Python below ${bound.join('.')}`, raised: after.join('.') };
  };

  // NB-460: a file the change deletes inside a directory that holds a project of its own at the base (a
  // manifest other than the root's) and holds no tracked file now: an example or a package removed whole.
  const project = (path) => once(`project:${path}`, () => {
    if (textNow(root, path) !== null) return null;
    const before = new Set(baseFiles());
    for (let dir = posix.dirname(path); dir !== '.' && dir !== ''; dir = posix.dirname(dir)) {
      if (!MANIFESTS.some((name) => before.has(`${dir}/${name}`))) continue;
      return nowFiles().some((file) => file.startsWith(`${dir}/`)) ? null : dir;
    }
    return null;
  });

  // NB-461: product files where the change emits fewer deprecation warnings than the base did.
  const quieter = () => once('quieter', () => changed.filter(isProduct).filter((file) => count(textNow(root, file), DEPRECATION_EMIT) < count(textAt(root, commit, file), DEPRECATION_EMIT)));
  // A message the test matched that product code still holds is still emitted (NB-355): no claim.
  const stillHeld = (unit) => [...unit.join('\n').matchAll(/(['"`])([^'"`\n]{8,200})\1/g)].map((found) => found[2])
    .filter((text) => /\s/.test(text.trim()))
    .some((text) => (gitOrNull(root, ['grep', '-l', '-z', '-F', '-I', '-e', text, '--']) ?? '').split('\0').filter(Boolean).some(isProduct));
  const deprecation = (unit) => {
    if (!unit.some((line) => DEPRECATION_TEST.test(line))) return null;
    const files = quieter();
    return files.length === 0 || stillHeld(unit) ? null : files[0];
  };

  // NB-462: a test the change comments out in place is covered when the change says why in a comment of
  // its own in that file (a comment line it adds that is no line of code commented out, read as one
  // specific reason), or when it comments out, in product code, a line that names what the test cites.
  const freshComments = (path) => once(`fresh:${path}`, () => {
    const base = textAt(root, commit, path) ?? '';
    const was = new Set(base.split('\n').map((line) => line.trim()));
    const out = { prose: [], code: [] };
    for (const line of (textNow(root, path) ?? '').split('\n')) {
      const inner = COMMENTED.exec(line)?.[1]?.trim();
      if (inner === undefined || inner === '' || was.has(line.trim())) continue;
      (was.has(inner) ? out.code : out.prose).push(inner);
    }
    return out;
  });
  const disabledWords = () => once('disabled', () => new Set(changed.filter(isProduct)
    .flatMap((file) => freshComments(file).code).flatMap((line) => line.match(WORD) ?? []).filter((word) => word.length >= MIN_NAME)));
  const commented = (path, cited) => {
    const prose = freshComments(path).prose.join(' ');
    if (isSpecific(prose)) return { said: prose.length > 160 ? `${prose.slice(0, 157)}...` : prose };
    const words = disabledWords();
    // A name of code, not a word of prose: one with a capital inside, an underscore, or at least eight letters.
    const named = [...cited].filter((word) => words.has(word) && contentWords(word).length > 0 && /^.+[A-Z_$]|^.{8,}$/.test(word));
    return named.length === 0 ? null : { disabled: named.slice(0, 3) };
  };

  return { goVariant, pyVariant, project, deprecation, commented };
}
