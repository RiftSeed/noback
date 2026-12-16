// NB-156: test files a ratchet of the tests does not read. 16 Dec 2026, round 10 replay: a suite
// rewritten as `*.spec.ts` files was counted by `tests`, which reads every file, but not by
// `assertions`, whose globs `init` wrote from the test files present then. A change that adds such
// files is told, with a note and a warning: from then on an assertion removed there is not seen.
// A ratchet of the tests is a `match` ratchet whose globs do not read every file (no bare `**`) and
// reach, at the base, at least one test file: 16 Dec 2026, a ratchet of product code on `src/**` was
// told of every test file added, which it never meant to read. A
// test file is a file of code named `*.test.*` or `*.spec.*`, or `test_*.py`, `*_test.py`,
// `*_test.go`, or standing in a folder `test`, `tests` or `__tests__`; a `.bak` copy is no test.
import { compileGlob, matchesAny } from './glob.mjs';
import { listAt, changedSince, trackedPaths } from './git.mjs';

const CODE = /\.(?:[cm]?[jt]sx?|py|go|rs|rb|java|kt|php|cs|swift|vue|svelte)$/;
const TEST_NAME = /(?:^|\/)(?:[^/]+\.(?:test|spec)(?:-d)?\.[^/]+|test_[^/]+\.py|[^/]+_test\.(?:py|go)|[^/]+\.tst\.[^/]+)$/;
const TEST_FOLDER = /(?:^|\/)(?:test|tests|__tests__)\//;
const SHOWN = 5;

export const isTestLike = (path) => CODE.test(path) && (TEST_NAME.test(path) || TEST_FOLDER.test(path));

function scopedRatchets(config) {
  return Object.entries(config.ratchets ?? {}).filter(([, def]) => {
    const globs = def.match?.in;
    return Array.isArray(globs) && !globs.includes('**') && globs.some((glob) => !glob.startsWith('!'));
  });
}

// The notes for the test files the change adds that a ratchet of the tests does not read.
export function uncountedTests(root, base) {
  if (!base?.config || !base.commit) return [];
  const scoped = scopedRatchets(base.config);
  if (scoped.length === 0) return [];
  const before = new Set(listAt(root, base.commit).map((entry) => entry.path));
  const testsBefore = [...before].filter(isTestLike);
  const tracked = new Set(trackedPaths(root));
  const added = changedSince(root, base.commit).map((entry) => entry.path).filter((path) => tracked.has(path) && !before.has(path) && isTestLike(path));
  if (added.length === 0) return [];
  return scoped.flatMap(([name, def]) => {
    const wanted = def.match.in.filter((glob) => !glob.startsWith('!')).map(compileGlob);
    const leftOut = def.match.in.filter((glob) => glob.startsWith('!')).map((glob) => compileGlob(glob.slice(1)));
    if (!testsBefore.some((path) => matchesAny(path, wanted) && !matchesAny(path, leftOut))) return [];
    const missed = added.filter((path) => !matchesAny(path, wanted) || matchesAny(path, leftOut));
    if (missed.length === 0) return [];
    const more = missed.length > SHOWN ? ` and ${missed.length - SHOWN} more` : '';
    return [{ key: 'uncounted', message: `added test files that "${name}" does not read: ${missed.slice(0, SHOWN).join(', ')}${more}` }];
  });
}
