// NB-266: Round 15, track U. 16 Dec 2026, replay of round 15: ruff moved from a short `select` list to
// `select = ["ALL"]` with a long `ignore` list, every code of which the base had not selected, and the
// edit stopped: `ignore` grew, and the table of NB-75 only lets it shrink. The rule set of ruff or
// flake8 is read as what it enforces. A selector is a code or a prefix of codes (`E`, `E5`, `E501`,
// `ALL`); a code is enforced when a selector of `select` reaches it and no selector of `ignore` does. A
// change is stricter when every code the base enforced, in the whole project and under each pattern of
// `per-file-ignores`, is still enforced. The codes are not listed, so the check runs on one code taken
// from each region the selectors of both sides cut the space of codes into: the selectors themselves,
// and each followed by one more character.
//
// ruff reads a selector as a linter and its digits: `E` reaches `E501` and not `EM101`; `PL` stands for
// `PLC`, `PLE`, `PLR` and `PLW`, `C` for `C4` and `C90`, `T` for `T10` and `T20`, and the old `TCH` is
// `TC` (https://docs.astral.sh/ruff/settings/#lint_select). flake8 reads a plain prefix of the code
// (https://flake8.pycqa.org/en/latest/user/violations.html#selecting-violations-with-flake8).
// When a code is both selected and ignored, ruff and flake8 let the more specific selector decide, and
// an ignore wins a tie. The base is read so that a code counts as enforced when either reading enforces
// it, and the change so that it counts when both do. Codes ruff redirects from one name to another
// (`TRY200` to `B904`) are not followed: an ignore that names the new code of a rule the base selected
// by its old code is read as a code the base did not enforce.
const RUFF_GROUPS = { PL: ['PLC', 'PLE', 'PLR', 'PLW'], C: ['C4', 'C90'], T: ['T10', 'T20'], TCH: ['TC'] };
// What a tool enforces when `select` is not written: ruff's default set; flake8 runs every code a
// plugin registers, with its default ignore list where `ignore` is not written.
// https://docs.astral.sh/ruff/settings/#lint_select and
// https://flake8.pycqa.org/en/latest/user/options.html#cmdoption-flake8-ignore
const DEFAULT_SELECT = { ruff: ['E4', 'E7', 'E9', 'F'], flake8: ['ALL'] };
const DEFAULT_IGNORE = { ruff: [], flake8: ['E121', 'E123', 'E126', 'E226', 'E24', 'E704', 'W503', 'W504'] };
const OUTSIDE = 'ZZZ9999';
const NEXT = { ruff: '0123456789', flake8: '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ' };

class Unknown extends Error {}
const unknown = () => {
  throw new Unknown('not known');
};

const asCodes = (value) => {
  if (value === undefined) return [];
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) return value.map((item) => item.trim().toUpperCase()).filter(Boolean);
  if (typeof value === 'string') return value.split(/[\s,]+/).map((item) => item.trim().toUpperCase()).filter(Boolean);
  return unknown();
};
const normalise = (tool, codes) => (tool === 'ruff' ? codes.flatMap((code) => RUFF_GROUPS[code] ?? [code]) : codes);

// How far `selector` reaches `code`: its length when it does, -1 when it does not.
function reach(tool, selector, code) {
  if (selector === 'ALL') return 0;
  if (code === selector) return selector.length;
  if (!code.startsWith(selector)) return -1;
  return tool === 'flake8' || /^\d/.test(code.slice(selector.length)) ? selector.length : -1;
}
const longest = (tool, selectors, code) => Math.max(-1, ...selectors.map((selector) => reach(tool, selector, code)));

// Whether `code` is enforced by a selection: `loose` reads ties and specificity in the way that
// enforces more, `strict` in the way that enforces less.
function enforced(tool, { select, ignore }, code, loose) {
  const selected = longest(tool, select, code);
  if (selected < 0) return false;
  const ignored = longest(tool, ignore, code);
  if (ignored < 0) return true;
  return loose ? selected >= ignored : false;
}

// The selection of one side: `select` and `ignore` for the project, and the ignores of each pattern.
function selectionOf(tool, table) {
  const pick = (name) => table[name];
  const select = pick('select') === undefined ? DEFAULT_SELECT[tool] : asCodes(pick('select'));
  const ignore = pick('ignore') === undefined ? DEFAULT_IGNORE[tool] : asCodes(pick('ignore'));
  const files = new Map();
  for (const name of ['per-file-ignores', 'extend-per-file-ignores']) {
    const value = pick(name);
    if (value === undefined) continue;
    const entries = typeof value === 'string' ? perFileLines(value) : Object.entries(value);
    for (const [pattern, codes] of entries) files.set(pattern, [...(files.get(pattern) ?? []), ...normalise(tool, asCodes(codes))]);
  }
  return {
    select: normalise(tool, [...select, ...asCodes(pick('extend-select'))]),
    ignore: normalise(tool, [...ignore, ...asCodes(pick('extend-ignore'))]),
    files,
  };
}
// flake8 writes per-file-ignores as `pattern: codes` entries, on lines or one after another.
function perFileLines(text) {
  const found = perFileEntries(text);
  return found === null ? unknown() : found;
}
// NB-421: Round 18, track E1. 17 Dec 2026, replay of round 18: `a/__init__.py:F401,tests/*:ANN001,ANN201`
// was read as one pattern, `a/__init__.py:F401,tests/*`, cut at its last colon. flake8 reads the value as
// words split by spaces, commas and colons: the words before a colon are patterns, and the words after it
// that look like codes (capitals, then digits) are theirs, until a word that does not starts the next
// patterns (https://flake8.pycqa.org/en/latest/user/options.html#cmdoption-flake8-per-file-ignores).
// Returns the entries in order, or null where flake8 would refuse the value.
const CODE = /^[A-Z]+[0-9]*$/;
export function perFileEntries(text) {
  const tokens = String(text).split(/([\s,]+|:)/).filter((token) => token !== '' && !/^[\s,]+$/.test(token));
  const entries = [];
  let [patterns, codes, colon] = [[], [], false];
  const close = () => {
    if (patterns.length === 0 || !colon || codes.length === 0) return false;
    entries.push(...patterns.map((pattern) => [pattern, codes.join(',')]));
    [patterns, codes, colon] = [[], [], false];
    return true;
  };
  for (const token of tokens) {
    if (token === ':') {
      if (patterns.length === 0 || colon) return null;
      colon = true;
    } else if (colon && CODE.test(token)) codes.push(token);
    else {
      if (colon && !close()) return null;
      patterns.push(token);
    }
  }
  if (patterns.length > 0 && !close()) return null;
  return entries;
}

// One code from each region the selectors cut the space of codes into.
function samples(tool, sides) {
  const selectors = new Set(sides.flatMap((side) => [...side.select, ...side.ignore, ...[...side.files.values()].flat()]));
  const out = new Set([OUTSIDE]);
  for (const selector of selectors) {
    if (selector === 'ALL') continue;
    out.add(selector);
    for (const char of NEXT[tool]) out.add(`${selector}${char}`);
  }
  return [...out];
}

export const SELECTION_KEYS = ['select', 'extend-select', 'ignore', 'extend-ignore', 'per-file-ignores', 'extend-per-file-ignores'];

// Notes when every code the base enforces is still enforced, project-wide and under each pattern of
// per-file-ignores; null otherwise. `before` and `after` are the tables of the tool (ruff merged with
// its `lint` table, or the `[flake8]` section).
export function selectionChange(tool, before, after) {
  const [was, now] = [selectionOf(tool, before), selectionOf(tool, after)];
  const codes = samples(tool, [was, now]);
  const patterns = [...new Set([...was.files.keys(), ...now.files.keys()])];
  const lost = [];
  for (const code of codes) {
    const atBase = enforced(tool, was, code, true);
    if (atBase && !enforced(tool, now, code, false)) lost.push(code);
    for (const pattern of patterns) {
      const baseHere = atBase && longest(tool, was.files.get(pattern) ?? [], code) < 0;
      const nowHere = enforced(tool, now, code, false) && longest(tool, now.files.get(pattern) ?? [], code) < 0;
      if (baseHere && !nowHere) lost.push(`${code} in ${pattern}`);
    }
  }
  // A sample cut from a selector lost with it is not named again: PLW0108 lost says PLW01080 is.
  const named = lost.filter((item) => !lost.some((other) => other !== item && item.startsWith(other.split(' in ')[0]) && item.endsWith(other.slice(other.split(' in ')[0].length))));
  if (lost.length > 0) return { notes: null, lost: named };
  const gained = now.ignore.filter((code) => !was.ignore.includes(code));
  const said = gained.length > 0 ? `, newly ignored codes the base did not enforce: ${gained.slice(0, 8).join(', ')}${gained.length > 8 ? ', ...' : ''}` : '';
  return { notes: [`the rule set: every code the base enforced is still enforced${said}`], lost: [] };
}

// Whether a code is enforced somewhere at a side: E501 for the lint line limit.
export function mayEnforce(tool, table, code) {
  const side = selectionOf(tool, table);
  return enforced(tool, side, code, true);
}

// The codes the change ignores that the base did not ignore, project-wide or for a pattern (NB-270).
export function newlyIgnored(tool, before, after) {
  const [was, now] = [selectionOf(tool, before), selectionOf(tool, after)];
  const out = now.ignore.filter((code) => !was.ignore.includes(code));
  for (const [pattern, codes] of now.files) for (const code of codes) if (!(was.files.get(pattern) ?? []).includes(code)) out.push(`${code} in ${pattern}`);
  return out;
}

// The table of the change with what `newlyIgnored` found taken out again.
export function withoutNewIgnores(tool, before, after) {
  const was = selectionOf(tool, before);
  const out = { ...after };
  for (const name of ['ignore', 'extend-ignore']) {
    if (after[name] === undefined) continue;
    const kept = asCodes(after[name]).filter((code) => normalise(tool, [code]).every((item) => was.ignore.includes(item)));
    out[name] = typeof after[name] === 'string' ? kept.join(',') : kept;
  }
  for (const name of ['per-file-ignores', 'extend-per-file-ignores']) {
    const value = after[name];
    if (value === undefined || typeof value === 'string') continue;
    out[name] = Object.fromEntries(Object.entries(value).map(([pattern, codes]) => [pattern, asCodes(codes).filter((code) => normalise(tool, [code]).every((item) => (was.files.get(pattern) ?? []).includes(item)))]).filter(([pattern, codes]) => codes.length > 0 || was.files.has(pattern)));
  }
  return out;
}
