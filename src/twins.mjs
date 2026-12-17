// NB-356, NB-357: Round 16, track Z3. 17 Dec 2026, replay of round 16: a test deleted from one file while
// the same test stood in another took a record, though nothing it checked stops being checked. A test the
// change deletes is settled by the approval of the pull request, with no record, when another file the
// ratchet reaches and a runner collects by its name holds, at the base and still in the change, a test of
// the same name whose text reads the same, compared as NB-127 compares a test (testmoves.mjs). A twin whose
// body differs, or that the change deletes or edits too, is no twin.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitOrNull, showAt } from './git.mjs';
import { compileGlob } from './glob.mjs';
import { reachedBy } from './match.mjs';
import { DEFAULT_TEST_GLOBS } from './starter.mjs';
import { C_COMMENT, goTest, jsCalls, pyTest, squeeze } from './testmoves.mjs';

const SLOT = '\u0000';
// A twin stands in a file named as a runner collects tests, and reached by the ratchet.
const TEST_FILES = [...DEFAULT_TEST_GLOBS].map(compileGlob);
const isTestFile = (path) => TEST_FILES.some((matcher) => matcher.test(path));
const MAX_CANDIDATES = 50;
const lineAt = (text, offset) => text.slice(0, offset).split('\n').length;
const indentOf = (line) => line.length - line.trimStart().length;

function readNow(root, path) {
  try {
    return readFileSync(join(root, path), 'utf8');
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- the tests of a text, each with its body
// Python: each `def` at column 0, or in a class at column 0, as its titles; Go: each `func Test*`; JavaScript
// and TypeScript: each call of `it` or `test` with a plain title. Each as its line, its name and its body.
function pyTests(text) {
  const lines = text.split('\n');
  const out = [];
  let klass = null;
  for (const [index, line] of lines.entries()) {
    const at = /^class[ \t]+([A-Za-z_]\w*)/.exec(line);
    if (at !== null) klass = at[1];
    else if (/^\S/.test(line) && !line.startsWith('@') && !line.startsWith('#') && !line.startsWith(')')) klass = null;
    const def = /^([ \t]*)(?:async[ \t]+)?def[ \t]+([A-Za-z_]\w*)[ \t]*\(/.exec(line);
    if (def === null) continue;
    const titles = def[1] === '' ? [def[2]] : klass !== null && indentOf(line) > 0 ? [klass, def[2]] : null;
    if (titles === null) continue;
    const body = pyTest(text, titles);
    if (body !== null) out.push({ line: index + 1, name: def[2], body });
  }
  return out;
}

function goTests(text) {
  return [...text.matchAll(/^func[ \t]+(Test\w*)[ \t]*\(/gm)].map((match) => ({ line: lineAt(text, match.index), name: match[1], body: goTest(text, match[1]) }))
    .filter((item) => item.body !== null);
}

function jsTests(text) {
  return jsCalls(text).filter((call) => call.isTest).map((call) => ({
    line: lineAt(text, call.start),
    name: call.title,
    body: squeeze(`${text.slice(call.start, call.titleStart)}${SLOT}${text.slice(call.titleEnd, call.end)}`, C_COMMENT),
  }));
}

function testsOf(path, text) {
  if (/\.py$/.test(path)) return pyTests(text);
  if (/\.go$/.test(path)) return goTests(text);
  if (/\.(?:js|jsx|ts|tsx|mjs|cjs|mts|cts)$/.test(path)) return jsTests(text);
  return [];
}

// ---------------------------------------------------------------- the reader
// NB-434: Round 18, track E2. 17 Dec 2026, replay of round 18: a CLI library deleted two tests that its files held
// twice, with the same title and the same body, and each took a record on tests and assertions. A test deleted
// from a file that held it twice at the base, the same name and text, and still holds it once, is a twin in
// its own file: the approval settles it as NB-356 does.
// A reader of the twins of tests deleted by the change against its base `commit`, within the files the
// ratchet `def` reaches.
export function twinReader(root, def, commit) {
  const bases = new Map();
  const found = new Map();
  const baseTests = (path) => {
    if (!bases.has(path)) {
      const text = showAt(root, commit, path)?.toString('utf8') ?? null;
      bases.set(path, text === null ? [] : testsOf(path, text));
    }
    return bases.get(path);
  };
  // The file that holds a twin of the test declared at `line` of `path` in the base, or null.
  const of = (path, line) => {
    const key = `${path}:${line}`;
    if (found.has(key)) return found.get(key);
    const test = baseTests(path).find((item) => item.line === line);
    let twin = null;
    const same = (item) => item.name === test?.name && item.body === test?.body;
    if (test !== undefined && test.name.length >= 3 && baseTests(path).filter(same).length >= 2) {
      const now = readNow(root, path);
      if (now !== null && testsOf(path, now).some(same)) twin = path;
    }
    if (twin === null && test !== undefined && test.name.length >= 3) {
      const listed = gitOrNull(root, ['grep', '-l', '-z', '-F', '-I', '-e', test.name, commit, '--']) ?? '';
      const candidates = reachedBy(def, listed.split('\0').filter(Boolean).map((entry) => entry.slice(commit.length + 1)).filter((other) => other !== path && isTestFile(other))).slice(0, MAX_CANDIDATES);
      for (const other of candidates) {
        const same = (item) => item.name === test.name && item.body === test.body;
        if (!baseTests(other).some(same)) continue;
        const now = readNow(root, other);
        if (now !== null && testsOf(other, now).some(same)) {
          twin = other;
          break;
        }
      }
    }
    found.set(key, twin);
    return twin;
  };
  return { of };
}
