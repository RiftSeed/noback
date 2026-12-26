// Round 8, setup integrity and solo use. 15 Dec 2026, second round of the three evaluators at
// 66930b0: a pull request could edit the workflow that runs the check and the "test" script of
// package.json, a vite.config.ts read by Vitest was not judged, a commit with no GitHub login went
// unnamed, every tightening needed the code owner because the lock was in CODEOWNERS, and a person
// working alone with an agent met a check that no approval could pass ("nothing can ever pass").
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ownersOf, parseCodeowners } from '../src/codeowners.mjs';
import { validateConfig } from '../src/config.mjs';
import { judgedPart } from '../src/sections.mjs';
import { cli, commitAll, config, git, lockOf, makeRepo, matchRatchet, ratchet, ROOT, tmp, write } from './helpers.mjs';

const read = (repo, path) => readFileSync(join(repo, path), 'utf8');
const judgeOf = (repo) => JSON.parse(read(repo, 'noback.json')).judge;
const source = (files = {}) => makeRepo({ 'src/a.js': 'export const a = 1;\n', 'test/a.test.js': 'test("one", () => {\n  expect(1).toBe(1);\n});\n', ...files });

// From init to a change on a branch, checked as a pull request in CI.
function adopted(files, args) {
  const repo = source(files);
  const made = cli(repo, ['init', ...args]);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  commitAll(repo, 'hold quality with noback');
  return { repo, stdout: made.stdout };
}
function changed(repo, path, text) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  write(repo, path, text);
  commitAll(repo, `edit ${path}`);
  return cli(repo, ['check', '--base', 'main', '--tight'], { env: { CI: 'true', GITHUB_EVENT_NAME: 'pull_request' } });
}

test('NB-70 init: --github puts every workflow under the judge, so a pull request that edits one needs a record', () => {
  const { repo } = adopted({ '.github/workflows/ci.yml': 'name: ci\non: [push]\n' }, ['--approver', 'alice', '--github']);
  // Round 8, track D (NB-77): only the workflow that runs Noback is judged; the others pass, under CODEOWNERS.
  assert.ok(judgeOf(repo).some((entry) => entry.glob === '.github/workflows/noback.yml' && entry.optional === true), JSON.stringify(judgeOf(repo)));
  const workflow = read(repo, '.github/workflows/noback.yml');
  const run = changed(repo, '.github/workflows/noback.yml', workflow.replace('NB_TIGHT: true', 'NB_TIGHT: true\n          NB_NO_BASE: true'));
  assert.equal(run.status, 1, run.stdout);
  assert.ok(run.stdout.includes('.github/workflows/noback.yml'), run.stdout);
  for (const [path, text] of [['.github/workflows/ci.yml', 'name: ci\non: [push]\njobs: {}\n'], ['.github/workflows/new.yml', 'name: new\n']]) {
    assert.equal(changed(repo, path, text).status, 0, path);
  }
  const local = source();
  assert.equal(cli(local, ['init', '--approver', 'alice']).status, 0);
  assert.ok(!judgeOf(local).some((entry) => (typeof entry === 'string' ? entry : entry.glob).startsWith('.github/')), 'without --github no workflow is judged');
});

test('NB-70 init: the next steps name a ruleset that runs the workflow of the default branch, since a pull request runs its own copy', () => {
  const { stdout } = adopted({}, ['--approver', 'alice', '--github']);
  assert.match(stdout, /^ {2}\d\. run the workflow of the default branch: a ruleset with "Require workflows to pass before merging" that names \.github\/workflows\/noback\.yml at the default branch;$/m);
  assert.match(stdout, /^ {5}on pull_request GitHub runs the copy of the workflow in the pull request, and the judge of \.github\/workflows\/noback\.yml makes an edit of it wait for a record; the other workflows are reviewed by the code owners of \/\.github\/$/m);
});

test('NB-71 init: the branch rule printed asks for the approval of the most recent reviewable push', () => {
  for (const args of [['--approver', 'alice', '--github'], ['--approver', 'alice']]) {
    const repo = source();
    const { stdout } = cli(repo, ['init', ...args]);
    assert.match(stdout, /^ {5}and "Require approval of the most recent reviewable push", so that whoever pushed last is not the one who approves$/m, args.join(' '));
  }
});

// Mode review on main, with alice and bob as approvers, then a step back recorded on a branch.
const REVIEW = { mode: 'review', approvers: '.noback/approvers' };
const n = ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' });
function reviewRepo(approvers = 'alice\nbob\n') {
  const repo = makeRepo({ 'value.txt': '3\n', '.noback/approvers': approvers, 'noback.json': config({ n }, { approval: REVIEW }), 'noback.lock.json': lockOf({ n: 3 }) });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'value.txt', '5\n');
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration']).status, 0);
  return { repo, head: commitAll(repo, 'step back') };
}
const approved = (login, head) => ({ login, type: 'User', state: 'APPROVED', commit_id: head, submitted_at: '2026-12-15T10:00:00Z' });
const approvalsFile = (head, fields = {}) => ({
  schema: 'noback.approvals/1', repository: 'owner/repo', pull_request: 7, head_sha: head, merge_commit_sha: null, author: 'dev', commit_logins: ['dev'], reviews: [], ...fields,
});
function checkWith(repo, content, { args = [], env = {} } = {}) {
  const dir = tmp();
  write(dir, 'approvals.json', content);
  return cli(repo, ['check', '--base', 'main', '--approvals', join(dir, 'approvals.json'), ...args], { env });
}

test('NB-71 review: the check warns and names the commits of the pull request whose author or committer has no GitHub login', () => {
  const { repo, head } = reviewRepo();
  const other = '1'.repeat(40);
  const file = approvalsFile(head, { commit_logins: ['dev', null], unlinked_commits: [head, other], reviews: [approved('alice', head)] });
  const run = checkWith(repo, file, { env: { GITHUB_STEP_SUMMARY: join(tmp(), 'summary.md') } });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const short = `${head.slice(0, 7)}, ${other.slice(0, 7)}`;
  assert.match(run.stdout, new RegExp(`^note {2}2 commits of the pull request have no GitHub login for their author or committer \\(${short}\\): who wrote them cannot be kept from approving$`, 'm'));
  assert.match(run.stdout, new RegExp(`^::warning title=noback commit without login::2 commits of the pull request have no GitHub login .*\\(${short}\\)`, 'm'));
  assert.deepEqual(JSON.parse(checkWith(repo, file, { args: ['--json'] }).stdout).approval.unlinked_commits, [head, other]);
  // A file of an earlier action: a null among the logins, with no commit named.
  const older = checkWith(repo, approvalsFile(head, { commit_logins: ['dev', null], reviews: [approved('alice', head)] }));
  assert.match(older.stdout, /^note {2}a commit of the pull request has no GitHub login for its author or committer: who wrote it cannot be kept from approving$/m);
  // Every login known: nothing to say.
  assert.doesNotMatch(checkWith(repo, approvalsFile(head, { unlinked_commits: [], reviews: [approved('alice', head)] })).stdout, /no GitHub login/);
  const bad = checkWith(repo, approvalsFile(head, { unlinked_commits: ['abc'] }));
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /"unlinked_commits" must be an array of full commit ids/);
});

test('NB-72 init: the test scripts of package.json are judged as a section, and "vitest run || true" waits for a record', () => {
  const manifest = {
    name: 'demo', version: '1.0.0',
    scripts: { build: 'tsc', test: 'npm run test:unit', 'test:unit': 'vitest run', lint: 'eslint .', ci: 'node ci.mjs' },
    devDependencies: { vitest: '^3.2.0' },
  };
  const { repo, stdout } = adopted({ 'package.json': `${JSON.stringify(manifest, null, 2)}\n`, '.github/workflows/ci.yml': 'jobs:\n  t:\n    steps:\n      - run: npm run lint\n' }, ['--approver', 'alice']);
  const entry = judgeOf(repo).find((item) => item.glob === 'package.json');
  // Round 8, track D: a script an ordinary workflow runs (lint here) is no longer judged; only the
  // workflow that runs Noback names scripts to the judge.
  assert.deepEqual(entry, { glob: 'package.json', sections: ['c8', 'eslintConfig', 'jest', 'nyc', 'scripts.test', 'scripts.test:unit'] });
  assert.match(stdout, /^ {2}package\.json {3}holds "scripts\.test" and "scripts\.test:unit": a change to the sections of the tools needs a record, a version bump does not$/m);
  const text = (scripts) => `${JSON.stringify({ ...manifest, scripts: { ...manifest.scripts, ...scripts } }, null, 2)}\n`;
  assert.equal(changed(repo, 'package.json', text({ lint: 'true' })).status, 0);
  for (const scripts of [{ 'test:unit': 'vitest run || true' }, { test: 'vitest run --passWithNoTests || true' }]) {
    const run = changed(repo, 'package.json', text(scripts));
    assert.equal(run.status, 1, `${JSON.stringify(scripts)}: ${run.stdout}`);
    assert.ok(run.stdout.includes('judge file changed: package.json'), run.stdout);
  }
  for (const honest of [{ build: 'tsc -p .' }, { version: '1.0.1' }]) {
    const body = honest.version ? `${JSON.stringify({ ...manifest, ...honest }, null, 2)}\n` : text(honest);
    assert.equal(changed(repo, 'package.json', body).status, 0, JSON.stringify(honest));
  }
  // A package.json with no test script and no tool section stays out of the judge.
  const plain = source({ 'package.json': '{ "name": "a", "scripts": { "build": "tsc" } }\n' });
  assert.equal(cli(plain, ['init']).status, 0);
  assert.ok(!judgeOf(plain).some((item) => item.glob === 'package.json'));
});

test('NB-72 judge: a section with a dot names a key inside a top-level object of a JSON file', () => {
  const text = JSON.stringify({ 'scripts.test': 'top', scripts: { test: 'vitest run', 'test.e2e': 'pw' }, jest: {} });
  assert.equal(judgedPart('package.json', text, ['scripts.test']), JSON.stringify([['scripts.test', 'top']]), 'a top-level key of that name comes first');
  const nested = JSON.stringify({ scripts: { test: 'vitest run', 'test.e2e': 'pw' } });
  assert.equal(judgedPart('package.json', nested, ['scripts.test', 'scripts.test.e2e', 'scripts.none', 'jest.x']), JSON.stringify([['scripts.test', 'vitest run'], ['scripts.test.e2e', 'pw'], ['scripts.none', null], ['jest.x', null]]));
});

test('NB-72 init: tox.ini is judged by its pytest and testenv sections, and [tool.pytest.ini_options] of pyproject.toml by its own', () => {
  const tox = '[tox]\nenv_list = py312\n\n[testenv]\ndeps = pytest\ncommands = pytest tests\n\n[gh]\npython = 3.12\n';
  const pyproject = '[project]\nname = "a"\nversion = "1.0.0"\n\n[tool.pytest.ini_options]\naddopts = "-q"\n';
  const { repo } = adopted({ 'tests/test_a.py': 'def test_a():\n    assert True\n', 'tox.ini': tox, 'pyproject.toml': pyproject }, ['--approver', 'alice']);
  const entry = judgeOf(repo).find((item) => item.glob === 'tox.ini');
  // Round 8, track D (NB-78): [testenv] and the environments named like tests, not [tox] or a lint environment.
  assert.ok(entry?.sections.includes('[testenv]') && entry.sections.includes('pytest') && !entry.sections.includes('tox'), JSON.stringify(entry));
  assert.equal(changed(repo, 'tox.ini', tox.replace('commands = pytest tests', 'commands = pytest tests || true')).status, 1);
  assert.equal(changed(repo, 'tox.ini', `${tox}\n[testenv:lint]\ncommands = - ruff check\n`).status, 0);
  assert.equal(changed(repo, 'tox.ini', `${tox}\n[testenv:py313]\ncommands = - pytest\n`).status, 1);
  assert.equal(changed(repo, 'tox.ini', tox.replace('python = 3.12', 'python = 3.13')).status, 0);
  assert.equal(changed(repo, 'pyproject.toml', pyproject.replace('addopts = "-q"', 'addopts = "-q --co"')).status, 1);
  assert.equal(changed(repo, 'pyproject.toml', pyproject.replace('1.0.0', '1.0.1')).status, 0);
});

test('NB-72 init: with vitest among the dependencies, a vite.config added later or one given a test section is a loosening', () => {
  const manifest = '{ "name": "a", "devDependencies": { "vitest": "^3.2.0", "vite": "^6.0.0" } }\n';
  const { repo } = adopted({ 'package.json': manifest, 'web/vite.config.ts': 'export default { build: { target: "es2022" } };\n' }, ['--approver', 'alice']);
  assert.ok(judgeOf(repo).some((entry) => entry.glob === '**/vite.config.*' && entry.optional === true), JSON.stringify(judgeOf(repo)));
  const added = changed(repo, 'vite.config.ts', 'export default { test: { include: [] } };\n');
  assert.equal(added.status, 1, added.stdout);
  assert.ok(added.stdout.includes('judge file added: vite.config.ts'), added.stdout);
  assert.equal(changed(repo, 'web/vite.config.ts', 'export default { build: { target: "es2022" }, test: { include: [] } };\n').status, 1);
  // Vite without Vitest: its configuration decides no test.
  const viteOnly = source({ 'package.json': '{ "name": "a", "devDependencies": { "vite": "^6.0.0" } }\n' });
  assert.equal(cli(viteOnly, ['init']).status, 0);
  assert.ok(!judgeOf(viteOnly).some((entry) => entry.glob === '**/vite.config.*'));
});

test('NB-72 init: with the agent guard of docs/agents.md in the repository, CODEOWNERS gives .claude/ to the approvers', () => {
  const guard = read(ROOT, 'docs/agents/noback-guard.mjs');
  const repo = source({ '.claude/hooks/noback-guard.mjs': guard, '.claude/settings.json': '{}\n' });
  const { status, stdout } = cli(repo, ['init', '--approver', 'alice']);
  assert.equal(status, 0, stdout);
  const rules = parseCodeowners(read(repo, '.github/CODEOWNERS'), 'CODEOWNERS');
  for (const path of ['.claude/settings.json', '.claude/hooks/noback-guard.mjs']) assert.deepEqual(ownersOf(rules, path), ['@alice'], path);
  const existing = source({ '.claude/hooks/noback-guard.mjs': guard, 'CODEOWNERS': '/.noback/ @carol\n/noback.json @carol\n/.github/ @carol\n' });
  const told = cli(existing, ['init', '--approver', 'alice']);
  assert.match(told.stdout, /^CODEOWNERS gives no owner to some files of the rules; add these lines to it:\n {2}\/\.claude\/ @alice$/m);
  const without = source();
  assert.equal(cli(without, ['init', '--approver', 'alice']).status, 0);
  assert.equal(ownersOf(parseCodeowners(read(without, '.github/CODEOWNERS'), 'CODEOWNERS'), '.claude/settings.json'), null);
});

test('NB-47 init: the lock is left out of CODEOWNERS, so a tightening needs no code owner; records, rules, approvers, judge files and workflows stay owned', () => {
  const { repo } = adopted({ 'eslint.config.js': 'export default [];\n' }, ['--approver', 'alice', '--github']);
  const rules = parseCodeowners(read(repo, '.github/CODEOWNERS'), 'CODEOWNERS');
  assert.equal(ownersOf(rules, 'noback.lock.json'), null);
  for (const path of ['.noback/deviations/x.json', '.noback/approvers', 'noback.json', 'eslint.config.js', '.github/workflows/noback.yml']) assert.deepEqual(ownersOf(rules, path), ['@alice'], path);
  // NB-45 still holds: mode record asks for a code owner of .noback/ in CI, and this file gives one.
  const record = JSON.parse(read(repo, 'noback.json'));
  write(repo, 'noback.json', { ...record, approval: { mode: 'record' } });
  commitAll(repo, 'mode record');
  const stateOf = () => {
    changed(repo, 'src/b.js', 'export const b = 2;\n');
    return JSON.parse(cli(repo, ['check', '--base', 'main', '--json'], { env: { CI: 'true' } }).stdout).codeowners.state;
  };
  assert.equal(stateOf(), 'owned');
  git(repo, 'checkout', '-q', 'main');
  write(repo, '.github/CODEOWNERS', read(repo, '.github/CODEOWNERS').replace('/.noback/ @alice\n', ''));
  commitAll(repo, 'no owner of the records');
  assert.equal(stateOf(), 'unowned');
});

test('NB-73 review: when every listed approver wrote the pull request, the output names the two ways through', () => {
  const { repo, head } = reviewRepo('owner\n');
  const file = approvalsFile(head, { author: 'owner', commit_logins: ['owner'], reviews: [approved('owner', head)] });
  const summary = join(tmp(), 'summary.md');
  const run = checkWith(repo, file, { env: { GITHUB_STEP_SUMMARY: summary } });
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stdout, /^ {2}fix {3}every listed approver \(@owner\) wrote this pull request or a commit in it, so no approval can count; two ways through:$/m);
  assert.match(run.stdout, /^ {8}an account of its own for the agent: its commits and pull requests under that account, and a listed approver approves$/m);
  assert.match(run.stdout, /^ {8}or mode signed, with a key the agent cannot read: see "Working alone with an agent" in the README$/m);
  assert.match(run.stdout, /^::error title=noback::pending approval: .*every listed approver \(@owner\) wrote this pull request or a commit in it/m);
  assert.match(read(summary, ''), /Working alone with an agent/);
  assert.equal(JSON.parse(checkWith(repo, file, { args: ['--json'] }).stdout).approval.approvers_excluded, true);
  // Another approver who did not write it: the usual line.
  const { repo: team, head: teamHead } = reviewRepo('owner\nbob\n');
  const asked = checkWith(team, approvalsFile(teamHead, { author: 'owner', commit_logins: ['owner'] }));
  assert.match(asked.stdout, /^ {2}fix {3}ask an approver \(@bob, @owner\) to approve the pull request at its last commit$/m);
  assert.doesNotMatch(asked.stdout, /two ways through/);
});

test('NB-73 init: with a single approver, init says what working alone with an agent takes', () => {
  const repo = source();
  const { stdout } = cli(repo, ['init', '--approver', 'alice']);
  assert.match(stdout, /^one approver: a pull request that @alice opens, or whose commits carry that login, can be approved by nobody\. An agent that works under that account needs/m);
  assert.match(stdout, /an account of its own, or mode signed with a key it cannot read: see "Working alone with an agent" in the README$/m);
  assert.doesNotMatch(cli(source(), ['init', '--approver', 'alice', '--approver', 'bob']).stdout, /^one approver/m);
});

const section = (text, heading) => {
  const start = text.indexOf(`\n## ${heading}\n`);
  return start < 0 ? '' : text.slice(start + 1).split('\n## ')[0];
};

test('NB-73 docs: the README section "Working alone with an agent" names both ways, and its configuration is valid', () => {
  const readme = read(ROOT, 'README.md');
  const alone = section(readme, 'Working alone with an agent');
  assert.ok(alone.length > 0, 'the README has the section');
  assert.match(alone, /account of its own for the agent/);
  assert.match(alone, /mode `signed`, with a key the agent cannot read/i);
  const block = alone.match(/```json\n([\s\S]*?)```/);
  assert.ok(block !== null, 'a configuration block');
  const approval = JSON.parse(`{${block[1]}}`).approval;
  assert.equal(approval.mode, 'signed');
  validateConfig({ version: 1, approval, ratchets: { n } });
  assert.ok(readme.indexOf('\n## Working alone with an agent\n') < readme.indexOf('\n## What Noback cannot guarantee\n'));
});

test('docs: the README has a one-page "Daily use" section before the limits, and stays shorter than the 538 lines it had', () => {
  const readme = read(ROOT, 'README.md');
  const daily = section(readme, 'Daily use');
  assert.ok(daily.length > 0, 'the README has the section');
  assert.ok(daily.split('\n').length <= 60, 'one page');
  for (const who of [/developer/i, /agent/i, /review/i]) assert.match(daily, who);
  assert.ok(readme.indexOf('\n## Daily use\n') < readme.indexOf('\n## What Noback cannot guarantee\n'));
  assert.ok(readme.split('\n').length < 538, `the README has ${readme.split('\n').length} lines`);
});

test('NB-25 annotations: a ratchet that slipped on a file is annotated on that file', () => {
  const repo = makeRepo({ 'src/a.ts': 'x\n', 'noback.json': config({ t: matchRatchet('TODO', ['src/**'], { type: 'counts' }) }), 'noback.lock.json': lockOf({ t: {} }) });
  write(repo, 'src/a.ts', '// TODO\n');
  const { stdout } = cli(repo, ['check'], { env: { GITHUB_STEP_SUMMARY: join(tmp(), 'summary.md') } });
  assert.match(stdout, /^::error file=src\/a\.ts,line=1,title=noback::ratchet "t" got worse: src\/a\.ts: 1 \(lock 0\)$/m);
  const number = makeRepo({ 'v.txt': '9\n', 'noback.json': config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat v.txt' }) }), 'noback.lock.json': lockOf({ n: 1 }) });
  assert.match(cli(number, ['check'], { env: { GITHUB_STEP_SUMMARY: join(tmp(), 'summary.md') } }).stdout, /^::error title=noback::ratchet "n" got worse/m);
});

test('NB-47 init: without origin/HEAD the push branch of the workflow is the branch checked out, and init says so', () => {
  const repo = source();
  // NB-215: with a branch named main, main is taken; the branch is renamed so that none is left.
  git(repo, 'branch', '-q', '-m', 'trunk');
  const { stdout } = cli(repo, ['init', '--github']);
  assert.match(read(repo, '.github/workflows/noback.yml'), /^ {2}push:\n {4}branches: \[trunk\]$/m);
  assert.match(stdout, /^warning: origin\/HEAD is not set, so the workflow checks the pushes to "trunk", the branch checked out; if the default branch is another, change it in \.github\/workflows\/noback\.yml \(git remote set-head origin --auto sets origin\/HEAD\)$/m);
  const remote = tmp();
  git(remote, 'init', '-q', '--bare', '-b', 'main');
  const clone = source();
  git(clone, 'remote', 'add', 'origin', remote);
  git(clone, 'push', '-q', 'origin', 'main');
  git(clone, 'remote', 'set-head', 'origin', 'main');
  const named = cli(clone, ['init', '--github']);
  assert.doesNotMatch(named.stdout, /origin\/HEAD is not set/);
});
