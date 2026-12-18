// NB-45, NB-47: who owns the records of mode `record`, as a CODEOWNERS file says. The part of
// the syntax read here: comments, a pattern and its owners, a leading / that anchors the pattern
// to the root, a trailing / for a directory, `*`, `**` and `?`, and the last matching line wins.
// A pattern with `!`, `[` or `\` is refused: read wrong, it could tell an owner where there is none.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fail } from './errors.mjs';
import { escapeText as esc } from './escape.mjs';
import { showAt } from './git.mjs';

// Where GitHub looks, in its order: the first file found is the only one it reads.
export const CODEOWNERS_PLACES = ['.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS'];
// What a record path looks like: whoever owns it reviews every new record.
export const RECORD_PROBE = '.noback/deviations/x.json';
// NB-500: 18 Dec 2026, found by the 0.2.1 fresh-eyes attack: a line `/.noback/deviations/2*` or `*-*.json` with no
// owner left x.json owned and the real records (`<date>-<ratchet>-<hash>.json`, createRecord) with nobody.
export const REALISTIC_RECORD_PROBE = '.noback/deviations/20261218-x-0123abcd.json';
// NB-501: GitHub ignores a CODEOWNERS file over 3 MB: it then owns nothing.
export const CODEOWNERS_MAX_BYTES = 3 * 1024 * 1024;
// A user or a team (@name, @org/team), or an e-mail address.
const OWNER = /^@[A-Za-z0-9][A-Za-z0-9-]*(?:\/[A-Za-z0-9_.-]+)?$|^[^@\s]+@[^@\s]+$/;
const UNREADABLE = /[![\\]/;

const quote = (text) => text.replace(/[.+^${}()|]/g, '\\$&');

// The regular expression of one pattern, in the way of gitignore: a pattern with a / before its
// last character is anchored at the root, any other matches at any depth; a match on a directory
// covers everything under it.
function patternRegex(pattern) {
  const directory = pattern.endsWith('/');
  let body = directory ? pattern.slice(0, -1) : pattern;
  const anchored = body.includes('/');
  if (body.startsWith('/')) body = body.slice(1);
  const parts = body.split(/(\*\*\/|\/\*\*|\*\*|\*|\?)/).map((part) => {
    if (part === '**/') return '(?:.*/)?';
    if (part === '/**') return '(?:/.*)?';
    if (part === '**') return '.*';
    if (part === '*') return '[^/]*';
    if (part === '?') return '[^/]';
    return quote(part);
  });
  return new RegExp(`^${anchored ? '' : '(?:.*/)?'}${parts.join('')}${directory ? '/.*' : '(?:/.*)?'}$`, 's');
}

export function parseCodeowners(text, label) {
  return text.split(/\r?\n/).flatMap((line, index) => {
    const words = line.trim().split(/\s+/).filter((word) => word !== '');
    const end = words.findIndex((word) => word.startsWith('#'));
    const kept = end === -1 ? words : words.slice(0, end);
    if (kept.length === 0) return [];
    const [pattern, ...owners] = kept;
    if (UNREADABLE.test(pattern)) {
      fail(`${label}, line ${index + 1}: the pattern "${esc(pattern)}" uses ${pattern.match(UNREADABLE)[0]}, which this version cannot read: it cannot tell who owns the records`);
    }
    return [{ regex: patternRegex(pattern), owners: owners.filter((owner) => OWNER.test(owner)) }];
  });
}

// The owners of a path: those of the last line that matches it, an empty list when that line has
// none, or null when no line matches.
export function ownersOf(rules, path) {
  const last = rules.filter((rule) => rule.regex.test(path)).at(-1);
  return last === undefined ? null : last.owners;
}

// The CODEOWNERS file of a commit, or of the working tree: { file, rules }, or null when there is none.
export function codeownersAt(root, commit) {
  for (const file of CODEOWNERS_PLACES) {
    const content = showAt(root, commit, file);
    if (content !== null && content.length > CODEOWNERS_MAX_BYTES) return { file, rules: [] }; // NB-501: ignored by GitHub, so it owns nothing
    if (content !== null) return { file, rules: parseCodeowners(content.toString('utf8'), `${file} at base`) };
  }
  return null;
}

export function codeownersInTree(root) {
  const file = CODEOWNERS_PLACES.find((candidate) => existsSync(join(root, candidate)));
  return file === undefined ? null : { file, text: readFileSync(join(root, file), 'utf8') };
}

// What the working tree brings to a base that has no owner: another mode, the reason, or an owner.
function broughtBy(root, workingConfig) {
  const approval = workingConfig.approval;
  if (approval.mode !== 'record') return `mode ${approval.mode}`;
  if (approval.without_codeowners !== undefined) return `the reason in approval.without_codeowners: ${approval.without_codeowners}`;
  const found = codeownersInTree(root);
  if (found === null) return null;
  const owners = ownersOf(parseCodeowners(found.text, found.file), RECORD_PROBE) ?? [];
  return owners.length > 0 ? `an owner in ${found.file}` : null;
}

// NB-45: in CI, mode `record` asks for a code owner of the records in the CODEOWNERS of the base,
// or for the reason it goes without, written in the configuration and shown on every run. A change
// that brings one of them passes: otherwise a base without an owner could never be given one.
export function codeownersCheck(root, base, judgeConfig, inCi, workingConfig = judgeConfig) {
  const approval = judgeConfig?.approval;
  const reason = approval?.mode === 'record' ? approval.without_codeowners ?? null : null;
  const told = { state: 'not-checked', file: null, owners: [], without_codeowners: reason };
  if (approval?.mode !== 'record') return told;
  if (reason !== null) return { ...told, state: 'opted-out' };
  if (!inCi || !base?.config) return told;
  const found = codeownersAt(root, base.commit);
  const owners = found === null ? [] : ownersOf(found.rules, RECORD_PROBE) ?? [];
  const atBase = { ...told, file: found?.file ?? null, owners };
  if (owners.length > 0) return { ...atBase, state: 'owned' };
  const brought = broughtBy(root, workingConfig);
  return brought === null ? { ...atBase, state: 'unowned' } : { ...atBase, state: 'brought', brought };
}
