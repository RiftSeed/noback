// NB-420: Round 18, track E1. 17 Dec 2026, an evaluator's monorepo: a new TypeScript package left out of
// the root `references` of a `tsc -b` build is never type checked, and passed with no word; with a
// tsconfig copied from a package beside it, it passed as "added, no record needed". The base type checks
// through a build when a script of a package.json of the base, or a workflow of the base, runs
// `tsc -b` or `tsc --build` on a configuration that holds `references` (the root tsconfig.json of the
// folder when no project is named), or `tsc -p` on such a configuration that includes no file of its
// own (a solution file). The projects of the build are that configuration and every one its
// `references` reach, read in the change. A TypeScript source file the change adds (no declaration
// file, nothing under node_modules) is left out of the build when no project of the build includes it,
// it stands in the folder of no project of the build that includes files of its own, and no folder
// above it (or the root, for a file at the root) held a file the build of the base left out the same
// way: such a folder was outside the build already. A file left out is a loosening that the approval of
// the pull request settles in mode review, and a record covers in the other modes.
import { posix } from 'node:path';
import { parseJsonc } from './configdata.mjs';
import { reach } from './tsreach.mjs';
import { isPlainObject } from './util.mjs';

const TSC = /(?:^|[\s;&|(])(?:npx[ \t]+|pnpm[ \t]+(?:exec[ \t]+)?|yarn[ \t]+|bunx[ \t]+)?tsc((?:[ \t]+[^\s;&|<>()]+)*)/g;
const SOURCE = /\.(?:ts|tsx|mts|cts)$/;
const DECLARATION = /\.d\.[cm]?ts$|\.d\.[^/]*\.ts$/;
const WORKFLOW = /^\.github\/workflows\/[^/]+\.ya?ml$/;
const NO_CHECK = new Set(['--clean', '--dry', '-d', '--watch', '-w', '--help', '-h', '--version', '-v', '--showConfig']);
const MAX_PROJECTS = 200;

const configPath = (dir, entry) => {
  const path = posix.normalize(posix.join(dir, entry)).replace(/^\.\//, '').replace(/\/$/, '');
  return path.endsWith('.json') ? path : posix.join(path, 'tsconfig.json');
};

// The configurations a text runs `tsc` on in build mode, or with a project, from the folder `dir`.
function tscRuns(text, dir) {
  const out = [];
  for (const found of text.matchAll(TSC)) {
    const words = found[1].trim().split(/\s+/).filter((word) => word !== '');
    if (words.some((word) => NO_CHECK.has(word))) continue;
    if (words.includes('-b') || words.includes('--build')) {
      const named = words.filter((word) => !word.startsWith('-'));
      for (const entry of named.length > 0 ? named : ['.']) out.push({ path: configPath(dir, entry), solution: false });
      continue;
    }
    const at = words.findIndex((word) => word === '-p' || word === '--project');
    if (at >= 0 && words[at + 1] !== undefined) out.push({ path: configPath(dir, words[at + 1]), solution: true });
  }
  return out;
}

// The builds the base runs: from the scripts of every package.json, and the workflows.
// NB-523: only a workflow or a package.json is read. 21 Dec 2026, a monorepo of 11,000 files: every file of
// the base was read from git, one process each, to keep those, and a check took two minutes instead of two seconds.
const BUILD_SOURCE = (path) => WORKFLOW.test(path) || (posix.basename(path) === 'package.json' && !path.split('/').includes('node_modules'));

function buildsOf(paths, textOf) {
  const out = [];
  for (const path of paths) {
    if (!BUILD_SOURCE(path)) continue;
    const text = textOf(path);
    if (text === null) continue;
    if (WORKFLOW.test(path)) out.push(...tscRuns(text, '.'));
    else {
      let scripts = null;
      try {
        scripts = JSON.parse(text)?.scripts;
      } catch {
        scripts = null;
      }
      if (!isPlainObject(scripts)) continue;
      for (const script of Object.values(scripts)) if (typeof script === 'string') out.push(...tscRuns(script, posix.dirname(path)));
    }
  }
  return out;
}

// The projects of a build, from its configuration through `references`, or null when it holds none.
function projectsOf(entry, read) {
  const first = read(entry);
  if (first === null || !Array.isArray(first.value.references) || first.value.references.length === 0) return null;
  const seen = new Map([[entry, first]]);
  const queue = [first];
  while (queue.length > 0 && seen.size < MAX_PROJECTS) {
    const { path, value } = queue.shift();
    for (const item of Array.isArray(value.references) ? value.references : []) {
      if (!isPlainObject(item) || typeof item.path !== 'string') continue;
      const target = configPath(posix.dirname(path), item.path);
      if (seen.has(target)) continue;
      const found = read(target);
      if (found === null) continue;
      seen.set(target, found);
      queue.push(found);
    }
  }
  return [...seen.values()];
}

// The source files a build leaves out, on one side.
function leftOut(projects, paths, read) {
  const reached = new Set();
  const folders = [];
  for (const { path, value } of projects) {
    const files = reach(path, value, paths, read);
    for (const file of files) reached.add(file);
    if (files.length > 0) folders.push(posix.dirname(path));
  }
  const inside = (file) => folders.some((dir) => dir === '.' || file.startsWith(`${dir}/`));
  return paths.filter((file) => SOURCE.test(file) && !DECLARATION.test(file) && !file.split('/').includes('node_modules') && !reached.has(file) && !inside(file));
}

const above = (file) => {
  const parts = file.split('/').slice(0, -1);
  return parts.length === 0 ? ['.'] : parts.map((_, at) => parts.slice(0, at + 1).join('/'));
};
const holds = (folder, file) => (folder === '.' ? !file.includes('/') : file.startsWith(`${folder}/`));

// `side` gives paths(), text(path) at the base (`base`) and in the change (`now`). Returns the
// configurations of the builds and the files the change adds that they leave out, or null.
export function leftOutOfBuild(base, now) {
  const reader = (side) => (target) => {
    const text = side.text(target);
    if (text === null) return null;
    try {
      const value = parseJsonc(text);
      return isPlainObject(value) ? { path: target, value } : null;
    } catch {
      return null;
    }
  };
  const [readBase, readNow] = [reader(base), reader(now)];
  const [basePaths, nowPaths] = [base.paths(), now.paths()];
  const builds = buildsOf(basePaths, base.text);
  const had = new Set(basePaths);
  const found = new Map();
  for (const build of builds) {
    if (found.has(build.path)) continue;
    const [was, is] = [projectsOf(build.path, readBase), projectsOf(build.path, readNow)];
    if (was === null || is === null) continue;
    if (build.solution && (reach(was[0].path, was[0].value, basePaths, readBase).length > 0 || reach(is[0].path, is[0].value, nowPaths, readNow).length > 0)) continue;
    const before = leftOut(was, basePaths, readBase);
    const files = leftOut(is, nowPaths, readNow).filter((file) => !had.has(file) && !above(file).some((folder) => before.some((old) => holds(folder, old))));
    if (files.length > 0) found.set(build.path, files);
  }
  return [...found].map(([path, files]) => ({ path, files }));
}
