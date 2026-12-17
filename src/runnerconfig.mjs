// NB-370, NB-371: Round 17, track A1. 17 Dec 2026, replay of round 17: a Playwright configuration that
// set its worker count, or kept its retries in CI and dropped them on a laptop, and Vitest
// configurations that wrote `import.meta.dirname` for `__dirname`, an import with its `.js` extension,
// or an import attribute as `with` for `assert`, each stopped as a loosening, judged whole. A test
// runner configuration written in JavaScript or TypeScript is read with the tokens of NB-80 and the
// readers of testblock.mjs, without running it.
//
// NB-371: first as the same configuration written another way: `import.meta.dirname` and
// `import.meta.filename` read as `__dirname` and `__filename` (where the file declares neither), the
// keyword `assert` of an import attribute as `with`, and a relative module name as the one tracked file it
// names, when exactly one tracked file answers it on each side (`./setup` and `./setup.js` both name
// `setup.ts`). Equal after that, the file passes.
//
// NB-370: then as the object the file exports (`export default` or `module.exports =`, the object alone or
// in `defineConfig(...)` or `defineProject(...)`), every token outside it the same. The object is read
// key by key, an object written in place read inside; an object with a spread, a shorthand or a method
// is one value. Each key that moved must be on the table of its runner below, with a value that runs no
// code: literals, `undefined`, `process.env.NAME`, `!`, `||`, `??` and `a ? b : c` of those. A key that
// decides how a run is spread or reported (workers, pool, reporters) may take any such value. A count of
// retries passes when every value it can take is at most every value the base could take; a timeout when
// every value it can take is at most what the base allowed or at most five minutes (a slow test still
// fails past it, and a hung one still fails); `forbidOnly` when it can only be on where the base could be.
// Any other key (`include`, `exclude`, `testMatch`, `testIgnore`, `grep`, `bail`, `passWithNoTests`,
// `setupFiles`, `alias`, `server`, coverage (but its thresholds and reporters, NB-419), `isolate`, `maxFailures`, `webServer`),
// a call, and a key moved in an object that holds a spread keep the file judged.
import { posix } from 'node:path';
import { scriptTokens, withoutTrailingCommas } from './comments.mjs';
import { tokenReader } from './testblock.mjs';

const { closing, valueEnd, keyName, literal, isUnsure } = tokenReader;

export const RUNNER_CONFIG = /^(?:playwright|vitest|jest)\.config\.(?:js|mjs|cjs|ts|mts|cts)$/;
const runnerOf = (path) => /^(playwright|vitest|jest)\./.exec(posix.basename(path))?.[1] ?? null;

// The longest a timeout may be raised to, in milliseconds.
const TIMEOUT_BOUND = 300_000;
const NEUTRAL = { kind: 'neutral' };
const fewer = (absent) => ({ kind: 'fewer', absent });
const timeout = (absent) => ({ kind: 'timeout', absent });
const onlyOn = (absent) => ({ kind: 'on', absent });
// NB-419: Round 18, track E1. 17 Dec 2026, an evaluator's monorepo: a Vitest coverage threshold raised,
// and a coverage reporter added, each cost a record, the configuration judged whole. A coverage
// threshold given as a percentage (0 to 100, unset read as 0) passes when every value it can take is at
// least every value the base could take; a negative number (a count of uncovered lines) or a value past a
// hundred stays judged. A coverage reporter decides only what is printed. `perFile` and `100` may only be
// turned on. A threshold for a glob of files, `include`, `exclude`, `all` and `enabled` stay judged.
const higher = { kind: 'higher', absent: 0 };
const PERCENT = (value) => typeof value === 'number' && value >= 0 && value <= 100;
const METRICS = ['lines', 'functions', 'branches', 'statements'];
const thresholds = (prefix) => Object.fromEntries(METRICS.map((metric) => [`${prefix}.${metric}`, higher]));

// https://playwright.dev/docs/api/class-testconfig, https://vitest.dev/config/, https://jestjs.io/docs/configuration.
const TABLES = {
  playwright: {
    workers: NEUTRAL, fullyParallel: NEUTRAL, reporter: NEUTRAL, outputDir: NEUTRAL, preserveOutput: NEUTRAL, quiet: NEUTRAL, reportSlowTests: NEUTRAL,
    'use.trace': NEUTRAL, 'use.screenshot': NEUTRAL, 'use.video': NEUTRAL, 'use.headless': NEUTRAL,
    timeout: timeout(30_000), 'expect.timeout': timeout(5_000), retries: fewer(0), forbidOnly: onlyOn(false),
  },
  vitest: {
    'test.pool': NEUTRAL, 'test.maxWorkers': NEUTRAL, 'test.minWorkers': NEUTRAL, 'test.fileParallelism': NEUTRAL, 'test.maxConcurrency': NEUTRAL,
    'test.reporters': NEUTRAL, 'test.outputFile': NEUTRAL, 'test.slowTestThreshold': NEUTRAL, 'test.logHeapUsage': NEUTRAL, 'test.name': NEUTRAL,
    'test.testTimeout': timeout(5_000), 'test.hookTimeout': timeout(10_000), 'test.teardownTimeout': timeout(10_000), 'test.retry': fewer(0),
    'test.coverage.reporter': NEUTRAL, ...thresholds('test.coverage.thresholds'),
    'test.coverage.thresholds.perFile': onlyOn(false), 'test.coverage.thresholds.100': onlyOn(false),
  },
  jest: {
    maxWorkers: NEUTRAL, reporters: NEUTRAL, verbose: NEUTRAL, testTimeout: timeout(5_000),
    coverageReporters: NEUTRAL, ...thresholds('coverageThreshold.global'),
  },
};

// NB-371: the module names a file imports.
const isModuleName = (tokens, at) => tokens[at]?.kind === 'string' && (tokens[at - 1]?.text === 'from' || tokens[at - 1]?.text === 'import' || (tokens[at - 1]?.text === '(' && tokens[at - 2]?.text === 'import'));
const EXTENSIONS = ['', '.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.json', '/index.ts', '/index.tsx', '/index.mts', '/index.js', '/index.mjs'];
const AS_TS = { '.js': ['.ts', '.tsx'], '.jsx': ['.tsx'], '.mjs': ['.mts'], '.cjs': ['.cts'] };
function onlyFile(dir, name, paths) {
  if (!/^\.\.?\//.test(name)) return null;
  const base = posix.normalize(posix.join(dir, name));
  if (base.startsWith('../') || base === '..') return null;
  const ext = posix.extname(base);
  const candidates = [...EXTENSIONS.map((tail) => `${base}${tail}`), ...(AS_TS[ext] ?? []).map((tail) => `${base.slice(0, -ext.length)}${tail}`)];
  const found = [...new Set(candidates.filter((candidate) => paths.has(candidate)))];
  return found.length === 1 ? found[0] : null;
}
const DECLARE = new Set(['const', 'let', 'var', 'function', 'class', ',', '{']);
const declares = (tokens, name) => tokens.some((token, at) => token.text === name && (DECLARE.has(tokens[at - 1]?.text) || tokens[at + 1]?.text === '='));

// The tokens with the equivalences of NB-371 applied, and the names of those applied.
function normalised(tokens, dir, paths) {
  const out = [];
  const used = new Set();
  const free = { dirname: !declares(tokens, '__dirname'), filename: !declares(tokens, '__filename') };
  for (let at = 0; at < tokens.length; at += 1) {
    const token = tokens[at];
    const meta = token.text === 'import' && tokens[at + 1]?.text === '.' && tokens[at + 2]?.text === 'meta' && tokens[at + 3]?.text === '.' ? tokens[at + 4]?.text : null;
    if ((meta === 'dirname' || meta === 'filename') && free[meta]) {
      out.push({ kind: 'word', text: `__${meta}` });
      used.add(`import.meta.${meta} read as __${meta}`);
      at += 4;
      continue;
    }
    if (token.text === 'assert' && tokens[at + 1]?.text === '{' && isModuleName(tokens, at - 1)) {
      out.push({ kind: 'word', text: 'with' });
      used.add('an import attribute written with `assert` read as `with`');
      continue;
    }
    const file = isModuleName(tokens, at) ? onlyFile(dir, token.text.slice(1, -1), paths) : null;
    if (file !== null) {
      if (token.text.slice(1, -1) !== file) used.add(`${token.text} read as the file it names, ${file}`);
      out.push({ kind: 'string', text: `'${file}'` });
      continue;
    }
    out.push(token);
  }
  return { tokens: out, used };
}

// The object a file exports: { open, close } in its tokens, or null.
function exported(tokens) {
  const starts = [];
  for (let at = 0; at < tokens.length; at += 1) {
    if (tokens[at].text === 'export' && tokens[at + 1]?.text === 'default') starts.push(at + 2);
    if (tokens[at].text === 'module' && tokens[at + 1]?.text === '.' && tokens[at + 2]?.text === 'exports' && tokens[at + 3]?.text === '=') starts.push(at + 4);
  }
  if (starts.length !== 1) return null;
  let open = starts[0];
  if (['defineConfig', 'defineProject'].includes(tokens[open]?.text) && tokens[open + 1]?.text === '(') open += 2;
  return tokens[open]?.text === '{' ? { open, close: closing(tokens, open) } : null;
}

// The keys of an object as dotted paths, each with the tokens of its value. An object written in place
// with only `key: value` entries is read inside; any other is one value. Null on a key written twice.
function keysOf(tokens, open, prefix = '', out = new Map()) {
  const close = closing(tokens, open);
  const entries = [];
  for (let at = open + 1; at < close;) {
    const key = keyName(tokens[at]);
    if (key === null || tokens[at + 1]?.text !== ':') return false;
    const stop = valueEnd(tokens, at + 2);
    entries.push([key, at + 2, stop]);
    at = stop + 1;
  }
  for (const [key, from, stop] of entries) {
    const path = `${prefix}${key}`;
    if (out.has(path)) return null;
    const inner = tokens[from].text === '{' && closing(tokens, from) === stop - 1 ? keysOf(tokens, from, `${path}.`, out) : false;
    if (inner === null) return null;
    if (inner === false) out.set(path, tokens.slice(from, stop));
  }
  return out;
}
const textOf = (tokens) => (tokens === undefined ? undefined : tokens.map((token) => token.text).join(' '));

// The values an expression can take, read without running it: literals, `undefined` (the default),
// ENV for a value read from the environment; null when it runs code or cannot be read.
const ENV = Symbol('env');
function values(tokens) {
  let at = 0;
  const peek = (offset = 0) => tokens[at + offset]?.text;
  const fail = () => {
    throw new Error('not simple');
  };
  function primary() {
    const token = tokens[at];
    if (token === undefined) fail();
    if (token.text === '(') {
      at += 1;
      const found = expression();
      if (peek() !== ')') fail();
      at += 1;
      return found;
    }
    if (token.text === '!') {
      at += 1;
      primary();
      return [true, false];
    }
    if (token.text === 'undefined') {
      at += 1;
      return [undefined];
    }
    if (token.text === 'process' && peek(1) === '.' && peek(2) === 'env' && peek(3) === '.' && tokens[at + 4]?.kind === 'word' && peek(5) !== '(') {
      at += 5;
      return [ENV];
    }
    if (token.kind === 'number') {
      at += 1;
      const number = Number(token.text.replace(/_/g, ''));
      return Number.isFinite(number) ? [number] : fail();
    }
    try {
      const [value, next] = literal(tokens, at);
      at = next;
      return [value];
    } catch (error) {
      if (isUnsure(error)) fail();
      throw error;
    }
  }
  function either() {
    let found = primary();
    for (;;) {
      const pair = `${peek() ?? ''}${peek(1) ?? ''}`;
      if (!['||', '??', '&&'].includes(pair)) return found;
      at += 2;
      found = [...found, ...primary()];
    }
  }
  function expression() {
    const found = either();
    if (peek() !== '?' || peek(1) === '?' || peek(1) === '.') return found;
    at += 1;
    const yes = expression();
    if (peek() !== ':') fail();
    at += 1;
    return [...yes, ...expression()].filter(() => found.length > 0);
  }
  try {
    const found = expression();
    return at === tokens.length ? found : null;
  } catch (error) {
    if (error.message === 'not simple') return null;
    throw error;
  }
}

function keyMoved(rule, was, now) {
  const [before, after] = [was === undefined ? [undefined] : values(was), now === undefined ? [undefined] : values(now)];
  if (before === null || after === null) return false;
  if (rule.kind === 'neutral') return true;
  const read = (list) => list.map((value) => (value === undefined ? rule.absent : value));
  const [old, fresh] = [read(before), read(after)];
  if (rule.kind === 'on') return fresh.every((value) => typeof value === 'boolean') && old.every((value) => typeof value === 'boolean') && fresh.every((value) => value || old.every((item) => !item));
  if (rule.kind === 'higher') return [...old, ...fresh].every(PERCENT) && fresh.every((value) => old.every((item) => value >= item));
  if (![...old, ...fresh].every((value) => typeof value === 'number')) return false;
  const least = Math.min(...old);
  if (rule.kind === 'fewer') return fresh.every((value) => value <= least);
  return fresh.every((value) => value <= least || value <= TIMEOUT_BOUND);
}

// The notes of a test runner configuration whose change passes, or null; `context.why` collects why not.
export function runnerChange(path, before, after, context = {}) {
  const runner = runnerOf(path);
  if (runner === null || before === null || after === null) return null;
  // NB-415: trailing commas left out.
  const [was, now] = [withoutTrailingCommas(scriptTokens(before)), withoutTrailingCommas(scriptTokens(after))];
  if (was === null || now === null) return null;
  const dir = posix.dirname(path);
  try {
    const left = normalised(was, dir, new Set(context.basePaths?.() ?? []));
    const right = normalised(now, dir, new Set(context.workingPaths?.() ?? []));
    const said = [...[...left.used].filter((note) => !right.used.has(note)), ...[...right.used].filter((note) => !left.used.has(note))];
    if (textOf(left.tokens) === textOf(right.tokens)) return [`the same configuration written another way: ${said.join('; ') || 'tokens the same'}`];
    return objectChange(runner, left.tokens, right.tokens, context);
  } catch (error) {
    if (isUnsure(error)) return null;
    throw error;
  }
}

function objectChange(runner, was, now, context) {
  const [left, right] = [exported(was), exported(now)];
  if (left === null || right === null) return null;
  const outside = (tokens, found) => textOf([...tokens.slice(0, found.open), ...tokens.slice(found.close + 1)]);
  if (outside(was, left) !== outside(now, right)) {
    context.why?.push('something outside the exported object changed');
    return null;
  }
  const [before, after] = [keysOf(was, left.open), keysOf(now, right.open)];
  if (!(before instanceof Map) || !(after instanceof Map)) return null;
  const notes = [];
  const table = TABLES[runner];
  for (const key of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    const [old, fresh] = [before.get(key), after.get(key)];
    if (textOf(old) === textOf(fresh)) continue;
    const rule = Object.hasOwn(table, key) ? table[key] : null;
    if (rule === null || !keyMoved(rule, old, fresh)) {
      context.why?.push(`${key} ${rule === null ? 'is not a setting known to decide no check' : 'moved the loose way, or to a value that runs code'}`);
      return null;
    }
    notes.push(`${key} ${textOf(old) ?? 'unset'} → ${textOf(fresh) ?? 'unset'}`);
  }
  return notes.length > 0 ? notes : null;
}
