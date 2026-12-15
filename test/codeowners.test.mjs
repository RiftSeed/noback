import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ownersOf, parseCodeowners } from '../src/codeowners.mjs';
import { cli, commitAll, config, git, lockOf, makeRepo, ratchet, tmp, write } from './helpers.mjs';

const RECORD = '.noback/deviations/x.json';
const n = ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' });
const REASON = 'nobody has been named to review this repository yet';

// Base on main in mode record with the files given, then a feature branch with one commit of its own.
function recordRepo(files = {}, approval = { mode: 'record' }) {
  const repo = makeRepo({
    ...files,
    'value.txt': '3\n',
    'noback.json': config({ n }, { approval }),
    'noback.lock.json': lockOf({ n: 3 }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'other.txt', 'work\n');
  commitAll(repo, 'work');
  return repo;
}

const inCi = (repo, args = [], env = {}) => cli(repo, ['check', '--base', 'main', ...args], { env: { CI: 'true', ...env } });
const owners = (text, path = RECORD) => ownersOf(parseCodeowners(text, 'CODEOWNERS'), path);

test('NB-45 codeowners: in CI, mode record with no CODEOWNERS at the base exits 1 and says what to do', () => {
  const repo = recordRepo();
  const { status, stdout } = inCi(repo);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /^noback: all 1 ratchet holds, and no code owner reviews the records of mode record$/m);
  assert.match(stdout, /^✖ mode record, and no code owner: the base has no CODEOWNERS file \(\.github\/CODEOWNERS, CODEOWNERS or docs\/CODEOWNERS\)$/m);
  assert.match(stdout, /^ {2}fix {3}add "\/\.noback\/ @<login>" to \.github\/CODEOWNERS and make the rule of the default branch ask for a review from code owners, or move to mode review,\n {8}or write the reason in approval\.without_codeowners$/m);
  assert.match(stdout, /^ {2}note {2}Noback cannot see branch protection: a code owner decides only where the branch rule requires their review$/m);
  const report = JSON.parse(inCi(repo, ['--json']).stdout);
  assert.equal(report.exit, 1);
  assert.deepEqual(report.codeowners, { state: 'unowned', file: null, owners: [], without_codeowners: null });
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 0, 'outside CI it is not asked');
});

test('NB-45 codeowners: an owner of the records in the CODEOWNERS of the base passes, and the first file found is the one read', () => {
  assert.equal(inCi(recordRepo({ '.github/CODEOWNERS': '/.noback/ @alice\n' })).status, 0);
  assert.equal(inCi(recordRepo({ 'docs/CODEOWNERS': '* @team-lead\n' })).status, 0);
  const shadowed = recordRepo({ '.github/CODEOWNERS': '/src/ @alice\n', CODEOWNERS: '/.noback/ @alice\n' });
  const run = inCi(shadowed, ['--json']);
  assert.equal(run.status, 1);
  assert.deepEqual(JSON.parse(run.stdout).codeowners, { state: 'unowned', file: '.github/CODEOWNERS', owners: [], without_codeowners: null });
  assert.deepEqual(JSON.parse(inCi(recordRepo({ CODEOWNERS: '/.noback/ @alice @Org/reviewers\n' }), ['--json']).stdout).codeowners.owners, ['@alice', '@Org/reviewers']);
});

test('NB-45 codeowners: the CODEOWNERS of the change does not make the base owned: it is brought, and the next change is checked against it', () => {
  const repo = recordRepo();
  write(repo, '.github/CODEOWNERS', '/.noback/ @alice\n');
  commitAll(repo, 'owners');
  const { codeowners } = JSON.parse(inCi(repo, ['--json']).stdout);
  assert.equal(codeowners.state, 'brought');
  assert.equal(codeowners.file, null);
  assert.deepEqual(codeowners.owners, []);
});

test('NB-45 codeowners: the subset of the syntax, where the last matching line wins and a line without owners gives the path to nobody', () => {
  for (const text of ['/.noback/ @a', '.noback/ @a', '/.noback/** @a', '**/deviations/ @a', '*.json @a', '.noback @a', '* @a', 'deviations @a', '/.noback/deviations/*.json @a', 'x.json someone@example.com', '# owners\n\n/.noback/ @a # the reviewers']) {
    assert.deepEqual(owners(text).length > 0, true, text);
  }
  for (const text of ['/docs/ @a', '/.noback/deviations/*.md @a', 'src/.noback/ @a', '/deviations/ @a', '* @a\n/.noback/', '/.noback/ not-an-owner']) {
    assert.deepEqual(owners(text) ?? [], [], text);
  }
  assert.deepEqual(owners('* @a\n/.noback/'), [], 'a matching line without owners');
  assert.deepEqual(owners('/.noback/ @a\n*.json @b'), ['@b']);
  assert.equal(owners('/src/ @a'), null, 'no line matches');
  assert.equal(owners('#/.noback/ @a'), null, 'a comment');
  for (const text of ['!/.noback/ @a', '/.noback/[dx]* @a', '/.no\\ back/ @a']) {
    assert.throws(() => owners(text), /CODEOWNERS, line 1: the pattern ".*" uses (?:!|\[|\\), which this version cannot read: it cannot tell who owns the records/, text);
  }
});

test('NB-45 codeowners: a pattern it cannot read stops the check in CI with exit 2', () => {
  const run = inCi(recordRepo({ '.github/CODEOWNERS': '/.noback/[d]eviations/ @a\n' }));
  assert.equal(run.status, 2);
  assert.match(run.stderr, /\.github\/CODEOWNERS at base, line 1: the pattern/);
});

test('NB-45 opt-out: a reason in approval.without_codeowners passes, and is printed first on every run and in the summary', () => {
  const repo = recordRepo({}, { mode: 'record', without_codeowners: REASON });
  const summary = join(tmp(), 'summary.md');
  const run = inCi(repo, [], { GITHUB_STEP_SUMMARY: summary });
  assert.equal(run.status, 0, run.stdout);
  assert.equal(run.stdout.split('\n')[0], `note  mode record without code owners, as noback.json says: ${REASON}`);
  assert.equal(cli(repo, ['check']).stdout.split('\n')[0], `note  mode record without code owners, as noback.json says: ${REASON}`);
  assert.match(readFileSync(summary, 'utf8'), /^## Noback\n\n- mode record without code owners, as noback\.json says: nobody has been named to review this repository yet\n/);
  assert.equal(JSON.parse(inCi(repo, ['--json']).stdout).codeowners.state, 'opted-out');
});

test('NB-45 opt-out: the reason has ten characters or more, exists only in mode record, and adding it is a loosening', () => {
  const short = recordRepo({}, { mode: 'record', without_codeowners: 'later' });
  assert.match(cli(short, ['check']).stderr, /approval: "without_codeowners" needs a reason of at least 10 characters/);
  const review = makeRepo({
    'value.txt': '3\n',
    '.noback/approvers': 'alice\n',
    'noback.json': config({ n }, { approval: { mode: 'review', approvers: '.noback/approvers', without_codeowners: REASON } }),
    'noback.lock.json': lockOf({ n: 3 }),
  });
  assert.match(cli(review, ['check']).stderr, /"without_codeowners" is only valid in mode record/);
  const repo = recordRepo({ '.github/CODEOWNERS': '/.noback/ @alice\n' });
  write(repo, 'noback.json', config({ n }, { approval: { mode: 'record', without_codeowners: REASON } }));
  commitAll(repo, 'opt out');
  const { status, stdout } = inCi(repo);
  assert.equal(status, 1);
  assert.match(stdout, /loosening not covered: approval/);
});

test('NB-45 codeowners: modes review and signed are not asked for code owners', () => {
  const repo = makeRepo({
    'value.txt': '3\n',
    '.noback/approvers': 'alice\n',
    'noback.json': config({ n }, { approval: { mode: 'review', approvers: '.noback/approvers' } }),
    'noback.lock.json': lockOf({ n: 3 }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'other.txt', 'work\n');
  commitAll(repo, 'work');
  const run = inCi(repo, ['--json']);
  assert.equal(run.status, 0, run.stdout);
  assert.equal(JSON.parse(run.stdout).codeowners.state, 'not-checked');
});

test('NB-45 codeowners: a change that brings the code owner, the reason or another mode passes, so that the base can hold it next', () => {
  const NOTE = /^note {2}the base of mode record has no code owner of \.noback\/, and the next change is checked against what this one brings: (.+)$/m;
  const owned = recordRepo();
  write(owned, '.github/CODEOWNERS', '/.noback/ @alice\n');
  commitAll(owned, 'owners');
  const first = inCi(owned, ['--json']);
  assert.equal(first.status, 0, first.stdout);
  assert.equal(JSON.parse(first.stdout).codeowners.state, 'brought');
  assert.match(inCi(owned).stdout, NOTE);
  assert.equal(inCi(owned).stdout.match(NOTE)[1], 'an owner in .github/CODEOWNERS');
  const review = recordRepo();
  write(review, '.noback/approvers', 'alice\n');
  write(review, 'noback.json', config({ n }, { approval: { mode: 'review', approvers: '.noback/approvers' } }));
  commitAll(review, 'review');
  const moved = inCi(review);
  assert.equal(moved.status, 0, moved.stdout);
  assert.equal(moved.stdout.match(NOTE)[1], 'mode review');
  const reason = recordRepo();
  write(reason, 'noback.json', config({ n }, { approval: { mode: 'record', without_codeowners: REASON } }));
  assert.equal(cli(reason, ['deviate', '--judge', '--base', 'main', '--why', 'the team has one maintainer for now']).status, 0);
  commitAll(reason, 'reason');
  const told = inCi(reason);
  assert.equal(told.status, 0, told.stdout);
  assert.equal(told.stdout.match(NOTE)[1], `the reason in approval.without_codeowners: ${REASON}`);
  const empty = recordRepo();
  write(empty, '.github/CODEOWNERS', '/.noback/\n');
  commitAll(empty, 'a line with no owner');
  assert.equal(inCi(empty).status, 1, 'a line with no owner gives the records to nobody');
});
