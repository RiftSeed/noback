import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ownersOf, parseCodeowners } from '../src/codeowners.mjs';
import { cli, commitAll, git, makeRepo, tmp, write } from './helpers.mjs';

const read = (repo, path) => readFileSync(join(repo, path), 'utf8');
const source = () => makeRepo({ 'src/a.js': 'export const a = 1;\n', 'test/a.test.js': 'test("one", () => {});\n' });
const WRITTEN = ['noback.json', 'noback.lock.json', '.noback/approvers', '.github/CODEOWNERS', '.github/workflows/noback.yml'];
// Round 8 (NB-47): the lock has no owner line, since a tighter lock weakens nothing; the approvers do.
const OWNED = ['.noback/deviations/x.json', '.noback/approvers', 'noback.json', '.github/workflows/noback.yml'];

test('NB-47 init: mode review by default, with the approvers named by --approver in the list and as code owners', () => {
  const repo = source();
  const { status, stdout } = cli(repo, ['init', '--approver', 'alice', '--approver', 'Bob']);
  assert.equal(status, 0, stdout);
  assert.deepEqual(JSON.parse(read(repo, 'noback.json')).approval, { mode: 'review', approvers: '.noback/approvers' });
  assert.match(read(repo, '.noback/approvers'), /^# Who may approve a step back: one GitHub login per line\.\nalice\nBob\n$/);
  const rules = parseCodeowners(read(repo, '.github/CODEOWNERS'), 'CODEOWNERS');
  for (const path of OWNED) assert.deepEqual(ownersOf(rules, path), ['@alice', '@Bob'], path);
  assert.equal(ownersOf(rules, 'noback.lock.json'), null);
  assert.match(stdout, /^wrote noback\.json, noback\.lock\.json, \.noback\/approvers and \.github\/CODEOWNERS\n/);
  assert.match(stdout, /^A step back needs the approval of @alice or @Bob on the pull request \(mode review\)\.$/m);
});

test('NB-47 init: without --approver the list is empty, nobody can approve yet, and the code owner lines own nothing until filled', () => {
  const repo = source();
  const { status, stdout } = cli(repo, ['init']);
  assert.equal(status, 0, stdout);
  assert.equal(read(repo, '.noback/approvers'), '# Who may approve a step back: one GitHub login per line.\n');
  assert.match(stdout, /^nobody can approve yet: list GitHub logins in \.noback\/approvers and as owners in \.github\/CODEOWNERS, in a change of its own$/m);
  const text = read(repo, '.github/CODEOWNERS');
  assert.match(text, /^# Add the owners at the end of each line: a line without one gives the path to nobody\.$/m);
  const rules = parseCodeowners(text, 'CODEOWNERS');
  for (const path of OWNED) assert.deepEqual(ownersOf(rules, path), [], path);
  assert.equal(cli(repo, ['check']).status, 0, 'the starter passes at once, before the first commit');
});

test('NB-47 init: --record keeps mode record for a try on one machine, and says its records are visible, not approved', () => {
  const repo = source();
  const { status, stdout } = cli(repo, ['init', '--record']);
  assert.equal(status, 0, stdout);
  assert.deepEqual(JSON.parse(read(repo, 'noback.json')).approval, { mode: 'record' });
  assert.equal(existsSync(join(repo, '.noback/approvers')), false);
  assert.match(stdout, /^mode record: anyone who can commit writes a record, and the check shows it as visible, not approved \(noback init --approver <login> asks a person\)$/m);
  const refused = cli(source(), ['init', '--record', '--approver', 'alice']);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /--record and --approver exclude each other/);
});

test('NB-47 init: an existing CODEOWNERS is left as it is, and the lines it misses are printed', () => {
  const repo = makeRepo({ 'src/a.js': 'x\n', 'docs/CODEOWNERS': '/noback.json @carol\n' });
  const { status, stdout } = cli(repo, ['init', '--approver', 'alice']);
  assert.equal(status, 0, stdout);
  assert.equal(read(repo, 'docs/CODEOWNERS'), '/noback.json @carol\n');
  assert.equal(existsSync(join(repo, '.github/CODEOWNERS')), false);
  assert.match(stdout, /^docs\/CODEOWNERS gives no owner to some files of the rules; add these lines to it:\n {2}\/\.noback\/ @alice\n {2}\/\.github\/ @alice$/m);
  assert.doesNotMatch(stdout, /^ {2}\/noback\.lock\.json/m);
  assert.doesNotMatch(stdout, /^ {2}\/noback\.json/m);
});

test('NB-47 init: --github writes the workflow, and the next steps name the branch rule', () => {
  const repo = source();
  const { status, stdout } = cli(repo, ['init', '--approver', 'alice', '--github']);
  assert.equal(status, 0, stdout);
  const workflow = read(repo, '.github/workflows/noback.yml');
  for (const line of [
    /^ {2}pull_request:$/m, /^ {2}pull_request_review:\n {4}types: \[submitted, edited, dismissed\]$/m, /^ {2}push:\n {4}branches: \[main\]$/m, /^ {2}merge_group:$/m,
    /^permissions:\n {2}contents: read\n {2}pull-requests: read$/m, /^concurrency:\n {2}group: noback-\$\{\{ github\.event\.pull_request\.number \|\| github\.ref \}\}$/m,
    /fetch-depth: 0/, /node-version: 22/, /# before any step that runs code of the change\n {6}- name: Get Noback from npm, outside the checkout\n {8}env:\n {10}NOBACK_VERSION: 0\.2\.3$/m, /^ {10}NB_TIGHT: true$/m, /^ {2}noback:$/m,
  ]) assert.match(workflow, line);
  assert.match(stdout, /^wrote noback\.json, noback\.lock\.json, \.noback\/approvers, \.github\/CODEOWNERS and \.github\/workflows\/noback\.yml\n/);
  assert.match(stdout, /^ {2}1\. commit the files written, push them, and open a pull request: the check "noback" runs on it$/m);
  assert.match(stdout, /^ {2}2\. protect the default branch: a pull request with a review from code owners, stale approvals dismissed when new commits are pushed,\n {5}and the status check "noback" must pass$/m);
});

test('NB-47 init: the push branch of the workflow is the branch init runs on', () => {
  const repo = makeRepo({ 'src/a.js': 'x\n' });
  // NB-215: with a branch named main, main is taken; the branch is renamed so that none is left.
  git(repo, 'branch', '-q', '-m', 'trunk');
  assert.equal(cli(repo, ['init', '--github']).status, 0);
  assert.match(read(repo, '.github/workflows/noback.yml'), /^ {2}push:\n {4}branches: \[trunk\]$/m);
});

// Round 14, track Q. 16 Dec 2026, a fresh evaluator: "init run on a non-default branch writes
// `push: branches: [<that branch>]`. It warns, but the file is still wrong."
test('NB-215 init: without origin/HEAD the push branch is main or master where one exists, here or on origin, and only then the branch checked out, with the warning', () => {
  const pushed = (repo) => /^ {2}push:\n {4}branches: \[([^\]]*)\]$/m.exec(read(repo, '.github/workflows/noback.yml'))[1];
  const onFeature = makeRepo({ 'src/a.js': 'x\n' });
  git(onFeature, 'checkout', '-q', '-b', 'feature');
  const taken = cli(onFeature, ['init', '--github']);
  assert.equal(taken.status, 0, taken.stderr);
  assert.equal(pushed(onFeature), 'main');
  assert.doesNotMatch(taken.stdout, /origin\/HEAD is not set/);
  const master = makeRepo({ 'src/a.js': 'x\n' });
  git(master, 'branch', '-q', '-m', 'master');
  git(master, 'checkout', '-q', '-b', 'feature');
  assert.equal(cli(master, ['init', '--github']).status, 0);
  assert.equal(pushed(master), 'master');
  // Only a branch of origin named main: a clone that never checked it out.
  const clone = makeRepo({ 'src/a.js': 'x\n' });
  git(clone, 'branch', '-q', '-m', 'work');
  git(clone, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  assert.equal(cli(clone, ['init', '--github']).status, 0);
  assert.equal(pushed(clone), 'main');
  // origin/HEAD comes first, whatever names exist.
  const named = makeRepo({ 'src/a.js': 'x\n' });
  git(named, 'update-ref', 'refs/remotes/origin/trunk', 'HEAD');
  git(named, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk');
  assert.equal(cli(named, ['init', '--github']).status, 0);
  assert.equal(pushed(named), 'trunk');
  const none = makeRepo({ 'src/a.js': 'x\n' });
  git(none, 'branch', '-q', '-m', 'work');
  const warned = cli(none, ['init', '--github']);
  assert.equal(pushed(none), 'work');
  assert.match(warned.stdout, /^warning: origin\/HEAD is not set, so the workflow checks the pushes to "work", the branch checked out/m);
});

test('NB-47 init: it refuses to overwrite any file it would write, and then writes none', () => {
  for (const existing of ['.noback/approvers', '.github/workflows/noback.yml']) {
    const repo = source();
    write(repo, existing, 'kept\n');
    const { status, stderr } = cli(repo, ['init', '--github']);
    assert.equal(status, 2, existing);
    assert.match(stderr, new RegExp(`${existing.replaceAll('.', '\\.').replaceAll('/', '\\/')} already exists, init will not overwrite it`));
    assert.equal(read(repo, existing), 'kept\n');
    for (const path of WRITTEN.filter((path) => path !== existing)) assert.equal(existsSync(join(repo, path)), false, `${existing}: ${path}`);
  }
});

test('NB-47 init: an invalid login, or a write that fails half way, leaves no file behind', () => {
  const bad = source();
  const refused = cli(bad, ['init', '--approver', '@alice']);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /--approver "@alice" is not a GitHub login \(write it without @\)/);
  assert.equal(existsSync(join(bad, 'noback.json')), false);
  const repo = source();
  mkdirSync(join(repo, '.github'));
  // A file where the folder of the workflow would go: the files before it are written, then this one fails.
  writeFileSync(join(repo, '.github/workflows'), '');
  const failed = cli(repo, ['init', '--github']);
  assert.equal(failed.status, 2);
  for (const path of WRITTEN.slice(0, 4)) assert.equal(existsSync(join(repo, path)), false, path);
});

test('NB-47 init: from init to a pull request, a step back waits for the approver and passes with the approval', () => {
  // Round 16, track Z2: the project checks its JavaScript with TypeScript, since a suppression of a tool it
  // does not run is not counted (NB-339).
  const repo = makeRepo({ 'src/a.js': 'export const a = 1;\n', 'test/a.test.js': 'test("one", () => {});\n', 'tsconfig.json': '{ "compilerOptions": { "checkJs": true } }\n' });
  assert.equal(cli(repo, ['init', '--approver', 'alice', '--github']).status, 0);
  commitAll(repo, 'hold quality with noback');
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'src/a.js', '// @ts-ignore\nexport const a = 1;\n');
  assert.equal(cli(repo, ['deviate', 'suppressions', '--why', 'the vendor ships its types next month']).status, 0);
  const head = commitAll(repo, 'a step back');
  const pending = cli(repo, ['check', '--base', 'main', '--tight'], { env: { CI: 'true' } });
  assert.equal(pending.status, 1, pending.stdout);
  assert.match(pending.stdout, /ask an approver \(@alice\) to approve the pull request at its last commit/);
  const dir = tmp();
  write(dir, 'approvals.json', {
    schema: 'noback.approvals/1', repository: 'owner/repo', pull_request: 1, head_sha: head, merge_commit_sha: null, author: 'dev', commit_logins: ['dev'],
    reviews: [{ login: 'alice', type: 'User', state: 'APPROVED', commit_id: head, submitted_at: '2026-12-15T10:00:00Z' }],
  });
  const approved = cli(repo, ['check', '--base', 'main', '--tight', '--approvals', join(dir, 'approvals.json')], { env: { CI: 'true' } });
  assert.equal(approved.status, 0, approved.stdout);
});
