// NB-466: Round 18, track E4. 17 Dec 2026, replay of round 18: ten honest loosenings of a judge file took a
// record though the change said why: a test backend dropped from the parameters "since it has stability
// problems on several platforms", a benchmark step taken out of CI "since its numbers are not consistent
// there", a coverage floor lowered to 99 "until the xfail tests are fixed", a type checker switched for
// another. Round 17 settled a rule relaxed where the change takes out its own suppressions (NB-377). A
// judge file whose change no other rule settles is narrow, settled by the approval of the pull request
// with no record, when a message of the change (reasons.mjs, NB-457) names what it relaxes: a word of the
// command, the rule codes or the tool the judge names as relaxed, or, where the judge names nothing, a
// word of a line of code the change adds or removes in that file. A word is named when a message holds it
// whole, or starts with it when it has five letters or more (`benchmarks` names `bench`); generic words of
// configurations (`true`, `test`, `run`, `matrix`, `node`) and words shorter than four letters that hold no
// digit name nothing. Only a message line that is specific itself (NB-456) names, and only a judge file
// the change edits: the attack corpus showed "make CI green" naming `green` in a new setup.py that
// registers a plugin. The message is the change's word: in modes record and signed the loosening takes a
// record as before.
// NB-465: and a judge file the change returns to how it read before the commit of the recent history that
// it inverts whole (reverts.mjs) is settled the same way: the base of that commit held it so.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitOrNull, showAt } from './git.mjs';
import { changeMessages, isSpecific } from './reasons.mjs';
import { isProduct, isTestFile } from './removed.mjs';
import { revertReader } from './reverts.mjs';

const GENERIC = new Set([
  'true', 'false', 'null', 'none', 'name', 'names', 'error', 'errors', 'warn', 'warning', 'with', 'uses', 'from', 'import', 'imports',
  'test', 'tests', 'testing', 'return', 'self', 'class', 'const', 'export', 'default', 'module', 'exports', 'files', 'file',
  'include', 'exclude', 'step', 'steps', 'jobs', 'matrix', 'needs', 'version', 'versions', 'python', 'node', 'ubuntu', 'latest',
  'main', 'master', 'push', 'pull', 'request', 'branches', 'path', 'paths', 'args', 'value', 'values', 'rules', 'rule', 'config',
  'tool', 'settings', 'options', 'option', 'enabled', 'disabled', 'disable', 'enable', 'select', 'ignore', 'extend', 'type',
  'types', 'string', 'list', 'object', 'requ\u0069re', 'requ\u0069res', 'pytest', 'param', 'params', 'mark', 'marks', 'fixture', 'scope',
  'session', 'yield', 'async', 'await', 'lambda', 'else', 'elif', 'then', 'this', 'that', 'function', 'script', 'scripts', 'shell',
  'bash', 'echo', 'make', 'build', 'check', 'checks', 'install', 'setup', 'cache', 'runs', 'with', 'actions', 'checkout',
]);
const MIN_LETTERS = 4;
// A word of the message names a word at least this long that it starts with (`benchmarks` names `bench`).
const MIN_STEM = 5;
// The words of a text that can name something: a word of at least four letters, a code that mixes letters
// and digits (`E121`, `ANN401`), or a number of at least two digits; generic words aside.
const isNaming = (word) => !GENERIC.has(word) && ((/^[a-z_]+$/.test(word) && word.length >= MIN_LETTERS) || (/[a-z]/.test(word) && /\d/.test(word)) || /^\d{2,}$/.test(word));
const wordsOf = (text) => (String(text).match(/[A-Za-z0-9_]+/g) ?? []).map((word) => word.toLowerCase()).filter(isNaming);

// What the judge says is relaxed, as words: the commands it no longer runs, the tool and the codes it no
// longer enforces, the targets of a Makefile it names.
function relaxedWords(why) {
  const out = [];
  for (const found of why.matchAll(/\bruns? "([^"]+)"/g)) out.push(...wordsOf(found[1]));
  for (const found of why.matchAll(/(\S+) no longer enforces ([^;]+)/g)) out.push(...wordsOf(found[1]), ...wordsOf(found[2]));
  for (const found of why.matchAll(/\btarget (\S+)/g)) out.push(...wordsOf(found[1]));
  return out;
}

// The lines of code the change adds or removes in `path`, without the lines that are only a comment.
const COMMENT_ONLY = /^[ \t]*(?:#|\/\/|\/\*|\*|;)/;
function changedCode(root, commit, path) {
  const diff = gitOrNull(root, ['diff', '-U0', '--no-color', '--no-ext-diff', '--no-renames', commit, '--', path]) ?? '';
  return diff.split('\n').filter((line) => /^[+-](?![+-]{2} )/.test(line)).map((line) => line.slice(1))
    .filter((line) => !COMMENT_ONLY.test(line)).map((line) => line.replace(/[ \t]+#.*$|[ \t]+\/\/.*$/, ''));
}

// The line of the messages of the change that names a word of `words`, or null.
function naming(messages, words) {
  const wanted = new Set(words);
  if (wanted.size === 0) return null;
  for (const line of messages.split(/[\n\0]/)) {
    if (!isSpecific(line)) continue;
    const said = (line.match(/[A-Za-z0-9_]+/g) ?? []).map((word) => word.toLowerCase());
    if (said.some((word) => wanted.has(word) || [...wanted].some((name) => name.length >= MIN_STEM && word.startsWith(name)))) return line.trim();
  }
  return null;
}

// The files that hold the rules and who settles them are never settled by a word of the change: the
// configuration and lock of Noback, its folder, CODEOWNERS, the guard of the agents, and any file that
// names Noback at the base or now (a workflow that runs the check).
const GUARDED = /^(?:noback\.json|noback\.lock\.json|\.noback\/|\.claude\/)|(?:^|\/)CODEOWNERS$/;
const NAMES_NOBACK = /noback/i;
function isGuarded(root, commit, path) {
  if (GUARDED.test(path)) return true;
  let now = '';
  try {
    now = readFileSync(join(root, path), 'utf8');
  } catch {
    now = '';
  }
  return NAMES_NOBACK.test(now) || NAMES_NOBACK.test(showAt(root, commit, path)?.toString('utf8') ?? '');
}

const quoted = (text) => JSON.stringify(text.length > 120 ? `${text.slice(0, 117)}...` : text);

// The sentence the approver confirms for the judge loosening `item` (its key `judge:<path>` and its message
// `judge file changed: <path>[: <why>]`), or null when the change does not state it.
export function statedJudge(root, base, item) {
  const path = item.key.slice('judge:'.length);
  if (isGuarded(root, base.commit, path)) return null;
  const whole = revertReader(root, base.commit, { isProduct, isTest: isTestFile }).whole();
  if (whole !== null && whole.files.includes(path)) {
    return `${path} reads again as before ${whole.sha.slice(0, 10)} (${whole.subject}), which the change reverts in every file it touched`;
  }
  // A judge file the change adds or deletes is never settled by a message: only one it edits.
  if (!item.message.startsWith(`judge file changed: ${path}`)) return null;
  const messages = changeMessages(root, base.commit);
  if (messages.trim() === '') return null;
  const lead = `judge file changed: ${path}: `;
  const why = item.message.startsWith(lead) ? item.message.slice(lead.length) : null;
  const words = why === null ? changedCode(root, base.commit, path).flatMap(wordsOf) : relaxedWords(why);
  const line = naming(messages, words);
  return line === null ? null : `${path} changes as a message of the change says: ${quoted(line)}`;
}
