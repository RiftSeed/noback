import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { validateConfig } from '../src/config.mjs';
import { cli, commitAll, config, git, lockOf, makeRepo, posixOnly, ratchet, tmp, write } from './helpers.mjs';

const REASON = 'accepted for the migration';
const APPROVERS = '# who may approve a step back\nalice\nBob   # lead\n\n';
const REVIEW = { mode: 'review', approvers: '.noback/approvers' };
const n = ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' });

// Base on main: mode review, two approvers. Then a feature branch.
function reviewRepo({ approvers = APPROVERS, approval = REVIEW } = {}) {
  const repo = makeRepo({
    'value.txt': '3\n',
    '.noback/approvers': approvers,
    'noback.json': config({ n }, { approval }),
    'noback.lock.json': lockOf({ n: 3 }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  return repo;
}

// The change makes the value worse and records the decision, then commits: HEAD is the head of the pull request.
function stepBack(repo) {
  write(repo, 'value.txt', '5\n');
  const made = cli(repo, ['deviate', 'n', '--why', REASON]);
  assert.equal(made.status, 0, made.stderr);
  return commitAll(repo, 'step back');
}

const review = (login, state, commitId, at = '2026-12-15T10:00:00Z', type = 'User') => ({ login, type, state, commit_id: commitId, submitted_at: at });

const approvalsFile = (head, reviews, fields = {}) => ({
  schema: 'noback.approvals/1',
  repository: 'owner/repo',
  pull_request: 7,
  head_sha: head,
  merge_commit_sha: null,
  author: 'dev',
  commit_logins: ['dev'],
  reviews,
  ...fields,
});

// The file the action writes in CI, written here outside the repository.
function checkWith(repo, content, { args = [], env = {} } = {}) {
  const dir = tmp();
  write(dir, 'approvals.json', content);
  return cli(repo, ['check', '--base', 'main', '--approvals', join(dir, 'approvals.json'), ...args], { env });
}

const json = (run) => JSON.parse(run.stdout);
const recordIds = (repo) => readdirSync(join(repo, '.noback/deviations')).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5));

test('NB-42 review: a change that brings a record exits 1 with pending_approval until an approver approves', () => {
  const repo = reviewRepo();
  stepBack(repo);
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /^noback: no ratchet slipped, and 1 decision waits for approval$/m);
  assert.match(stdout, /^✖ pending approval: 1 decision of this change counts only once an approver approves the pull request$/m);
  assert.match(stdout, new RegExp(`^ {4}${recordIds(repo)[0]} on n: 3 → 5, by Test Dev <dev@example\\.com>: accepted for the migration$`, 'm'));
  assert.match(stdout, /^ {2}reviews not read here: they are read in CI, where the action passes them with --approvals$/m);
  assert.match(stdout, /^ {2}fix {3}ask an approver \(@alice, @bob\) to approve the pull request at its last commit$/m);
  const report = json(cli(repo, ['check', '--base', 'main', '--json']));
  assert.equal(report.exit, 1);
  assert.deepEqual(report.pending_approval, recordIds(repo));
  assert.equal(report.approval.mode, 'review');
  assert.equal(report.approval.state, 'pending');
  assert.deepEqual(report.approval.approvers, ['alice', 'bob']);
});

test('NB-42 review: an approval on the head by a listed approver lets the check pass', () => {
  const repo = reviewRepo();
  const head = stepBack(repo);
  const run = checkWith(repo, approvalsFile(head, [review('Alice', 'APPROVED', head)]));
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /^note {2}approved by @alice at the last commit of the pull request \(\w{7}\)$/m);
  const report = json(checkWith(repo, approvalsFile(head, [review('alice', 'APPROVED', head)]), { args: ['--json'] }));
  assert.equal(report.exit, 0);
  assert.equal(report.approval.state, 'approved');
  assert.deepEqual(report.approval.approved_by, ['alice']);
  assert.deepEqual(report.pending_approval, []);
});

test('NB-42 review: a change that needs no record passes without any review', () => {
  const repo = reviewRepo();
  write(repo, 'value.txt', '2\n');
  commitAll(repo, 'better');
  const report = json(cli(repo, ['check', '--base', 'main', '--json']));
  assert.equal(report.exit, 0);
  assert.equal(report.approval.state, 'none');
  assert.deepEqual(report.pending_approval, []);
});

test('NB-42 attack: the author of the pull request approving it does not count', () => {
  const repo = reviewRepo();
  const head = stepBack(repo);
  const run = checkWith(repo, approvalsFile(head, [review('alice', 'APPROVED', head)], { author: 'alice', commit_logins: [] }), { args: ['--json'] });
  assert.equal(run.status, 1);
  assert.deepEqual(json(run).approval.not_counted, [{ login: 'alice', reason: 'the author of the pull request' }]);
  const human = checkWith(repo, approvalsFile(head, [review('alice', 'APPROVED', head)], { author: 'alice', commit_logins: [] }));
  assert.match(human.stdout, /^ {2}reviews @alice: not counted, the author of the pull request$/m);
});

test('NB-42 attack: an author or committer of a commit in the change approving does not count', () => {
  const repo = reviewRepo();
  const head = stepBack(repo);
  const run = checkWith(repo, approvalsFile(head, [review('bob', 'APPROVED', head)], { commit_logins: ['dev', null, 'BOB'] }), { args: ['--json'] });
  assert.equal(run.status, 1);
  assert.deepEqual(json(run).approval.not_counted, [{ login: 'bob', reason: 'an author or committer of a commit in the change' }]);
});

test('NB-42 attack: a bot approving does not count, by its type or by its login', () => {
  const repo = reviewRepo({ approvers: 'alice\nhelper-bot\n' });
  const head = stepBack(repo);
  for (const one of [review('alice', 'APPROVED', head, undefined, 'Bot'), review('helper-bot[bot]', 'APPROVED', head)]) {
    const run = checkWith(repo, approvalsFile(head, [one]), { args: ['--json'] });
    assert.equal(run.status, 1, one.login);
    assert.equal(json(run).approval.not_counted[0].reason, 'a bot');
  }
});

test('NB-42 attack: an approval of an older commit is stale and does not count', () => {
  const repo = reviewRepo();
  const older = stepBack(repo);
  write(repo, 'other.txt', 'pushed after the review\n');
  const head = commitAll(repo, 'a push after the approval');
  const run = checkWith(repo, approvalsFile(head, [review('alice', 'APPROVED', older)]), { args: ['--json'] });
  assert.equal(run.status, 1);
  assert.equal(json(run).approval.state, 'pending');
  assert.deepEqual(json(run).approval.not_counted, [{ login: 'alice', reason: 'approved an older commit' }]);
});

test('NB-42 attack: an approver not listed in the base does not count', () => {
  const repo = reviewRepo();
  const head = stepBack(repo);
  const run = checkWith(repo, approvalsFile(head, [review('mallory', 'APPROVED', head)]), { args: ['--json'] });
  assert.equal(run.status, 1);
  assert.deepEqual(json(run).approval.not_counted, [{ login: 'mallory', reason: 'not listed in .noback/approvers at the base' }]);
});

test('NB-42 attack: changes requested after an approval by the same login withdraw it, and a later approval counts again', () => {
  const repo = reviewRepo();
  const head = stepBack(repo);
  const withdrawn = [review('alice', 'APPROVED', head, '2026-12-15T10:00:00Z'), review('alice', 'CHANGES_REQUESTED', head, '2026-12-15T11:00:00Z')];
  const run = checkWith(repo, approvalsFile(head, withdrawn), { args: ['--json'] });
  assert.equal(run.status, 1);
  assert.deepEqual(json(run).approval.not_counted, [{ login: 'alice', reason: 'requested changes' }]);
  const commented = [...withdrawn, review('alice', 'COMMENTED', head, '2026-12-15T12:00:00Z')];
  assert.equal(checkWith(repo, approvalsFile(head, commented)).status, 1, 'a comment decides nothing');
  const again = [...withdrawn, review('alice', 'APPROVED', head, '2026-12-15T12:00:00Z')];
  assert.equal(checkWith(repo, approvalsFile(head, again)).status, 0);
  const dismissed = [review('alice', 'APPROVED', head, '2026-12-15T10:00:00Z'), review('alice', 'DISMISSED', head, '2026-12-15T11:00:00Z')];
  assert.equal(checkWith(repo, approvalsFile(head, dismissed)).status, 1);
});

test('NB-42 review: changes requested by a listed approver hold the change, whatever another approver says', () => {
  const repo = reviewRepo();
  const head = stepBack(repo);
  const run = checkWith(repo, approvalsFile(head, [review('alice', 'APPROVED', head), review('bob', 'CHANGES_REQUESTED', head)]), { args: ['--json'] });
  assert.equal(run.status, 1);
  assert.equal(json(run).approval.state, 'pending');
  assert.deepEqual(json(run).approval.approved_by, []);
  assert.deepEqual(json(run).approval.not_counted, [{ login: 'alice', reason: 'changes were requested by @bob' }, { login: 'bob', reason: 'requested changes' }]);
});

test('NB-42 messages: in mode review the fix asks for an approver, and the command is marked as needing that approval', () => {
  const repo = reviewRepo();
  write(repo, 'value.txt', '5\n');
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 1);
  assert.match(stdout, /^ {2}fix {3}Undo it\. Or ask an approver \(@alice, @bob\) to review the pull request, with the decision on record:\n {8}noback deviate n --why "\.\.\." {3}\(it counts only once an approver approves the pull request\)$/m);
  assert.doesNotMatch(stdout, /Or a person accepts it, on record/);
  write(repo, 'noback.json', config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt', timeout: 9 }) }, { approval: REVIEW }));
  const judge = cli(repo, ['check', '--base', 'main']);
  assert.match(judge.stdout, /noback deviate --judge --base <ref> --why "\.\.\." {3}\(it counts only once an approver approves the pull request\)/);
  const made = cli(repo, ['deviate', 'n', '--why', REASON]);
  assert.match(made.stdout, /^note: in mode review this record counts only once an approver \(@alice, @bob\) approves the pull request$/m);
});

test('NB-42 merge queue: a pending decision is a warning there, since every pull request in the queue passed its own check', () => {
  const repo = reviewRepo();
  stepBack(repo);
  const run = cli(repo, ['check', '--base', 'main', '--json'], { env: { GITHUB_EVENT_NAME: 'merge_group' } });
  assert.equal(run.status, 0);
  assert.equal(json(run).approval.state, 'deferred');
  assert.equal(json(run).approval.event, 'merge_group');
  const pushed = cli(repo, ['check', '--base', 'main', '--json', '--event', 'push'], { env: { GITHUB_EVENT_NAME: 'merge_group' } });
  assert.equal(pushed.status, 1, '--event wins over the environment');
  const unknown = cli(repo, ['check', '--base', 'main', '--event', 'something_new']);
  assert.equal(unknown.status, 1, 'an event this version does not know is judged like a push');
  assert.equal(cli(repo, ['check', '--base', 'main', '--event', 'Bad Event']).status, 2);
});

test('NB-42 record mode: decisions are shown as visible, not approved', () => {
  const repo = reviewRepo({ approval: { mode: 'record' } });
  stepBack(repo);
  const summary = join(tmp(), 'summary.md');
  const { status, stdout } = cli(repo, ['check', '--base', 'main'], { env: { GITHUB_STEP_SUMMARY: summary } });
  assert.equal(status, 0, stdout);
  assert.match(stdout, /^note {2}mode record: the decisions above are visible, not approved: nothing checks who wrote them$/m);
  assert.match(readFileSync(summary, 'utf8'), /^- mode record: the decisions above are visible, not approved$/m);
  assert.equal(json(cli(repo, ['check', '--base', 'main', '--json'])).approval.state, 'visible');
});

test('NB-42 review with signers: a record signed by a listed key needs no review', () => {
  const dir = tmp();
  const key = join(dir, 'key');
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', '', '-f', key]);
  const [type, blob] = readFileSync(`${key}.pub`, 'utf8').trim().split(/\s+/);
  const repo = makeRepo({
    'value.txt': '3\n',
    '.noback/approvers': 'alice\n',
    '.noback/allowed_signers': `dev@example.com namespaces="noback" ${type} ${blob}\n`,
    'noback.json': config({ n }, { approval: { ...REVIEW, signers: '.noback/allowed_signers' } }),
    'noback.lock.json': lockOf({ n: 3 }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'value.txt', '5\n');
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON, '--sign', '--key', key]).status, 0);
  const signed = cli(repo, ['check', '--base', 'main', '--json']);
  assert.equal(signed.status, 0, signed.stdout);
  assert.equal(json(signed).approval.state, 'signed');
  write(repo, '.noback/allowed_signers', '# emptied\n');
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 1, 'the list of signers is part of the judge in mode review too');
});

test('NB-10 approval: the field is required, names the three modes, and mode review needs its approvers file', () => {
  const raw = { version: 1, ratchets: { w: { type: 'number', better: 'lower', run: 'echo 1', why: 'because' } } };
  assert.throws(() => validateConfig(raw), /"approval" is required: \{ "mode": "review", "approvers": "\.noback\/approvers" \}, \{ "mode": "signed", "signers": "<allowed_signers file>" \} or \{ "mode": "record" \}/);
  assert.throws(() => validateConfig({ ...raw, approval: { mode: 'review' } }), /mode review needs "approvers"/);
  assert.throws(() => validateConfig({ ...raw, approval: { mode: 'record', approvers: 'x' } }), /"approvers" is only valid in mode review/);
  assert.throws(() => validateConfig({ ...raw, approval: { mode: 'review', approvers: '../x' } }), /inside the repository/);
  assert.deepEqual(validateConfig({ ...raw, approval: REVIEW }).approval, REVIEW);
  assert.deepEqual(validateConfig(raw, { base: true }).approval, { mode: 'record' }, 'a base written before 0.2 meant mode record');
});

test('NB-10 approval: a change that writes the mode a base before 0.2 meant is no loosening', () => {
  const repo = makeRepo({
    'value.txt': '3\n',
    'noback.json': { version: 1, ratchets: { n } },
    'noback.lock.json': lockOf({ n: 3 }),
  });
  assert.equal(cli(repo, ['check']).status, 2, 'the working tree must state its mode');
  write(repo, 'noback.json', config({ n }));
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 0, stdout);
});

test('NB-43 approvals file: a file that is not of the expected shape is an error', () => {
  const repo = reviewRepo();
  const head = stepBack(repo);
  const good = approvalsFile(head, [review('alice', 'APPROVED', head)]);
  const broken = [
    ['not json', /approvals.*invalid JSON/],
    [{ ...good, schema: 'noback.approvals/2' }, /"schema" must be "noback\.approvals\/1"/],
    [{ ...good, extra: true }, /unknown field "extra"/],
    [{ ...good, head_sha: 'abc' }, /"head_sha" must be a full commit id/],
    [{ ...good, reviews: [{ ...good.reviews[0], state: 'LGTM' }] }, /"state" must be one of/],
    [{ ...good, reviews: [{ ...good.reviews[0], login: 'a\nb' }] }, /"login"/],
    [{ ...good, reviews: [{ ...good.reviews[0], forged: 1 }] }, /unknown field "forged"/],
    [{ ...good, commit_logins: 'dev' }, /"commit_logins" must be an array/],
    [{ ...good, pull_request: 0 }, /"pull_request" must be a positive whole number/],
    [{ ...good, author: '' }, /"author"/],
  ];
  for (const [content, message] of broken) {
    const run = checkWith(repo, content);
    assert.equal(run.status, 2, JSON.stringify(content));
    assert.match(run.stderr, message);
  }
});

test('NB-43 approvals file: a file written for another head is an error', () => {
  const repo = reviewRepo();
  const older = stepBack(repo);
  write(repo, 'other.txt', 'more\n');
  commitAll(repo, 'more');
  const run = checkWith(repo, approvalsFile(older, [review('alice', 'APPROVED', older)]));
  assert.equal(run.status, 2);
  assert.match(run.stderr, /the approvals file is for the commit \w{12}, and HEAD is \w{12}: it was written for another commit/);
});

test('NB-43 approvals file: the merge commit of a pull request, and the commit a push merged, bind to its head', () => {
  const repo = reviewRepo();
  const head = stepBack(repo);
  git(repo, 'checkout', '-q', 'main');
  write(repo, 'elsewhere.txt', 'main moved on\n');
  commitAll(repo, 'main moves');
  git(repo, 'checkout', '-q', '-b', 'pull-merge');
  git(repo, 'merge', '-q', '--no-ff', '-m', 'merge', 'feature');
  const merged = git(repo, 'rev-parse', 'HEAD');
  assert.equal(checkWith(repo, approvalsFile(head, [review('alice', 'APPROVED', head)])).status, 0, 'refs/pull/N/merge: its second parent is the head');
  const pushed = approvalsFile(head, [review('alice', 'APPROVED', head)], { merge_commit_sha: merged });
  assert.equal(checkWith(repo, pushed).status, 0, 'a push: HEAD is the merge commit of the pull request');
  assert.equal(checkWith(repo, approvalsFile(head, [review('alice', 'APPROVED', head)], { repository: 'other/repo' }), { env: { GITHUB_REPOSITORY: 'owner/repo' } }).status, 2, 'another repository');
});

test('NB-43 local run: without --approvals the decision stays pending, and the approvals file is unused in mode signed or record', () => {
  const repo = reviewRepo();
  const head = stepBack(repo);
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 1);
  const recordRepo = reviewRepo({ approval: { mode: 'record' } });
  const recordHead = stepBack(recordRepo);
  const run = checkWith(recordRepo, approvalsFile(recordHead, []));
  assert.equal(run.status, 0, run.stdout);
  assert.match(run.stdout, /^note {2}the approvals file is not used in mode record$/m);
  assert.equal(checkWith(recordRepo, approvalsFile(head, [])).status, 2, 'it is still bound to the head');
});

test('NB-44 approvers: an approver added in the same change cannot approve it, and the addition is a loosening', () => {
  const repo = reviewRepo();
  write(repo, '.noback/approvers', `${APPROVERS}mallory\n`);
  const head = stepBack(repo);
  const run = checkWith(repo, approvalsFile(head, [review('mallory', 'APPROVED', head)]));
  assert.equal(run.status, 1);
  assert.match(run.stdout, /^✖ loosening not covered: approvers$/m);
  assert.match(run.stdout, /^ {2}added to \.noback\/approvers: mallory$/m);
  assert.match(run.stdout, /^ {2}reviews @mallory: not counted, not listed in \.noback\/approvers at the base$/m);
});

test('NB-44 approvers: an addition covered by a record on the judge counts once an approver of the base approves', () => {
  const repo = reviewRepo();
  write(repo, '.noback/approvers', `${APPROVERS}carol\n`);
  assert.equal(cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'carol joins the reviewers']).status, 0);
  const head = commitAll(repo, 'carol joins');
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 1);
  const run = checkWith(repo, approvalsFile(head, [review('bob', 'APPROVED', head)]));
  assert.equal(run.status, 0, run.stdout);
  assert.match(run.stdout, /loosening approvers covered by/);
});

test('NB-44 approvers: a login removed only narrows who can approve, and is a note', () => {
  const repo = reviewRepo();
  write(repo, '.noback/approvers', 'alice\n');
  commitAll(repo, 'bob leaves');
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 0, stdout);
  assert.match(stdout, /^note {2}judge change: removed from \.noback\/approvers: bob$/m);
  write(repo, '.noback/approvers', '# a comment changes nothing\nALICE\n');
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 0, 'logins are compared without case');
});

test('NB-44 bootstrap: the move to mode review and a first list for an empty one are shown with a warning, not stopped', () => {
  const repo = reviewRepo({ approval: { mode: 'record' }, approvers: '' });
  write(repo, 'noback.json', config({ n }, { approval: REVIEW }));
  write(repo, '.noback/approvers', 'alice\nbob\n');
  commitAll(repo, 'review from now on');
  const { status, stdout } = cli(repo, ['check', '--base', 'main'], { env: { GITHUB_STEP_SUMMARY: join(tmp(), 's.md') } });
  assert.equal(status, 0, stdout);
  assert.match(stdout, /^note {2}judge change: a step back needs the approval of a listed person from now on: alice, bob \(the list this change brings: check who it names\)$/m);
  assert.match(stdout, /^::warning file=noback\.json,line=1,title=noback judge change to review::a step back needs the approval/m);
  const empty = reviewRepo({ approvers: '# nobody yet\n' });
  stepBack(empty);
  const waiting = cli(empty, ['check', '--base', 'main']);
  assert.equal(waiting.status, 1);
  assert.match(waiting.stdout, /^ {2}fix {3}nobody is listed in \.noback\/approvers at the base: list the approvers in a change of their own first$/m);
  git(empty, 'reset', '-q', '--hard', 'main');
  write(empty, '.noback/approvers', 'alice\n');
  commitAll(empty, 'the first approver');
  const filled = cli(empty, ['check', '--base', 'main'], { env: { GITHUB_STEP_SUMMARY: join(tmp(), 's.md') } });
  assert.equal(filled.status, 0, filled.stdout);
  assert.match(filled.stdout, /^note {2}judge change: the first approvers: alice \(the list at the base was empty: check who it names\)$/m);
  assert.match(filled.stdout, /^::warning file=noback\.json,line=1,title=noback judge change to review::the first approvers: alice/m);
});

test('NB-44 approvers file: one login per line, comments allowed, no teams; it must be tracked in mode review', () => {
  for (const [content, message] of [
    ['@alice\n', /line 1: "@alice" is not a GitHub login \(write it without @\)/],
    ['org/team\n', /line 1: "org\/team" is a team: list the logins of its people/],
    ['alice bob\n', /line 1: "alice bob" is not a GitHub login/],
    ['-dash\n', /line 1: "-dash" is not a GitHub login/],
  ]) {
    const repo = reviewRepo();
    write(repo, '.noback/approvers', content);
    commitAll(repo, 'bad list');
    const run = cli(repo, ['check', '--base', 'main']);
    assert.equal(run.status, 2, content);
    assert.match(run.stderr, message);
  }
  const repo = reviewRepo();
  git(repo, 'rm', '-q', '.noback/approvers');
  commitAll(repo, 'no list');
  const gone = cli(repo, ['check', '--base', 'main']);
  assert.equal(gone.status, 2);
  assert.match(gone.stderr, /approval\.approvers "\.noback\/approvers" is not a tracked file in this change/);
});

test('NB-43 action: the action reads the reviews with the GitHub token, writes the approvals file and passes it with the event', () => {
  const action = readFileSync(join(import.meta.dirname, '..', 'action.yml'), 'utf8');
  assert.match(action, /^ {2}approvals:\n(?: {4}.*\n)*? {4}default: auto$/m);
  assert.match(action, /^ {2}token:\n(?: {4}.*\n)*? {4}default: \$\{\{ github\.token \}\}$/m);
  assert.match(action, /GH_TOKEN: \$\{\{ inputs\.token \}\}/);
  assert.match(action, /pull_request\|pull_request_review\|push\)/, 'the events whose pull request is known');
  assert.match(action, /gh api "repos\/\$GITHUB_REPOSITORY\/commits\/\$GITHUB_SHA\/pulls"/, 'a push finds the pull request it merged');
  assert.match(action, /gh api --paginate --slurp "repos\/\$GITHUB_REPOSITORY\/pulls\/\$pr\/reviews"/);
  assert.match(action, /gh api --paginate --slurp "repos\/\$GITHUB_REPOSITORY\/pulls\/\$pr\/commits"/);
  assert.match(action, /schema: "noback\.approvals\/1"/);
  assert.match(action, /args\+=\(--approvals "\$approvals"\)/);
  assert.match(action, /args\+=\(--event "\$GITHUB_EVENT_NAME"\)/);
  assert.match(action, /The input approvals must be auto or off/);
  assert.match(action, /pull-requests: read/, 'the permission it needs is documented');
});

test('NB-44 attack: the approvers file replaced by a link is an error, since the next check would read the link', posixOnly, () => {
  const repo = reviewRepo();
  // A file named like a login, holding the list of the base: followed, it reads as no change.
  write(repo, 'mallory', APPROVERS);
  git(repo, 'rm', '-q', '.noback/approvers');
  mkdirSync(join(repo, '.noback'), { recursive: true });
  symlinkSync('../mallory', join(repo, '.noback/approvers'));
  commitAll(repo, 'a link in place of the list');
  const run = cli(repo, ['check', '--base', 'main']);
  assert.equal(run.status, 2);
  assert.match(run.stderr, /approval\.approvers "\.noback\/approvers" is tracked as a link, not as a file/);
});
