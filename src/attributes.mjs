// NB-496 to NB-499: the effective `merge` attribute of the lock, read as git reads .gitattributes.
// 18 Dec 2026, found by the 0.2.1 fresh-eyes attack: `merge=binary` changed to `merge=text`, a later line
// (`*.json merge=text`, `* !merge`) or a made-up driver (`merge=noconflict`, which git merges as text with no
// conflict) passed, because any `merge=` on any line was taken as the rule, and `noback.lock.json binary`
// stopped though the macro means `-merge`. The choice: this small evaluator over the text of the file, not
// `git check-attr`, because the base file is read from a commit (showAt) and check-attr would need a
// worktree or index built per run; the rules of the syntax are few. Read: the last matching line wins per
// attribute; a pattern with no slash matches the basename at any depth, one with a slash (leading `/`
// included) is anchored; `**`; `[attr]name` macros, with the built-in `binary` (-diff -merge -text).
// Safe: `-merge` (unset) and `merge=binary`. Set, unspecified (`!merge`) and any other driver are not.
const BUILTIN = { binary: ['-diff', '-merge', '-text'] };
const MAX_DEPTH = 8;
const quote = (text) => text.replace(/[.+^${}()|\\]/g, '\\$&');

// A gitattributes pattern as a regular expression, or null when it can match no file (trailing slash, quotes).
function patternRegex(pattern) {
  if (pattern.endsWith('/') || pattern.startsWith('"')) return null;
  const anchored = pattern.includes('/');
  const body = pattern.startsWith('/') ? pattern.slice(1) : pattern;
  const parts = body.split(/(\*\*\/|\/\*\*|\*\*|\*|\?|\[[^\]/]+\])/).map((part) => {
    if (part === '**/') return '(?:.*/)?';
    if (part === '/**') return '/.*';
    if (part === '**') return '.*';
    if (part === '*') return '[^/]*';
    if (part === '?') return '[^/]';
    if (/^\[.+\]$/.test(part)) return part.replace(/^\[!/, '[^');
    return quote(part);
  });
  return new RegExp(`^${anchored ? '' : '(?:.*/)?'}${parts.join('')}$`, 's');
}

const rowsOf = (text) => text.split(/\r?\n/).map((line) => line.trim().split(/\s+/)).filter(([first]) => first !== '' && !first.startsWith('#'));

function macrosOf(rows) {
  const macros = new Map(Object.entries(BUILTIN));
  for (const [first, ...tokens] of rows) if (first.startsWith('[attr]')) macros.set(first.slice(6), tokens);
  return macros;
}

// One token applied to a map of states: returns a new map, macros expanded in place.
function apply(states, token, macros, depth) {
  const name = token.replace(/^[-!]/, '').split('=')[0];
  const next = new Map(states);
  if (token.startsWith('-')) next.set(name, false);
  else if (token.startsWith('!')) next.delete(name);
  else next.set(name, token.includes('=') ? token.slice(token.indexOf('=') + 1) : true);
  const expands = !token.startsWith('-') && !token.startsWith('!') && !token.includes('=') && macros.has(name) && depth < MAX_DEPTH;
  return expands ? macros.get(name).reduce((acc, inner) => apply(acc, inner, macros, depth + 1), next) : next;
}

// The effective value of the attribute for a path: true (set), false (unset), a string, or undefined.
export function attributeOf(text, path, name) {
  const rows = rowsOf(text);
  const macros = macrosOf(rows);
  const states = rows.filter(([first]) => !first.startsWith('[attr]')).reduce((acc, [pattern, ...tokens]) => {
    const regex = patternRegex(pattern);
    return regex !== null && regex.test(path) ? tokens.reduce((inner, token) => apply(inner, token, macros, 0), acc) : acc;
  }, new Map());
  return states.get(name);
}

// NB-496: whether the lock is merged with no driver of text: unset, or the driver `binary`.
export const mergesLockByHand = (text, path) => [false, 'binary'].includes(attributeOf(text, path, 'merge'));
