// NB-455 to NB-457: Round 18, track E4. 17 Dec 2026, replay of round 18: 39 honest items took a record that
// a reviewer would accept with the approval of the pull request alone: a skip, an xfail or a suppression
// that says why, a test removed with a message that names it, a tool relaxed with a message that names
// what. What the change says of itself is its word, never proof: such a finding is narrow, settled by the
// approval of the pull request with no record (NB-74, NB-190), and in modes record and signed it takes a
// record as before. This module reads that word: the reason written beside a finding, and the messages
// of the commits of the change.
import { gitOrNull } from './git.mjs';

// NB-456: a reason is specific when it holds at least MIN_CONTENT content words: words of at least four
// letters that are no placeholder (`flaky`, `todo`, `skip`, `for now`, `see issue`) and no word of the
// marker itself (`pragma`, `cover`, `eslint`, `disable`). An empty reason, a bare word, or words that only
// say a test is skipped, broken or flaky are not specific.
const MIN_CONTENT = 2;
const MIN_LETTERS = 4;
const PLACEHOLDERS = new Set([
  'flaky', 'flake', 'flakey', 'flakes', 'flakiness', 'skip', 'skips', 'skipped', 'skipping', 'todo', 'fixme', 'xfail', 'xfails',
  'temporarily', 'temporary', 'broken', 'later', 'until', 'fixed', 'issue', 'issues', 'failing', 'fails', 'failure', 'failures',
  'disable', 'disabled', 'ignore', 'ignored', 'test', 'tests', 'this', 'that', 'these', 'those', 'with', 'from', 'have', 'been',
  'will', 'should', 'would', 'could', 'there', 'when', 'then', 'them', 'they', 'just', 'only', 'some', 'more', 'also', 'very',
  'here', 'does', 'done', 'work', 'works', 'working', 'need', 'needed', 'needs', 'reason', 'pragma', 'cover', 'noqa', 'eslint',
  'nolint', 'type', 'line', 'next', 'file', 'code', 'what', 'into', 'over', 'make', 'want', 'wip', 'hack', 'quick', 'something',
]);
export const contentWords = (text) => (String(text).toLowerCase().match(/[a-z]+/g) ?? [])
  .filter((word) => word.length >= MIN_LETTERS && !PLACEHOLDERS.has(word));
export const isSpecific = (text) => contentWords(text).length >= MIN_CONTENT;

// ---------------------------------------------------------------- the messages of the change
// NB-457: the messages of the commits between the base and HEAD, read by `git log <base>..HEAD`, merges
// and all, up to MAX_MESSAGES commits and MAX_BYTES of text. A change squashed into one commit carries
// one message, which GitHub fills with the title of the pull request and the messages it squashed:
// read the same way. `tighten` reads the messages committed since the base, so a change not yet
// committed says nothing yet.
const MAX_MESSAGES = 200;
const MAX_BYTES = 64 * 1024;
const cache = new Map();
export function changeMessages(root, commit) {
  if (!commit) return '';
  const key = `${root}\0${commit}`;
  if (!cache.has(key)) {
    const log = gitOrNull(root, ['log', `--max-count=${MAX_MESSAGES}`, '--format=%B%x00', `${commit}..HEAD`]) ?? '';
    cache.set(key, log.slice(0, MAX_BYTES));
  }
  return cache.get(key);
}

// The lines of the messages that name `name` as a whole word, case kept: an identifier is named as it is
// written. A name shorter than MIN_NAME is never named.
const MIN_NAME = 4;
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function namingLines(messages, name) {
  if (typeof name !== 'string' || name.trim().length < MIN_NAME) return [];
  const word = new RegExp(`(?<![\\w$])${escapeRegex(name.trim())}(?![\\w$])`);
  return messages.split(/[\n\0]/).filter((line) => word.test(line));
}

// NB-458: the line of the messages that names `name` and says why: once the name is taken out, the line
// holds a specific reason. Null when no line does.
export function namedWithReason(messages, name) {
  const found = namingLines(messages, name).find((line) => isSpecific(line.split(name.trim()).join(' ')));
  return found === undefined ? null : found.trim();
}

// ---------------------------------------------------------------- the reason beside a finding
// NB-455: what a finding says of itself. Read on the line of the finding and the comment lines directly
// above it (at most ABOVE lines, a blank line ends them): the string arguments of the call of a skip or
// an xfail (`reason=`, `msg=`, or the first argument of `pytest.skip`, `pytest.xfail`, `self.skipTest`,
// `t.Skip`), and the text of a comment once the marker and the rules or codes it names are taken out
// (`# pragma: no cover`, `# type: ignore[code]`, `// @ts-ignore`, `// eslint-disable-next-line rule -- why`).
// A title of a test (`it.skip('title')`) is no reason.
const ABOVE = 3;
const COMMENT_START = /^[ \t]*(?:#|\/\/|\/\*+|\*(?!\/))/;
const commentOf = (line) => {
  const start = COMMENT_START.exec(line);
  return start === null ? null : line.slice(start[0].length).replace(/\*\/[ \t]*$/, '').trim();
};
const MARKERS = [
  /@ts-(?:ignore|expect-error|nocheck)\b:?/g, /\b(?:eslint|oxlint)-(?:disable|enable)(?:-next-line|-line)?\b/g, /\bpragma:?\s*no\s*(?:cover|branch)\b/g,
  /\btype:\s*ignore(?:\[[^\]\n]*\])?/g, /\bpyright:\s*ignore(?:\[[^\]\n]*\])?/g, /\bnoqa\b(?::\s*[A-Z]+\d+(?:\s*,\s*[A-Z]+\d+)*)?/g,
  /\bpylint:\s*disable(?:-next)?=[\w, -]*/g, /\beslint(?:-env)?\b/g, /\bnolint(?::[\w,-]+)?/g, /\b(?:istanbul|c8|v8)\s+ignore\s+(?:next|else|if|file|start|stop)\b/g,
];
// A word that reads as a rule, not as prose: a name with a hyphen, a slash, an @, a digit or brackets.
const RULE_LIKE = /^[^\s]*[-/@\d[\]:.][^\s]*$/;
function commentReason(text) {
  let rest = text;
  for (const marker of MARKERS) rest = rest.replace(marker, ' ');
  // A second comment on the line (`# type: ignore[code]  # why`) leaves its marker standing alone.
  rest = rest.replace(/(?:^|[ \t])(?:#+|\/\/+)(?=[ \t]|$)/g, ' ');
  // The rules and codes a directive names stand anywhere (`/* eslint no-prototype-builtins: 0 */`, before
  // an ESLint `--`): a word that reads as a rule is no word of the reason.
  return rest.trim().split(/\s+/).filter((word) => word !== '--' && !RULE_LIKE.test(word.replace(/[,;]$/, ''))).join(' ');
}

// The text after the first comment marker of a line of code that stands outside a string, or null.
function trailingComment(line) {
  let quote = null;
  for (let at = 0; at < line.length; at += 1) {
    const c = line[at];
    if (quote !== null) {
      if (c === '\\') at += 1;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '#') return line.slice(at + 1);
    else if (c === '/' && (line[at + 1] === '/' || line[at + 1] === '*')) return line.slice(at + 2).replace(/\*\/[ \t]*$/, '');
  }
  return null;
}

const SKIP_CALL = /\b(?:pytest\.(?:skip|xfail|importorskip)|mark\.(?:skip|skipif|xfail)|self\.skipTest|unittest\.skip(?:If|Unless)?|t\.Skipf?|SkipTest)[ \t]*\(/;
const CALL_REACH = 6;
const MAX_ARGUMENT = 2000;
// NB-470: 18 Dec 2026, merge of round 18 (E3 with E4). `@pytest.mark.skipif(os.environ.get("CI") == "true",
// reason="slow")` read as the reason "CI true slow" and passed as a claim of the change: every string of
// the call was taken, the operands of its condition too. The reason is the `reason=` or `msg=` string
// when the call has one, else a string that stands as a whole argument (`pytest.skip("why")`, the
// old-style `skipif(cond, "why")`), never a string inside an expression.
const WHOLE_STRING = /^(?:(reason|msg)[ \t]*=[ \t]*)?((?:[rRbBuUfF]{0,2}(?:"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`[^`]*`)\s*)+)$/;
const STRING = /[rRbBuUfF]{0,2}("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`[^`]*`)/g;

// The arguments of the call whose `(` ends at `start` in `text`, split at the commas outside brackets and
// strings, in one pass.
function callArguments(text, start) {
  const args = [];
  let depth = 1;
  let quote = null;
  let from = start;
  let at = start;
  for (; at < text.length && depth > 0; at += 1) {
    const c = text[at];
    if (quote !== null) {
      if (c === '\\' && quote !== '`') at += 1;
      else if (c === quote || (c === '\n' && quote !== '`')) quote = null;
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '(' || c === '[' || c === '{') depth += 1;
    else if (c === ')' || c === ']' || c === '}') depth -= 1;
    else if (c === ',' && depth === 1) {
      args.push(text.slice(from, at));
      from = at + 1;
    }
  }
  args.push(text.slice(from, depth === 0 ? at - 1 : at));
  return args.map((arg) => arg.trim()).filter((arg) => arg !== '');
}

// The text from the `(` of the first call on line `number` that the pattern names, over the lines it runs on to.
function callAt(lines, number, pattern) {
  const call = pattern.exec(lines[number - 1] ?? '');
  if (call === null) return null;
  return lines.slice(number - 1, number - 1 + CALL_REACH).join('\n').slice(call.index + call[0].length);
}

function skipReason(lines, number) {
  const rest = callAt(lines, number, SKIP_CALL);
  if (rest === null) return [];
  const whole = callArguments(rest, 0).filter((arg) => arg.length <= MAX_ARGUMENT).map((arg) => WHOLE_STRING.exec(arg)).filter(Boolean);
  const named = whole.filter((match) => match[1] !== undefined);
  return (named.length > 0 ? named : whole).flatMap((match) => [...match[2].matchAll(STRING)].map((string) => string[1].slice(1, -1)));
}

// NB-470: a skip whose condition reads the environment (`environ`, `getenv`, `process.env`,
// `import.meta.env`) takes a record (NB-440): it is never settled by the reason it gives.
const CONDITIONAL_CALL = /\b(?:skipif|skipIf|skipUnless|runIf|todoIf|if|Skipf?|skip|xfail)[ \t]*\(/;
const ENV_READ = /\b(?:environ|getenv)\b|\bprocess\.env\b|\bimport\.meta\.env\b/;
export function readsEnvironment(text, number) {
  const lines = text.split('\n');
  const rest = callAt(lines, number, CONDITIONAL_CALL);
  if (rest === null) return ENV_READ.test(lines[number - 1] ?? '');
  return ENV_READ.test(callArguments(rest, 0).join(','));
}

// The reason a finding at line `number` (counted from 1) of `text` gives for itself, as one string; ''
// when it gives none.
export function reasonAt(text, number) {
  const lines = text.split('\n');
  const line = lines[number - 1] ?? '';
  const parts = skipReason(lines, number);
  const own = commentOf(line) ?? trailingComment(line);
  if (own !== null) parts.push(commentReason(own));
  for (let at = number - 2, taken = 0; at >= 0 && taken < ABOVE; at -= 1, taken += 1) {
    const above = commentOf(lines[at]);
    if (above === null) break;
    parts.push(commentReason(above));
  }
  // A finding on a line that opens a block (`except Error:  # pragma: no cover`, `if (x) { // @ts-ignore`)
  // may say why in the comment lines that open that block.
  const code = own === null ? line : line.slice(0, line.length - own.length);
  if (/[:{][ \t]*(?:#|\/\/|\/\*)?[ \t]*$/.test(code)) {
    for (let at = number, taken = 0; at < lines.length && taken < ABOVE; at += 1, taken += 1) {
      const below = commentOf(lines[at]);
      if (below === null) break;
      parts.push(commentReason(below));
    }
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}
