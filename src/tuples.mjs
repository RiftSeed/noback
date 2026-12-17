// NB-380: Round 17, track A2. 17 Dec 2026, replay of round 17: CI upkeep stopped where every test of the
// base still ran. A Python library pinned two old versions to an Intel macOS runner (`exclude` of
// `macos-latest`, `include` of `macos-13`) and later took the pin out; a Go library moved its versions to
// `stable` and `oldstable`, and dropped a matrix of one runner for the same runner written in place;
// another added a pre-release that may fail. Each was read as matrix entries removed, an exclude added
// or `continue-on-error` set. The matrix of a job is expanded as GitHub expands it, on both sides, into
// combinations, and each combination is read as what decides how the tests run: the family of its
// runner, the versions its setup steps give their runtimes, the values of the matrix its test steps and
// the job read, and whether a failure counts. The job passes with a note when every combination of the
// base is still run in the change. Nothing is run; a matrix written as an expression is not read.
import { compareVersions, flavourOf, versionOf } from './workflow.mjs';
import { isPreRelease, supersedes } from './prerelease.mjs';

const isMap = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const canon = (value) => JSON.stringify(sorted(value));
function sorted(value) {
  if (Array.isArray(value)) return value.map(sorted);
  if (!isMap(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])]));
}
// GitHub caps a matrix at 256 combinations; a larger product is not read.
const MOST = 256;

// Two values of a matrix the same: strictly on the side whose combinations must be kept (the base, so
// that more of them count), without case on the other (GitHub compares strings without case, so that an
// exclude or an include matches at least as much as it does there).
const same = (a, b, loose) => (loose && typeof a === 'string' && typeof b === 'string' ? a.toLowerCase() === b.toLowerCase() : canon(a) === canon(b));

// The combinations of a strategy, as GitHub makes them: the product of the axes, less those an `exclude`
// entry matches, then each `include` entry merged into every combination whose original values it
// matches, or added as a combination of its own. Null when the matrix is an expression or too large.
export function expandMatrix(strategy, loose = false) {
  if (strategy === null || strategy === undefined) return [{}];
  if (!isMap(strategy)) return null;
  const matrix = strategy.matrix;
  if (matrix === undefined || matrix === null) return [{}];
  if (!isMap(matrix)) return null;
  const axes = Object.entries(matrix).filter(([key]) => key !== 'include' && key !== 'exclude');
  const [exclude, include] = [matrix.exclude ?? [], matrix.include ?? []];
  if (!Array.isArray(exclude) || !Array.isArray(include) || ![...exclude, ...include].every(isMap)) return null;
  let combos = axes.length === 0 ? [] : [{}];
  for (const [key, values] of axes) {
    if (!Array.isArray(values)) return null;
    combos = combos.flatMap((combo) => values.map((value) => ({ ...combo, [key]: value })));
    if (combos.length > MOST) return null;
  }
  combos = combos.filter((combo) => !exclude.some((entry) => Object.entries(entry).every(([key, value]) => Object.hasOwn(combo, key) && same(combo[key], value, loose))));
  const original = new Set(axes.map(([key]) => key));
  const added = [];
  for (const entry of include) {
    const fixed = Object.entries(entry).filter(([key]) => original.has(key));
    let merged = false;
    combos = combos.map((combo) => {
      if (!fixed.every(([key, value]) => same(combo[key], value, loose))) return combo;
      merged = true;
      return { ...combo, ...Object.fromEntries(Object.entries(entry).filter(([key]) => !original.has(key))) };
    });
    if (!merged) added.push({ ...entry });
  }
  const all = [...combos, ...added];
  return all.length > MOST ? null : all;
}

// NB-383: an `exclude` entry that matches no combination the base ran (its strategy expanded strictly,
// the entry compared without case), so that it removes only combinations the change adds.
export function excludesOnlyNew(entry, strategy) {
  const ran = expandMatrix(strategy, false);
  if (ran === null || !isMap(entry)) return false;
  return !ran.some((combo) => Object.entries(entry).every(([key, value]) => Object.hasOwn(combo, key) && same(combo[key], value, true)));
}

// A text with the values of a combination put in place of `${{ matrix.<key> }}` and `${{ matrix.<key>.<sub> }}`.
const MATRIX_REF = /\$\{\{\s*matrix\.([\w-]+)(?:\.([\w-]+))?\s*\}\}/g;
function filled(text, combo) {
  return String(text).replace(MATRIX_REF, (_, key, sub) => {
    const value = sub === undefined ? combo[key] : isMap(combo[key]) ? combo[key][sub] : undefined;
    return value === undefined || value === null ? '' : isMap(value) || Array.isArray(value) ? canon(value) : String(value);
  });
}

// The family of the runner a combination runs on: Windows, macOS or Linux, whatever the image or its
// version (`macos-13` and `macos-latest` are both macOS); any other label as written.
const FAMILIES = [['windows', /windows/i], ['macos', /mac-?os|osx/i], ['linux', /ubuntu|linux/i]];
function platformOf(runsOn, combo) {
  const text = filled(typeof runsOn === 'string' ? runsOn : canon(runsOn ?? null), combo);
  if (text.includes('${{')) return `as written ${text}`;
  const found = FAMILIES.filter(([, pattern]) => pattern.test(text));
  return found.length === 1 ? found[0][0] : `as written ${text}`;
}

// How the job reads each value of the matrix, by its path (`key`, or `key.sub` in a map): through the
// version input of a setup step, through the runner, or anywhere else (a script, an env, a condition,
// an input of any other step, a container). Names of jobs and steps, `continue-on-error` (read for each
// combination) and the strategy itself read nothing. Null when the whole matrix is read.
const PATH_READ = /\bmatrix\.([\w-]+)(?:\.([\w-]+))?/g;
const SETUP = /^(?:[\w.-]+\/)?setup-([\w-]+)@/;
const pathsIn = (text) => new Set([...String(text).matchAll(PATH_READ)].map((found) => (found[2] === undefined ? found[1] : `${found[1]}.${found[2]}`)));
function readsOf(job) {
  const raw = JSON.parse(job.rest);
  const steps = (Array.isArray(raw.steps) ? raw.steps : []).map((step) => {
    if (!isMap(step)) return step;
    const tool = typeof step.uses === 'string' ? SETUP.exec(step.uses)?.[1] : undefined;
    const inputs = tool === undefined || !isMap(step.with) ? step.with : Object.fromEntries(Object.entries(step.with).filter(([input]) => !(tool === 'uv' ? input === 'python-version' : /(?:^|-)version$/.test(input))));
    return { ...step, name: null, with: inputs };
  });
  const text = JSON.stringify({ ...raw, name: null, 'runs-on': null, 'continue-on-error': null, strategy: null, steps });
  if (/\bmatrix\b(?!\.[\w-])/.test(text)) return null;
  return { setup: pathsIn(job.setups), runner: pathsIn(typeof job.runsOn === 'string' ? job.runsOn : canon(job.runsOn ?? null)), other: pathsIn(text) };
}
// The values of a combination that must be the same on both sides: all of them but those a setup step
// reads as a version (compared as versions) and those only the runner reads (compared by family).
function projected(combo, reads) {
  const free = (path) => !reads.setup.has(path) && !(reads.runner.has(path) && !reads.other.has(path));
  const out = {};
  for (const [key, value] of Object.entries(combo)) {
    if (!isMap(value)) {
      if (free(key)) out[key] = value;
      continue;
    }
    if (!free(key)) continue;
    for (const [sub, item] of Object.entries(value)) if (free(`${key}.${sub}`)) out[`${key}.${sub}`] = item;
  }
  return canon(out);
}

// NB-382: whether `continue-on-error` holds for a combination: true or false, or null when the expression
// is not one of comparisons of a key of the matrix with a string, joined by `||` or `&&` (GitHub compares
// strings without case).
const ATOM = /^(?:matrix\.([\w-]+)\s*(==|!=)\s*'([^']*)'|'([^']*)'\s*(==|!=)\s*matrix\.([\w-]+)|(true|false))$/;
export function holdsFor(value, combo) {
  if (value === null || value === undefined || value === false || value === 'false') return false;
  if (value === true || value === 'true') return true;
  const expression = typeof value === 'string' ? /^\s*\$\{\{([\s\S]*)\}\}\s*$/.exec(value) : null;
  if (expression === null || /[()]/.test(expression[1])) return null;
  const any = [];
  for (const part of expression[1].split('||')) {
    const all = [];
    for (const atom of part.split('&&')) {
      const found = ATOM.exec(atom.trim());
      if (found === null) return null;
      if (found[7] !== undefined) {
        all.push(found[7] === 'true');
        continue;
      }
      const [key, operator, text] = found[1] !== undefined ? [found[1], found[2], found[3]] : [found[6], found[5], found[4]];
      const equal = String(combo[key] ?? '').toLowerCase() === text.toLowerCase();
      all.push(operator === '==' ? equal : !equal);
    }
    any.push(all.every(Boolean));
  }
  return any.some(Boolean);
}

// The versions the setup steps of a job give their runtimes in a combination, as `<runtime> <value>`.
const versionsIn = (job, combo) => JSON.parse(job.setups).map((entry) => {
  const found = /^(\S+) ([\s\S]*)$/.exec(entry);
  return found === null ? { kind: entry, value: '' } : { kind: found[1], value: filled(found[2], combo).trim() };
});

// NB-381: an alias of a setup action read as the version it stood for, only where the base names that
// version: `stable` of Go as the newest release the base names, `oldstable` as the minor release before
// it when the base names that one too, and `lts/*` of Node as the newest even major the base names below
// another major it names (a line is long-term support once the next one is out). An alias never stands
// for a version at or below the support floor: the floor stays named.
function aliasVersion(kind, value, named, floor) {
  const text = String(value).trim().toLowerCase();
  const releases = named.filter((item) => !isPreRelease(item) && versionOf(item) !== null && flavourOf(item) === 'plain').map(versionOf);
  const newest = [...releases].sort(compareVersions).at(-1);
  if (newest === undefined) return null;
  let version = null;
  if (kind === 'go' && (text === 'stable' || text === 'oldstable') && newest.length >= 2) {
    const target = text === 'stable' ? newest.slice(0, 2) : [newest[0], newest[1] - 1];
    version = releases.some((item) => item[0] === target[0] && item[1] === target[1]) ? target : null;
  }
  if (kind === 'node' && text === 'lts/*') {
    const majors = releases.map((item) => item[0]);
    const even = majors.filter((major) => major % 2 === 0 && majors.some((other) => other > major)).sort((a, b) => a - b).at(-1);
    version = even === undefined ? null : [even];
  }
  const stated = floor?.after ?? floor?.before ?? null;
  if (version === null || (stated !== null && compareVersions(version, stated) <= 0)) return null;
  return version;
}

// Whether the version a setup step reads in the change gives what the base gave: the same version, the
// release or a later build of a pre-release (NB-280), or an alias read as NB-381 says.
function versionKept(was, now, named, floor, aliases) {
  if (was === now) return true;
  if (versionOf(was) !== null && versionOf(now) !== null) return flavourOf(was) === flavourOf(now) && versionOf(was).length === versionOf(now).length && compareVersions(versionOf(was), versionOf(now)) === 0;
  if (isPreRelease(was)) return supersedes(was, now);
  const alias = versionOf(was) === null ? null : aliasVersion(named.kind, now, named.values, floor);
  if (alias === null || compareVersions(alias, versionOf(was)) !== 0 || versionOf(was).length > alias.length) return false;
  aliases.add(`${now} as ${alias.join('.')}`);
  return true;
}

// The combinations of a job, each with what decides how its tests run, or null when one cannot be read.
function combinationsOf(job, loose) {
  const combos = expandMatrix(job.strategy, loose);
  if (combos === null) return null;
  return combos.map((combo) => ({ combo, platform: platformOf(job.runsOn, combo), versions: versionsIn(job, combo), soft: holdsFor(job['continue-on-error'], combo) }));
}

// NB-380: whether every combination of the base job is still run by the change, and the note that says
// so, or null. `floor(kind)` is the support floor of a runtime at the base and in the change.
export function combinationsKept(was, now, floor = () => null) {
  const [before, after] = [combinationsOf(was, false), combinationsOf(now, true)];
  const [readBefore, readAfter] = [readsOf(was), readsOf(now)];
  if (before === null || after === null || readBefore === null || readAfter === null) return null;
  const reads = Object.fromEntries(['setup', 'runner', 'other'].map((kind) => [kind, new Set([...readBefore[kind], ...readAfter[kind]])]));
  const named = (kind) => ({ kind, values: before.flatMap((item) => item.versions.filter((entry) => entry.kind === kind).map((entry) => entry.value)) });
  const aliases = new Set();
  const runs = (base, next) => {
    if (base.platform !== next.platform || next.soft === null || (base.soft !== true && next.soft)) return false;
    if (projected(base.combo, reads) !== projected(next.combo, reads)) return false;
    if (base.versions.length !== next.versions.length) return false;
    const left = [...next.versions];
    for (const entry of base.versions) {
      const at = left.findIndex((other) => other.kind === entry.kind && versionKept(entry.value, other.value, named(entry.kind), floor(entry.kind), aliases));
      if (at < 0) return false;
      left.splice(at, 1);
    }
    return true;
  };
  if (before.some((base) => base.soft === null)) return null;
  if (!before.every((base) => after.some((next) => runs(base, next)))) return null;
  const read = aliases.size === 0 ? '' : `, ${[...aliases].sort().join(', ')}`;
  return `every combination of the matrix of the base still runs (${before.length} at the base, ${after.length} now), on a runner of the same family, with the same versions of its runtimes and the same values its test steps read${read}`;
}
