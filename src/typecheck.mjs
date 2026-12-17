// NB-302: Round 15, track W. 16 Dec 2026, replay of round 15: a Vitest configuration added files to the
// `exclude` of its `typecheck` block, files the test script still type checks with `tsc --noEmit` over a
// tsconfig whose `include` holds them, and the configuration, judged whole, stopped as a loosening. A
// change of a Vitest or Vite configuration whose only edits, read token by token without comments, are
// paths added to the `exclude` of a `test.typecheck` block (with the Vitest defaults spread in front, and
// the import of those defaults from `vitest/config`), passes with a note when every tracked file each
// path names is a TypeScript file that a `tsc` command still checks: one that a judged CI test step or
// the `test` script of the package runs, directly or through scripts of package.json, read the same way
// at the base and in the change, over a tsconfig without `extends` whose `include` holds the file and
// whose `exclude` and `outDir` leave it in. Read by plain text rules: anything else in the change, or a
// doubt, leaves the file judged whole as before.
import { posix } from 'node:path';
import { scriptTokens } from './comments.mjs';
import { compileGlob } from './glob.mjs';

const OPEN = new Set(['{', '[', '(']);
const CLOSE = new Set(['}', ']', ')']);
const DEFAULTS = ['.', '.', '.', 'configDefaults', '.', 'typecheck', '.', 'exclude'];
const VITEST_MODULE = /^["'`]vitest\/config["'`]$/;
const PLAIN_GLOB = /^(?!\/)(?!.*\.\.)[\w./*-]+$/;
const TS_FILE = /\.(?:ts|tsx|mts|cts)$/;
const MAX_DEPTH = 4;
const SAME = (a, b) => a.kind === b.kind && a.text === b.text;

// The indexes of `after` that are not in `before`, when `after` only inserts tokens into it.
function insertions(before, after) {
  const inserted = [];
  let i = 0;
  for (let at = 0; at < after.length; at += 1) {
    if (i < before.length && SAME(before[i], after[at])) i += 1;
    else inserted.push(at);
  }
  return i === before.length ? inserted : null;
}

// The open brackets around the token at `at`, each with its index.
function stackAt(tokens, at) {
  const stack = [];
  for (let i = 0; i < at; i += 1) {
    if (OPEN.has(tokens[i].text)) stack.push(i);
    else if (CLOSE.has(tokens[i].text)) stack.pop();
  }
  return stack;
}

const keyOf = (tokens, open) => (tokens[open - 1]?.text === ':' && ['word', 'string'].includes(tokens[open - 2]?.kind) ? tokens[open - 2].text.replace(/^["'`]|["'`]$/g, '') : null);

// The index of the bracket that closes the one at `open`.
function closing(tokens, open) {
  let depth = 0;
  for (let i = open; i < tokens.length; i += 1) {
    if (OPEN.has(tokens[i].text)) depth += 1;
    else if (CLOSE.has(tokens[i].text) && (depth -= 1) === 0) return i;
  }
  return -1;
}

// Whether the bracket at `open` is the braces of an import from `vitest/config`.
function vitestImport(tokens, open) {
  const end = closing(tokens, open);
  return tokens[open].text === '{' && tokens[open - 1]?.text === 'import' && tokens[end + 1]?.text === 'from' && VITEST_MODULE.test(tokens[end + 2]?.text ?? '');
}

// Whether the object at `open` is the `typecheck` block of a `test` block.
const typecheckBlock = (tokens, stack, depth) => tokens[stack[depth]]?.text === '{' && keyOf(tokens, stack[depth]) === 'typecheck'
  && tokens[stack[depth - 1]]?.text === '{' && keyOf(tokens, stack[depth - 1]) === 'test';

// The items of an exclude array written in `tokens` from `from` to `to`: strings and the defaults spread.
function itemsOf(tokens, from, to, spread) {
  const paths = [];
  for (let i = from; i < to; i += 1) {
    const token = tokens[i];
    if (token.text === ',') continue;
    if (spread && token.text === '.' && i === from && DEFAULTS.every((text, k) => tokens[i + k]?.text === text)) {
      i += DEFAULTS.length - 1;
      continue;
    }
    if (token.kind !== 'string') return null;
    const path = token.text.slice(1, -1);
    if (!PLAIN_GLOB.test(path)) return null;
    paths.push(path);
  }
  return paths;
}

// The runs of consecutive inserted indexes.
function runsOf(indexes) {
  const runs = [];
  for (const at of indexes) {
    if (runs.length > 0 && runs.at(-1).at(-1) === at - 1) runs.at(-1).push(at);
    else runs.push([at]);
  }
  return runs;
}

// The paths a run of inserted tokens adds to a typecheck exclude, [] for a neutral run, or null.
function runPaths(tokens, run) {
  const [first, last] = [run[0], run.at(-1)];
  const texts = run.map((at) => tokens[at]);
  if (texts.every((token) => token.text === ',')) return CLOSE.has(tokens[last + 1]?.text ?? '') ? [] : null;
  const stack = stackAt(tokens, first);
  const top = stack.length - 1;
  // A name added to the import of the Vitest defaults.
  if (stack.length > 0 && vitestImport(tokens, stack[top])) return texts.every((token) => token.text === ',' || (token.kind === 'word' && token.text !== 'as')) && tokens[last + 1]?.text !== 'as' ? [] : null;
  // Paths added to an exclude array the base already wrote.
  if (tokens[stack[top]]?.text === '[' && keyOf(tokens, stack[top]) === 'exclude' && typecheckBlock(tokens, stack, top - 1)) return itemsOf(tokens, first, last + 1, false);
  // A new `exclude` key in the typecheck block, alone there.
  if (!typecheckBlock(tokens, stack, top)) return null;
  let at = first;
  if (tokens[at].text === ',') at += 1;
  if (tokens[at]?.text !== 'exclude' || tokens[at + 1]?.text !== ':' || tokens[at + 2]?.text !== '[') return null;
  const end = closing(tokens, at + 2);
  if (end < 0 || (last !== end && !(last === end + 1 && tokens[last].text === ','))) return null;
  const block = closing(tokens, stack[top]);
  const keys = tokens.slice(stack[top] + 1, block).filter((token, i, all) => token.text === 'exclude' && all[i + 1]?.text === ':');
  if (keys.length !== 1) return null;
  return itemsOf(tokens, at + 3, end, true);
}

// The paths the change adds to the typecheck exclude, when that is all it does, or null.
export function excludedFromTypecheck(before, after) {
  if (typeof before !== 'string' || typeof after !== 'string') return null;
  const [was, now] = [scriptTokens(before), scriptTokens(after)];
  if (was === null || now === null) return null;
  const inserted = insertions(was, now);
  if (inserted === null || inserted.length === 0) return null;
  const paths = [];
  for (const run of runsOf(inserted)) {
    const found = runPaths(now, run);
    if (found === null) return null;
    paths.push(...found);
  }
  return paths.length > 0 ? paths : null;
}

// JSON with comments and trailing commas, or null.
function looseJson(text) {
  if (typeof text !== 'string') return null;
  let out = '';
  let quote = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      out += ch;
      if (ch === '\\') out += text[(i += 1)] ?? '';
      else if (ch === '"') quote = false;
    } else if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
    } else if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) return null;
      i = end + 1;
    } else {
      if (ch === '"') quote = true;
      out += ch;
    }
  }
  try {
    return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
  } catch {
    return null;
  }
}

const strings = (value) => Array.isArray(value) && value.every((item) => typeof item === 'string');
const clean = (entry) => entry.replace(/^\.\//, '').replace(/\/$/, '');
// A tsconfig `include` or `exclude` entry as a glob: a last segment with no wildcard and no dot is a folder.
const tsGlob = (entry) => (/[*?]|\.[\w]+$/.test(posix.basename(clean(entry))) ? clean(entry) : `${clean(entry)}/**/*`);

// Whether the tsconfig at `path` type checks `file` (both relative to the root), read from `read`.
function tsconfigChecks(read, path, file) {
  const config = looseJson(read(path));
  if (config === null || typeof config !== 'object' || Array.isArray(config)) return false;
  if ('extends' in config || !strings(config.include) || (config.exclude !== undefined && !strings(config.exclude))) return false;
  const dir = posix.dirname(path);
  const local = dir === '.' ? file : file.startsWith(`${dir}/`) ? file.slice(dir.length + 1) : null;
  if (local === null) return false;
  const outDir = config.compilerOptions?.outDir;
  if (outDir !== undefined && (typeof outDir !== 'string' || local.startsWith(`${clean(outDir)}/`))) return false;
  if (local.split('/').includes('node_modules')) return false;
  const included = strings(config.files) && config.files.map(clean).includes(local);
  return included || (config.include.some((entry) => compileGlob(tsGlob(entry)).test(local)) && !(config.exclude ?? []).some((entry) => compileGlob(tsGlob(entry)).test(local)));
}

const SCRIPT = /^(?:(?:pnpm|yarn|bun)\s+(?:run\s+)?|npm\s+(?:run|run-script)\s+)([\w:.-]+)$/;
const TSC = /^(?:(?:npx|bunx|pnpm\s+exec|pnpm|yarn)\s+)?tsc((?:\s+\S+)*)$/;
const TSC_FLAGS = new Set(['--noEmit', '--pretty', '--incremental']);

// The tsconfig a `tsc` command reads, relative to the package folder, or null for one that may not
// check the project (a file named, `--build`, an unknown flag).
function tscConfig(args) {
  const words = args.trim() === '' ? [] : args.trim().split(/\s+/);
  let config = 'tsconfig.json';
  for (let i = 0; i < words.length; i += 1) {
    if (words[i] === '-p' || words[i] === '--project') {
      const value = words[(i += 1)];
      if (value === undefined || !PLAIN_GLOB.test(value) || value.includes('*')) return null;
      config = value.endsWith('.json') ? clean(value) : `${clean(value)}/tsconfig.json`;
    } else if (!TSC_FLAGS.has(words[i])) return null;
  }
  return config;
}

// The tsconfig files that the `tsc` commands among `commands` read, through the scripts of the package.
function tscConfigs(commands, scripts, depth = 0) {
  if (depth > MAX_DEPTH) return [];
  return commands.flatMap((command) => String(command).split(/\n|&&|\|\||;/).map((segment) => segment.trim())).flatMap((segment) => {
    const tsc = TSC.exec(segment);
    if (tsc !== null) {
      const config = tscConfig(tsc[1]);
      return config === null ? [] : [config];
    }
    const name = SCRIPT.exec(segment)?.[1];
    return name !== undefined && typeof scripts[name] === 'string' ? tscConfigs([scripts[name]], scripts, depth + 1) : [];
  });
}

// Whether a `tsc` command that `commands` or the test script runs checks `file`, read from `read`.
function checkedBy(read, dir, commands, file) {
  const manifest = looseJson(read(dir === '.' ? 'package.json' : `${dir}/package.json`));
  const scripts = manifest !== null && typeof manifest.scripts === 'object' && manifest.scripts !== null ? manifest.scripts : {};
  const all = [...commands, ...(typeof scripts.test === 'string' ? [scripts.test] : [])];
  const join = (path) => (dir === '.' ? path : `${dir}/${path}`);
  return tscConfigs(all, scripts).find((config) => tsconfigChecks(read, join(config), file)) ?? null;
}

// The note of paths taken out of the Vitest type check whose files a `tsc` command still checks, or
// null. `runs` are the commands of the judged test steps and of the scripts they run (base); `files`
// the tracked paths of the change; `readBase` and `readNow` read a file at the base and in the change.
export function typecheckKept(path, before, after, { runs, files, readBase, readNow }) {
  const excluded = excludedFromTypecheck(before, after);
  if (excluded === null) return null;
  const dir = posix.dirname(path);
  const local = (file) => (dir === '.' ? file : file.startsWith(`${dir}/`) ? file.slice(dir.length + 1) : null);
  let config = null;
  for (const glob of excluded) {
    const matcher = compileGlob(clean(glob));
    const named = files.filter((file) => local(file) !== null && matcher.test(local(file)));
    if (named.length === 0 || !named.every((file) => TS_FILE.test(file))) return null;
    for (const file of named) {
      const [was, now] = [checkedBy(readBase, dir, runs, file), checkedBy(readNow, dir, runs, file)];
      if (was === null || now === null) return null;
      config = now;
    }
  }
  return `${excluded.join(', ')} left out of the Vitest type check, still checked by tsc over ${dir === '.' ? config : `${dir}/${config}`}`;
}
