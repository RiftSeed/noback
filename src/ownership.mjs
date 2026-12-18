// NB-492 to NB-495: the files that keep the rules in the hands of their owners. 18 Dec 2026, the evaluators
// of the last round: ".github/CODEOWNERS rewritten so that noback.json, .noback/ and .github/ lose their
// owner passed with no note, since the CODEOWNERS of the base is the one read, and the next change was
// then judged by the weakened file", and "an emptied .gitattributes passed": it held the line that makes
// two branches that moved the lock meet in a conflict (NB-58). Each is a loosening a record covers:
// a path of the rules that had an owner at the base and has none now, and the merge rule of the lock
// that the base had and the change does not. An owner replaced or added, a line about other paths, a
// CODEOWNERS moved to another place and a rule of the lock spelled another way are no loosening.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG_FILE } from './config.mjs';
import { codeownersAt, codeownersInTree, CODEOWNERS_MAX_BYTES, ownersOf, parseCodeowners, RECORD_PROBE, REALISTIC_RECORD_PROBE } from './codeowners.mjs';
import { showAt } from './git.mjs';
import { ATTRIBUTES_FILE, hasLockMergeRule, WORKFLOW_FILE } from './setup.mjs';

// The paths `init` gives an owner (setup.mjs): the records, the approvers, the rules, the workflows, the guard.
const PROBES = [RECORD_PROBE, REALISTIC_RECORD_PROBE, '.noback/approvers', CONFIG_FILE, WORKFLOW_FILE, '.claude/settings.json'];

const loosening = (key, message) => ({ key, message, coverable: true });

function rulesInTree(root) {
  const found = codeownersInTree(root);
  if (found === null) return null;
  // NB-501, 18 Dec 2026, found by the 0.2.1 fresh-eyes attack: GitHub ignores a CODEOWNERS over 3 MB, so it owns nothing (fail closed, as a parse failure does).
  if (Buffer.byteLength(found.text) > CODEOWNERS_MAX_BYTES) return null;
  try {
    return parseCodeowners(found.text, found.file);
  } catch {
    return null;
  }
}

function rulesAtBase(root, commit) {
  try {
    return codeownersAt(root, commit)?.rules ?? null;
  } catch {
    return null;
  }
}

// The paths of the rules that an owner reviewed at the base and nobody reviews now.
export function ownersLost(root, base) {
  const before = rulesAtBase(root, base.commit);
  if (before === null) return [];
  const after = rulesInTree(root);
  const owned = (rules, path) => rules !== null && (ownersOf(rules, path) ?? []).length > 0;
  return PROBES.filter((path) => owned(before, path) && !owned(after, path));
}

// Whether a file with the merge rule of the lock at the base keeps one: read as `init` writes it.
export function lockRuleLost(root, base) {
  const was = showAt(root, base.commit, ATTRIBUTES_FILE);
  if (was === null || !hasLockMergeRule(was.toString('utf8'))) return false;
  const path = join(root, ATTRIBUTES_FILE);
  return !(existsSync(path) && hasLockMergeRule(readFileSync(path, 'utf8')));
}

export function ownershipLoosenings(root, base) {
  const lost = ownersLost(root, base);
  return [
    ...(lost.length > 0 ? [loosening('owners', `no code owner is left for ${lost.join(', ')}, which one reviewed at the base: whoever owns the rules decides the next change`)] : []),
    ...(lockRuleLost(root, base) ? [loosening('attributes', `${ATTRIBUTES_FILE} no longer gives the lock a merge rule, which the base had: two branches that both moved the lock would merge with no conflict`)] : []),
  ];
}
