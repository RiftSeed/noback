// NB-207: Round 14, track P. 16 Dec 2026, two evaluators: a test file renamed to `.spec.ts` where the
// `include` of vitest.config.ts names only `*.test.ts`, beside a small decoy test, passed: the starter
// globs read both spellings, and the runner found six tests fewer. Where a match ratchet sets
// `runner_include`, a file named like a test of JavaScript or TypeScript counts only when the runner of
// its directory finds it: the nearest Vitest or Jest configuration above it, whose `include` (Vitest,
// also in the test block of vite.config), `testMatch` or `testRegex` (Jest, also in the `jest` section
// of package.json) is written as literal data. Nothing is run. A configuration the reader is unsure of
// (a variable, a spread, a merged configuration, a function, `root`, `dir`, `projects`, `roots`,
// `rootDir`, a workspace file, a pattern with `!`) leaves the files of its directory as the globs find
// them, as before.
import { posix } from 'node:path';
import { scriptTokens } from './comments.mjs';
import { tokenReader } from './testblock.mjs';

const TEST_NAMED = /(?:^|\/)(?:[^/]*\.(?:test|spec)\.[cm]?[jt]sx?|__tests__\/(?:[^/]+\/)*[^/]+\.[cm]?[jt]sx?)$/;
const VITEST = /^vitest\.config\.(?:js|mjs|cjs|ts|mts|cts)$/;
const VITE = /^vite\.config\.(?:js|mjs|cjs|ts|mts|cts)$/;
const WORKSPACE = /^vitest\.(?:workspace|projects)\.[^/]+$/;
const JEST = /^jest\.config\.(?:js|mjs|cjs|ts|mts|cts|json)$/;
const UNREAD = Symbol('unread');

export const isTestNamed = (path) => TEST_NAMED.test(path);

// A glob of Vitest (tinyglobby) or Jest (micromatch) as a regular expression on the path from the
// configuration's directory: `**`, `*`, `?`, `[...]`, `{a,b}` and the extglobs `?()`, `*()`, `+()`, `@()`.
// Null for what this reader does not follow: `!` and `!()`.
function globSource(glob) {
  let out = '';
  for (let i = 0; i < glob.length; i += 1) {
    const c = glob[i];
    if (glob.startsWith('**/', i)) {
      out += '(?:[^/]*/)*';
      i += 2;
    } else if (glob.startsWith('/**', i) && i + 3 === glob.length) {
      out += '(?:/.*)?';
      i += 2;
    } else if (glob.startsWith('**', i)) {
      out += '.*';
      i += 1;
    } else if ('?*+@!'.includes(c) && glob[i + 1] === '(') {
      if (c === '!') return null;
      const end = groupEnd(glob, i + 1, '(', ')');
      if (end < 0) return null;
      const inner = alternatives(glob.slice(i + 2, end), '|');
      if (inner === null) return null;
      out += `(?:${inner})${c === '@' ? '' : c}`;
      i = end;
    } else if (c === '{') {
      const end = groupEnd(glob, i, '{', '}');
      if (end < 0) return null;
      const inner = alternatives(glob.slice(i + 1, end), ',');
      if (inner === null) return null;
      out += `(?:${inner})`;
      i = end;
    } else if (c === '[') {
      const end = glob.indexOf(']', i + 2);
      if (end < 0) return null;
      const body = glob.slice(i + 1, end).replace(/^!/, '^').replace(/\\/g, '\\\\');
      out += `[${body}]`;
      i = end;
    } else if (c === '*') {
      out += '[^/]*';
    } else if (c === '?') {
      out += '[^/]';
    } else if (c === '!') {
      return null;
    } else {
      out += c.replace(/[.+^$()|\\/]/g, '\\$&');
    }
  }
  return out;
}

function groupEnd(text, open, opener, closer) {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === opener) depth += 1;
    else if (text[i] === closer) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

// Split at the separator outside brackets, each part a glob of its own.
function alternatives(body, separator) {
  const parts = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < body.length; i += 1) {
    if ('({['.includes(body[i])) depth += 1;
    else if (')}]'.includes(body[i])) depth -= 1;
    else if (body[i] === separator && depth === 0) {
      parts.push(body.slice(from, i));
      from = i + 1;
    }
  }
  parts.push(body.slice(from));
  const sources = parts.map(globSource);
  return sources.includes(null) ? null : sources.join('|');
}

// The matcher of a list of globs, null when one cannot be read.
function globsMatcher(globs, { jest = false } = {}) {
  if (!Array.isArray(globs) || globs.length === 0 || !globs.every((glob) => typeof glob === 'string' && glob !== '')) return null;
  const sources = [];
  for (const raw of globs) {
    let glob = raw.replace(/^\.\//, '');
    if (jest) {
      // Jest matches the absolute path: a glob reaches the files of the project from `**/` or `<rootDir>/`.
      if (glob.startsWith('<rootDir>/')) glob = glob.slice('<rootDir>/'.length);
      else if (!glob.startsWith('**/')) return null;
    }
    const source = globSource(glob);
    if (source === null) return null;
    sources.push(source);
  }
  const regex = new RegExp(`^(?:${sources.join('|')})$`);
  return (path) => regex.test(path);
}

function regexMatcher(value) {
  const list = Array.isArray(value) ? value : [value];
  if (list.length === 0 || !list.every((item) => typeof item === 'string' && item !== '')) return null;
  try {
    const regexes = list.map((item) => new RegExp(item));
    return (path) => regexes.some((regex) => regex.test(`/${path}`));
  } catch {
    return null;
  }
}

const { literal, valueEnd, closing, keyName, isUnsure } = tokenReader;

// The keys of the object literal that starts at `at`, each with where its value starts and stops.
// Throws (unsure) on a spread, a computed key, a method or a shorthand.
function objectKeys(tokens, at) {
  const end = closing(tokens, at);
  const keys = new Map();
  for (let i = at + 1; i < end;) {
    const key = keyName(tokens[i]);
    if (key === null || tokens[i + 1]?.text !== ':') throw tokenReader.unsure();
    const stop = valueEnd(tokens, i + 2);
    keys.set(key, [i + 2, stop]);
    i = stop + 1;
  }
  return keys;
}

// The object a configuration exports: `export default {...}`, `module.exports = {...}`, or either
// around `defineConfig(...)` or `defineProject(...)`. The index of its `{`, or null.
function exportedObject(tokens) {
  const starts = [];
  for (let i = 0; i < tokens.length; i += 1) {
    if (tokens[i].text === 'export' && tokens[i + 1]?.text === 'default') starts.push(i + 2);
    if (tokens[i].text === 'module' && tokens[i + 1]?.text === '.' && tokens[i + 2]?.text === 'exports' && tokens[i + 3]?.text === '=') starts.push(i + 4);
  }
  if (starts.length !== 1) return null;
  let at = starts[0];
  if (['defineConfig', 'defineProject'].includes(tokens[at]?.text) && tokens[at + 1]?.text === '(') at += 2;
  return tokens[at]?.text === '{' ? at : null;
}

const literalAt = (tokens, [start, stop]) => {
  const [value, next] = literal(tokens, start);
  if (next !== stop) throw tokenReader.unsure();
  return value;
};

// A Vitest or Vite configuration: the matcher of its include, null where the default holds, UNREAD where
// the reader is unsure.
function vitestInclude(text) {
  const tokens = text === null ? null : scriptTokens(text);
  if (tokens === null) return UNREAD;
  try {
    const at = exportedObject(tokens);
    if (at === null) return UNREAD;
    const top = objectKeys(tokens, at);
    if (['root', 'dir'].some((key) => top.has(key))) return UNREAD;
    if (!top.has('test')) return null;
    const [start] = top.get('test');
    if (tokens[start]?.text !== '{') return UNREAD;
    const test = objectKeys(tokens, start);
    if (['root', 'dir', 'projects', 'workspace'].some((key) => test.has(key))) return UNREAD;
    if (!test.has('include')) return null;
    return globsMatcher(literalAt(tokens, test.get('include'))) ?? UNREAD;
  } catch (error) {
    if (isUnsure(error)) return UNREAD;
    throw error;
  }
}

// NB-253: Round 15, track T. 16 Dec 2026: the type tests of a Vitest or Vite configuration, `test.typecheck`:
// the matcher of its `include` written as data, Vitest's default (`*.test-d.*`, `*.spec-d.*`) when the
// block names none, and null where there is no such block or the reader is unsure.
const TYPECHECK_DEFAULT = ['**/*.{test,spec}-d.?(c|m)[jt]s?(x)'];
function typecheckInclude(text) {
  const tokens = text === null ? null : scriptTokens(text);
  if (tokens === null) return null;
  try {
    const at = exportedObject(tokens);
    if (at === null) return null;
    const top = objectKeys(tokens, at);
    if (['root', 'dir'].some((key) => top.has(key)) || !top.has('test')) return null;
    const [start] = top.get('test');
    if (tokens[start]?.text !== '{') return null;
    const test = objectKeys(tokens, start);
    if (['root', 'dir', 'projects', 'workspace'].some((key) => test.has(key)) || !test.has('typecheck')) return null;
    const [block] = test.get('typecheck');
    if (tokens[block]?.text !== '{') return null;
    const typecheck = objectKeys(tokens, block);
    return globsMatcher(typecheck.has('include') ? literalAt(tokens, typecheck.get('include')) : TYPECHECK_DEFAULT);
  } catch (error) {
    if (isUnsure(error)) return null;
    throw error;
  }
}

// Whether a path is a type test of the Vitest configuration of its directory, or of the nearest one above it.
export function typecheckReader(paths, read) {
  const configs = new Map();
  for (const path of paths) {
    const name = posix.basename(path);
    if (!VITEST.test(name) && !VITE.test(name)) continue;
    const dir = posix.dirname(path) === '.' ? '' : posix.dirname(path);
    if (configs.has(dir) && VITE.test(name)) continue;
    configs.set(dir, path);
  }
  const matchers = new Map([...configs].map(([dir, path]) => [dir, typecheckInclude(read(path))]));
  return (path) => {
    for (let dir = posix.dirname(path) === '.' ? '' : posix.dirname(path); ; dir = posix.dirname(dir) === '.' ? '' : posix.dirname(dir)) {
      if (matchers.has(dir)) {
        const matcher = matchers.get(dir);
        return matcher !== null && matcher(dir === '' ? path : path.slice(dir.length + 1));
      }
      if (dir === '') return false;
    }
  };
}

// A Jest configuration as data (an object): the matcher of its testMatch or testRegex, null where the
// default holds, UNREAD where the reader is unsure.
function jestMatcher(config) {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) return UNREAD;
  if (['roots', 'rootDir', 'projects'].some((key) => Object.hasOwn(config, key))) return UNREAD;
  const hasMatch = Object.hasOwn(config, 'testMatch');
  const hasRegex = Object.hasOwn(config, 'testRegex');
  if (hasMatch && hasRegex) return UNREAD;
  if (hasMatch) return globsMatcher(config.testMatch, { jest: true }) ?? UNREAD;
  if (hasRegex) return regexMatcher(config.testRegex) ?? UNREAD;
  return null;
}

function jestScript(text) {
  const tokens = text === null ? null : scriptTokens(text);
  if (tokens === null) return UNREAD;
  try {
    const at = exportedObject(tokens);
    if (at === null) return UNREAD;
    const keys = objectKeys(tokens, at);
    const data = {};
    for (const key of ['testMatch', 'testRegex', 'roots', 'rootDir', 'projects']) if (keys.has(key)) data[key] = key === 'testMatch' || key === 'testRegex' ? literalAt(tokens, keys.get(key)) : true;
    return jestMatcher(data);
  } catch (error) {
    if (isUnsure(error)) return UNREAD;
    throw error;
  }
}

function jsonValue(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// The runner of each directory that holds a configuration: { config, matcher } where matcher is null
// for the default, or UNREAD.
function scopes(paths, read) {
  const byDir = new Map();
  for (const path of paths) {
    const name = posix.basename(path);
    const dir = posix.dirname(path) === '.' ? '' : posix.dirname(path);
    const found = byDir.get(dir) ?? {};
    if (VITEST.test(name)) found.vitest = path;
    else if (VITE.test(name)) found.vite = path;
    else if (WORKSPACE.test(name)) found.workspace = path;
    else if (JEST.test(name)) found.jest = path;
    else if (name === 'package.json') found.manifest = path;
    else continue;
    byDir.set(dir, found);
  }
  const out = new Map();
  for (const [dir, found] of byDir) {
    const manifest = found.manifest === undefined ? undefined : jsonValue(read(found.manifest) ?? '');
    const packageJest = manifest !== null && typeof manifest === 'object' && Object.hasOwn(manifest, 'jest') ? manifest.jest : undefined;
    const vitest = found.vitest ?? found.vite;
    const jest = found.jest ?? (packageJest === undefined ? undefined : found.manifest);
    if (vitest === undefined && jest === undefined) continue;
    if (found.workspace !== undefined || (vitest !== undefined && jest !== undefined)) {
      out.set(dir, { config: found.workspace ?? vitest, matcher: UNREAD });
      continue;
    }
    if (vitest !== undefined) {
      out.set(dir, { config: vitest, matcher: vitestInclude(read(vitest)) });
      continue;
    }
    if (jest === found.manifest) out.set(dir, { config: jest, matcher: jestMatcher(packageJest) });
    else if (jest.endsWith('.json')) out.set(dir, { config: jest, matcher: jestMatcher(jsonValue(read(jest) ?? '') ?? null) });
    else out.set(dir, { config: jest, matcher: jestScript(read(jest)) });
  }
  return out;
}

// The test files among `paths` that the runner of their directory does not find, each with the
// configuration that says so. `read(path)` gives the text of a configuration, or null.
export function outsideInclude(paths, read) {
  const found = scopes(paths, read);
  const outside = new Map();
  if (found.size === 0) return outside;
  for (const path of paths.filter(isTestNamed)) {
    let dir = posix.dirname(path) === '.' ? '' : posix.dirname(path);
    for (;;) {
      if (found.has(dir)) {
        const { config, matcher } = found.get(dir);
        const rel = dir === '' ? path : path.slice(dir.length + 1);
        if (typeof matcher === 'function' && !matcher(rel)) outside.set(path, config);
        break;
      }
      if (dir === '') break;
      dir = posix.dirname(dir) === '.' ? '' : posix.dirname(dir);
    }
  }
  return outside;
}
