// NB-296 to NB-301: Round 15, track W. 16 Dec 2026, replay of round 15: the largest group of records
// on code Noback had never seen was a feature removed together with its tests (a helper of a library
// deleted with the test that called it, an argument dropped with the tests of its deprecation path),
// eighteen items in four repositories. A test lost to such a change is not a test deleted to make a
// change pass: what it tested is gone. Where higher is better (`tests`, `assertions`, a set of tests held
// by name), a fall is a claim the approval of the pull request settles, with no record (NB-190), when the
// base and the change prove it: each test lost cites, in the lines the change removed from it, a symbol
// that the base defines in a file that is no test and that no such file of the change defines any more,
// under that name or a private alias of it, or that the change makes raise a removal error; no other
// test is lost; and no test is commented out, skipped or marked only in the same change. It is a text
// reading: what a name refers to is not resolved, and a definition is a line that reads as one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitOrNull, showAt } from './git.mjs';
import { compileGlob } from './glob.mjs';
import { liveSpans } from './live.mjs';
import { identitiesIn, reachedBy } from './match.mjs';
import { gainedLines } from './moved.mjs';
import { bodyEnd, logicalEnd } from './rows.mjs';
import { DEFAULT_TEST_GLOBS, TYPE_TEST_GLOBS } from './starter.mjs';
import { revertReader } from './reverts.mjs';
import { parseId } from './testmoves.mjs';
import { twinReader } from './twins.mjs';

const EMPTY = Buffer.alloc(0);
// Bounds of the reading: past them nothing is claimed, and the fall takes a record as before.
const MAX_FILES = 100;
const MAX_SYMBOLS = 400;
const MIN_NAME = 3;
const SHOWN = 50;

function readNow(root, path) {
  try {
    return readFileSync(join(root, path));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- product code
// A file of product code: code of a language read here, in no place of tests, documentation, examples
// or vendored code, and matched by no test glob of a runner.
const CODE = /\.(?:py|js|jsx|ts|tsx|mjs|cjs|mts|cts|go|rs)$/;
const NOT_PRODUCT_DIR = /^(?:tests?|__tests__|testing|testdata|fixtures?|specs?|e2e|docs?|examples?|benchmarks?|bench|node_modules|vendor|third_party)$/;
const TEST_FILES = [...DEFAULT_TEST_GLOBS, ...TYPE_TEST_GLOBS, '**/conftest.py'].map(compileGlob);
export const isProduct = (path) => CODE.test(path) && !path.endsWith('.d.ts') && !path.split('/').slice(0, -1).some((part) => NOT_PRODUCT_DIR.test(part))
  && !TEST_FILES.some((matcher) => matcher.test(path));

// ---------------------------------------------------------------- definitions, read as text
const PY_DEF = /^([ \t]*)(?:async[ \t]+)?def[ \t]+([A-Za-z_]\w*)[ \t]*\(/gm;
const PY_CLASS = /^[ \t]*class[ \t]+([A-Za-z_]\w*)/gm;
const PY_ASSIGN = /^([A-Za-z_]\w*)[ \t]*(?::[^=\n]*)?=(?!=)/gm;
const PY_IMPORT = /^(?:from[ \t]+\S+[ \t]+)?import[ \t]+\(?([^)\n]*(?:\n[^)\n]*)*?)\)?$/gm;
const JS_DEFS = [
  /\bfunction[ \t]*\*?[ \t]*([A-Za-z_$][\w$]*)/g,
  /\bclass[ \t]+([A-Za-z_$][\w$]*)/g,
  /^export[ \t]+(?:default[ \t]+)?(?:declare[ \t]+)?(?:const|let|var|enum|type|interface|abstract[ \t]+class|async[ \t]+function)[ \t]+([A-Za-z_$][\w$]*)/gm,
  /^(?:const|let|var)[ \t]+([A-Za-z_$][\w$]*)/gm,
  /^[ \t]+(?:(?:public|private|protected|static|async|readonly|override|abstract|get|set)[ \t]+)*(#?[A-Za-z_$][\w$]*)[ \t]*(?:<[^>\n]*>)?\([^)\n]*\)[ \t]*(?::[^{\n]+)?\{[ \t]*$/gm,
];
const JS_REEXPORT = /^export[ \t]*(?:type[ \t]*)?\{([^}]*)\}/gm;
const JS_TYPE_BLOCK = /\b(?:interface[ \t]+[A-Za-z_$][\w$]*[^{\n]*|type[ \t]+[A-Za-z_$][\w$]*[^=\n]*=[ \t]*)\{/g;
const JS_KEY = /^[ \t]+(?:readonly[ \t]+)?([A-Za-z_$][\w$]*)\??[ \t]*:/gm;
const GO_DEFS = [/^func[ \t]+(?:\([^)]*\)[ \t]*)?([A-Za-z_]\w*)/gm, /^(?:type|var|const)[ \t]+([A-Za-z_]\w*)/gm];
const GO_GROUP = /^(?:type|var|const)[ \t]*\(\n([\s\S]*?)^\)/gm;
const GO_FIELD = /^\t([A-Za-z_]\w*)[ \t]+\S/gm;
const RUST_DEFS = [/\bfn[ \t]+([A-Za-z_]\w*)/g, /\b(?:struct|enum|trait|type|const|static|mod)[ \t]+([A-Za-z_]\w*)/g];
const NOT_NAMES = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'constructor', 'super', 'else']);
const lineAt = (text, offset) => text.slice(0, offset).split('\n').length;

// The names a keyword parameter list declares: the word that starts each piece at its first depth.
function parameters(header) {
  const open = header.indexOf('(');
  if (open === -1) return [];
  const inner = header.slice(open + 1, header.lastIndexOf(')') === -1 ? header.length : header.lastIndexOf(')'))
    .replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""');
  let depth = 0;
  let flat = '';
  for (const c of inner) {
    if ('([{'.includes(c)) depth += 1;
    else if (')]}'.includes(c)) depth -= 1;
    else if (depth === 0) flat += c;
  }
  return flat.split(',').map((piece) => /^\s*\**\s*([A-Za-z_]\w*)/.exec(piece)?.[1]).filter((name) => name !== undefined && name !== 'self' && name !== 'cls');
}

// Each definition of a file: its name, its kind, and the lines of the block it opens (for a function).
export function definitionsIn(path, text, { imports = false } = {}) {
  const out = [];
  const add = (name, kind, from, to = from) => {
    if (name !== undefined && !NOT_NAMES.has(name)) out.push({ name, kind, from, to });
  };
  if (path.endsWith('.py')) {
    for (const match of text.matchAll(PY_DEF)) {
      const header = logicalEnd(text, match.index);
      const end = header === -1 ? match.index : bodyEnd(text, header, match[1].length);
      const [from, to] = [lineAt(text, match.index), lineAt(text, end)];
      add(match[2], 'function', from, to);
      for (const name of parameters(text.slice(match.index, header === -1 ? text.length : header))) add(name, 'parameter', from, to);
    }
    for (const match of text.matchAll(PY_CLASS)) add(match[1], 'class', lineAt(text, match.index));
    for (const match of text.matchAll(PY_ASSIGN)) add(match[1], 'assignment', lineAt(text, match.index));
    if (imports) {
      for (const match of text.matchAll(PY_IMPORT)) {
        for (const piece of match[1].split(',')) add(/(?:\bas[ \t]+)?([A-Za-z_]\w*)[ \t]*$/.exec(piece.trim())?.[1], 'import', lineAt(text, match.index));
      }
    }
    return out;
  }
  if (/\.(?:js|jsx|ts|tsx|mjs|cjs|mts|cts)$/.test(path)) {
    for (const pattern of JS_DEFS) for (const match of text.matchAll(pattern)) add(match[1], 'definition', lineAt(text, match.index));
    for (const block of text.matchAll(JS_TYPE_BLOCK)) {
      const start = block.index + block[0].length;
      const end = text.indexOf('\n}', start);
      for (const key of text.slice(start, end === -1 ? text.length : end).matchAll(JS_KEY)) add(key[1], 'option', lineAt(text, start + key.index));
    }
    if (imports) {
      for (const match of text.matchAll(JS_REEXPORT)) {
        for (const piece of match[1].split(',')) add(/([A-Za-z_$][\w$]*)\s*$/.exec(piece.trim())?.[1], 'import', lineAt(text, match.index));
      }
    }
    return out;
  }
  if (path.endsWith('.go')) {
    for (const pattern of GO_DEFS) for (const match of text.matchAll(pattern)) add(match[1], 'definition', lineAt(text, match.index));
    for (const group of text.matchAll(GO_GROUP)) for (const field of group[1].matchAll(GO_FIELD)) add(field[1], 'definition', lineAt(text, group.index));
    for (const struct of text.matchAll(/^type[ \t]+\w+[ \t]+struct[ \t]*\{\n([\s\S]*?)^\}/gm)) for (const field of struct[1].matchAll(GO_FIELD)) add(field[1], 'option', lineAt(text, struct.index));
    return out;
  }
  if (path.endsWith('.rs')) for (const pattern of RUST_DEFS) for (const match of text.matchAll(pattern)) add(match[1], 'definition', lineAt(text, match.index));
  return out;
}

// ---------------------------------------------------------------- the names a test cites
const WORD = /--[A-Za-z][\w-]*|[A-Za-z_$][\w$]*/g;
const KEYWORDS = new Set(['def', 'class', 'return', 'assert', 'async', 'await', 'True', 'False', 'None', 'not', 'and', 'with', 'for', 'while', 'from', 'import', 'raise', 'lambda', 'yield', 'pass', 'const', 'let', 'var', 'function', 'new', 'this', 'null', 'undefined', 'true', 'false', 'typeof', 'func', 'nil', 'self', 'test', 'expect']);
const COMMENT_ONLY = /^[ \t]*(?:#|\/\/)/;
// NB-297: a name the test binds itself (a local, a loop variable, a parameter of the test) is no symbol of
// product code, unless the test also passes it as a keyword argument (`Client(proxies=proxies)`).
const BOUND = [
  /^[ \t]*(?:(?:const|let|var)[ \t]+)?([A-Za-z_$][\w$]*(?:[ \t]*,[ \t]*[A-Za-z_$][\w$]*)*)[ \t]*(?::[^=\n]*)?(?::=|=(?![=>]))/gm,
  /\bfor[ \t]+(?:(?:const|let|var)[ \t]+)?([A-Za-z_$][\w$]*(?:[ \t]*,[ \t]*[A-Za-z_$][\w$]*)*)[ \t]+(?:in|of)\b/g,
  /\bfor[ \t]+([\w, \t]+?)[ \t]*:=/g,
  /\bas[ \t]+([A-Za-z_]\w*)/g,
  /\(([^()\n]*)\)[ \t]*=>/g,
  /([A-Za-z_$][\w$]*)[ \t]*=>/g,
  /\bdef[ \t]+\w+[ \t]*\(([^)]*)\)?/g,
];
const KEYWORD_ARGUMENT = /[(,][ \t]*([A-Za-z_]\w*)[ \t]*=(?![=>])/g;
// NB-354: a message cited whole: a string literal of at least MIN_WORDS words, kept as `"` and its text.
const LITERAL = /"((?:[^"\\\n]|\\.)+)"|'((?:[^'\\\n]|\\.)+)'|`([^`$\n]+)`/g;
const MIN_WORDS = 3;
const MIN_LITERAL = 12;
const literalsIn = (text) => [...text.matchAll(LITERAL)].map((match) => match[1] ?? match[2] ?? match[3])
  .filter((inner) => inner.trim().length >= MIN_LITERAL && inner.trim().split(/\s+/).length >= MIN_WORDS).map((inner) => `"${inner}`);
function citedNames(lines) {
  const code = lines.filter((line) => !COMMENT_ONLY.test(line));
  const text = code.join('\n');
  const bound = new Set();
  for (const pattern of BOUND) {
    for (const match of text.matchAll(pattern)) for (const piece of match[1].split(',')) {
      const name = /^[ \t*]*([A-Za-z_$][\w$]*)/.exec(piece)?.[1];
      if (name !== undefined) bound.add(name);
    }
  }
  const passed = new Set([...text.matchAll(KEYWORD_ARGUMENT)].map((match) => match[1]));
  const names = new Set();
  for (const [word] of text.matchAll(WORD)) {
    if (word.replace(/^[-_$#]+/, '').length < MIN_NAME || KEYWORDS.has(word) || (bound.has(word) && !passed.has(word))) continue;
    names.add(word);
  }
  for (const literal of literalsIn(text)) names.add(literal);
  return names;
}

// ---------------------------------------------------------------- the lines the change removed
// The line numbers at the base that the change removed from `path`, from the hunks of git diff.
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

// The test declarations of a text, each with the decorators above it (Python), as line spans.
function spansOf(path, text) {
  const spans = liveSpans(path, text);
  if (spans === null) return null;
  if (!path.endsWith('.py')) return spans.map(({ from, to }) => ({ from, to, head: from }));
  const lines = text.split('\n');
  return spans.map(({ from, to }) => {
    const indent = lines[from - 1].length - lines[from - 1].trimStart().length;
    let start = from;
    for (let at = from - 1; at >= 1; at -= 1) {
      const line = lines[at - 1];
      if (line.trim() === '') break;
      const depth = line.length - line.trimStart().length;
      if (depth === indent && line.trimStart().startsWith('@')) start = at;
      else if (!(depth > indent || (depth === indent && /^[)\]]/.test(line.trimStart())))) break;
    }
    return { from: start, to, head: from };
  });
}

// ---------------------------------------------------------------- what the change lost, per file
// The findings of `before` that `now` does not hold, by their identity (match-worker), each at the first
// line that is not blank from where its match starts (a pattern may start on the blank line above a
// test), and the number `now` gained.
function foundLost(root, name, def, before, now, removed, path = null) {
  const [was, is] = identitiesIn(name, def, root, [before, now], { positions: true, names: [path, path] });
  const lines = before.toString('utf8').split('\n');
  const startOf = (number) => {
    let line = number;
    while (line < lines.length && lines[line - 1].trim() === '') line += 1;
    return line;
  };
  // Of findings of the same identity, those on a line the change removed are the ones lost: the last ones.
  const ordered = [...was].sort(([, a], [, b]) => Number(Boolean(removed?.has(startOf(a)))) - Number(Boolean(removed?.has(startOf(b)))) || a - b);
  const lost = minusItems(ordered, is).map(([, number]) => ({ line: startOf(number), text: (lines[startOf(number) - 1] ?? '').trim() }));
  return { lost, gained: minusItems(is, was).length };
}
function minusItems(a, b) {
  const left = new Map();
  for (const [identity] of b) left.set(identity, (left.get(identity) ?? 0) + 1);
  return a.filter(([identity]) => {
    const count = left.get(identity) ?? 0;
    if (count > 0) left.set(identity, count - 1);
    return count === 0;
  });
}
// The findings each file lost and gained, the lines of the test each lost finding stood in that the change
// removed, and what refuses a claim: a lost finding now in a comment.
const COMMENTED = /^[ \t]*(?:#|\/\/|\/\*|\*)[ \t]?(.*)$/;
const commentsOf = (text) => new Set(text.split('\n').map((line) => COMMENTED.exec(line)?.[1]?.trim()).filter((line) => line !== undefined && line !== ''));
function lossesIn(root, name, def, commit, path) {
  const before = showAt(root, commit, path) ?? EMPTY;
  const now = readNow(root, path) ?? EMPTY;
  const removed = removedLines(root, commit, path);
  const { lost, gained } = foundLost(root, name, def, before, now, removed, path);
  if (lost.length === 0) return { path, lost: [], gained, commented: false };
  const baseComments = commentsOf(before.toString('utf8'));
  const fresh = [...commentsOf(now.toString('utf8'))].filter((line) => !baseComments.has(line));
  const commented = lost.some(({ text }) => fresh.includes(text));
  const text = before.toString('utf8');
  const spans = spansOf(path, text);
  const lines = text.split('\n');
  const units = lost.map(({ line, text: found }) => {
    const span = spans === null || removed === null ? undefined : spans.filter(({ from, to }) => line >= from && line <= to).sort((a, b) => (a.to - a.from) - (b.to - b.from))[0];
    if (span === undefined) return { line, text: found, unit: null };
    const taken = [];
    for (let at = span.from; at <= span.to; at += 1) if (removed.has(at)) taken.push(lines[at - 1]);
    return { line, text: found, unit: taken, title: lines[span.head - 1].trim(), gone: removed.has(span.head), head: span.head };
  });
  return { path, lost: units, gained, commented };
}

// ---------------------------------------------------------------- which cited names the change removed
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const RAISED = /\braise[ \t]+[\w.]*(?:Error|Exception|Warning)\b|\bthrow[ \t]+new[ \t]+[\w.]*Error\b|\bpanic\(/;
const REMOVAL = /remov|deprecat|no longer|not supported|unsupported|obsolete/i;

// The files of product code that hold any of `names`, at `commit` or in the working tree (commit null).
function holding(root, commit, names) {
  const patterns = names.flatMap((item) => ['-e', item]);
  const out = gitOrNull(root, ['grep', '-l', '-z', '-F', '-I', ...patterns, ...(commit === null ? [] : [commit]), '--']);
  if (out === null) return [];
  return out.split('\0').filter(Boolean).map((entry) => (commit === null ? entry : entry.slice(commit.length + 1))).filter(isProduct);
}

const aliasesOf = (name) => {
  const bare = name.replace(/^[_#]+/, '');
  return new Set([bare, `_${bare}`, `__${bare}`, `#${bare}`]);
};

// Of the names cited, those the base defines in product code and the change removed: a map of each to the
// file that defined it at the base.
export function removedSymbols(root, commit, cited) {
  const names = [...cited].slice(0, MAX_SYMBOLS);
  if (names.length === 0 || cited.size > MAX_SYMBOLS) return new Map();
  const flags = names.filter((item) => item.startsWith('--'));
  const literals = names.filter((item) => item.startsWith('"'));
  const words = names.filter((item) => !item.startsWith('--') && !item.startsWith('"'));
  const defined = new Map();
  const searched = (list) => list.map((item) => (item.startsWith('"') ? item.slice(1) : item));
  const baseFiles = holding(root, commit, searched(names));
  const baseTexts = new Map(baseFiles.map((path) => [path, showAt(root, commit, path)?.toString('utf8') ?? '']));
  for (const [path, text] of baseTexts) {
    for (const { name } of definitionsIn(path, text)) if (words.includes(name) && !defined.has(name)) defined.set(name, path);
    for (const flag of flags) if (!defined.has(flag) && new RegExp(`["'\`]${escapeRegex(flag)}(?![\\w-])`).test(text)) defined.set(flag, path);
    for (const literal of literals) if (!defined.has(literal) && ['"', "'", '`'].some((quote) => text.includes(`${quote}${literal.slice(1)}${quote}`))) defined.set(literal, path);
  }
  if (defined.size === 0) return defined;
  const nowFiles = holding(root, null, [...defined.keys()].flatMap((name) => (name.startsWith('--') || name.startsWith('"') ? searched([name]) : [name.replace(/^[_#]+/, '')])));
  const nowTexts = new Map(nowFiles.map((path) => [path, readNow(root, path)?.toString('utf8') ?? '']));
  const removed = new Map();
  for (const [name, path] of defined) {
    if (name.startsWith('"')) {
      if (![...nowTexts.values()].some((text) => text.includes(name.slice(1))) && !rewritten(root, commit, path, name.slice(1))) removed.set(name, path);
      continue;
    }
    if (name.startsWith('--')) {
      if (![...nowTexts.values()].some((text) => new RegExp(`["'\`]${escapeRegex(name)}(?![\\w-])`).test(text))) removed.set(name, path);
      continue;
    }
    const aliases = aliasesOf(name);
    const standing = [...nowTexts].flatMap(([file, text]) => definitionsIn(file, text, { imports: true }).filter((item) => aliases.has(item.name)).map((item) => ({ ...item, file, text })));
    if (standing.length === 0 || standing.every((item) => raisesRemoval(root, commit, item, name))) removed.set(name, path);
  }
  return removed;
}

// NB-354: a message the change rewrites in place is no message removed: a hunk of the change that removes a
// line holding it writes no line that holds a string in its place.
function rewritten(root, commit, path, inner) {
  const diff = gitOrNull(root, ['diff', '-U0', '--no-color', '--no-ext-diff', '--no-renames', commit, '--', path]);
  if (diff === null) return true;
  return diff.split(/^@@[^\n]*\n/m).slice(1).some((hunk) => {
    const lines = hunk.split('\n');
    return lines.some((line) => line.startsWith('-') && line.includes(inner)) && lines.some((line) => line.startsWith('+') && /["'`]/.test(line));
  });
}

// NB-298: a definition the change keeps but makes raise a removal or deprecation error: a line added in
// its block raises an error (or panics) whose words say removed, deprecated or no longer supported; for
// a parameter, that line or the one before it names the parameter.
function raisesRemoval(root, commit, item, name) {
  if (item.name !== name || (item.kind !== 'function' && item.kind !== 'parameter')) return false;
  const was = new Set((showAt(root, commit, item.file)?.toString('utf8') ?? '').split('\n').map((line) => line.trim()));
  const lines = item.text.split('\n');
  for (let at = item.from; at <= item.to; at += 1) {
    const line = lines[at - 1] ?? '';
    if (!RAISED.test(line) || was.has(line.trim())) continue;
    const said = lines.slice(at - 1, at + 3).join(' ');
    if (!REMOVAL.test(said)) continue;
    if (item.kind === 'function' || new RegExp(`\\b${escapeRegex(name)}\\b`).test(`${lines[at - 2] ?? ''} ${said}`)) return true;
  }
  return false;
}

// ---------------------------------------------------------------- the claim
// What the change says of a fall of `name`, or null: `symbols`, each removed name with the file that
// defined it; `reverts`, each commit the change reverts with the tests it added (NB-350, NB-352);
// `twins`, each deleted test that stands the same in another file (NB-356); `lines`, the lost findings it
// covers, each with `why`. `value` and `lock` are the measured value and the lock it fell from;
// `ratchets`, the ratchets of the configuration, whose skipped and focused tests the change must not have raised.
export function removalClaim(root, name, def, commit, value, lock, ratchets = {}) {
  if (def.better !== 'higher' || !commit || (def.type !== 'set' && !def.match)) return null;
  const changed = (gitOrNull(root, ['diff', '--name-only', '-z', '--no-renames', commit, '--']) ?? '').split('\0').filter(Boolean);
  if (changed.length === 0 || addsSkips(root, commit, changed, ratchets)) return null;
  const per = def.type === 'set' ? setLosses(root, def, commit, value, lock) : countLosses(root, name, def, commit, changed);
  if (per === null) return null;
  const cited = new Set(per.flatMap((loss) => loss.lost.flatMap((item) => (item.unit === null ? [] : [...citedNames(item.unit)]))));
  const removed = removedSymbols(root, commit, cited);
  const reverts = revertReader(root, commit, { isProduct });
  const twins = def.type === 'set' ? null : twinReader(root, def, commit);
  const reasons = new Map();
  const reasonOf = (path, item) => {
    if (reasons.has(item)) return reasons.get(item);
    const by = item.unit === null ? [] : [...citedNames(item.unit)].filter((word) => removed.has(word));
    let reason = by.length > 0 ? { by } : null;
    if (reason === null) {
      const back = reverts.of(path, item.line);
      if (back !== null) reason = { revert: back };
    }
    if (reason === null && twins !== null && item.gone && item.head !== undefined) {
      const twin = twins.of(path, item.head);
      if (twin !== null) reason = { twin };
    }
    reasons.set(item, reason);
    return reason;
  };
  const judged = per.map((loss) => {
    const covered = loss.lost.filter((item) => reasonOf(loss.path, item) !== null);
    return { ...loss, covered, uncovered: loss.lost.length - covered.length };
  });
  const fits = def.type === 'number' ? numberFits(judged, value, lock) : def.type === 'set' ? judged.every((loss) => loss.uncovered === 0) : countsFits(judged, value, lock);
  if (!fits) return null;
  // What the approver reads: the covered findings of the files that lost more than they gained.
  const shown = judged.filter((loss) => loss.lost.length > loss.gained);
  const used = (shown.length > 0 ? shown : judged).flatMap((loss) => loss.covered.map((item) => ({ file: loss.path, line: item.line, text: item.text, title: item.title, gone: item.gone, ...reasonOf(loss.path, item) })));
  if (used.length === 0) return null;
  const symbols = [...new Set(used.flatMap((item) => item.by ?? []))].sort().map((symbol) => ({ name: symbol, file: removed.get(symbol) }));
  const revertsUsed = [...new Map(used.filter((item) => item.revert !== undefined).map((item) => [item.revert.sha, item.revert])).values()];
  const twinsUsed = [...new Set(used.filter((item) => item.twin !== undefined).map((item) => item.twin))].sort();
  return { symbols, reverts: revertsUsed, twins: twinsUsed, lines: used, fall: fallOf(def, value, lock) };
}

const fallOf = (def, value, lock) => {
  if (def.type === 'number') return lock - value;
  if (def.type === 'set') return lock.filter((id) => !value.includes(id)).length;
  const own = (counts, key) => (Object.hasOwn(counts, key) ? counts[key] : 0);
  return Object.keys(lock).reduce((sum, key) => sum + Math.max(0, own(lock, key) - own(value, key)), 0);
}

// The losses of a ratchet measured with `match`, in the changed files it reaches; null past the bounds, or
// where a lost finding is now in a comment.
function countLosses(root, name, def, commit, changed) {
  const paths = reachedBy(def, changed);
  if (paths.length === 0 || paths.length > MAX_FILES) return null;
  const losses = paths.map((path) => lossesIn(root, name, def, commit, path));
  return losses.some((loss) => loss.commented) ? null : losses;
}

// NB-300: a set held by name. Each id gone is read in the file it names at the base: the test of that
// title, its lines the change removed. Null when an id names no file (Go, Cargo), or no single test.
function setLosses(root, def, commit, value, lock) {
  const now = new Set(value);
  const gone = lock.filter((id) => !now.has(id));
  if (gone.length === 0 || gone.length > MAX_SYMBOLS) return null;
  const byFile = new Map();
  for (const id of gone) {
    const parsed = parseId(def.format, id);
    if (parsed === null || parsed.file === undefined) return null;
    byFile.set(parsed.file, [...(byFile.get(parsed.file) ?? []), parsed.titles.at(-1)]);
  }
  if (byFile.size > MAX_FILES) return null;
  const losses = [];
  for (const [path, titles] of byFile) {
    const text = showAt(root, commit, path)?.toString('utf8') ?? null;
    const spans = text === null ? null : spansOf(path, text);
    const removed = removedLines(root, commit, path);
    if (spans === null || removed === null) return null;
    const lines = text.split('\n');
    const fresh = commentsOf((readNow(root, path) ?? EMPTY).toString('utf8'));
    const lost = [];
    for (const title of titles) {
      const heads = spans.filter((span) => declares(lines[span.head - 1], title, path));
      if (heads.length !== 1 || fresh.has(lines[heads[0].head - 1].trim())) return null;
      const [span] = heads;
      const unit = [];
      for (let at = span.from; at <= span.to; at += 1) if (removed.has(at)) unit.push(lines[at - 1]);
      lost.push({ line: span.head, text: lines[span.head - 1].trim(), unit, title: lines[span.head - 1].trim(), gone: true, head: span.head });
    }
    losses.push({ path, lost, gained: 0, commented: false });
  }
  return losses;
}

// Whether a line declares the test of a title: a quoted literal of it in JavaScript, its `def` in Python.
const declares = (line, title, path) => (path.endsWith('.py')
  ? new RegExp(`\\bdef[ \\t]+${escapeRegex(title)}[ \\t]*\\(`).test(line)
  : ['"', "'", '`'].some((quote) => line.includes(`${quote}${title}${quote}`)));

// The one number of tests: every lost test that cites nothing removed is paid for by a test gained, and
// the tests that cite a removed name cover the fall.
function numberFits(per, value, lock) {
  const sum = (pick) => per.reduce((total, loss) => total + pick(loss), 0);
  return sum((loss) => loss.uncovered) <= sum((loss) => loss.gained) && sum((loss) => loss.covered.length) >= lock - value;
}

// Per file: the same, for each file that fell.
function countsFits(per, value, lock) {
  const own = (counts, key) => (Object.hasOwn(counts, key) ? counts[key] : 0);
  const falling = Object.keys(lock).filter((key) => own(lock, key) > own(value, key));
  return falling.every((key) => {
    const loss = per.find((item) => item.path === key);
    return loss !== undefined && loss.uncovered <= loss.gained && loss.covered.length >= own(lock, key) - own(value, key);
  });
}

// NB-299: no test is skipped or marked only in the same change: a ratchet that counts them (lower is
// better, named `skipped-tests` or `focused-tests` as init writes them) gained no finding in a changed file.
function addsSkips(root, commit, changed, ratchets) {
  return ['skipped-tests', 'focused-tests'].some((key) => {
    const def = Object.hasOwn(ratchets, key) ? ratchets[key] : null;
    if (def === null || !def.match) return false;
    const paths = reachedBy(def, changed);
    if (paths.length === 0) return false;
    const gained = gainedLines(key, def, root, paths.map((path) => [readNow(root, path) ?? EMPTY, showAt(root, commit, path) ?? EMPTY, path]));
    return gained.some((lines) => lines.length > 0);
  });
}

// What the approver confirms, one sentence for each reason, and the lines a warning is put on.
const short = (sha) => sha.slice(0, 10);
const symbolText = (word) => (word.startsWith('"') ? `the message ${JSON.stringify(word.slice(1))}` : `\`${word}\``);
const kinds = (claim) => [claim.symbols.length > 0, claim.reverts.length > 0, claim.twins.length > 0].filter(Boolean).length;
export function removalAsks(name, claim) {
  const what = (count) => (name === 'assertions' ? `assertion${count === 1 ? '' : 's'}` : `test${count === 1 ? '' : 's'}`);
  const testsOf = (lines) => {
    const deleted = lines.filter((item) => item.gone);
    const tests = [...new Set((deleted.length > 0 ? deleted : lines).map((item) => `${item.file}: ${item.title ?? item.text}`))];
    return `${tests.slice(0, 10).join('; ')}${tests.length > 10 ? `; and ${tests.length - 10} more` : ''}`;
  };
  const countOf = (lines) => (kinds(claim) === 1 ? claim.fall : lines.length);
  const asks = [];
  if (claim.symbols.length > 0) {
    const lines = claim.lines.filter((item) => item.by !== undefined);
    const symbols = claim.symbols.map(({ name: symbol, file }) => `${symbolText(symbol)} (${file})`).join(', ');
    asks.push(`the change removes ${symbols} and the ${countOf(lines)} ${what(countOf(lines))} that called ${claim.symbols.length === 1 ? 'it' : 'them'}: ${testsOf(lines)}`);
  }
  for (const revert of claim.reverts) {
    const lines = claim.lines.filter((item) => item.revert?.sha === revert.sha);
    const how = revert.header ? 'as its message says' : 'every line it wrote in product code';
    asks.push(`the change reverts ${short(revert.sha)} (${revert.subject}), ${how}, and the ${countOf(lines)} ${what(countOf(lines))} that commit added: ${testsOf(lines)}`);
  }
  for (const twin of claim.twins) {
    const lines = claim.lines.filter((item) => item.twin === twin);
    asks.push(`the ${countOf(lines)} ${what(countOf(lines))} deleted stand${countOf(lines) === 1 ? 's' : ''} with the same name and text in ${twin}: ${testsOf(lines)}`);
  }
  return asks;
}

// Why the lock fell, as `tighten` says it; `esc` escapes a name for the terminal.
export function removalWhy(claim, esc = (text) => text) {
  const parts = [];
  if (claim.symbols.length > 0) parts.push(`the change removes ${claim.symbols.map((symbol) => esc(symbolText(symbol.name))).join(', ')} with the tests that called ${claim.symbols.length === 1 ? 'it' : 'them'}`);
  if (claim.reverts.length > 0) parts.push(`the change reverts ${claim.reverts.map((revert) => short(revert.sha)).join(', ')} with the tests ${claim.reverts.length === 1 ? 'it' : 'they'} added`);
  if (claim.twins.length > 0) parts.push(`the tests deleted stand the same in ${claim.twins.map(esc).join(', ')}`);
  return parts.join(', and ');
}

const whyOf = (item) => {
  if (item.by !== undefined) return `removed with ${item.by.map(symbolText).join(', ')}`;
  if (item.revert !== undefined) return `added by ${short(item.revert.sha)}, which the change reverts`;
  return `the same test stands in ${item.twin}`;
};
export const removalLines = (claim) => claim.lines.slice(0, SHOWN).map((item) => ({ file: item.file, line: item.line, text: `${whyOf(item)}: ${item.text.length > 140 ? `${item.text.slice(0, 137)}...` : item.text}` }));
