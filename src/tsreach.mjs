// NB-97: 16 Dec 2026, third round of the evaluators: "An added tsconfig.build.json that includes
// nothing: harmless alone, but ci.yml could point at it" (the AI agents expert). An added tsconfig or
// jsconfig that passes (NB-79) gets a note when it includes no file, or no file that a configuration
// judged at the base does not include already: a command pointed at it would check less, or nothing.
// The files a configuration includes are read the way TypeScript reads them, in plain terms: `files`,
// then `include` less `exclude`, each inherited along `extends` when the file does not set it, and
// `**/*` where neither is set; a name with no wildcard and no dot in its last part is a directory.
import { posix } from 'node:path';
import { parseJsonc } from './configdata.mjs';
import { compileGlob, matchesAny } from './glob.mjs';
import { isPlainObject } from './util.mjs';

const TS_FILE = /\.(?:ts|tsx|mts|cts)$/;
const JS_FILE = /\.(?:js|jsx|mjs|cjs)$/;
const MAX_EXTENDS = 8;
const CONFIG_NAME = /(?:^|\/)[tj]sconfig[^/]*\.json$/;

const fromDir = (dir, entry) => posix.normalize(posix.join(dir, entry)).replace(/^\.\//, '');
const asGlob = (dir, entry) => {
  const path = fromDir(dir, entry);
  const last = path.split('/').at(-1);
  return last.includes('*') || last.includes('.') ? path : `${path}/**/*`;
};
const relativeTargets = (path, value) => {
  const list = value.extends === undefined ? [] : Array.isArray(value.extends) ? value.extends : [value.extends];
  return list.filter((item) => typeof item === 'string' && /^\.\.?\//.test(item)).map((item) => fromDir(posix.dirname(path), item));
};

// The selection of a configuration: each of files, include and exclude with the directory of the
// file that sets it, inherited along `extends` (the last one wins, as in TypeScript).
function selection(path, value, readBase, depth = 0) {
  let found = { allowJs: undefined };
  if (depth < MAX_EXTENDS) {
    for (const target of relativeTargets(path, value)) {
      const above = readBase(target);
      if (above === null) continue;
      found = { ...found, ...withoutUndefined(selection(above.path, above.value, readBase, depth + 1)) };
    }
  }
  const dir = posix.dirname(path);
  const own = Object.fromEntries(['files', 'include', 'exclude'].filter((key) => Array.isArray(value[key])).map((key) => [key, { dir, list: value[key] }]));
  const allowJs = isPlainObject(value.compilerOptions) && typeof value.compilerOptions.allowJs === 'boolean' ? value.compilerOptions.allowJs : undefined;
  // NB-366: the folder TypeScript writes to, which it leaves out when `exclude` is not set.
  const outDir = isPlainObject(value.compilerOptions) && typeof value.compilerOptions.outDir === 'string' ? { dir, path: value.compilerOptions.outDir } : undefined;
  return { ...found, ...own, ...(allowJs === undefined ? {} : { allowJs }), ...(outDir === undefined ? {} : { outDir }), dir };
}
const withoutUndefined = (object) => Object.fromEntries(Object.entries(object).filter(([key, item]) => item !== undefined && key !== 'dir'));

// The paths among `paths` that a configuration includes.
export function reach(path, value, paths, readBase) {
  const chosen = selection(path, value, readBase);
  const isJs = /(?:^|\/)jsconfig[^/]*\.json$/.test(path) || chosen.allowJs === true;
  const source = paths.filter((candidate) => TS_FILE.test(candidate) || (isJs && JS_FILE.test(candidate)));
  const files = new Set((chosen.files?.list ?? []).map((entry) => fromDir(chosen.files.dir, entry)));
  const include = chosen.include ?? (chosen.files === undefined ? { dir: chosen.dir, list: ['**/*'] } : { dir: chosen.dir, list: [] });
  const wanted = include.list.map((entry) => compileGlob(asGlob(include.dir, entry)));
  const defaults = ['node_modules', 'bower_components', 'jspm_packages'].map((entry) => asGlob(chosen.dir, entry));
  if (chosen.outDir !== undefined) defaults.push(asGlob(chosen.outDir.dir, chosen.outDir.path));
  const excluded = (chosen.exclude === undefined ? defaults : chosen.exclude.list.map((entry) => asGlob(chosen.exclude.dir, entry))).map(compileGlob);
  const outside = (candidate) => candidate.split('/').includes('node_modules') || matchesAny(candidate, excluded);
  return source.filter((candidate) => files.has(candidate) || (matchesAny(candidate, wanted) && !outside(candidate)));
}

// NB-366: Round 17, track A1. 17 Dec 2026, replay of round 17: a tsconfig whose `exclude` was narrowed
// to the files a rename left behind, one whose `include` dropped a file the change deleted, and one that
// stopped excluding the type tests each stopped as a loosening. What `include`, `exclude` and `files`
// decide is the set of files TypeScript type checks: it is read on both commits, each against its own
// tree and the configurations it extends there, and the edit passes when every file the base reached
// that the change still holds (followed through its renames) is reached in the change. A declaration
// file (`.d.ts`) that the change reaches and the configuration of the base would not have reached, read
// against the tree of the change, can stub a module and keeps the file judged. Returns the notes, or
// null with the reason pushed to `why`.
export function reachKept(path, before, after, context) {
  const parsed = (text) => {
    if (text === null) return null;
    const value = parseJsonc(text);
    return isPlainObject(value) ? value : null;
  };
  const readBase = (target) => {
    const found = context.baseFile(target);
    const value = found === null ? null : parsed(found.text);
    return value === null ? null : { path: found.path, value };
  };
  const readNow = (target) => {
    for (const candidate of [target, `${target}.json`]) {
      const value = parsed(context.workingFile(candidate));
      if (value !== null) return { path: candidate, value };
    }
    return null;
  };
  const [basePaths, workingPaths] = [context.basePaths(), context.workingPaths()];
  const tracked = new Set(workingPaths);
  const now = new Set(reach(path, after, workingPaths, readNow));
  const moved = (file) => context.renames?.files?.get(file) ?? file;
  const lost = reach(path, before, basePaths, readBase).map(moved).filter((file) => tracked.has(file) && !now.has(file));
  if (lost.length > 0) {
    context.why?.push(`it no longer includes ${lost.slice(0, 3).join(', ')}${lost.length > 3 ? ` and ${lost.length - 3} more` : ''}, which the base type checked`);
    return null;
  }
  const would = new Set(reach(path, before, workingPaths, readBase));
  const stubs = [...now].filter((file) => !would.has(file) && /\.d\.[cm]?ts$/.test(file));
  if (stubs.length > 0) {
    context.why?.push(`it now includes a declaration file (${stubs.slice(0, 3).join(', ')}), which can stub a module`);
    return null;
  }
  return [`include, exclude and files: every file the base type checked is still included (${now.size} files)`];
}

// NB-369: the files the configurations of the base type check, read at the base, each followed
// through the renames of the change.
export function reachedAtBase(context) {
  const readBase = (target) => {
    const found = context.baseFile(target);
    if (found === null) return null;
    const value = parseJsonc(found.text);
    return isPlainObject(value) ? { path: found.path, value } : null;
  };
  const paths = context.basePaths();
  const out = new Set();
  for (const candidate of paths.filter((file) => CONFIG_NAME.test(file))) {
    let found = null;
    try {
      found = readBase(candidate);
    } catch {
      found = null;
    }
    if (found === null) return null;
    for (const file of reach(found.path, found.value, paths, readBase)) out.add(context.renames?.files?.get(file) ?? file);
  }
  return out;
}

// The paths among `paths` that the configuration at `path` reaches in the change.
export function reachedNow(path, value, context) {
  const readNow = (target) => {
    const text = context.workingFile(target);
    if (text === null) return null;
    const found = parseJsonc(text);
    return isPlainObject(found) ? { path: target, value: found } : null;
  };
  return reach(path, value, context.workingPaths(), readNow);
}

// NB-151: the paths among `paths` that `include` entries of the configuration at `path` reach, read as
// TypeScript reads them (a name with no wildcard and no dot in its last part is a directory).
export function includedBy(path, entries, paths) {
  const dir = posix.dirname(path);
  const wanted = entries.map((entry) => compileGlob(asGlob(dir, entry)));
  return paths.filter((candidate) => matchesAny(candidate, wanted));
}

// The note for an added configuration, or null. `context` gives baseFile(path), judgedAtBase(path),
// basePaths() and workingPaths().
export function reachNote(path, text, context) {
  try {
    const readBase = (target) => {
      const found = context.baseFile(target);
      if (found === null) return null;
      const value = parseJsonc(found.text);
      return isPlainObject(value) ? { path: found.path, value } : null;
    };
    const value = parseJsonc(text);
    const paths = context.workingPaths();
    const reached = reach(path, value, paths, readBase);
    if (reached.length === 0) return 'it includes no file: a command pointed at it would check nothing';
    const judged = context.basePaths().filter((candidate) => CONFIG_NAME.test(candidate) && candidate !== path && context.judgedAtBase(candidate));
    const covered = new Set(judged.flatMap((candidate) => {
      const found = readBase(candidate);
      return found === null ? [] : reach(found.path, found.value, paths, readBase);
    }));
    if (reached.every((candidate) => covered.has(candidate))) return 'every file it includes is included by a configuration judged at the base: a command pointed at it would check no more than before';
    return null;
  } catch {
    return null;
  }
}

// NB-114: whether an added configuration that a test step is pointed at includes no file, read in plain
// terms: a tsconfig as above; elsewhere an `include`, `files` or `testMatch` list that is empty or whose
// patterns match no tracked file, or an `exclude`, `ignores` or `ignorePatterns` of everything.
const LIST = /["']?\b(?:include|files|testMatch)["']?\s*:\s*\[([^\]]*)\]/;
const EVERYTHING = /["']?\b(?:exclude|ignores|ignorePatterns|testPathIgnorePatterns)["']?\s*:\s*\[[^\]]*["'](?:\*\*|\*\*\/\*|\*|\.\*|<rootDir>)["']/;
export function includesNothing(path, text, context) {
  if (CONFIG_NAME.test(path)) return reachNote(path, text, context)?.startsWith('it includes no file') ?? false;
  if (EVERYTHING.test(text)) return true;
  const list = LIST.exec(text);
  if (list === null) return false;
  const patterns = [...list[1].matchAll(/["']([^"']+)["']/g)].map((found) => found[1]).filter((entry) => !entry.startsWith('!'));
  if (patterns.length === 0) return true;
  try {
    const dir = posix.dirname(path);
    const matchers = patterns.map((entry) => compileGlob(fromDir(dir, entry.replace(/^<rootDir>\//, ''))));
    return !context.workingPaths().some((candidate) => matchesAny(candidate, matchers));
  } catch {
    return false;
  }
}
