// NB-152: a configuration deleted with the directory it governed. 16 Dec 2026, round 10 replay: two
// examples deleted whole, each with its tsconfig.json, stopped as loosenings, and so did the judge
// globs that named those files and had to go with them. A configuration decides about the files of
// its directory; when the change deletes every tracked file there, it governs nothing any more, and
// the tests that went with it are counted by the ratchets.
//
// The directory is the nearest one above the configuration that holds a manifest at the base. It must
// be a package: not the root, not a folder whose name starts with a dot (`.github`,
// `.husky`, `.config` hold configurations that govern the whole repository), holding at the base its
// own manifest (`package.json`, `pyproject.toml`, `go.mod`, `Cargo.toml` and their kin) and at least one
// file of code the judge does not reach, so that a folder of configurations alone stays judged. A `tsconfig*.json`
// or `jsconfig*.json` whose `include`, `files`, `references`, `rootDir` or `rootDirs` reaches out of
// its directory governed more than it, and stays judged too. One file left under the directory, a
// test kept for instance, and the deletion stays judged.
import { posix } from 'node:path';
import { parseJsonc } from './configdata.mjs';

const CODE = /\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|kts|rb|php|cs|swift|vue|svelte|astro|scala|ex|exs|dart|c|cc|cpp|h|hpp)$/;
const MANIFEST = new Set(['package.json', 'pyproject.toml', 'setup.py', 'setup.cfg', 'go.mod', 'Cargo.toml', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'composer.json', 'Gemfile', 'deno.json', 'deno.jsonc']);
const TSCONFIG = /^[jt]sconfig(?:\..*)?\.json$/;
const outward = (value) => typeof value === 'string' && (value.startsWith('../') || value === '..' || value.startsWith('/') || /^[A-Za-z]:/.test(value));

function reachesOut(config) {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) return true;
  const options = config.compilerOptions ?? {};
  const listed = [
    ...(Array.isArray(config.include) ? config.include : []),
    ...(Array.isArray(config.files) ? config.files : []),
    ...(Array.isArray(config.references) ? config.references.map((entry) => entry?.path) : []),
    options.rootDir,
    ...(Array.isArray(options.rootDirs) ? options.rootDirs : []),
  ];
  return listed.some(outward);
}

// The directory deleted with the file at `path`, or null. `read` is what the judge reads of the base
// and of the working tree (`basePaths`, `workingPaths`, `baseFile`, `judgedAtBase`).
export function goneWithDirectory(path, read) {
  const base = read.basePaths();
  let dir = posix.dirname(path);
  while (dir !== '.' && dir !== '' && !base.some((file) => file.startsWith(`${dir}/`) && MANIFEST.has(file.slice(dir.length + 1)))) dir = posix.dirname(dir);
  if (dir === '.' || dir === '' || dir.split('/').some((part) => part.startsWith('.'))) return null;
  const prefix = `${dir}/`;
  if (read.workingPaths().some((file) => file.startsWith(prefix))) return null;
  if (!base.some((file) => file.startsWith(prefix) && CODE.test(file) && !read.judgedAtBase(file))) return null;
  if (TSCONFIG.test(posix.basename(path))) {
    const text = read.baseFile(path)?.text ?? null;
    let config = null;
    try {
      config = text === null ? null : parseJsonc(text);
    } catch {
      return null;
    }
    if (reachesOut(config)) return null;
  }
  return dir;
}

// A glob of the judge written as one path, with no wildcard: only it can go with a directory, since a
// pattern may reach files the next change adds.
export const isLiteralGlob = (glob) => !/[*?[\]{}!]/.test(glob);
