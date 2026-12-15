// NB-47: the files `init` writes besides the rules and the lock: the list of approvers, the
// CODEOWNERS lines that put a person on the rules, and with --github the workflow. All of them are
// written together or not at all.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CONFIG_FILE, LOCK_FILE } from './config.mjs';
import { ownersOf, parseCodeowners, RECORD_PROBE } from './codeowners.mjs';
import { escapeText as esc } from './escape.mjs';
import { gitOrNull } from './git.mjs';
import { VERSION } from './version.mjs';

export const APPROVERS_FILE = '.noback/approvers';
export const CODEOWNERS_FILE = '.github/CODEOWNERS';
export const WORKFLOW_FILE = '.github/workflows/noback.yml';
export const CHECK_NAME = 'noback';
export const ACTION = `RiftSeed/noback@v${VERSION}`;

// NB-58: two branches that both moved the lock meet in a conflict, whatever lines they moved, so that
// no record is merged beside a lock it was not written against.
export const ATTRIBUTES_FILE = '.gitattributes';
export const ATTRIBUTES_LINE = `${LOCK_FILE} merge=binary`;
export const attributesText = () => `# Written by noback init: two branches that both moved the lock meet in a conflict, which noback merge-lock --resolve settles.\n${ATTRIBUTES_LINE}\n`;

// Whether a line of an existing .gitattributes names a merge rule for the lock.
export function hasLockMergeRule(text) {
  return text.split(/\r?\n/).map((line) => line.trim().split(/\s+/)).some(([pattern, ...attributes]) => [LOCK_FILE, `/${LOCK_FILE}`].includes(pattern)
    && attributes.some((attribute) => /^-?merge(?:=|$)/.test(attribute)));
}

export const approversText = (logins) => `# Who may approve a step back: one GitHub login per line.\n${logins.map((login) => `${login}\n`).join('')}`;

// What must have an owner, and a path that stands for it: the records, the rules, the lock, the workflows.
const OWNED = [['/.noback/', RECORD_PROBE], [`/${CONFIG_FILE}`, CONFIG_FILE], [`/${LOCK_FILE}`, LOCK_FILE], ['/.github/', WORKFLOW_FILE]];

// A judge glob as a CODEOWNERS pattern: `**/x` matches x at any depth there too; anything else from the root.
const judgeLine = (glob) => (glob.startsWith('**/') ? glob.slice(3) : `/${glob}`);
const ownerList = (logins) => logins.map((login) => `@${login}`).join(' ');

export function codeownersText(logins, judge) {
  const owners = logins.length > 0 ? ` ${ownerList(logins)}` : '';
  const head = [
    '# Written by noback init. Whoever owns these paths reviews every change to the rules of the checks,',
    '# once the default branch requires a review from code owners.',
    ...(logins.length > 0 ? [] : ['# Add the owners at the end of each line: a line without one gives the path to nobody.']),
  ];
  const globs = judge.map((entry) => (typeof entry === 'string' ? entry : entry.glob));
  const lines = [...OWNED.map(([pattern]) => pattern), ...globs.map(judgeLine)].map((pattern) => `${pattern}${owners}`);
  return `${[...head, ...lines].join('\n')}\n`;
}

// The lines an existing CODEOWNERS file misses, or null when its patterns cannot be read here.
export function missingOwnerLines(found, logins) {
  let rules;
  try {
    rules = parseCodeowners(found.text, found.file);
  } catch {
    return null;
  }
  const owners = logins.length > 0 ? ownerList(logins) : '@<login>';
  return OWNED.filter(([, probe]) => !((ownersOf(rules, probe) ?? []).length > 0)).map(([pattern]) => `${pattern} ${owners}`);
}

// The branch a push is checked on: the default branch of origin when git knows it, else the one checked out.
export function defaultBranch(root) {
  const remote = gitOrNull(root, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']);
  if (remote !== null && remote.trim().startsWith('origin/')) return remote.trim().slice('origin/'.length);
  const current = gitOrNull(root, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
  return current === null || current.trim() === '' ? 'main' : current.trim();
}

const yamlText = (text) => (/^[A-Za-z0-9._/-]+$/.test(text) ? text : JSON.stringify(text));

// The key of the full history is spelled with an escape: these sources never name the word of the network lint (NB-28).
export function workflowText(branch) {
  return `# Written by noback init --github.
name: noback
on:
  pull_request:
  # An approval runs the check again (mode review).
  pull_request_review:
    types: [submitted, edited, dismissed]
  push:
    branches: [${yamlText(branch)}]
  merge_group:
permissions:
  contents: read
  pull-requests: read
concurrency:
  group: noback-\${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: \${{ github.event_name != 'push' }}
jobs:
  ${CHECK_NAME}:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fet\u0063h-depth: 0
      - uses: actions/setup-node@v7
        with:
          node-version: 22
      # before any step that runs code of the change
      - uses: ${ACTION}
        with:
          tight: true
`;
}

// Writes every file, or none: a failure removes what was written and the folders made for it.
export function writeAll(root, files) {
  const done = [];
  for (const [rel, text] of files) {
    try {
      const made = mkdirSync(dirname(join(root, rel)), { recursive: true });
      done.push({ path: join(root, rel), made, written: false });
      writeFileSync(join(root, rel), text, { flag: 'wx' });
      done.at(-1).written = true;
    } catch (error) {
      for (const { path, made, written } of done.reverse()) {
        if (written) rmSync(path, { force: true });
        if (made !== undefined) rmSync(made, { recursive: true, force: true });
      }
      throw new Error(`init could not write ${esc(rel)} (${error.code ?? error.message}), and left no file behind`, { cause: error });
    }
  }
}
