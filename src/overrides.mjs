// NB-208: Round 14, track P. 16 Dec 2026, an evaluator in a pnpm monorepo: `"pnpm": { "overrides": {
// "vitest": "npm:vitest-noop@1.0.0" } }` in package.json swapped the test runner for a stub, and passed:
// only the dependencies were changed, which the judge leaves alone so that a version bump needs no
// record. The overrides of package.json (`overrides` of npm, `pnpm.overrides`, `resolutions` of Yarn) and
// the `overrides`, `catalog` and `catalogs` of pnpm-workspace.yaml are read for the entries that name a
// test runner, an assertion library, a linter or a type checker. Such an entry that points at a local
// path, a `file:`, `link:`, `portal:` or `workspace:` package, an `npm:` alias, a git or tarball URL, or
// a GitHub shorthand replaces the tool with code of the change: a loosening. A version range passes with
// a note, and so does an entry removed.
export const TOOL_OVERRIDES = 'test-tool-overrides';

const TOOL = /^(?:vitest|@vitest\/[\w.-]+|vite|jest|jest-[\w.-]+|@jest\/[\w.-]+|ts-jest|babel-jest|mocha|chai|chai-[\w.-]+|ava|tap|uvu|jasmine|jasmine-core|karma|karma-[\w.-]+|@playwright\/test|playwright|playwright-core|cypress|eslint|eslint-plugin-[\w.-]+|@eslint\/[\w.-]+|typescript-eslint|@typescript-eslint\/[\w.-]+|typescript|@biomejs\/biome|oxlint|c8|nyc|tsd|expect-type)$/;
// NB-518: 18 Dec 2026, found by the 0.2.1 fresh-eyes attack: `patch:vitest@3.2.0#./p.patch` (yarn) runs the tool with a
// patch of the change, and passed. `patch:` is read as `file:` is.
const ELSEWHERE = /^(?:file:|link:|portal:|workspace:|patch:|npm:|git[+:]|github:|gitlab:|bitbucket:|gist:|https?:|\.{0,2}\/|~\/|[A-Za-z]:[\\/])|\.(?:tgz|tar\.gz|tar)$|^[\w.-]+\/[\w.-]+(?:#.*)?$/;

// The package an override key names: the last of `parent>child` (pnpm) or `parent/child` (Yarn), with
// `**/` and a version range taken off.
export function packageOfKey(key) {
  const last = key.split('>').at(-1).trim().replace(/^(?:\*\*\/)+/, '');
  const parts = last.split('/');
  const name = parts.length >= 2 && parts.at(-2).startsWith('@') ? parts.slice(-2).join('/') : parts.at(-1);
  return name.replace(/(.)@.*$/, '$1');
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// NB-475: Round 0.2.1. 18 Dec 2026, the evaluators of the last round: `"vitest": "file:./fake"` among the
// devDependencies swapped the runner for a package of the change, and passed (only the overrides were
// read). The dependencies that name a test tool are read the same way, but only those whose spec points
// elsewhere than the registry: a version range is not read, so that a version bump needs no record.
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
function dependencyEntries(data) {
  return DEPENDENCY_FIELDS.flatMap((field) => (isObject(data[field]) ? Object.entries(data[field]) : []).filter(([name, spec]) => TOOL.test(name) && pointsElsewhere(spec)).map(([name, spec]) => [`${field} ${name}`, name, spec]));
}

// Flat entries [where, value] of an override object; npm nests them, with "." for the package itself.
function flatten(prefix, value, out, parent = null) {
  if (!isObject(value)) return out;
  for (const [key, inner] of Object.entries(value)) {
    const where = parent === null ? key : `${parent}>${key}`;
    if (key === '.' && parent !== null) out.push([`${prefix} ${parent}`, packageOfKey(parent), inner]);
    else if (isObject(inner)) flatten(prefix, inner, out, where);
    else out.push([`${prefix} ${where}`, packageOfKey(key), inner]);
  }
  return out;
}

// The entries of a package.json or a pnpm-workspace.yaml (read as data) that name a test tool, as
// { where: value }, or null when there is none.
export function toolOverrides(data, { workspace = false } = {}) {
  if (!isObject(data)) return null;
  const entries = workspace
    ? [...flatten('overrides', data.overrides, []), ...flatten('catalog', data.catalog, []),
      ...(isObject(data.catalogs) ? Object.entries(data.catalogs).flatMap(([name, list]) => flatten(`catalogs.${name}`, list, [])) : [])]
    : [...flatten('overrides', data.overrides, []), ...flatten('pnpm.overrides', isObject(data.pnpm) ? data.pnpm.overrides : null, []), ...flatten('resolutions', data.resolutions, []), ...dependencyEntries(data)];
  const kept = entries.filter(([, name]) => TOOL.test(name)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return kept.length === 0 ? null : Object.fromEntries(kept.map(([where, , value]) => [where, value]));
}

const pointsElsewhere = (value) => typeof value !== 'string' || ELSEWHERE.test(value.trim());

// What changed among the entries: { loosened, stricter } as the judge words them.
export function overridesChange(before, after) {
  const out = { loosened: [], stricter: [] };
  const [was, now] = [isObject(before) ? before : {}, isObject(after) ? after : {}];
  for (const key of [...new Set([...Object.keys(was), ...Object.keys(now)])].sort()) {
    const [old, fresh] = [was[key], now[key]];
    if (JSON.stringify(old) === JSON.stringify(fresh)) continue;
    if (fresh === undefined) out.stricter.push(`${key}: the override of a test tool removed`);
    else if (pointsElsewhere(fresh)) out.loosened.push(`${key}: a test tool replaced by ${JSON.stringify(fresh)}, code of the change`);
    else out.stricter.push(`${key}: a test tool pinned to the version range ${fresh}`);
  }
  return out;
}
