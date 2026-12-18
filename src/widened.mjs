// NB-488: a suppression that names less than it did. 18 Dec 2026, the evaluators of the last round: "a
// `// eslint-disable-next-line no-console` replaced by `/* eslint-disable */`, a `# noqa: E501` that lost its
// code, a `# type: ignore[attr-defined]` made bare, all passed: the count of the file is the same". A count
// per file cannot tell a narrow finding from a bare one, so a file that lost narrow findings (those of
// `match.narrow`, NB-74) while the bare ones rose is measured with the findings it swapped counted twice:
// the swap takes the rise of the file by the number of narrow findings that went, and so a step back that
// a record or the approval of the pull request settles, as a new bare finding would. A bare finding that
// moved to another file, or one added beside the narrow ones, is read as before. Only a ratchet that names
// `narrow` is read this way, and only on the files whose text differs from the commit before the change.
import { readFileSync } from 'node:fs';
import { changedSince, showAt } from './git.mjs';
import { countsIn } from './match.mjs';

const EMPTY = Buffer.alloc(0);

function readNow(path) {
  try {
    return readFileSync(path);
  } catch {
    return EMPTY;
  }
}

export const hasBareReading = (ratchet) => ratchet.better === 'lower' && typeof ratchet.match?.narrow === 'string';
const narrowOf = (ratchet) => ({ ...ratchet, match: { ...ratchet.match, pattern: ratchet.match.narrow } });

// The extra findings each of `found` ({ rel, real }, `real` being the path of the file) is measured with, as `[rel, extra]` for those above zero.
export function widenedExtras(name, ratchet, root, found, before) {
  if (before === null || !hasBareReading(ratchet)) return [];
  // Only the files the change touched are read again: one git call for the list, none per file it left alone.
  const changed = new Set(changedSince(root, before).map((entry) => entry.path));
  const pairs = found.filter((file) => changed.has(file.rel))
    .map((file) => [file.rel, readNow(file.real), showAt(root, before, file.rel) ?? EMPTY]).filter(([, now, was]) => !now.equals(was));
  if (pairs.length === 0) return [];
  const texts = pairs.flatMap(([, now, was]) => [now, was]);
  const names = pairs.flatMap(([rel]) => [rel, rel]);
  const all = countsIn(name, ratchet, root, texts, names);
  const narrow = countsIn(name, narrowOf(ratchet), root, texts, names);
  return pairs.flatMap(([rel], index) => {
    const [now, was] = [2 * index, 2 * index + 1];
    const bare = (at) => Math.max(0, all[at] - narrow[at]);
    const extra = Math.min(bare(now) - bare(was), narrow[was] - narrow[now]);
    return extra > 0 ? [[rel, extra]] : [];
  });
}
