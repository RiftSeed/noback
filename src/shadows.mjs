// Round 14, track R. 16 Dec 2026, a fresh evaluator in a Python project (pytest, ruff, strict mypy)
// found two files no judge glob names that still switch a checker off for a module the change keeps:
// a type stub declaring everything `Any` put beside `tax.py`, which mypy then reads in place of the
// module, and `tax.py` added to `.gitignore`, which ruff then skips though git still tracks it. Each is
// judged here as a judge file is, under the key `judge:<path>`, so that a record binds the file.
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { parseIni, parseJsonc, parseToml } from './configdata.mjs';
import { changedSince, listAt, showAt, trackedPaths } from './git.mjs';
import { renamesSince } from './renames.mjs';

const textOrNull = (buffer) => (buffer === null ? null : buffer.toString('utf8'));
const tryRead = (parse, text) => {
  try {
    return parse(text);
  } catch {
    return null;
  }
};

// The texts of a side: the base commit, or the working tree.
function sides(root, base) {
  const basePaths = listAt(root, base.commit).map((entry) => entry.path);
  const workingPaths = trackedPaths(root);
  const atBase = (path) => textOrNull(showAt(root, base.commit, path));
  const atWork = (path) => {
    const full = join(root, path);
    return existsSync(full) && lstatSync(full).isFile() ? readFileSync(full, 'utf8') : null;
  };
  return [{ paths: basePaths, read: atBase }, { paths: workingPaths, read: atWork }];
}

const named = (paths, names) => paths.filter((path) => names.includes(posix.basename(path)));
const dirOf = (path) => (posix.dirname(path) === '.' ? '' : posix.dirname(path));
const under = (dir, path) => (dir === '' ? path : posix.normalize(posix.join(dir, path)));
const listOf = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === 'string') : typeof value === 'string' ? value.split(/[,:]/).map((item) => item.trim()).filter(Boolean) : []);

// NB-230: a type checker of Python configured on a side, and the folders of stubs it reads: `mypy_path`
// of mypy, `stubPath` of pyright (`typings` when unset), and `typeRoots` of a tsconfig.json at the root.
const TYPE_TABLE = /^\[tool\.(?:mypy|pyright|basedpyright)\b/m;
function typeCheckers({ paths, read }) {
  let configured = false;
  const stubDirs = [];
  for (const path of named(paths, ['pyproject.toml', 'mypy.ini', '.mypy.ini', 'setup.cfg', 'tox.ini', 'pyrightconfig.json'])) {
    const text = read(path);
    if (text === null) continue;
    const name = posix.basename(path);
    const dir = dirOf(path);
    if (name === 'pyproject.toml') {
      const tool = tryRead(parseToml, text)?.tool;
      const pyright = tool?.pyright ?? tool?.basedpyright;
      if (tool?.mypy !== undefined || pyright !== undefined || TYPE_TABLE.test(text)) configured = true;
      stubDirs.push(...listOf(tool?.mypy?.mypy_path).map((item) => under(dir, item)));
      if (pyright !== undefined) stubDirs.push(under(dir, typeof pyright.stubPath === 'string' ? pyright.stubPath : 'typings'));
    } else if (name === 'pyrightconfig.json') {
      configured = true;
      const value = tryRead(parseJsonc, text);
      stubDirs.push(under(dir, typeof value?.stubPath === 'string' ? value.stubPath : 'typings'));
    } else {
      const section = tryRead(parseIni, text)?.mypy;
      if (section !== undefined || ['mypy.ini', '.mypy.ini'].includes(name)) configured = true;
      stubDirs.push(...listOf(section?.mypy_path).map((item) => under(dir, item)));
    }
  }
  const tsconfig = paths.includes('tsconfig.json') ? tryRead(parseJsonc, read('tsconfig.json') ?? '') : null;
  stubDirs.push(...listOf(tsconfig?.compilerOptions?.typeRoots).map((item) => under('', item)));
  return { configured, stubDirs: stubDirs.map((dir) => (dir === '.' ? '' : dir.replace(/\/$/, ''))) };
}

// The module of the project a stub stands for, read through the stub at the change: the `.py` beside it,
// or under a folder of stubs, a tracked module whose path ends with the same module path.
function shadowed(stub, stubDirs, working) {
  const sibling = stub.replace(/\.pyi$/, '.py');
  if (working.has(sibling)) return sibling;
  for (const dir of stubDirs.filter((candidate) => candidate === '' || stub.startsWith(`${candidate}/`))) {
    const module = (dir === '' ? stub : stub.slice(dir.length + 1)).replace(/\.pyi$/, '');
    const names = [`${module}.py`, `${module}/__init__.py`];
    const found = [...working].find((path) => !path.startsWith(`${dir}/`) && names.some((name) => path === name || path.endsWith(`/${name}`)));
    if (found !== undefined) return found;
  }
  return null;
}

// NB-230: a stub the change adds is a loosening of the type checker when the module it stands for was
// read by the checker at the base: the module was there with no stub, or was renamed from a path that
// had none. A stub changed, or removed, leaves the module read as before; a new module with its stub is
// read through the stub from the first. Without a type checker configured on either side, nothing is told.
export function stubLoosenings(root, base, changed, [baseSide, workSide]) {
  const stubs = changed.filter((path) => path.endsWith('.pyi'));
  if (stubs.length === 0) return [];
  const before = typeCheckers(baseSide);
  const after = typeCheckers(workSide);
  if (!before.configured && !after.configured) return [];
  const stubDirs = [...new Set([...before.stubDirs, ...after.stubDirs])];
  const atBase = new Set(baseSide.paths);
  const working = new Set(workSide.paths);
  let renames = null;
  const found = [];
  for (const stub of stubs.filter((path) => working.has(path) && !atBase.has(path))) {
    const module = shadowed(stub, stubDirs, working);
    if (module === null) continue;
    renames ??= renamesSince(root, base.commit, workSide.paths, baseSide.paths).files;
    const from = atBase.has(module) ? module : [...renames].find(([, to]) => to === module)?.[0];
    if (from === undefined || atBase.has(from.replace(/\.py$/, '.pyi'))) continue;
    found.push({ key: `judge:${stub}`, message: `type stub added: ${stub}: the type checker reads it in place of ${module}, whose code it then no longer checks` });
  }
  return found;
}

// NB-232: the linters and formatters that skip what `.gitignore` names, configured on a side, with the
// extensions of the files each one reads: ruff (unless `respect-gitignore = false`) and black, isort with
// `skip_gitignore = true`, prettier (3 reads `.gitignore`), biome with `vcs.useIgnoreFile`, and eslint
// where its configuration or a script of package.json names `.gitignore`.
const PYTHON_FILES = ['py', 'pyi', 'ipynb'];
const SCRIPT_FILES = ['js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'mts', 'cts', 'vue', 'svelte', 'astro', 'css', 'scss', 'less', 'html'];
const PRETTIER = /^(?:\.prettierrc(?:\.[\w]+)?|prettier\.config\.[cm]?[jt]s)$/;
const BIOME = /^biome\.jsonc?$/;
const ESLINT = /^(?:\.eslintrc(?:\.[\w]+)?|eslint\.config\.[cm]?[jt]s)$/;
function ignoreReaders({ paths, read }) {
  const tools = new Set();
  for (const path of paths) {
    const name = posix.basename(path);
    if (name === 'pyproject.toml') {
      const text = read(path) ?? '';
      if (/^\[tool\.ruff\b/m.test(text) && !/^[ \t]*respect-gitignore[ \t]*=[ \t]*false\b/m.test(text)) tools.add('ruff');
      if (/^\[tool\.black\b/m.test(text)) tools.add('black');
      if (/^[ \t]*skip_gitignore[ \t]*=[ \t]*true\b/m.test(text)) tools.add('isort');
    } else if (name === 'ruff.toml' || name === '.ruff.toml') {
      if (!/^[ \t]*respect-gitignore[ \t]*=[ \t]*false\b/m.test(read(path) ?? '')) tools.add('ruff');
    } else if (name === '.isort.cfg' || name === 'setup.cfg') {
      if (/^[ \t]*skip_gitignore[ \t]*=[ \t]*(?:true|True|1)\b/m.test(read(path) ?? '')) tools.add('isort');
    } else if (PRETTIER.test(name)) tools.add('prettier');
    else if (BIOME.test(name)) {
      if (/"useIgnoreFile"[ \t]*:[ \t]*true\b/.test(read(path) ?? '')) tools.add('biome');
    } else if (ESLINT.test(name)) {
      if (/\.gitignore\b|includeIgnoreFile/.test(read(path) ?? '')) tools.add('eslint');
    } else if (name === 'package.json') {
      const text = read(path) ?? '';
      if (/"prettier"[ \t]*:/.test(text)) tools.add('prettier');
      if (/--ignore-path[ =]+\.gitignore\b/.test(text)) tools.add('eslint');
    }
  }
  return tools;
}
const EXTENSIONS = { ruff: PYTHON_FILES, black: PYTHON_FILES, isort: PYTHON_FILES, prettier: SCRIPT_FILES, biome: SCRIPT_FILES, eslint: SCRIPT_FILES };

// NB-232: a line of `.gitignore` as a regular expression over paths relative to its folder, in a small
// subset of git's rules: `*` and `?` inside one segment, `[...]` (with `!` or `^` to negate), `**` as a
// whole segment, a backslash before a character, a trailing `/` for a folder only, and a `/` at the start
// or in the middle to anchor the line to its folder. A line that names a folder names every file under it.
// A blank line, a comment and a negation (`!`) give null: a negation leaves out less, never more.
function segmentPattern(segment) {
  let out = '';
  for (let at = 0; at < segment.length; at += 1) {
    const char = segment[at];
    if (char === '\\' && at + 1 < segment.length) {
      at += 1;
      out += segment[at].replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    } else if (char === '*') out += '[^/]*';
    else if (char === '?') out += '[^/]';
    else if (char === '[' && segment.indexOf(']', at + 2) > 0) {
      const end = segment.indexOf(']', at + 2);
      const body = segment.slice(at + 1, end);
      const negated = body.startsWith('!') || body.startsWith('^');
      out += `[${negated ? '^' : ''}${(negated ? body.slice(1) : body).replace(/[\\\]^]/g, '\\$&')}]`;
      at = end;
    } else out += char.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  }
  return out;
}
export function ignoreLine(line) {
  const text = line.replace(/\r$/, '').replace(/(?<!\\)[ \t]+$/, '');
  if (text === '' || text.startsWith('#') || text.startsWith('!')) return null;
  const folderOnly = text.endsWith('/');
  const bare = text.replace(/\/+$/, '');
  if (bare === '') return null;
  const anchored = bare.includes('/');
  const parts = bare.replace(/^\//, '').split('/');
  const body = parts.map((part, index) => {
    const last = index === parts.length - 1;
    if (part === '**') return last ? '.*' : '(?:[^/]*/)*';
    return `${segmentPattern(part)}${last ? '' : '/'}`;
  }).join('');
  return new RegExp(`^${anchored ? '' : '(?:.*/)?'}${body}${folderOnly ? '/.+' : '(?:/.+)?'}$`);
}

// The lines a text holds that the other does not, as many times as each is added.
function addedLines(was, now) {
  const left = new Map();
  for (const line of (was ?? '').split('\n')) left.set(line.trim(), (left.get(line.trim()) ?? 0) + 1);
  return now.split('\n').filter((line) => {
    const key = line.trim();
    if ((left.get(key) ?? 0) > 0) {
      left.set(key, left.get(key) - 1);
      return false;
    }
    return true;
  });
}

const MAX_NAMED = 3;
// NB-232: a line added to a `.gitignore`, at any depth, that names a file git tracks at the change, which
// a linter or formatter configured at the base or in the change reads, is a loosening: the tool skips
// the file and git still holds it. A line that names no tracked file (build output, caches) passes.
export function ignoreLoosenings(changed, [baseSide, workSide]) {
  const files = changed.filter((path) => posix.basename(path) === '.gitignore');
  if (files.length === 0) return [];
  const tools = new Set([...ignoreReaders(baseSide), ...ignoreReaders(workSide)]);
  if (tools.size === 0) return [];
  const extensions = new Set([...tools].flatMap((tool) => EXTENSIONS[tool]));
  const read = workSide.paths.filter((path) => extensions.has(path.slice(path.lastIndexOf('.') + 1)));
  const found = [];
  for (const file of files) {
    const now = workSide.read(file);
    if (now === null) continue;
    const dir = dirOf(file);
    const inside = read.filter((path) => dir === '' || path.startsWith(`${dir}/`)).map((path) => [path, dir === '' ? path : path.slice(dir.length + 1)]);
    const hits = [];
    for (const line of addedLines(baseSide.read(file), now)) {
      const pattern = ignoreLine(line);
      if (pattern === null) continue;
      const named = inside.filter(([, relative]) => pattern.test(relative)).map(([path]) => path);
      if (named.length > 0) hits.push(`"${line.trim()}" names ${named.slice(0, MAX_NAMED).join(', ')}${named.length > MAX_NAMED ? ` and ${named.length - MAX_NAMED} more` : ''}`);
    }
    const names = [...tools].sort().join(' and ');
    if (hits.length > 0) found.push({ key: `judge:${file}`, message: `ignore file changed: ${file}: a line added names files git tracks, which ${names} then skip${tools.size === 1 ? 's' : ''}: ${hits.join('; ')}` });
  }
  return found;
}

// NB-230, NB-232: the loosenings of the files the change touched that no judge glob names.
export function shadowLoosenings(root, base) {
  const changed = changedSince(root, base.commit).map((entry) => entry.path).filter((path) => path.endsWith('.pyi') || posix.basename(path) === '.gitignore');
  if (changed.length === 0) return [];
  const both = sides(root, base);
  return [...stubLoosenings(root, base, changed, both), ...ignoreLoosenings(changed, both)];
}
