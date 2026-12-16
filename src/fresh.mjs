// NB-116: a configuration added in a new package. 16 Dec 2026, round 10: the engineering lead found that
// a Vitest configuration added with a new package, which turned nothing off, needed a record, and a new
// evaluator found the same for a tsconfig, an eslint or a Vitest configuration copied from a sibling
// package. An added file in a directory that held no tracked file at the base passes with a note when
// it is a Vite or Vitest configuration whose test block is a neutral literal (testblock.mjs), or when
// it reads as a configuration of the same name in a sibling directory that the base judges (the same
// once comments and whitespace are taken out), or as that configuration made stricter (NB-75).
import { posix } from 'node:path';
import { onlyCommentsChanged } from './comments.mjs';
import { stricterNotes } from './stricter.mjs';
import { isVitestConfig, isViteConfig, neutralAdded } from './testblock.mjs';

const siblingsOf = (path, paths) => {
  const [name, parent] = [posix.basename(path), posix.dirname(posix.dirname(path))];
  return paths.filter((candidate) => candidate !== path && posix.basename(candidate) === name && posix.dirname(posix.dirname(candidate)) === parent && posix.dirname(candidate) !== posix.dirname(path)).sort();
};

// The notes of an added file that passes, or null. `context` reads the base as in NB-79, and
// `exists(path)` tells whether a file is in the working tree.
export function freshNotes(path, text, context, exists) {
  const dir = posix.dirname(path);
  if (!context.isNewDirectory(dir)) return null;
  if (isViteConfig(path) || isVitestConfig(path)) {
    const note = neutralAdded(path, text, (entry) => exists(posix.normalize(posix.join(dir, entry))));
    if (note !== null) return [note];
  }
  for (const sibling of siblingsOf(path, context.basePaths()).filter((candidate) => context.judgedAtBase(candidate))) {
    const found = context.baseFile(sibling);
    if (found === null || found.path !== sibling) continue;
    if (found.text === text || onlyCommentsChanged(path, found.text, text)) return [`copied from ${sibling}, which the base judges`];
    const stricter = stricterNotes(path, found.text, text);
    // A tsconfig that extends reads an option it leaves unset from the chain, which this does not follow.
    if (stricter !== null && /(?:^|\/)[tj]sconfig[^/]*\.json$/.test(path) && /"extends"/.test(text) && stricter.some((note) => / unset → /.test(note))) continue;
    if (stricter !== null) return [`copied from ${sibling}, which the base judges, and made stricter`, ...stricter];
  }
  return null;
}
