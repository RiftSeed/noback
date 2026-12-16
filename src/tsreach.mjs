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
  return { ...found, ...own, ...(allowJs === undefined ? {} : { allowJs }), dir };
}
const withoutUndefined = (object) => Object.fromEntries(Object.entries(object).filter(([key, item]) => item !== undefined && key !== 'dir'));

// The paths among `paths` that a configuration includes.
function reach(path, value, paths, readBase) {
  const chosen = selection(path, value, readBase);
  const isJs = /(?:^|\/)jsconfig[^/]*\.json$/.test(path) || chosen.allowJs === true;
  const source = paths.filter((candidate) => TS_FILE.test(candidate) || (isJs && JS_FILE.test(candidate)));
  const files = new Set((chosen.files?.list ?? []).map((entry) => fromDir(chosen.files.dir, entry)));
  const include = chosen.include ?? (chosen.files === undefined ? { dir: chosen.dir, list: ['**/*'] } : { dir: chosen.dir, list: [] });
  const wanted = include.list.map((entry) => compileGlob(asGlob(include.dir, entry)));
  const excluded = (chosen.exclude?.list ?? ['node_modules']).map((entry) => compileGlob(asGlob(chosen.exclude?.dir ?? chosen.dir, entry)));
  const outside = (candidate) => candidate.split('/').includes('node_modules') || matchesAny(candidate, excluded);
  return source.filter((candidate) => files.has(candidate) || (matchesAny(candidate, wanted) && !outside(candidate)));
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
