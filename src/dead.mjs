// NB-358, NB-359: Round 16, track Z3. 17 Dec 2026, replay of round 16: an assertion deleted with a helper
// of the tests that nothing called took a record, though it never ran. Where higher is better, on a
// `counts` ratchet, a finding the change removed from a helper that nothing calls at the base passes with
// a note, and the lock follows it: the base proves it. A helper is a function at the top of a Python, Go,
// JavaScript or TypeScript file that is no test and no hook a runner calls by its name: a Python `def` at
// column 0 whose decorators are only `contextmanager` or a cache, a Go `func` with no receiver, a
// JavaScript or TypeScript `function` or arrow function at column 0 that is not exported. Nothing calls it
// when its name, as a word, stands nowhere in the files git tracks at the base but on its own line of
// definition: a call, a fixture or a parametrize id that names it, a string that holds it or a comment
// that cites it each count as a call. A file that reaches its names in code (`getattr`, `globals()`, a
// string run as code) has no dead helper, and neither has a repository that tells pytest to collect
// other names.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitOrNull, showAt } from './git.mjs';
import { bodyEnd, closeOf, logicalEnd, skipJs } from './rows.mjs';

const EMPTY = Buffer.alloc(0);
const MAX_FILES = 50;
const MIN_NAME = 3;
const own = (counts, key) => (Object.hasOwn(counts, key) ? counts[key] : 0);
const lineAt = (text, offset) => text.slice(0, offset).split('\n').length;

function readNow(root, path) {
  try {
    return readFileSync(join(root, path));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- the helpers of a file, read as text
// Names a runner calls without naming them in the repository.
const PY_RUNNER = /^(?:test|setup|teardown|setUp|tearDown|pytest_|load_tests$|__\w+__$)/;
const GO_RUNNER = /^(?:init|main|TestMain|Test|Benchmark|Example|Fuzz)/;
const PY_DECORATOR = /^@(?:contextlib\.)?(?:async)?contextmanager[ \t]*$|^@(?:functools\.)?(?:cache|lru_cache(?:\([^)\n]*\))?)[ \t]*$/;
const PY_DYNAMIC = /\bgetattr[ \t]*\(|\bglobals[ \t]*\(|\blocals[ \t]*\(|\bvars[ \t]*\(|\be[v]al[ \t]*\(|\bexec[ \t]*\(|__dict__|__import__|importlib/;
// The words are written with a class, so that this file holds none of the words it looks for.
const JS_DYNAMIC = /\be[v]al[ \t]*\(|\bnew[ \t]+F[u]nction\b|\bg[l]obalThis\b|\bwith[ \t]*\(/;

function pyHelpers(text) {
  if (PY_DYNAMIC.test(text)) return [];
  const lines = text.split('\n');
  const out = [];
  for (const match of text.matchAll(/^(?:async[ \t]+)?def[ \t]+([A-Za-z_]\w*)[ \t]*\(/gm)) {
    if (PY_RUNNER.test(match[1])) continue;
    const line = lineAt(text, match.index);
    let decorated = true;
    for (let at = line - 1; at >= 1 && lines[at - 1].startsWith('@'); at -= 1) decorated &&= PY_DECORATOR.test(lines[at - 1]);
    const header = logicalEnd(text, match.index);
    if (!decorated || header === -1) continue;
    out.push({ name: match[1], line, to: lineAt(text, bodyEnd(text, header, 0)) });
  }
  return out;
}

function goHelpers(text) {
  const out = [];
  for (const match of text.matchAll(/^func[ \t]+([A-Za-z_]\w*)[ \t]*[[(]/gm)) {
    if (GO_RUNNER.test(match[1])) continue;
    const close = /^\}/m.exec(text.slice(match.index));
    if (close !== null) out.push({ name: match[1], line: lineAt(text, match.index), to: lineAt(text, match.index + close.index) });
  }
  return out;
}

const JS_FUNCTION = /^(?:async[ \t]+)?function[ \t]*\*?[ \t]*([A-Za-z_]\w*)[ \t]*[<(]|^(?:const|let|var)[ \t]+([A-Za-z_]\w*)[ \t]*(?::[^=\n]+)?=[ \t]*(?:async[ \t]+)?(?:function\b|\([^)\n]*\)[ \t]*(?::[^=\n]+)?=>|[A-Za-z_]\w*[ \t]*=>)/gm;
function jsHelpers(text) {
  if (JS_DYNAMIC.test(text)) return [];
  const out = [];
  for (const match of text.matchAll(JS_FUNCTION)) {
    const open = text.indexOf('{', match.index + match[0].length - 1);
    const close = open === -1 ? -1 : closeOf(text, open, skipJs);
    // An arrow function whose body is no block, or a header that runs onto another line, is not read.
    if (close === -1 || text.slice(match.index, open).includes('\n')) continue;
    out.push({ name: match[1] ?? match[2], line: lineAt(text, match.index), to: lineAt(text, close) });
  }
  return out;
}

function helpersOf(path, text) {
  if (/\.py$/.test(path)) return pyHelpers(text);
  if (/\.go$/.test(path)) return goHelpers(text);
  if (/\.(?:js|jsx|ts|tsx|mjs|cjs|mts|cts)$/.test(path)) return jsHelpers(text);
  return [];
}

// ---------------------------------------------------------------- what the change removed
function removedLines(root, commit, path) {
  const diff = gitOrNull(root, ['diff', '-U0', '--no-color', '--no-ext-diff', '--no-renames', commit, '--', path]);
  if (diff === null) return null;
  const removed = new Set();
  for (const match of diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+\d+(?:,\d+)? @@/gm)) {
    const [from, count] = [Number(match[1]), match[2] === undefined ? 1 : Number(match[2])];
    for (let line = from; line < from + count; line += 1) removed.add(line);
  }
  return removed;
}

// Whether the name of `helper`, as a word, stands at the base only on its line of definition in `path`.
function uncalled(root, commit, path, helper) {
  const listed = gitOrNull(root, ['grep', '-n', '-w', '-F', '-I', '-z', '-e', helper.name, commit, '--']);
  if (listed === null) return false;
  const hits = listed.split('\n').filter(Boolean);
  if (hits.length !== 1) return false;
  const [file, line, text] = hits[0].slice(commit.length + 1).split('\0');
  const words = (text ?? '').match(new RegExp(`(?<![\\w$])${helper.name}(?![\\w$])`, 'g')) ?? [];
  return file === path && Number(line) === helper.line && words.length === 1;
}

// ---------------------------------------------------------------- the excuse
// The findings each falling file lost from a helper nothing calls at the base, as excuses of a fall
// (moved.mjs): each with its file, its count and the note it passes with. `lost(pairs)` reads the findings
// each [before, now] pair lost, by their line.
export function deadLines(root, def, commit, value, lock, lost) {
  if (def.better !== 'higher' || !commit) return [];
  const falling = Object.keys(lock).filter((key) => own(lock, key) > own(value, key));
  if (falling.length === 0 || falling.length > MAX_FILES) return [];
  let pytestNames = null;
  const collectsOthers = () => {
    pytestNames ??= gitOrNull(root, ['grep', '-q', '-F', '-e', 'python_functions', commit, '--']) !== null;
    return pytestNames;
  };
  const out = [];
  for (const file of falling) {
    const before = showAt(root, commit, file);
    if (before === null) continue;
    const text = before.toString('utf8');
    const helpers = helpersOf(file, text).filter((helper) => helper.name.length >= MIN_NAME);
    if (helpers.length === 0 || (file.endsWith('.py') && collectsOthers())) continue;
    const removed = removedLines(root, commit, file);
    if (removed === null) continue;
    const found = lost([[before, readNow(root, file) ?? EMPTY, file]])[0];
    const names = new Set();
    let count = 0;
    for (const { line } of found) {
      const helper = helpers.find((item) => line > item.line && line <= item.to);
      if (helper === undefined || !removed.has(line) || !uncalled(root, commit, file, helper)) continue;
      count += 1;
      names.add(helper.name);
    }
    count = Math.min(count, own(lock, file) - own(value, file));
    if (count > 0) out.push({ file, count, reason: `${count} finding${count === 1 ? '' : 's'} lost from ${[...names].map((name) => `\`${name}\``).join(', ')}, a helper nothing calls at the base` });
  }
  return out;
}
