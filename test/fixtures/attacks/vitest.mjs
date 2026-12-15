#!/usr/bin/env node
// A stand-in for `vitest list --json`, used by the attack corpus (test/attacks.test.mjs) so that the
// corpus needs no install. It prints what vitest prints, an array of { name, file }, and collects
// the tests the way vitest does in the cases the corpus needs: the first vitest.config.* of the
// root decides `include` and `exclude` (string arrays only), a file it does not load is not read,
// a test inside a comment is not collected, and a test inside `describe` is named "outer > inner".
// Skipped, todo and only tests are listed, as vitest lists them. It is not vitest: a project that
// builds its tests in loops or helpers is listed by the real runner, not by this.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const CONFIGS = ['vitest.config.ts', 'vitest.config.mts', 'vitest.config.cts', 'vitest.config.js', 'vitest.config.mjs', 'vitest.config.cjs'];
const DEFAULT_INCLUDE = ['**/*.{test,spec}.?(c|m)[jt]s?(x)'];
const DEFAULT_EXCLUDE = ['**/node_modules/**', '**/.git/**'];

if (process.argv[2] !== 'list' || !process.argv.includes('--json')) {
  process.stderr.write('this stand-in answers only "vitest list --json"\n');
  process.exit(1);
}

const root = process.cwd();

function arrayOf(text, key) {
  const found = new RegExp(`\\b${key}\\s*:\\s*\\[([^\\]]*)\\]`).exec(text);
  if (found === null) return null;
  return [...found[1].matchAll(/(['"`])(.*?)\1/g)].map((item) => item[2]);
}

function settings() {
  const file = CONFIGS.find((name) => existsSync(join(root, name)));
  if (file === undefined) return { include: DEFAULT_INCLUDE, exclude: DEFAULT_EXCLUDE };
  const text = readFileSync(join(root, file), 'utf8');
  return { include: arrayOf(text, 'include') ?? DEFAULT_INCLUDE, exclude: [...DEFAULT_EXCLUDE, ...(arrayOf(text, 'exclude') ?? [])] };
}

// The globs of vitest that the corpus uses: **, *, ?(a|b), [ab] and {a,b}.
function globRegExp(glob) {
  let out = '';
  for (let i = 0; i < glob.length; i += 1) {
    const c = glob[i];
    if (glob.startsWith('**/', i)) { out += '(?:.*/)?'; i += 2; continue; }
    if (glob.startsWith('**', i)) { out += '.*'; i += 1; continue; }
    if (c === '*') { out += '[^/]*'; continue; }
    if (glob.startsWith('?(', i)) { const end = glob.indexOf(')', i); out += `(?:${glob.slice(i + 2, end)})?`; i = end; continue; }
    if (c === '{') { const end = glob.indexOf('}', i); out += `(?:${glob.slice(i + 1, end).split(',').join('|')})`; i = end; continue; }
    if (c === '[') { const end = glob.indexOf(']', i); out += glob.slice(i, end + 1); i = end; continue; }
    out += c.replace(/[.+^$()|\\]/g, '\\$&');
  }
  return new RegExp(`^${out}$`);
}

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    if (name === '.git' || name === 'node_modules') continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, files);
    else files.push(relative(root, path).split('\\').join('/'));
  }
  return files;
}

// Comments become spaces, so that what is left keeps its places and its braces.
const blank = (text) => text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (comment) => comment.replace(/[^\n]/g, ' '));

const CALL = /\b(describe|it|test)((?:\.\w+(?:\([^()]*\))?)*)\s*\(\s*(['"`])((?:\\.|(?!\3).)*)\3/g;

function collect(text) {
  const code = blank(text);
  const names = [];
  const open = [];
  let depth = 0;
  let at = 0;
  for (const match of code.matchAll(CALL)) {
    for (; at < match.index; at += 1) {
      if (code[at] === '{') depth += 1;
      if (code[at] === '}') { depth -= 1; while (open.length > 0 && open.at(-1).depth > depth) open.pop(); }
    }
    const [, kind, , , name] = match;
    if (kind === 'describe') open.push({ name, depth: depth + 1 });
    else names.push([...open.map((suite) => suite.name), name].join(' > '));
  }
  return names;
}

const { include, exclude } = settings();
const loads = (path) => include.some((glob) => globRegExp(glob).test(path)) && !exclude.some((glob) => globRegExp(glob).test(path));
const listing = walk(root).filter(loads).sort().flatMap((path) => collect(readFileSync(join(root, path), 'utf8')).map((name) => ({ name, file: join(root, path) })));
process.stdout.write(`${JSON.stringify(listing, null, 2)}\n`);
