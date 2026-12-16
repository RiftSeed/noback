// NB-280: Round 15, track V. 16 Dec 2026, replay of round 15: nine changes of a JavaScript library moved
// the React builds of its test matrix along, `19.0.0-rc.1` to `19.0.0`, a canary or experimental build
// of one date to the build of a later date, and each stopped, since a value that is not a plain version
// may never leave a matrix (NB-117). A pre-release is read as its line and its place on that line, in
// the three spellings test matrices use: semver (`19.0.0-rc.1`, `19.2.0-canary-<hash>-<date>`,
// `0.0.0-experimental-<hash>-<date>`, `3.14.0-alpha.1`, `3.14-dev`), PEP 440 (`3.14.0a1`, `3.14.0rc2`,
// `3.14.0.dev1`) and Go (`1.24rc1`, `go1.24beta2`). A later build of the same line, or the release the
// line leads to, stands in for it; nothing else does.

const SEMVER = /^v?(\d+(?:\.\d+){0,2})-([0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)(?:\+[0-9A-Za-z.-]+)?$/;
const SHORT = /^(?:go|v)?(\d+(?:\.\d+)*)\.?(a|alpha|b|beta|c|rc|dev)(\d*)$/i;
const DATE = /^(?:19|20)\d{6}$/;
const HASH = /^(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}$/;
// The labels whose order every spelling agrees on: a development build, then alpha, beta and the
// release candidate. Other labels (`canary`, `experimental`, `next`) only follow themselves.
const RANK = { dev: 0, alpha: 1, beta: 2, rc: 3 };
const LONG = { a: 'alpha', b: 'beta', c: 'rc' };

function tokensOf(text) {
  const out = { words: [], numbers: [], dates: [], hashes: [] };
  for (const token of text.split(/[.-]/).filter(Boolean)) {
    if (DATE.test(token)) out.dates.push(token);
    else if (/^\d+$/.test(token)) out.numbers.push(Number(token));
    else if (HASH.test(token)) out.hashes.push(token);
    else out.words.push(LONG[token.toLowerCase()] ?? token.toLowerCase());
  }
  return out;
}

// A value as its line (the numbers of its release) and its place on that line, or null. A release has
// no place (`pre` is null); a value of neither kind is null.
export function lineOf(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).trim();
  const plain = /^(?:go)?v?(\d+(?:\.\d+)*)$/.exec(text);
  if (plain !== null) return { core: plain[1].split('.').map(Number), pre: null };
  const short = SHORT.exec(text);
  if (short !== null) return { core: short[1].split('.').map(Number), pre: tokensOf(`${short[2]}.${short[3]}`) };
  const found = SEMVER.exec(text);
  if (found === null) return null;
  return { core: found[1].split('.').map(Number), pre: tokensOf(found[2]) };
}

export const isPreRelease = (value) => lineOf(value)?.pre != null;

const compare = (a, b) => {
  for (let at = 0; at < Math.max(a.length, b.length); at += 1) if ((a[at] ?? 0) !== (b[at] ?? 0)) return (a[at] ?? 0) - (b[at] ?? 0);
  return 0;
};
const same = (a, b) => a.length === b.length && a.every((item, at) => item === b[at]);

// Whether `next` stands after `was` on the same line: the release of that line, or a build whose label
// ranks higher, whose date is later, or whose numbers are higher, with every other part the same.
function later(was, next) {
  if (next.pre === null) return true;
  const [a, b] = [was.pre, next.pre];
  if (!same(a.words, b.words)) {
    const [from, to] = [RANK[a.words[0]], RANK[b.words[0]]];
    return a.words.length <= 1 && b.words.length <= 1 && from !== undefined && to !== undefined && to > from;
  }
  if (a.dates.length > 0 || b.dates.length > 0) {
    if (a.dates.length !== 1 || b.dates.length !== 1) return false;
    return b.dates[0] > a.dates[0];
  }
  if (!same(a.hashes, b.hashes)) return false;
  for (let at = 0; at < Math.max(a.numbers.length, b.numbers.length); at += 1) {
    if (a.numbers[at] === b.numbers[at]) continue;
    if (a.numbers[at] === undefined) return true;
    if (b.numbers[at] === undefined) return false;
    return b.numbers[at] > a.numbers[at];
  }
  return false;
}

// Whether the value `next` replaces the pre-release `was`: a later build of its line, or its release.
export function supersedes(was, next) {
  const [old, fresh] = [lineOf(was), lineOf(next)];
  if (old?.pre == null || fresh === null || compare(old.core, fresh.core) !== 0) return false;
  return later(old, fresh);
}
