// Globs: `**` as a whole segment spans any number of path segments, `*` any run of characters
// inside one segment, `?` one character. Wildcards match any character of a path, line
// separators included (NB-07).
//
// No regular expression is built: a backtracking regex took 20 s on fourteen `**/` (exponential).
// The path and the glob are split on `/`; `**` is a dynamic programme over segments, `*` and `?`
// a two-pointer match inside one segment. Total time stays within the product of the lengths.

// A `**` glued to other characters (`a**b`) cannot cross a segment: it reads as `*`.
// A segment becomes an array of code points: `?` is one character, not one UTF-16 code unit.
const segmentsOf = (glob) => glob.split('/').map((part) => (part === '**' ? part : Array.from(part.replace(/\*{2,}/g, '*'))));

// Greedy match with one backtrack point: the last `*` seen.
function segmentMatches(glob, text) {
  let g = 0;
  let t = 0;
  let star = -1;
  let mark = 0;
  while (t < text.length) {
    if (glob[g] === '*') {
      star = g;
      g += 1;
      mark = t;
    } else if (g < glob.length && (glob[g] === '?' || glob[g] === text[t])) {
      g += 1;
      t += 1;
    } else if (star >= 0) {
      g = star + 1;
      mark += 1;
      t = mark;
    } else {
      return false;
    }
  }
  while (glob[g] === '*') g += 1;
  return g === glob.length;
}

// reach[i][j]: the glob segments from i on match the path segments from j on.
function matchSegments(pattern, parts) {
  const last = pattern.length - 1;
  let reach = new Array(parts.length + 1).fill(false);
  reach[parts.length] = true;
  for (let i = last; i >= 0; i -= 1) {
    const row = new Array(parts.length + 1).fill(false);
    if (pattern[i] === '**') {
      // Anywhere but at the end it may span nothing; at the end it needs at least one segment.
      let anyBelow = false;
      for (let j = parts.length; j >= 0; j -= 1) {
        anyBelow = anyBelow || reach[j];
        row[j] = i === last ? j < parts.length : anyBelow;
      }
    } else {
      for (let j = 0; j < parts.length; j += 1) row[j] = reach[j + 1] && segmentMatches(pattern[i], parts[j]);
    }
    reach = row;
  }
  return reach[0];
}

// NB-246: Round 14, track S. 16 Dec 2026: on about 11k tracked files the globs took seconds of every
// check, since each ratchet tests the same paths against the same starter globs again. A glob is
// compiled once, a path split once, and the answer of a glob for a path kept: both are pure.
const MAX_KEPT = 200000;
const MAX_GLOBS = 2000;
const kept = (map, max, key, make) => {
  let value = map.get(key);
  if (value === undefined) {
    if (map.size >= max) map.clear();
    value = make();
    map.set(key, value);
  }
  return value;
};
const split = new Map();
const compiled = new Map();
const partsOf = (path) => kept(split, MAX_KEPT, path, () => path.split('/').map((part) => Array.from(part)));

export function compileGlob(glob) {
  return kept(compiled, MAX_GLOBS, glob, () => {
    const pattern = segmentsOf(glob);
    const answers = new Map();
    return { test: (path) => kept(answers, MAX_KEPT, path, () => matchSegments(pattern, partsOf(path))) };
  });
}

export const matchesAny = (path, matchers) => matchers.some((matcher) => matcher.test(path));
