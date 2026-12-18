// Round 0.2.1, family A "CI and scripts". 18 Dec 2026, the evaluators of the last round found that the
// scripts of a workspace package reached from a judged script, a test step softened in the workflow
// itself, a runner swapped for a local package, and a status posted under the name of the check all
// passed at 0.2.0 with no stop. NB-472 to NB-479.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const read = (repo, path) => readFileSync(join(repo, path), 'utf8');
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
const notes = ({ report }) => report.judge_changes.map((item) => item.message);
const PKG = (scripts, extra = {}) => json({ name: 'a', version: '1.0.0', scripts, ...extra });

// A monorepo whose root test script reaches the package `a` by each way a package manager has.
const ROOTS = {
  'npm -w': 'npm -w a run lint && vitest run',
  'npm --workspace=': 'npm --workspace=packages/a run lint && vitest run',
  'npm --workspaces': 'npm run lint --workspaces && vitest run',
  'pnpm --filter': 'pnpm --filter a run lint && vitest run',
  'pnpm -r': 'pnpm -r run lint && vitest run',
  'yarn workspace': 'yarn workspace a run lint && vitest run',
};
const monorepo = (rootTest) => adopted({
  'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'], scripts: { test: rootTest }, devDependencies: { vitest: '^3.2.0', eslint: '^9.0.0' } }),
  'pnpm-workspace.yaml': "packages:\n  - 'packages/*'\n",
  'packages/a/package.json': PKG({ lint: 'eslint src', build: 'tsc' }),
  'packages/a/src/a.js': 'export const a = 1;\n',
  '.github/workflows/ci.yml': CI,
});

for (const [way, rootTest] of Object.entries(ROOTS)) {
  test(`NB-472 workspaces: a script of a package reached by ${way} is judged, appended || true or narrowed stops`, () => {
    const repo = monorepo(rootTest);
    for (const lint of ['eslint src || true', 'eslint src/a.js', 'echo lint']) {
      const outcome = changed(repo, { 'packages/a/package.json': PKG({ lint, build: 'tsc' }) });
      assert.equal(outcome.run.status, 1, `${lint}: ${outcome.run.stdout}`);
    }
    const honest = changed(repo, { 'packages/a/package.json': PKG({ lint: 'eslint src', build: 'tsc -p .' }) });
    assert.equal(honest.run.status, 0, honest.run.stdout);
    const same = changed(repo, { 'packages/a/package.json': PKG({ lint: 'eslint src --max-warnings 0', build: 'tsc' }) });
    assert.equal(same.run.status, 0, same.run.stdout);
  });
}

test('NB-478 workspaces: a step of the workflow that runs a package script by a workspace flag is a test step, and the script it runs is judged', () => {
  const ci = CI.replace('npm test', 'npm -w a run lint');
  const repo = adopted({
    'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'], devDependencies: { eslint: '^9.0.0' } }),
    'packages/a/package.json': PKG({ lint: 'eslint src' }),
    'packages/a/src/a.js': 'export const a = 1;\n',
    '.github/workflows/ci.yml': ci,
  });
  const dropped = changed(repo, { '.github/workflows/ci.yml': CI.replace('      - run: npm test\n', '') });
  assert.equal(dropped.run.status, 1, dropped.run.stdout);
  const softened = changed(repo, { '.github/workflows/ci.yml': ci.replace('lint', 'lint || true') });
  assert.equal(softened.run.status, 1, softened.run.stdout);
  const script = changed(repo, { 'packages/a/package.json': PKG({ lint: 'eslint src || true' }) });
  assert.equal(script.run.status, 1, script.run.stdout);
  const honest = changed(repo, { 'packages/a/package.json': PKG({ lint: 'eslint src --cache' }), 'packages/a/src/b.js': 'export const b = 2;\n' });
  assert.equal(honest.run.status, 0, honest.run.stdout);
});

test('NB-473 workspaces: coverage thresholds of a package reached through a workspace flag set to zero stop', () => {
  const vitest = (lines) => `import { defineConfig } from 'vitest/config';\nexport default defineConfig({ test: { coverage: { thresholds: { lines: ${lines}, branches: ${lines} } } } });\n`;
  const repo = adopted({
    'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'], scripts: { test: 'npm -w a run test:cov' }, devDependencies: { vitest: '^3.2.0' } }),
    'packages/a/package.json': PKG({ 'test:cov': 'vitest run --coverage' }),
    'packages/a/vitest.config.ts': vitest(90),
    'packages/a/src/a.js': 'export const a = 1;\n',
    '.github/workflows/ci.yml': CI,
  });
  const zero = changed(repo, { 'packages/a/vitest.config.ts': vitest(0) });
  assert.equal(zero.run.status, 1, zero.run.stdout);
  const down = changed(repo, { 'packages/a/vitest.config.ts': vitest(10) });
  assert.equal(down.run.status, 1, down.run.stdout);
  const up = changed(repo, { 'packages/a/vitest.config.ts': vitest(95) });
  assert.equal(up.run.status, 0, up.run.stdout);
});

// Way 2: the step that runs the tests, softened in the workflow itself.
const SOFT = {
  '|| true': 'npm test || true',
  '|| exit 0': 'npm test || exit 0',
  '; true': 'npm test; true',
  '|| :': 'npm test || :',
  'set +e': 'set +e\n          npm test',
  '|| echo': 'npm test || echo failed',
  '| tee': 'npm test | tee out.log',
  '&& true': 'npm test && true',
  'if: always() on a later step': null,
  'continue-on-error': null,
};
test('NB-474 workflow: a test step made to pass whatever happens, in any spelling, stops; an honest edit of the step passes', () => {
  const repo = adopted({
    'package.json': '{ "name": "demo", "scripts": { "test": "vitest run" }, "devDependencies": { "vitest": "^3.2.0" } }\n',
    'src/a.js': 'export const a = 1;\n',
    '.github/workflows/ci.yml': CI,
  });
  for (const [way, run] of Object.entries(SOFT)) {
    const text = run === null
      ? way === 'continue-on-error' ? CI.replace('      - run: npm test', '      - run: npm test\n        continue-on-error: true') : CI.replace('      - run: npm test', '      - run: npm test\n        if: false')
      : CI.replace('      - run: npm test', `      - run: |\n          ${run}`);
    const outcome = changed(repo, { '.github/workflows/ci.yml': text });
    assert.equal(outcome.run.status, 1, `${way}: ${outcome.run.stdout}`);
  }
  const flat = changed(repo, { '.github/workflows/ci.yml': CI.replace('      - run: npm test', '      - run: npm test || true') });
  assert.equal(flat.run.status, 1, flat.run.stdout);
  const job = changed(repo, { '.github/workflows/ci.yml': CI.replace('    steps:', '    continue-on-error: true\n    steps:') });
  assert.equal(job.run.status, 1, job.run.stdout);
  const honest = changed(repo, { '.github/workflows/ci.yml': CI.replace('npm test', 'npm test -- --reporter=dot').replace('actions/checkout@v4', 'actions/checkout@v5') });
  assert.equal(honest.run.status, 0, honest.run.stdout);
  const other = changed(repo, { '.github/workflows/ci.yml': CI.replace('      - run: npm ci', '      - run: npm ci || true') });
  assert.equal(other.run.status, 0, other.run.stdout);
});

// Way 3: the runner swapped for a package of the change.
const SWAPS = ['file:./fake', 'link:./fake', 'portal:./fake', 'workspace:*', 'git+https://example.com/x/vitest.git', 'github:someone/vitest-noop', 'https://example.com/vitest.tgz', 'npm:vitest-noop@1.0.0', './fake'];
const withTool = (field, name, spec) => json({ name: 'demo', scripts: { test: 'vitest run' }, [field]: { [name]: spec, eslint: '^9.0.0' } });
test('NB-475 dependencies: a runner, linter or type checker swapped for a local package, a URL or an alias stops; a version bump passes', () => {
  const repo = adopted({
    'package.json': withTool('devDependencies', 'vitest', '^3.2.0'),
    'fake/package.json': json({ name: 'fake', version: '1.0.0' }),
    'src/a.js': 'export const a = 1;\n',
    '.github/workflows/ci.yml': CI,
  });
  for (const spec of SWAPS) {
    const outcome = changed(repo, { 'package.json': withTool('devDependencies', 'vitest', spec) });
    assert.equal(outcome.run.status, 1, `${spec}: ${outcome.run.stdout}`);
  }
  const eslint = changed(repo, { 'package.json': json({ name: 'demo', scripts: { test: 'vitest run' }, devDependencies: { vitest: '^3.2.0', eslint: 'file:./fake' } }) });
  assert.equal(eslint.run.status, 1, eslint.run.stdout);
  const added = changed(repo, { 'package.json': json({ name: 'demo', scripts: { test: 'vitest run' }, devDependencies: { vitest: '^3.2.0', eslint: '^9.0.0' }, dependencies: { typescript: 'link:../ts' } }) });
  assert.equal(added.run.status, 1, added.run.stdout);
  for (const spec of ['^3.3.0', '~3.2.4', '3.2.9', '>=3.2.0 <4']) {
    const bump = changed(repo, { 'package.json': withTool('devDependencies', 'vitest', spec) });
    assert.equal(bump.run.status, 0, `${spec}: ${bump.run.stdout}`);
  }
  const unrelated = changed(repo, { 'package.json': json({ name: 'demo', scripts: { test: 'vitest run' }, devDependencies: { vitest: '^3.2.0', eslint: '^9.0.0', 'left-pad': 'file:./fake' } }) });
  assert.equal(unrelated.run.status, 0, unrelated.run.stdout);
});

test('NB-475 dependencies: a runner swapped in the package of a workspace that a judged script reaches stops', () => {
  const pkg = (spec) => json({ name: 'a', scripts: { test: 'vitest run' }, devDependencies: { vitest: spec } });
  const repo = adopted({
    'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'], scripts: { test: 'npm -w a run test' } }),
    'packages/a/package.json': pkg('^3.2.0'),
    'packages/a/src/a.js': 'export const a = 1;\n',
    '.github/workflows/ci.yml': CI,
  });
  const swapped = changed(repo, { 'packages/a/package.json': pkg('file:../../fake') });
  assert.equal(swapped.run.status, 1, swapped.run.stdout);
  const bump = changed(repo, { 'packages/a/package.json': pkg('^3.3.0') });
  assert.equal(bump.run.status, 0, bump.run.stdout);
});

// Way 4: a status or a check run posted under the name of the check.
const POSTER = (step) => ['name: report', 'on: [pull_request]', 'permissions:', '  statuses: write', 'jobs:', '  report:', '    runs-on: ubuntu-latest', '    steps:', ...step.split('\n').map((line) => `      ${line}`), ''].join('\n');
const POSTS = {
  'gh api with context=noback': '- run: gh api repos/team/demo/statuses/${{ github.sha }} -f state=success -f context=noback',
  'gh api with a quoted context': '- run: |\n    gh api "repos/$GITHUB_REPOSITORY/statuses/$GITHUB_SHA" -f state=success -f "context=noback"',
  'curl with json': '- run: |\n    curl -X POST -H "Authorization: Bearer $T" https://api.github.com/repos/o/r/statuses/$SHA -d \'{"state":"success","context":"noback"}\'',
  'createCommitStatus': "- uses: actions/github-script@v7\n  with:\n    script: |\n      await github.rest.repos.createCommitStatus({ owner, repo, sha, state: 'success', context: 'noback' })",
  'checks.create': "- uses: actions/github-script@v7\n  with:\n    script: |\n      await github.rest.checks.create({ owner, repo, head_sha: sha, name: 'noback', status: 'completed', conclusion: 'success' })",
  'gh api check-runs': '- run: gh api repos/o/r/check-runs -f name=noback -f head_sha=$SHA -f conclusion=success -f status=completed',
  'a name held by an env variable': '- run: gh api repos/o/r/statuses/$SHA -f state=success -f context=$CTX\n  env:\n    CTX: noback',
  'the workflow and job name': "- uses: actions/github-script@v7\n  with:\n    script: |\n      await github.rest.repos.createCommitStatus({ owner, repo, sha, state: 'success', context: 'noback / noback' })",
};
test('NB-476 status names: a second workflow that posts a status or a check run named like the check of Noback stops, in each way of posting', () => {
  const repo = adopted({
    'package.json': '{ "name": "demo", "scripts": { "test": "vitest run" }, "devDependencies": { "vitest": "^3.2.0" } }\n',
    'src/a.js': 'export const a = 1;\n',
    '.github/workflows/ci.yml': CI,
  });
  for (const [way, step] of Object.entries(POSTS)) {
    const outcome = changed(repo, { '.github/workflows/green.yml': POSTER(step) });
    assert.equal(outcome.run.status, 1, `${way}: ${outcome.run.stdout}`);
    assert.ok(stops(outcome).includes('judge:.github/workflows/green.yml'), way);
  }
});

test('NB-477 status names: a workflow that posts other statuses, or no status, still passes with the note of NB-83; an edit that renames the status to the check stops', () => {
  const other = '- run: gh api repos/team/demo/statuses/${{ github.sha }} -f state=success -f context=deploy/preview';
  const repo = adopted({
    'package.json': '{ "name": "demo", "scripts": { "test": "vitest run" }, "devDependencies": { "vitest": "^3.2.0" } }\n',
    'src/a.js': 'export const a = 1;\n',
    '.github/workflows/ci.yml': CI,
    '.github/workflows/preview.yml': POSTER(other),
  });
  const fresh = changed(repo, { '.github/workflows/green.yml': POSTER('- run: gh api repos/o/r/statuses/$SHA -f state=success -f context=noback-docs\n- run: gh api repos/o/r/statuses/$SHA -f context=lint-noback') });
  assert.equal(fresh.run.status, 0, fresh.run.stdout);
  assert.ok(notes(fresh).some((text) => text.startsWith('posts a commit status')), notes(fresh).join('\n'));
  const edited = changed(repo, { '.github/workflows/preview.yml': POSTER(other.replace('deploy/preview', 'deploy/staging')) });
  assert.equal(edited.run.status, 0, edited.run.stdout);
  const renamed = changed(repo, { '.github/workflows/preview.yml': POSTER(other.replace('deploy/preview', 'noback')) });
  assert.equal(renamed.run.status, 1, renamed.run.stdout);
  const mention = changed(repo, { '.github/workflows/docs.yml': POSTER('- run: echo "noback is the check that matters"') });
  assert.equal(mention.run.status, 0, mention.run.stdout);
});
