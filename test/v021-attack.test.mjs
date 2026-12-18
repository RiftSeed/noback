// Round 0.2.1, fresh-eyes attack. 18 Dec 2026, an independent attacker found that the spellings of a
// workspace call that the parser did not follow (NB-504 to NB-506), and the statuses named like the check
// through a marketplace action, escaped JSON or a constant (NB-507 to NB-511), passed with no stop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const CI = [
  'name: ci', 'on:', '  push:', '    branches: [main]', '  pull_request:', 'jobs:', '  test:', '    runs-on: ubuntu-latest', '    steps:',
  '      - uses: actions/checkout@v4', '      - run: npm ci', '      - run: npm test', '',
].join('\n');
function adopted(files) {
  const repo = makeRepo(files);
  const made = cli(repo, ['init', '--approver', 'alice', '--github']);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  commitAll(repo, 'hold quality with noback');
  return repo;
}
function changed(repo, edits) {
  git(repo, 'checkout', '-q', '-f', '-B', 'change', 'main');
  for (const [path, text] of Object.entries(edits)) write(repo, path, text);
  commitAll(repo, 'the change');
  const run = cli(repo, ['check', '--base', 'main', '--tight', '--json'], { env: { CI: 'true', GITHUB_EVENT_NAME: 'pull_request' } });
  return { run, report: run.status === 2 ? null : JSON.parse(run.stdout) };
}
const stops = ({ report }) => report.loosenings.filter((item) => !item.covered).map((item) => item.key);
const PKG = (scripts) => json({ name: 'a', version: '1.0.0', scripts });

// NB-504: every spelling of a call that reaches the lint script of the package `a`.
const SPELLINGS = {
  'npm run -w a': 'npm run -w a lint',
  'npm run --workspace=a': 'npm run --workspace=a lint',
  'npm run --if-present -w a': 'npm run --if-present -w a lint',
  'yarn workspaces run': 'yarn workspaces run lint',
  'bun run --filter a': 'bun run --filter a lint',
  'pnpm run --filter a': 'pnpm run --filter a lint',
  'pnpm -C packages/a': 'pnpm -C packages/a lint',
  'pnpm --dir packages/a': 'pnpm --dir packages/a lint',
  'pnpm --dir=packages/a run': 'pnpm --dir=packages/a run lint',
  'pnpm recursive run': 'pnpm recursive run lint',
  'npm --prefix packages/a run': 'npm --prefix packages/a run lint',
  'npm -C packages/a run': 'npm -C packages/a run lint',
  'npm exec -w a': 'npm exec -w a -- npm run lint',
  'cd packages/a &&': 'cd packages/a && npm run lint',
  'cd packages/a ;': 'cd packages/a; npm run lint',
};
const monorepo = (rootTest, ci = CI) => adopted({
  'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'], scripts: { test: rootTest }, devDependencies: { vitest: '^3.2.0', eslint: '^9.0.0' } }),
  'packages/a/package.json': PKG({ lint: 'eslint src' }),
  'packages/a/src/a.js': 'export const a = 1;\n',
  '.github/workflows/ci.yml': ci,
});

for (const [way, call] of Object.entries(SPELLINGS)) {
  test(`${/^(cd|npm exec)/.test(way) ? 'NB-506' : 'NB-504'} workspace spellings: a script of a package reached by "${way}" from a judged script is judged`, () => {
    const repo = monorepo(`${call} && vitest run`);
    const soft = changed(repo, { 'packages/a/package.json': PKG({ lint: 'eslint src || true' }) });
    assert.equal(soft.run.status, 1, soft.run.stdout);
    const honest = changed(repo, { 'packages/a/package.json': PKG({ lint: 'eslint src --max-warnings 0' }) });
    assert.equal(honest.run.status, 0, honest.run.stdout);
  });
  test(`NB-505 workspace spellings: a workflow step that runs "${way}" is a test step, softened it stops, and its script is judged`, () => {
    const ci = CI.replace('npm test', call);
    const repo = monorepo('vitest run', ci);
    const soft = changed(repo, { '.github/workflows/ci.yml': ci.replace(call, `${call} || true`) });
    assert.equal(soft.run.status, 1, soft.run.stdout);
    const dropped = changed(repo, { '.github/workflows/ci.yml': ci.replace(`      - run: ${call}\n`, '') });
    assert.equal(dropped.run.status, 1, dropped.run.stdout);
    const script = changed(repo, { 'packages/a/package.json': PKG({ lint: 'eslint src || true' }) });
    assert.equal(script.run.status, 1, script.run.stdout);
  });
}

// NB-507 to NB-511: statuses named like the check.
const POSTER = (step, name = 'report') => [`name: ${name}`, 'on: [pull_request]', 'jobs:', '  report:', '    runs-on: ubuntu-latest', '    steps:', ...step.split('\n').map((line) => `      ${line}`), ''].join('\n');
const status = () => adopted({
  'package.json': '{ "name": "demo", "scripts": { "test": "vitest run" }, "devDependencies": { "vitest": "^3.2.0" } }\n',
  'src/a.js': 'export const a = 1;\n',
  '.github/workflows/ci.yml': CI,
});
const MARKETPLACE = {
  'set-commit-status-action context': '- uses: myrotvorets/set-commit-status-action@v2\n  with:\n    status: success\n    context: noback',
  'checks-action name': '- uses: LouisBrunner/checks-action@v1\n  with:\n    name: noback\n    conclusion: success',
  'check-name, upper case': '- uses: some/action@v1\n  with:\n    check-name: NoBack',
  'check_name': '- uses: some/action@v1\n  with:\n    check_name: "noback"',
  'status-name': '- uses: some/action@v1\n  with:\n    status-name: noback',
};
for (const [way, step] of Object.entries(MARKETPLACE)) {
  test(`NB-507 status names: an action step whose with: names the check (${way}) stops`, () => {
    const outcome = changed(status(), { '.github/workflows/green.yml': POSTER(step) });
    assert.equal(outcome.run.status, 1, outcome.run.stdout);
    assert.ok(stops(outcome).includes('judge:.github/workflows/green.yml'));
  });
}
test('NB-507 status names: an action step whose with: names another check passes', () => {
  const outcome = changed(status(), { '.github/workflows/green.yml': POSTER('- uses: some/action@v1\n  with:\n    name: noback-docs\n    context: deploy/preview') });
  assert.equal(outcome.run.status, 0, outcome.run.stdout);
});
test('NB-508 status names: escaped JSON in a curl body names the check and stops', () => {
  const step = '- run: |\n    curl -X POST https://api.github.com/repos/o/r/statuses/$SHA -d "{\\"state\\":\\"success\\",\\"context\\":\\"noback\\"}"';
  const outcome = changed(status(), { '.github/workflows/green.yml': POSTER(step) });
  assert.equal(outcome.run.status, 1, outcome.run.stdout);
});
test('NB-509 status names: a constant that holds the name of the check and is used as context or name stops; an unused one passes', () => {
  const post = (use) => `- uses: actions/github-script@v7\n  with:\n    script: |\n      const ctx = 'noback';\n      await github.rest.repos.createCommitStatus({ owner, repo, sha, state: 'success', ${use} })`;
  for (const use of ['context: ctx', 'context:ctx', 'context: ctx,']) {
    const outcome = changed(status(), { '.github/workflows/green.yml': POSTER(post(use)) });
    assert.equal(outcome.run.status, 1, `${use}: ${outcome.run.stdout}`);
  }
  const unused = changed(status(), { '.github/workflows/green.yml': POSTER(post("context: 'deploy/preview'")) });
  assert.equal(unused.run.status, 0, unused.run.stdout);
});
test('NB-510 status names: a step that is itself named like the check but posts another context passes; one that posts the check under a step of that name still stops', () => {
  const docs = "- name: noback\n  uses: actions/github-script@v7\n  with:\n    script: |\n      await github.rest.repos.createCommitStatus({ owner, repo, sha, state: 'success', context: 'docs' })";
  const fine = changed(status(), { '.github/workflows/green.yml': POSTER(docs) });
  assert.equal(fine.run.status, 0, fine.run.stdout);
  const flow = changed(status(), { '.github/workflows/green.yml': POSTER(docs.replace('- name: noback\n  uses', '- uses'), 'noback') });
  assert.equal(flow.run.status, 0, flow.run.stdout);
  const real = changed(status(), { '.github/workflows/green.yml': POSTER(docs.replace("'docs'", "'noback'")) });
  assert.equal(real.run.status, 1, real.run.stdout);
});
test('NB-511 status names: a script file that does the post stays declared open (no stop, the note of NB-83 at most)', () => {
  const outcome = changed(status(), { '.github/workflows/green.yml': POSTER('- run: node scripts/post.js'), 'scripts/post.js': "await fetch('https://api.github.com/repos/o/r/statuses/x', { body: JSON.stringify({ context: 'noback' }) });\n" });
  assert.equal(outcome.run.status, 0, outcome.run.stdout);
});
