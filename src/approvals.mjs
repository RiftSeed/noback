// NB-42, NB-43, NB-44: mode `review`. A person listed in the approvers file of the base approves the
// pull request on GitHub; a step of the workflow reads the reviews and writes them to a file, and this module
// checks that file, binds it to the commit under check and says whether an approval qualifies.
// The tool itself reads no network: the reviews come in as a file.
import { lstatSync, readFileSync } from 'node:fs';
import { approversPath, onlyKeys, requireObject } from './config.mjs';
import { fail } from './errors.mjs';
import { escapeText as esc } from './escape.mjs';
import { git, showAt } from './git.mjs';
import { pathBytes, underRoot } from './paths.mjs';
import { storedForm } from './stored.mjs';
import { cmp, parseJson, sortedUnique } from './util.mjs';

export const APPROVALS_SCHEMA = 'noback.approvals/1';
// A GitHub login: letters, digits and single hyphens, never at the start, at most 39 characters.
const LOGIN = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
// What GitHub gives a review: a bot's login ends with [bot].
const REVIEW_LOGIN = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}(?:\[bot\])?$/;
const SHA = /^[0-9a-f]{40}$|^[0-9a-f]{64}$/;
const STATES = ['APPROVED', 'CHANGES_REQUESTED', 'COMMENTED', 'DISMISSED', 'PENDING'];
// A comment or a review not yet submitted decides nothing: the latest of these does.
const DECISIVE = ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'];
const TYPE = /^[A-Za-z]{1,32}$/;
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;
const EVENT = /^[a-z_]{1,64}$/;

const lower = (login) => login.toLowerCase();

// NB-44, NB-47: a GitHub login, written as GitHub shows it, without @.
export function checkLogin(word, where) {
  if (word.startsWith('@') && LOGIN.test(word.slice(1))) fail(`${where} is not a GitHub login (write it without @)`);
  if (/^@?[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(word)) fail(`${where} is a team: list the logins of its people, one per line`);
  if (!LOGIN.test(word) || word.includes('--') || word.endsWith('-')) fail(`${where} is not a GitHub login`);
  return word;
}

// NB-44: one GitHub login per line, `#` starts a comment, blank lines are allowed. No teams: a
// team's members are not in the repository, so the base could not say who they are.
export function parseApprovers(text, label) {
  const logins = text.split(/\r?\n/).flatMap((line, index) => {
    const word = line.replace(/#.*$/, '').trim();
    if (word === '') return [];
    checkLogin(word, `${label}, line ${index + 1}: "${esc(word)}"`);
    return [lower(word)];
  });
  return sortedUnique(logins);
}

// The approvers of one side: the base commit, or the working tree. An absent file is an empty list:
// the next check requires the file (judge.mjs), and an empty or absent list at the base is the start.
export function approversAt(root, side) {
  if (side.config?.approval.mode !== 'review') return [];
  const path = approversPath(side.config.approval);
  if (side.commit !== undefined) {
    const content = showAt(root, side.commit, path);
    return content === null ? [] : parseApprovers(content.toString('utf8'), `${path} at base`);
  }
  // As git stores it, like every judge file: a checkout filter cannot make it say one thing here
  // and another to the next check.
  const bytes = pathBytes(path);
  return lstatSync(underRoot(root, bytes), { throwIfNoEntry: false }) === undefined ? [] : parseApprovers(storedForm(root, bytes).toString('utf8'), path);
}

const isText = (value) => typeof value === 'string' && value.trim() !== '';

function validateReview(raw, where) {
  requireObject(raw, where);
  onlyKeys(raw, ['login', 'type', 'state', 'commit_id', 'submitted_at'], where);
  if (typeof raw.login !== 'string' || !REVIEW_LOGIN.test(raw.login)) fail(`${where}: "login" must be a GitHub login`);
  if (typeof raw.type !== 'string' || !TYPE.test(raw.type)) fail(`${where}: "type" must be a word such as User or Bot`);
  if (!STATES.includes(raw.state)) fail(`${where}: "state" must be one of ${STATES.join(', ')}`);
  if (raw.commit_id !== null && (typeof raw.commit_id !== 'string' || !SHA.test(raw.commit_id))) fail(`${where}: "commit_id" must be a full commit id or null`);
  if (raw.submitted_at !== null && (typeof raw.submitted_at !== 'string' || !TIME.test(raw.submitted_at))) fail(`${where}: "submitted_at" must be a UTC timestamp or null`);
  return raw;
}

// NB-43: strict, like the configuration. A field this version does not know is an error: the file is
// read whole or not at all.
export function validateApprovals(raw, label = 'approvals file') {
  requireObject(raw, label);
  // NB-71: `unlinked_commits`, the commits whose author or committer has no login, is optional, so
  // that a file of an earlier action is still read.
  onlyKeys(raw, ['schema', 'repository', 'pull_request', 'head_sha', 'merge_commit_sha', 'author', 'commit_logins', 'unlinked_commits', 'reviews'], label);
  for (const field of ['schema', 'repository', 'pull_request', 'head_sha', 'merge_commit_sha', 'author', 'commit_logins', 'reviews']) {
    if (!(field in raw)) fail(`${label}: missing field "${field}"`);
  }
  if (raw.schema !== APPROVALS_SCHEMA) fail(`${label}: "schema" must be "${APPROVALS_SCHEMA}"`);
  if (!isText(raw.repository) || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(raw.repository)) fail(`${label}: "repository" must be owner/name`);
  if (!Number.isInteger(raw.pull_request) || raw.pull_request < 1) fail(`${label}: "pull_request" must be a positive whole number`);
  if (typeof raw.head_sha !== 'string' || !SHA.test(raw.head_sha)) fail(`${label}: "head_sha" must be a full commit id`);
  if (raw.merge_commit_sha !== null && (typeof raw.merge_commit_sha !== 'string' || !SHA.test(raw.merge_commit_sha))) fail(`${label}: "merge_commit_sha" must be a full commit id or null`);
  if (typeof raw.author !== 'string' || !REVIEW_LOGIN.test(raw.author)) fail(`${label}: "author" must be a GitHub login`);
  if (!Array.isArray(raw.commit_logins) || !raw.commit_logins.every((login) => login === null || (typeof login === 'string' && REVIEW_LOGIN.test(login)))) {
    fail(`${label}: "commit_logins" must be an array of GitHub logins or null`);
  }
  if (raw.unlinked_commits !== undefined && !(Array.isArray(raw.unlinked_commits) && raw.unlinked_commits.every((sha) => typeof sha === 'string' && SHA.test(sha)))) {
    fail(`${label}: "unlinked_commits" must be an array of full commit ids`);
  }
  if (!Array.isArray(raw.reviews)) fail(`${label}: "reviews" must be an array`);
  raw.reviews.forEach((review, index) => validateReview(review, `${label}: reviews[${index}]`));
  return raw;
}

export function readApprovals(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    throw new Error(`approvals file ${path} cannot be read (${error.code ?? error.message})`, { cause: error });
  }
  return validateApprovals(parseJson(text, 'approvals file'));
}

const short = (sha) => sha.slice(0, 12);

// NB-43: the file speaks of one pull request at one head. It binds to the commit under check when
// that commit is the head, or a merge whose second parent is the head (the merge commit GitHub
// checks out for a pull request), or the commit the pull request was merged as (a push). Anything
// else was written for another commit, and is an error: the check must not read reviews of other code.
export function bindApprovals(root, file, env) {
  if (isText(env.GITHUB_REPOSITORY) && lower(env.GITHUB_REPOSITORY) !== lower(file.repository)) {
    fail(`the approvals file is for the repository ${esc(file.repository)}, and this run is for ${esc(env.GITHUB_REPOSITORY)}`);
  }
  const [head, ...parents] = git(root, ['rev-list', '--parents', '-n', '1', 'HEAD']).trim().split(' ');
  const bound = head === file.head_sha || (parents.length === 2 && parents[1] === file.head_sha) || head === file.merge_commit_sha;
  if (!bound) fail(`the approvals file is for the commit ${short(file.head_sha)}, and HEAD is ${short(head)}: it was written for another commit`);
  return file;
}

// NB-43: the event of the run. `merge_group` is the only one that softens anything; one this version
// does not know is judged like a push, the strict side.
export function eventOf(option, env) {
  const event = option ?? (isText(env.GITHUB_EVENT_NAME) ? env.GITHUB_EVENT_NAME : null);
  if (event !== null && !EVENT.test(event)) fail(`--event "${esc(event)}" is not the name of an event (lower-case letters and _)`);
  return event;
}

const isBot = (review) => review.type === 'Bot' || review.login.endsWith('[bot]');

// The latest review of each login that decides something, in the order GitHub gives when two share a time.
function latestDecisive(reviews) {
  const ordered = reviews.map((review, index) => ({ review, index }))
    .filter(({ review }) => DECISIVE.includes(review.state))
    .sort((a, b) => cmp(a.review.submitted_at ?? '', b.review.submitted_at ?? '') || a.index - b.index);
  const latest = new Map();
  for (const { review } of ordered) latest.set(lower(review.login), review);
  return latest;
}

// NB-71: the commits of the pull request whose author or committer has no GitHub login: the ids the
// file names, in its order, or [null] for an earlier file that has only a null among the logins.
export function unlinkedCommits(file) {
  if (file.unlinked_commits !== undefined) return [...new Set(file.unlinked_commits)];
  return file.commit_logins.includes(null) ? [null] : [];
}

// NB-71: told when an approval decides something: a decision of the change that a review approves or waits for.
export const hasUnlinked = (approval) => ['approved', 'pending', 'deferred'].includes(approval.state) && (approval.unlinked_commits ?? []).length > 0;

// NB-71: the warning, in one sentence.
export function unlinkedText(commits) {
  const named = commits.filter((sha) => sha !== null).map((sha) => sha.slice(0, 7));
  if (named.length === 0) return 'a commit of the pull request has no GitHub login for its author or committer: who wrote it cannot be kept from approving';
  if (named.length === 1) return `1 commit of the pull request has no GitHub login for its author or committer (${named[0]}): who wrote it cannot be kept from approving`;
  return `${named.length} commits of the pull request have no GitHub login for their author or committer (${named.join(', ')}): who wrote them cannot be kept from approving`;
}

// NB-73: the two ways through for a person who works alone with an agent.
export const ALONE_WAYS = [
  'an account of its own for the agent: its commits and pull requests under that account, and a listed approver approves',
  'or mode signed, with a key the agent cannot read: see "Working alone with an agent" in the README',
];
export const excludedText = (approvers) => `every listed approver (${approvers.map((login) => `@${login}`).join(', ')}) wrote this pull request or a commit in it, so no approval can count`;

// NB-73: every listed approver is the author of the pull request or of a commit in it, so that no
// approval can ever count on it.
export function approversExcluded(file, approvers) {
  const writers = new Set([file.author, ...file.commit_logins].filter((login) => login !== null).map(lower));
  return approvers.length > 0 && approvers.every((login) => writers.has(login));
}

// NB-42: who approved, and why each other review does not count. A review counts when it is the
// latest decisive review of its login, APPROVED, on the head, by a login listed at the base, that is
// not the author of the pull request, not the author or committer of a commit in it, and not a bot.
// Changes requested by a listed approver hold the change, as they hold a merge on GitHub.
export function qualify(file, approvers, approversFile) {
  const authors = new Set(file.commit_logins.filter((login) => login !== null).map(lower));
  const listed = new Set(approvers);
  const verdicts = [...latestDecisive(file.reviews)].map(([login, review]) => {
    if (isBot(review)) return { login, reason: 'a bot' };
    if (login === lower(file.author)) return { login, reason: 'the author of the pull request' };
    if (authors.has(login)) return { login, reason: 'an author or committer of a commit in the change' };
    if (!listed.has(login)) return { login, reason: `not listed in ${approversFile} at the base` };
    if (review.state === 'CHANGES_REQUESTED') return { login, reason: 'requested changes' };
    if (review.state === 'DISMISSED') return { login, reason: 'the review was dismissed' };
    if (review.commit_id !== file.head_sha) return { login, reason: 'approved an older commit' };
    return { login, reason: null };
  }).sort((a, b) => cmp(a.login, b.login));
  const blocking = verdicts.filter((verdict) => verdict.reason === 'requested changes').map((verdict) => verdict.login);
  const holder = blocking.length > 0 ? `changes were requested by ${blocking.map((login) => `@${login}`).join(', ')}` : null;
  const counted = verdicts.map((verdict) => (verdict.reason === null && holder !== null ? { ...verdict, reason: holder } : verdict));
  return {
    approved_by: counted.filter((verdict) => verdict.reason === null).map((verdict) => verdict.login),
    not_counted: counted.filter((verdict) => verdict.reason !== null),
  };
}
