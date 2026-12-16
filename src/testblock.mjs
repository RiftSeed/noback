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

const CONFIG_NAME = /^(?:vite|vitest)\.config\.(?:js|mjs|cjs|ts|mts|cts)$/;
const VITE_NAME = /^vite\.config\./;
export const isTestConfig = (path) => CONFIG_NAME.test(posix.basename(path));
export const isViteConfig = (path) => isTestConfig(path) && VITE_NAME.test(posix.basename(path));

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

function readObject(tokens, at, found, imports) {
  const end = closing(tokens, at);
  let i = at + 1;
  while (i < end) {
    const key = keyName(tokens[i]);
    if (key === null) unsure();
    const next = tokens[i + 1]?.text;
    if (next === ':') {
      const stop = valueEnd(tokens, i + 2);
      if (JUDGED_KEYS.includes(key)) found.blocks.push(`${key}: ${judgedValue(tokens, i + 2, stop, imports)}`);
      i = stop + 1;
    } else {
      // A shorthand, a method, a getter: fine for any other key, unsure for a judged one.
      const stop = valueEnd(tokens, i);
      const accessor = ['get', 'set', 'async'].includes(key) && JUDGED_KEYS.includes(keyName(tokens[i + 1]) ?? '');
      if (JUDGED_KEYS.includes(key) || accessor) unsure();
      i = stop + 1;
    }
  }
  return end + 1;
}

// The exported expression from `at`: an object, a wrapper around one, a merge of several, or an
// imported name. Returns the index after it.
function readExpression(tokens, at, found, imports) {
  const token = tokens[at];
  if (token === undefined) unsure();
  if (token.text === '{') return readObject(tokens, at, found, imports);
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
