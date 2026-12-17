// NB-84: what a Vite or Vitest configuration decides about the tests. 16 Dec 2026, round 9: the
// engineering lead found that most of the noise left in the replay was `vite.config.ts` judged whole,
// a build plugin added or an output folder moved, and asked that only the test-relevant part be read.
// The exported configuration is read with the tokens of NB-80, without running it: the value of its
// `test` key (and of `lint`, which Vite+ reads as the configuration of its linter), which must be an
// object written in the file or a name imported, and the configurations it merges, each by the
// module it is imported from. Whatever the reader cannot follow (a spread, a computed key, a function, a value kept in a
// variable, a configuration exported by another name) makes it unsure, and the file is judged whole.
import { posix } from 'node:path';
import { scriptTokens } from './comments.mjs';

// NB-113: 16 Dec 2026, round 10, the AI agents expert: an alias that stubs the module under test, or a
// plugin that rewrites the assertions, turns the tests off without a `test` key. Only `vite.config.*`,
// whose build settings are most of its edits, is read by its test block; `vitest.config.*` and
// `vitest.workspace.*` are judged whole.
const CONFIG_NAME = /^vite\.config\.(?:js|mjs|cjs|ts|mts|cts)$/;
const ANY_NAME = /^(?:vite|vitest)\.config\.(?:js|mjs|cjs|ts|mts|cts)$/;
export const isTestConfig = (path) => CONFIG_NAME.test(posix.basename(path));
export const isViteConfig = isTestConfig;
export const isVitestConfig = (path) => ANY_NAME.test(posix.basename(path)) && !isTestConfig(path);

const JUDGED_KEYS = ['test', 'lint'];
const WRAPPERS = new Set(['defineConfig', 'defineProject']);
const MERGE = 'mergeConfig';
const OPEN = new Set(['{', '(', '[']);
const CLOSE = new Set(['}', ')', ']']);

class Unsure extends Error {}
const unsure = () => {
  throw new Unsure('unsure');
};

const keyName = (token) => (token.kind === 'word' ? token.text : token.kind === 'string' ? token.text.slice(1, -1) : null);

// The index of the bracket that closes the one at `at`.
function closing(tokens, at) {
  let depth = 0;
  for (let i = at; i < tokens.length; i += 1) {
    if (OPEN.has(tokens[i].text)) depth += 1;
    else if (CLOSE.has(tokens[i].text)) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return unsure();
}

// The index of the `,` or closing bracket that ends a value starting at `at`.
function valueEnd(tokens, at) {
  for (let i = at; i < tokens.length; i += 1) {
    if (OPEN.has(tokens[i].text)) i = closing(tokens, i);
    else if (tokens[i].text === ',' || CLOSE.has(tokens[i].text)) return i;
  }
  return unsure();
}

// The names bound by the top-level imports, each with the module it comes from.
function importsOf(tokens) {
  const bound = new Map();
  for (let i = 0; i < tokens.length; i += 1) {
    if (OPEN.has(tokens[i].text)) {
      i = closing(tokens, i);
      continue;
    }
    if (tokens[i].text !== 'import' || tokens[i + 1]?.text === '(' || tokens[i + 1]?.text === '.') continue;
    let end = i + 1;
    while (end < tokens.length && tokens[end].kind !== 'string') end += 1;
    const words = tokens.slice(i + 1, end).filter((token) => token.kind === 'word').map((token) => token.text);
    const names = words.filter((word, at) => !['type', 'as', 'from', 'typeof'].includes(word) && words[at + 1] !== 'as');
    for (const name of names) bound.set(name, tokens[end]?.text ?? null);
    i = end;
  }
  return bound;
}

// The value of a judged key: an object written in place, or a name bound by an import, read by the
// module it comes from (Vite+ reads `lint` from `.oxlintrc.json` this way, a file judged on its own).
function judgedValue(tokens, at, stop, imports) {
  const first = tokens[at];
  if (first.text === '{' && closing(tokens, at) === stop - 1) return tokens.slice(at, stop).map((token) => token.text).join(' ');
  if (stop === at + 1 && first.kind === 'word' && imports.has(first.text)) return `${first.text} from ${imports.get(first.text)}`;
  return unsure();
}

// NB-157: the data of a judged value, for a block moved between a JSON module and the file: an object
// literal read as data, or the module a name is imported from. Null when it is neither.
function dataOf(tokens, at, stop, imports) {
  if (stop === at + 1 && tokens[at].kind === 'word' && imports.has(tokens[at].text)) return { module: imports.get(tokens[at].text) };
  // An escape is read by JavaScript and by JSON in different ways: such a value is not compared.
  if (tokens.slice(at, stop).some((token) => token.kind === 'string' && token.text.includes('\\'))) return null;
  try {
    const [value, next] = literal(tokens, at);
    return next === stop ? { value } : null;
  } catch (error) {
    if (error instanceof Unsure) return null;
    throw error;
  }
}

function readObject(tokens, at, found, imports) {
  const end = closing(tokens, at);
  let i = at + 1;
  while (i < end) {
    const key = keyName(tokens[i]);
    if (key === null) unsure();
    const next = tokens[i + 1]?.text;
    if (next === ':') {
      const stop = valueEnd(tokens, i + 2);
      if (JUDGED_KEYS.includes(key)) {
        found.blocks.push(`${key}: ${judgedValue(tokens, i + 2, stop, imports)}`);
        if (found.data !== undefined) found.data.push([key, dataOf(tokens, i + 2, stop, imports)]);
      }
      if (found.watched !== undefined && Object.hasOwn(WATCHED, key)) found.watched.push(...watchedOf(tokens, key, i + 2, stop));
      i = stop + 1;
    } else {
      // A shorthand, a method, a getter: fine for any other key, unsure for a judged one.
      const stop = valueEnd(tokens, i);
      const accessor = ['get', 'set', 'async'].includes(key) && JUDGED_KEYS.includes(keyName(tokens[i + 1]) ?? '');
      if (JUDGED_KEYS.includes(key) || accessor) unsure();
      if (found.watched !== undefined && (Object.hasOwn(WATCHED, key) || Object.hasOwn(WATCHED, keyName(tokens[i + 1]) ?? ''))) found.watched.push([key, textOf(tokens, i, stop)]);
      i = stop + 1;
    }
  }
  return end + 1;
}

// NB-155: 16 Dec 2026, round 10 replay: a `vite.config.ts` written as `defineConfig((env) => ({...}))`
// stopped, judged whole, when a build plugin was added. A function whose body is one object literal,
// returned by an arrow `=> ({...})` or by a lone `return {...};`, is read as that object. Its parameters
// may hold no default value (`=`), which could change a value the test block reads. Any other body, a
// branch or a statement before the return, stays unsure.
const PARAMS = new Set(['(', ')', '{', '}', '[', ']', ',', ':', '.', '...', '<', '>', '|', '?']);
function paramsEnd(tokens, at) {
  if (tokens[at]?.kind === 'word' && tokens[at + 1]?.text === '=' && tokens[at + 2]?.text === '>') return at + 1;
  if (tokens[at]?.text !== '(') return null;
  const end = closing(tokens, at);
  return tokens.slice(at, end + 1).every((token) => token.kind === 'word' || PARAMS.has(token.text)) ? end + 1 : unsure();
}
function functionObject(tokens, at) {
  let i = tokens[at]?.text === 'async' ? at + 1 : at;
  const named = tokens[i]?.text === 'function';
  if (named) i += tokens[i + 1]?.kind === 'word' ? 2 : 1;
  const params = paramsEnd(tokens, i);
  if (params === null) return null;
  i = params;
  if (!named) {
    if (tokens[i]?.text !== '=' || tokens[i + 1]?.text !== '>') return null;
    i += 2;
    if (tokens[i]?.text === '(' && tokens[i + 1]?.text === '{') {
      const end = closing(tokens, i);
      return closing(tokens, i + 1) === end - 1 ? { object: i + 1, end: end + 1 } : unsure();
    }
  }
  if (tokens[i]?.text !== '{' || tokens[i + 1]?.text !== 'return' || tokens[i + 2]?.text !== '{') return unsure();
  const body = closing(tokens, i);
  const object = closing(tokens, i + 2);
  const rest = tokens.slice(object + 1, body).map((token) => token.text);
  return rest.length === 0 || (rest.length === 1 && rest[0] === ';') ? { object: i + 2, end: body + 1 } : unsure();
}

// The exported expression from `at`: an object, a wrapper around one, a merge of several, a function
// that returns one (NB-155), or an imported name. Returns the index after it.
function readExpression(tokens, at, found, imports) {
  const token = tokens[at];
  if (token === undefined) unsure();
  if (token.text === '{') return readObject(tokens, at, found, imports);
  const fn = functionObject(tokens, at);
  if (fn !== null) {
    readObject(tokens, fn.object, found, imports);
    return fn.end;
  }
  if (token.kind !== 'word') unsure();
  if ((WRAPPERS.has(token.text) || token.text === MERGE) && tokens[at + 1]?.text === '(') {
    let i = at + 2;
    for (;;) {
      i = readExpression(tokens, i, found, imports);
      if (tokens[i]?.text === 'as' || tokens[i]?.text === 'satisfies') i = valueEnd(tokens, i);
      if (tokens[i]?.text === ',') i += 1;
      if (tokens[i]?.text === ')') return i + 1;
      if (token.text !== MERGE) unsure();
    }
  }
  if (!imports.has(token.text) || ['(', '.', '['].includes(tokens[at + 1]?.text)) unsure();
  found.refs.push(`${token.text} from ${imports.get(token.text)}`);
  return at + 1;
}

// The test-relevant part of the file as one text, or null when the reader is unsure.
export function testPart(text) {
  if (text === null) return null;
  const tokens = scriptTokens(text);
  if (tokens === null) return null;
  try {
    const starts = [];
    for (let i = 0; i < tokens.length; i += 1) {
      if (tokens[i].text === 'export' && tokens[i + 1]?.text === 'default') starts.push(i + 2);
      if (tokens[i].text === 'module' && tokens[i + 1]?.text === '.' && tokens[i + 2]?.text === 'exports' && tokens[i + 3]?.text === '=') starts.push(i + 4);
    }
    if (starts.length !== 1) return null;
    const found = { refs: [], blocks: [] };
    readExpression(tokens, starts[0], found, importsOf(tokens));
    return JSON.stringify(found);
  } catch (error) {
    if (error instanceof Unsure) return null;
    throw error;
  }
}

export const NO_TEST_PART = JSON.stringify({ refs: [], blocks: [] });

// NB-194: Round 14, track O. 16 Dec 2026, the AI agents expert: a `vite.config.*` that Vitest reads was
// judged by its test block only, so an alias that maps the module under test to a stub, or a plugin
// that rewrites it, passed. The settings of such a file that can stub or rewrite the code under test,
// each as a label and the text of its value: `plugins`, `define`, `esbuild`, `oxc`, and `alias` of
// `resolve` and `deps` of `server`. A `resolve` or `server` that is no object written in place is read whole.
const WATCHED = { plugins: null, define: null, esbuild: null, oxc: null, resolve: 'alias', server: 'deps' };
const textOf = (tokens, from, to) => tokens.slice(from, to).map((token) => token.text).join(' ');
function watchedOf(tokens, key, at, stop) {
  const inner = WATCHED[key];
  const whole = [[key, textOf(tokens, at, stop)]];
  if (inner === null || tokens[at]?.text !== '{' || closing(tokens, at) !== stop - 1) return whole;
  const out = [];
  for (let i = at + 1; i < stop - 1;) {
    const name = keyName(tokens[i]);
    if (name === null || tokens[i + 1]?.text !== ':') return whole;
    const end = valueEnd(tokens, i + 2);
    if (name === inner) out.push([`${key}.${inner}`, textOf(tokens, i + 2, end)]);
    i = end + 1;
  }
  return out;
}

const DECLARES = new Set(['const', 'let', 'var', 'function', 'class']);
// Whether the token at `at` belongs to an import statement: from `import` to its module string.
function insideImport(tokens, at) {
  for (let i = at; i >= 0; i -= 1) {
    if (tokens[i].text === 'import') return true;
    if (tokens[i].kind === 'string' && i < at) return false;
    if (tokens[i].text === ';' || ['const', 'let', 'var', 'function', 'class', 'export'].includes(tokens[i].text)) return false;
  }
  return false;
}

// NB-194: the watched settings of a Vite configuration, as label and text, or null when the reader is unsure.
export function vitestSettings(text) {
  const tokens = text === null ? null : scriptTokens(text);
  if (tokens === null) return null;
  try {
    const starts = [];
    for (let i = 0; i < tokens.length; i += 1) {
      if (tokens[i].text === 'export' && tokens[i + 1]?.text === 'default') starts.push(i + 2);
      if (tokens[i].text === 'module' && tokens[i + 1]?.text === '.' && tokens[i + 2]?.text === 'exports' && tokens[i + 3]?.text === '=') starts.push(i + 4);
    }
    if (starts.length !== 1) return null;
    const found = { refs: [], blocks: [], watched: [] };
    readExpression(tokens, starts[0], found, importsOf(tokens));
    // A watched value that reads a name the file declares is read with the code that declares it.
    const declared = new Set(tokens.filter((token, i) => token.kind === 'word' && DECLARES.has(tokens[i - 1]?.text)).map((token) => token.text));
    const reads = found.watched.some(([, text]) => text.split(' ').some((word) => declared.has(word)));
    const code = tokens.filter((token, i) => i < starts[0] - 2 && !insideImport(tokens, i)).map((token) => token.text).join(' ');
    return reads ? [...found.watched, ['the code the file declares', code]] : found.watched;
  } catch (error) {
    if (error instanceof Unsure) return null;
    throw error;
  }
}

// NB-194: the labels whose values differ between two readings (a missing file reads as none).
export function watchedChange(before, after) {
  const group = (pairs) => {
    const out = new Map();
    for (const [label, text] of pairs) out.set(label, [...(out.get(label) ?? []), text]);
    return out;
  };
  const [was, now] = [group(before), group(after)];
  const labels = [...new Set([...was.keys(), ...now.keys()])].sort();
  return labels.filter((label) => JSON.stringify([...(was.get(label) ?? [])].sort()) !== JSON.stringify([...(now.get(label) ?? [])].sort()));
}

// NB-157: the merged configurations and, for each judged key, its data (`{ value }`, `{ module }` with
// the quoted module name, or null), or null when the reader is unsure.
export function testData(text) {
  const tokens = text === null ? null : scriptTokens(text);
  if (tokens === null) return null;
  try {
    const starts = tokens.flatMap((token, i) => (token.text === 'export' && tokens[i + 1]?.text === 'default' ? [i + 2] : []));
    if (starts.length !== 1) return null;
    const found = { refs: [], blocks: [], data: [] };
    readExpression(tokens, starts[0], found, importsOf(tokens));
    return { refs: found.refs, data: found.data };
  } catch (error) {
    if (error instanceof Unsure) return null;
    throw error;
  }
}

// NB-116: an added Vite or Vitest configuration in a new package whose test block is a literal that
// turns nothing off: `include` (some pattern), `environment`, `globals`, `setupFiles` that `exists`
// finds, and `coverage` (its provider, reporters, folder, include and exclude, `all`, `thresholds`,
// `enabled` true). A Vitest configuration holds nothing else; a Vite one may hold its build settings.
// The file holds only imports and the export. Returns the note, or null.
const TEST_KEYS = ['include', 'environment', 'globals', 'setupFiles', 'coverage', 'dir', 'name', 'pool', 'maxWorkers', 'minWorkers', 'reporters', 'testTimeout', 'hookTimeout', 'execArgv'];
// NB-372: Round 17, track A1. 17 Dec 2026, replay of round 17: a Vitest configuration added for a new
// suite of memory tests, with its folder, a pool of forks, a long timeout and `--expose-gc`, stopped as a
// loosening. In a new package these decide where the tests are found, how the run is spread and how long
// a test may take, and nothing that a check of the base ran: `dir` and `name` a text, `pool` one of the
// pools of Vitest, the worker counts numbers, `reporters` texts, a timeout at most five minutes, and
// `execArgv` only flags of Node that load no code (`--expose-gc`, `--max-old-space-size=<n>`,
// `--stack-size=<n>`, `--enable-source-maps`).
const POOLS = ['threads', 'forks', 'vmThreads', 'vmForks'];
const NODE_FLAGS = [/^--expose-gc$/, /^--max-old-space-size=\d+$/, /^--stack-size=\d+$/, /^--enable-source-maps$/];
const TIMEOUT_BOUND = 300_000;
function neutralRun(test) {
  const text = (key) => test[key] === undefined || typeof test[key] === 'string';
  const count = (key) => test[key] === undefined || (typeof test[key] === 'number' && Number.isInteger(test[key]) && test[key] > 0);
  const bounded = (key) => test[key] === undefined || (typeof test[key] === 'number' && test[key] > 0 && test[key] <= TIMEOUT_BOUND);
  return text('dir') && text('name') && (test.pool === undefined || POOLS.includes(test.pool)) && count('maxWorkers') && count('minWorkers')
    && (test.reporters === undefined || strings(test.reporters)) && bounded('testTimeout') && bounded('hookTimeout')
    && (test.execArgv === undefined || (Array.isArray(test.execArgv) && test.execArgv.every((flag) => typeof flag === 'string' && NODE_FLAGS.some((pattern) => pattern.test(flag)))));
}
const COVERAGE_KEYS = ['provider', 'reporter', 'reportsDirectory', 'include', 'exclude', 'all', 'thresholds', 'enabled'];

function literal(tokens, at) {
  const token = tokens[at];
  if (token === undefined) unsure();
  if (token.kind === 'string') return [token.text.startsWith('`') && token.text.includes('${') ? unsure() : token.text.slice(1, -1), at + 1];
  // NB-372: a numeric separator (`120_000`) is read as JavaScript reads it.
  if (token.kind === 'number') return [Number(token.text.replace(/_/g, '')), at + 1];
  if (token.text === 'true' || token.text === 'false') return [token.text === 'true', at + 1];
  if (token.text === 'null') return [null, at + 1];
  if (token.text === '[') {
    const out = [];
    let i = at + 1;
    while (tokens[i]?.text !== ']') {
      const [value, next] = literal(tokens, i);
      out.push(value);
      i = tokens[next]?.text === ',' ? next + 1 : next;
      if (tokens[i] === undefined) unsure();
    }
    return [out, i + 1];
  }
  if (token.text === '{') {
    const out = {};
    let i = at + 1;
    while (tokens[i]?.text !== '}') {
      const key = keyName(tokens[i] ?? {});
      if (key === null || tokens[i + 1]?.text !== ':' || Object.hasOwn(out, key)) unsure();
      const [value, next] = literal(tokens, i + 2);
      out[key] = value;
      i = tokens[next]?.text === ',' ? next + 1 : next;
      if (tokens[i] === undefined) unsure();
    }
    return [out, i + 1];
  }
  return unsure();
}

const strings = (value) => (Array.isArray(value) ? value : [value]).every((item) => typeof item === 'string');
function neutralBlock(test, exists) {
  if (test === null || typeof test !== 'object' || Array.isArray(test) || !Object.keys(test).every((key) => TEST_KEYS.includes(key))) return false;
  if (test.include !== undefined && !(Array.isArray(test.include) && test.include.some((entry) => typeof entry === 'string' && !entry.startsWith('!')) && strings(test.include))) return false;
  if (test.environment !== undefined && typeof test.environment !== 'string') return false;
  if (test.globals !== undefined && typeof test.globals !== 'boolean') return false;
  if (!neutralRun(test)) return false;
  if (test.setupFiles !== undefined && !(strings(test.setupFiles) && (Array.isArray(test.setupFiles) ? test.setupFiles : [test.setupFiles]).every(exists))) return false;
  const coverage = test.coverage;
  if (coverage !== undefined && (coverage === null || typeof coverage !== 'object' || Array.isArray(coverage) || !Object.keys(coverage).every((key) => COVERAGE_KEYS.includes(key)) || (coverage.enabled !== undefined && coverage.enabled !== true))) return false;
  return true;
}

export function neutralAdded(path, text, exists) {
  const tokens = text === null ? null : scriptTokens(text);
  if (tokens === null) return null;
  try {
    let i = 0;
    while (tokens[i]?.text === 'import') {
      while (tokens[i] !== undefined && tokens[i].kind !== 'string') i += 1;
      i += tokens[i + 1]?.text === ';' ? 2 : 1;
    }
    if (tokens[i]?.text !== 'export' || tokens[i + 1]?.text !== 'default') return null;
    i += 2;
    const wrapped = WRAPPERS.has(tokens[i]?.text) && tokens[i + 1]?.text === '(';
    if (wrapped) i += 2;
    if (tokens[i]?.text !== '{') return null;
    const end = closing(tokens, i);
    const tail = tokens.slice(end + 1).map((token) => token.text).join('');
    if (tail !== (wrapped ? ')' : '') && tail !== (wrapped ? ');' : ';')) return null;
    const vitest = !isTestConfig(path);
    let test = null;
    let at = i + 1;
    while (at < end) {
      const key = keyName(tokens[at]);
      if (key === null || tokens[at + 1]?.text !== ':') return null;
      const stop = valueEnd(tokens, at + 2);
      if (key === 'test') [test] = literal(tokens, at + 2);
      else if (vitest || key === 'lint') return null;
      at = stop + 1;
    }
    return test !== null && neutralBlock(test, exists) ? 'in a directory new in this change, its test settings turn nothing off' : null;
  } catch (error) {
    if (error instanceof Unsure) return null;
    throw error;
  }
}

// NB-207: the readers above, for the include of a runner (include.mjs).
export const tokenReader = { literal, valueEnd, closing, keyName, unsure, isUnsure: (error) => error instanceof Unsure };
