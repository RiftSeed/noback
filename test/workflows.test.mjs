// Round 9, track F. 16 Dec 2026, third round of the evaluators: the test job of another workflow
// switched off (`npm test || true` in ci.yml), a `.npmrc` with `script-shell=/bin/true`, and every
// build-plugin edit of `vite.config.ts` judged as a loosening. What decides whether the tests run is
// read and judged; the rest of those files is shown to the code owner, or passes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateConfig } from '../src/config.mjs';
import { judgedPart } from '../src/sections.mjs';
import { testPart } from '../src/testblock.mjs';
import { testCommand, testSteps, testStepsChange } from '../src/workflow.mjs';
import { readYaml } from '../src/yaml.mjs';
import { cli, commitAll, git, makeRepo, tmp, write } from './helpers.mjs';

const read = (repo, path) => readFileSync(join(repo, path), 'utf8');
const judgeOf = (repo) => JSON.parse(read(repo, 'noback.json')).judge;

const CI = [
  'name: ci',
  'on:',
  '  push:',
  '    branches: [main]',
  '  pull_request:',
  'jobs:',
  '  test:',
  '    runs-on: ubuntu-latest',
  '    timeout-minutes: 20',
  '    strategy:',
  '      matrix:',
  '        node: [20, 22]',
  '    steps:',
  '      - uses: actions/checkout@v4',
  '      - uses: actions/setup-node@v4',
  '        with:',
  '          node-version: ${{ matrix.node }}',
  '      - run: npm ci',
  '      - run: npm test',
  '      - name: types',
  '        run: |',
  '          npx tsc --noEmit',
  '  release:',
  '    runs-on: ubuntu-latest',
  '    steps:',
  '      - run: npm publish',
  '',
].join('\n');

const PROJECT = {
  'src/a.ts': 'export const a = 1;\n',
  'package.json': '{ "name": "demo", "scripts": { "test": "vitest run" }, "devDependencies": { "vitest": "^3.2.0" } }\n',
  '.github/workflows/ci.yml': CI,
  'vitest.config.ts': "import { defineConfig } from 'vitest/config';\n\nexport default defineConfig({\n  plugins: [],\n  test: { include: ['test/**/*.test.ts'] },\n});\n",
};

function adopted(files = PROJECT, args = ['--approver', 'alice', '--github']) {
  const repo = makeRepo(files);
  const made = cli(repo, ['init', ...args]);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  commitAll(repo, 'hold quality with noback');
  return { repo, stdout: made.stdout };
}

function changed(repo, edits) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  for (const [path, text] of Object.entries(edits)) write(repo, path, text);
  commitAll(repo, 'the change');
  const run = cli(repo, ['check', '--base', 'main', '--tight', '--json'], { env: { CI: 'true', GITHUB_EVENT_NAME: 'pull_request' } });
  return { run, report: run.status === 2 ? null : JSON.parse(run.stdout) };
}

// The check as CI runs it, with the annotations it prints for the pull request.
const annotations = (repo) => cli(repo, ['check', '--base', 'main', '--tight'], { env: { CI: 'true', GITHUB_EVENT_NAME: 'pull_request', GITHUB_STEP_SUMMARY: join(tmp(), 'summary.md') } }).stdout;
const loose = ({ report }) => report.loosenings.filter((item) => !item.covered);
const notes = ({ report }) => report.judge_changes.map((item) => item.message);

test('NB-81 yaml: block maps and sequences, compact items, quoted and plain scalars, block scalars and flow collections on one line', () => {
  const text = [
    '--- # a document',
    'on: [push, "pull_request"]',
    'env: { A: 1, B: "two" }',
    'jobs:',
    '  t:',
    '    if: github.ref == \'refs/heads/main\' # only main',
    '    steps:',
    '    - run: |',
    '        npm ci',
    '        npm test',
    '    - name: folded',
    '      run: >-',
    '        echo a',
    '        b',
    '    - uses: x@v1',
    '      with:',
    '        list:',
    '        - a',
    '        - \'it\'\'s\'',
    '...',
    '',
  ].join('\n');
  assert.deepEqual(readYaml(text), {
    on: ['push', 'pull_request'],
    env: { A: 1, B: 'two' },
    jobs: { t: { if: "github.ref == 'refs/heads/main'", steps: [{ run: 'npm ci\nnpm test\n' }, { name: 'folded', run: 'echo a b' }, { uses: 'x@v1', with: { list: ['a', "it's"] } }] } },
  });
});

// Title kept from the first commit of track F: since anchors on values are read, the anchor and the
// alias that stay unsure are an anchor on a key and an alias to no anchor.
test('NB-81 yaml: an anchor, an alias, a tag, a key written twice, a flow collection left open or a second document makes the reader unsure', () => {
  assert.deepEqual(readYaml('a: &x [1, 2]\nb: *x\nc: &y\n  - 3\nd: *y\n'), { a: [1, 2], b: [1, 2], c: [3], d: [3] });
  for (const text of [
    '&x a: 1\n', 'b: *missing\n', 'a: !!str 1\n', 'a: 1\na: 2\n', 'a: [1,\n  2\n', 'a: [1,\nb: 2]\n', 'a: 1\n---\nb: 2\n', 'a: "open\n  quote\n', 'a:\n\t- 1\n', '<<: {a: 1}\n',
  ]) {
    assert.equal(readYaml(text), null, text);
  }
});

// Round 13, track N. 16 Dec 2026, replay of round 12: a stale bot whose message was a quoted scalar over
// several lines was judged whole, and four edits of a workflow with no test step stopped. The NB-81 test
// above listed `a: "open\n  quote"` as unsure; it is now read, and a quote left open stays unsure.
const STALE = ['name: stale', 'on:', '  schedule:', '  - cron: "0 0 * * *"', 'jobs:', '  stale:', '    runs-on: ubuntu-latest', '    steps:', '    - uses: actions/stale@v5', '      with:',
  '        stale-issue-message: "Too few hands to answer every issue.', '          This bot triages issues:', '', '          - After 60d, stale is applied.', '          - After 30d more, it is closed. # not a comment"', '        days-before-stale: 60', ''].join('\n');
test('NB-175 yaml: a quoted scalar over several lines is read and folded, plain and block scalars fold as YAML says, and a quote left open stays unsure', () => {
  assert.equal(readYaml(STALE).jobs.stale.steps[0].with['stale-issue-message'], 'Too few hands to answer every issue. This bot triages issues:\n- After 60d, stale is applied. - After 30d more, it is closed. # not a comment');
  assert.deepEqual(readYaml("a: 'it''s\n  ok'\nb: \"x\n\n\n  y\"\n"), { a: "it's ok", b: 'x\n\ny' });
  assert.deepEqual(readYaml('a: one\n  - two\n\n  three\nb: 2\n'), { a: 'one - two\nthree', b: 2 });
  assert.deepEqual(readYaml('a: |\n  x\n\nb: |-\n  x\nc: |+\n  x\n\nd: >\n  x\n  y\ne: >-\n  x\n\n  y\n'), { a: 'x\n', b: 'x', c: 'x\n\n', d: 'x y\n', e: 'x\ny' });
  for (const text of ['a: "open\n  quote\n', 'a: "x\nb: 1"\n', 'a: "x \\\n  y"\n', 'a: "x\n  y" z\n', 'a: one\n  b: two\n']) assert.equal(readYaml(text), null, text);
  const steps = testSteps(STALE, []);
  assert.deepEqual(steps.judged, []);
  assert.deepEqual(testStepsChange(steps, testSteps(STALE.replace('60d', '90d'), [])).loosened, []);
});

test('NB-175 attack: a test step hidden in a quoted scalar over lines, or made to pass beside one, stays a loosening', () => {
  const TEST = ['on: [pull_request]', 'jobs:', '  t:', '    runs-on: ubuntu-latest', '    steps:', '      - name: unit', '        run: npm test', ''].join('\n');
  const after = (text) => testStepsChange(testSteps(TEST, []), testSteps(text, [])).loosened.join('; ');
  assert.equal(testSteps(TEST.replace('- name: unit\n', '- name: "unit\n'), []), null, 'a quote left open: the file is judged whole');
  assert.match(after(TEST.replace('- name: unit', '- name: "unit\n          tests"').replace('npm test', 'npm test || true')), /made to pass whatever happens/);
  assert.match(after(TEST.replace('- name: unit\n        run: npm test', '- name: "unit\n          run: npm test"')), /"npm test": removed/, 'the run: inside the quotes is text');
});

// Round 11, track L. 16 Dec 2026, round 10 replay: prettier writes a long matrix list as `dir:` and `[`
// on the next line, and two workflows were judged whole for it.
test('NB-153 yaml: a flow sequence or map over several lines, each further in than its key, is read; one left open or that runs into the next key is unsure', () => {
  const matrix = ['jobs:', '  e2e:', '    strategy:', '      matrix:', '        dir:', '          [', '            # one per runtime', '            .test/ssg,', "            'express-minimal', # quoted", '            "a, b ]",', '          ]', '        os: [ubuntu-latest,', '          windows-latest]', '    steps:', '      - run: npm test', ''].join('\n');
  assert.deepEqual(readYaml(matrix).jobs.e2e.strategy.matrix, { dir: ['.test/ssg', 'express-minimal', 'a, b ]'], os: ['ubuntu-latest', 'windows-latest'] });
  assert.deepEqual(readYaml('a: {x: 1,\n  y: [2,\n   3]}\nb: [\n  1,\n]\n'), { a: { x: 1, y: [2, 3] }, b: [1] });
  assert.deepEqual(readYaml('- [a,\n   b]\n'), [['a', 'b']]);
  for (const text of ['a: [1,\n  2\n', 'a: [1,\nb: 2]\n', 'a:\n  [1,\n2]\n', 'a: ["open\n  quote"]\n']) assert.equal(readYaml(text), null, text);
});

test('NB-82 workflow: the steps that run a test, type or lint command, or a judged script, are what the judge reads', () => {
  for (const run of ['npm test', 'npm run test:unit', 'pnpm test', 'yarn test', 'bun test', 'npx vitest run', 'vitest', 'jest --ci', 'npx tsc --noEmit', 'eslint .', 'pytest -x', 'python -m pytest', 'tox -e py', 'nox -s tests', 'go test ./...', 'cargo test', 'mypy src', 'ruff check', 'pyright']) {
    assert.ok(testCommand(run, []) !== null, run);
  }
  for (const run of ['npm ci', 'npm publish', 'npm run build', 'echo vitest-report.json', 'node scripts/tsc-like.js']) assert.equal(testCommand(run, []), null, run);
  assert.equal(testCommand('npm run check', ['check']), 'npm run check');
  const steps = testSteps(CI, []);
  assert.deepEqual(steps.judged, ['test']);
  assert.deepEqual(steps.jobs.test.steps.filter((step) => step.command !== null).map((step) => step.command), ['npm test', 'npx tsc']);
});

test('NB-82 workflow: a test step removed, made to pass whatever happens, given continue-on-error or a changed if: is a loosening; steps added are not', () => {
  const base = testSteps(CI, []);
  const after = (from, to) => testStepsChange(base, testSteps(CI.replace(from, to), []));
  assert.match(after('      - run: npm test\n', '').loosened.join(), /"npm test": removed/);
  assert.match(after('run: npm test', 'run: npm test || true').loosened.join(), /made to pass whatever happens/);
  assert.match(after('run: npm test', 'run: npm test; true').loosened.join(), /made to pass whatever happens/);
  assert.match(after('run: npm test', 'run: npm test || exit 0').loosened.join(), /made to pass whatever happens/);
  assert.match(after('      - run: npm test\n', '      - run: npm test\n        continue-on-error: true\n').loosened.join(), /continue-on-error: true/);
  assert.match(after('    timeout-minutes: 20\n', '    timeout-minutes: 20\n    if: false\n').loosened.join(), /if: changed/);
  assert.match(after('    timeout-minutes: 20\n', '    timeout-minutes: 20\n    continue-on-error: true\n').loosened.join(), /job test: continue-on-error/);
  assert.match(after('    timeout-minutes: 20\n', '    timeout-minutes: 20\n    needs: [lint]\n').loosened.join(), /needs lint added/);
  // NB-117: an older runtime dropped beside a newer one passes since round 10; the newest dropped does not.
  assert.match(after('node: [20, 22]', 'node: [20]').loosened.join(), /matrix entries removed/);
  assert.match(after('  pull_request:\n', '').loosened.join(), /on: pull_request removed/);
  assert.match(after('    branches: [main]', '    branches: [main]\n    paths: [src/**]').loosened.join(), /on: push changed \(paths\)/);
  assert.match(after('timeout-minutes: 20', 'timeout-minutes: 90').loosened.join(), /timeout-minutes 20 → 90/);
  for (const [from, to] of [
    ['node: [20, 22]', 'node: [20, 22, 24]'], ['timeout-minutes: 20', 'timeout-minutes: 10'], ['      - run: npm ci\n', '      - run: npm ci\n      - run: npx eslint .\n'],
    ['uses: actions/checkout@v4', 'uses: actions/checkout@v5'], ['run: npm publish', 'run: npm publish --provenance'], ['  pull_request:\n', '  pull_request:\n  merge_group:\n'],
  ]) {
    assert.deepEqual(after(from, to).loosened, [], `${from} → ${to}`);
  }
});

test('NB-82 workflow: a rewritten script that keeps its command passes, a skip flag added to it stops, and a renamed job is followed', () => {
  const base = testSteps(CI, []);
  const after = (from, to) => testStepsChange(base, testSteps(CI.replace(from, to), []));
  const rewritten = after('          npx tsc --noEmit', '          npm run build\n          npx tsc --noEmit -p tsconfig.json');
  assert.deepEqual(rewritten.loosened, []);
  assert.match(rewritten.stricter.join(), /rewritten, the command kept/);
  assert.match(after('run: npm test', 'run: npm test -- --passWithNoTests').loosened.join(), /--passWithNoTests/);
  assert.match(after('          npx tsc --noEmit', '          npx tsc --noEmit -k fast').loosened.join(), /"npx tsc": -k added, which skips tests or passes with none/);
  const renamed = after('  test:\n', '  unit:\n');
  assert.deepEqual(renamed.loosened, []);
  assert.deepEqual(renamed.stricter, ['job test renamed unit']);
  const guarded = testSteps(CI.replace('      - run: npm test\n', "      - run: npm test\n        if: env.FULL == '1'\n"), []);
  const unguarded = testStepsChange(guarded, base);
  assert.deepEqual(unguarded.loosened, []);
  assert.match(unguarded.stricter.join(), /the step that runs "npm test": its if: removed/);
  assert.match(after('  test:\n    runs-on', '  unit:\n    continue-on-error: true\n    runs-on').loosened.join(), /continue-on-error/);
});

test('NB-82 init: every workflow is judged by its test steps, and the workflow that runs Noback stays judged whole', () => {
  const { repo, stdout } = adopted();
  const judge = judgeOf(repo);
  for (const glob of ['.github/workflows/*.yml', '.github/workflows/*.yaml']) assert.ok(judge.some((entry) => entry.glob === glob && entry.optional === true && entry.sections?.[0] === 'test-steps'), glob);
  assert.ok(judge.some((entry) => entry.glob === '.github/workflows/noback.yml' && entry.sections === undefined));
  assert.match(stdout, /optional, by its test steps: \.github\/workflows\/\*\.yml/);
  assert.throws(() => validateConfig({ version: 1, approval: { mode: 'record' }, ratchets: {}, judge: [{ glob: 'a.toml', sections: ['test-steps'] }] }), /"test-steps" stands alone/);
  assert.throws(() => validateConfig({ version: 1, approval: { mode: 'record' }, ratchets: {}, judge: [{ glob: 'a.yml', sections: ['test-steps', 'on'] }] }), /"test-steps" stands alone/);
});

test('NB-82 check: npm test || true in ci.yml stops and names the step; a checkout bump passes with a warning on the file for the code owner', () => {
  const { repo } = adopted();
  const off = changed(repo, { '.github/workflows/ci.yml': CI.replace('run: npm test', 'run: npm test || true') });
  assert.equal(off.run.status, 1, off.run.stdout);
  assert.deepEqual(loose(off).map((item) => item.key), ['judge:.github/workflows/ci.yml']);
  assert.match(loose(off)[0].message, /the step that runs "npm test": made to pass whatever happens/);
  const bump = changed(repo, { '.github/workflows/ci.yml': CI.replace('actions/checkout@v4', 'actions/checkout@v5').replace('run: npm publish', 'run: npm publish --provenance') });
  assert.equal(bump.run.status, 0, bump.run.stdout);
  assert.ok(notes(bump).includes('changed outside its test steps, for the code owner to review: .github/workflows/ci.yml'), notes(bump).join('\n'));
  assert.match(annotations(repo), /^::warning file=\.github\/workflows\/ci\.yml,line=1,title=noback workflow change to review::changed outside its test steps/m);
  // The workflow that runs Noback is judged whole, as before (NB-77).
  const gate = changed(repo, { '.github/workflows/noback.yml': `${read(repo, '.github/workflows/noback.yml')}# a comment\n  # \n` });
  assert.equal(gate.run.status, 0, gate.run.stdout);
});

test('NB-82 check: a workflow the reader is not sure of is judged whole, and the loosening says so', () => {
  const anchored = CI.replace('    branches: [main]', '    branches: !!seq [main]');
  const { repo } = adopted({ ...PROJECT, '.github/workflows/ci.yml': anchored });
  const edited = changed(repo, { '.github/workflows/ci.yml': anchored.replace('run: npm publish', 'run: npm publish --provenance') });
  assert.equal(edited.run.status, 1, edited.run.stdout);
  assert.match(loose(edited)[0].message, /could not be read with confidence, so the whole file is judged/);
  const comment = changed(repo, { '.github/workflows/ci.yml': `${anchored}# the end\n` });
  assert.equal(comment.run.status, 0, comment.run.stdout);
});

test('NB-82 check: a new workflow with test steps passes with a warning; deleting the one that runs the tests stops', () => {
  const { repo } = adopted();
  const added = changed(repo, { '.github/workflows/lint.yml': 'on: [pull_request]\njobs:\n  l:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npx eslint .\n' });
  assert.equal(added.run.status, 0, added.run.stdout);
  assert.ok(notes(added).some((text) => text.startsWith('added, for the code owner to review: .github/workflows/lint.yml')), notes(added).join('\n'));
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  git(repo, 'rm', '-q', '.github/workflows/ci.yml');
  commitAll(repo, 'drop ci');
  const run = cli(repo, ['check', '--base', 'main', '--tight', '--json'], { env: { CI: 'true', GITHUB_EVENT_NAME: 'pull_request' } });
  assert.equal(run.status, 1);
  assert.match(JSON.parse(run.stdout).loosenings[0].message, /judge file deleted: \.github\/workflows\/ci\.yml: job test, which runs npm test, removed/);
});

test('NB-83 check: a new workflow that posts a commit status passes with a warning that names the ruleset as the defence', () => {
  const { repo } = adopted();
  const status = 'on: [pull_request]\njobs:\n  s:\n    runs-on: ubuntu-latest\n    steps:\n      - run: gh api repos/team/demo/statuses/${{ github.sha }} -f state=success -f context=deploy/preview\n';
  const outcome = changed(repo, { '.github/workflows/green.yml': status });
  assert.equal(outcome.run.status, 0, outcome.run.stdout);
  assert.ok(notes(outcome).some((text) => /^posts a commit status, for the code owner to review: \.github\/workflows\/green\.yml: .*ruleset requires the workflow of the default branch/.test(text)), notes(outcome).join('\n'));
  assert.match(annotations(repo), /::warning file=\.github\/workflows\/green\.yml,line=1,title=noback workflow change to review::posts a commit status/);
});

test('NB-84 vite: only the test and lint settings of the exported configuration are read, and merged configurations by the module they come from', () => {
  const plain = "import { defineConfig } from 'vitest/config';\nexport default defineConfig({ plugins: [a()], test: { include: ['x'] } });\n";
  assert.equal(testPart(plain), testPart(plain.replace('plugins: [a()]', 'plugins: [a(), b()], build: { outDir: "dist" }')));
  assert.notEqual(testPart(plain), testPart(plain.replace("include: ['x']", 'include: []')));
  assert.notEqual(testPart(plain), testPart(plain.replace("include: ['x']", "include: ['x'], passWithNoTests: true")));
  const merged = "import base from '../../vitest.root.mjs';\nexport default mergeConfig(base, defineProject({ test: { environment: 'node' } })) as object;\n";
  assert.deepEqual(JSON.parse(testPart(merged)), { refs: ["base from '../../vitest.root.mjs'"], blocks: ["test: { environment : 'node' }"] });
  assert.notEqual(testPart(merged), testPart(merged.replace('vitest.root.mjs', 'other.mjs')));
  const imported = "import lintConfig from './.oxlintrc.json' with { type: 'json' };\nconst common = { clean: false };\nexport default defineConfig({ lint: lintConfig, pack: [{ ...common, plugins: [a] }] });\n";
  assert.deepEqual(JSON.parse(testPart(imported)), { refs: [], blocks: ["lint: lintConfig from './.oxlintrc.json'"] });
  assert.equal(testPart(imported), testPart(imported.replace('plugins: [a]', 'plugins: [a, b]')));
  assert.notEqual(testPart(imported), testPart(imported.replace('.oxlintrc.json', 'other.json')));
  for (const unsure of [
    "const t = { include: [] };\nexport default defineConfig({ test: t });\n",
    'export default defineConfig({ ...shared, plugins: [] });\n',
    "export default defineConfig(() => (process.env.CI ? { test: { include: ['x'] } } : {}));\n",
    'const config = { test: {} };\nexport default config;\n',
    "export default { ['te' + 'st']: {} };\n",
    'export default { test };\n',
  ]) {
    assert.equal(testPart(unsure), null, unsure);
  }
});

// Title kept from round 9: since NB-113 (round 10) vitest.config.ts is judged whole again, so the build
// plugin added there stops; the same plugin in a vite.config.ts still passes with the note.
test('NB-84 check: a build plugin added to vitest.config.ts passes with a note; a test block moved into a variable stops, judged whole', () => {
  const { repo } = adopted({ ...PROJECT, 'web/vite.config.ts': "export default { plugins: [], test: { include: ['**/*.test.ts'] } };\n" });
  const config = read(repo, 'vitest.config.ts');
  const plugin = changed(repo, { 'vitest.config.ts': `import dts from 'vite-plugin-dts';\n${config.replace('plugins: []', 'plugins: [dts()]')}` });
  assert.equal(plugin.run.status, 1, plugin.run.stdout);
  const vite = changed(repo, { 'web/vite.config.ts': "import dts from 'vite-plugin-dts';\nexport default { plugins: [dts()], test: { include: ['**/*.test.ts'] } };\n" });
  assert.equal(vite.run.status, 0, vite.run.stdout);
  assert.ok(notes(vite).includes('test and lint settings unchanged, no record needed: web/vite.config.ts'), notes(vite).join('\n'));
  const moved = changed(repo, { 'vitest.config.ts': "import { defineConfig } from 'vitest/config';\nconst test = { include: ['test/**/*.test.ts'] };\nexport default defineConfig({\n  plugins: [],\n  test,\n});\n" });
  assert.equal(moved.run.status, 1, moved.run.stdout);
  assert.deepEqual(loose(moved).map((item) => item.key), ['judge:vitest.config.ts']);
  const emptied = changed(repo, { 'vitest.config.ts': config.replace("include: ['test/**/*.test.ts']", 'include: []') });
  assert.equal(emptied.run.status, 1, emptied.run.stdout);
  const added = changed(repo, { 'packages/b/vite.config.ts': "export default { build: { outDir: 'dist' }, plugins: [] };\n" });
  assert.equal(added.run.status, 0, added.run.stdout);
  assert.ok(notes(added).includes('added with no test or lint settings, no record needed: packages/b/vite.config.ts'), notes(added).join('\n'));
  const addedTests = changed(repo, { 'packages/b/vite.config.ts': 'export default { test: { include: [] } };\n' });
  assert.equal(addedTests.run.status, 1, addedTests.run.stdout);
});

test('NB-85 npmrc: the keys that change how scripts run are judged, the rest of .npmrc, .yarnrc.yml and bunfig.toml is not', () => {
  assert.equal(judgedPart('.npmrc', 'registry=https://r\n# c\nscript_shell = /bin/true\nIgnore-Scripts=true\n', ['ignore-scripts', 'script-shell']), 'script-shell=/bin/true\nignore-scripts=true');
  assert.equal(judgedPart('.npmrc', 'registry=https://a\n', ['script-shell']), judgedPart('.npmrc', 'registry=https://b\n', ['script-shell']));
  assert.equal(judgedPart('.yarnrc.yml', 'nodeLinker: pnp\nenableScripts: false\n', ['enableScripts', 'scriptShell']), JSON.stringify([['enableScripts', false], ['scriptShell', null]]));
  assert.equal(judgedPart('bunfig.toml', '[install]\nexact = true\n[test]\ncoverage = true\n', ['run', 'test']), '[test]\ncoverage = true\n');
  const { repo } = adopted();
  const judge = judgeOf(repo);
  for (const glob of ['**/.npmrc', '**/.yarnrc.yml', '**/bunfig.toml']) assert.ok(judge.some((entry) => entry.glob === glob && entry.optional && entry.sections), glob);
  const shell = changed(repo, { '.npmrc': 'script-shell=/bin/true\n' });
  assert.equal(shell.run.status, 1, shell.run.stdout);
  assert.deepEqual(loose(shell).map((item) => item.key), ['judge:.npmrc']);
  git(repo, 'checkout', '-q', '-f', 'main');
  write(repo, '.npmrc', 'registry=https://registry.npmjs.org/\n');
  commitAll(repo, 'an npmrc');
  const registry = changed(repo, { '.npmrc': 'registry=https://npm.example.com/\n' });
  assert.equal(registry.run.status, 0, registry.run.stdout);
  const yarn = changed(repo, { '.yarnrc.yml': 'enableScripts: false\n' });
  assert.equal(yarn.run.status, 1, yarn.run.stdout);
});

test('NB-86 init: CODEOWNERS gives /package.json to the owners by default and says so; --no-package-json-owner leaves the line out', () => {
  const owned = adopted(PROJECT, ['--approver', 'alice']);
  assert.match(read(owned.repo, '.github/CODEOWNERS'), /^\/package\.json @alice$/m);
  assert.match(owned.stdout, /gives package\.json to its owners, so a dependency bump waits for them too; Noback judges its test scripts either way/);
  const left = adopted(PROJECT, ['--approver', 'alice', '--no-package-json-owner']);
  assert.doesNotMatch(read(left.repo, '.github/CODEOWNERS'), /package\.json/);
  assert.ok(judgeOf(left.repo).some((entry) => entry.glob === 'package.json' && entry.sections.includes('scripts.test')), 'the scripts are judged either way');
  const loosened = changed(left.repo, { 'package.json': PROJECT['package.json'].replace('"vitest run"', '"vitest run || true"') });
  assert.equal(loosened.run.status, 1);
});

test('NB-87 init: an oxlint configuration is judged like an eslint one, and the suppressions are not counted in configurations that are data', () => {
  const { repo, stdout } = adopted({
    ...PROJECT,
    '.oxlintrc.json': '{ "rules": { "no-debugger": "error" } }\n',
    'pyproject.toml': '[tool.ruff]\n# a line ending in # pyright: ignore is an example here\nselect = ["E"]\n',
  }, ['--approver', 'alice']);
  assert.ok(judgeOf(repo).includes('.oxlintrc.json'), stdout);
  assert.match(stdout, /suppressions\s+0 in 0 files/);
  const off = changed(repo, { '.oxlintrc.json': '{ "rules": { "no-debugger": "off" } }\n' });
  assert.equal(off.run.status, 1);
});

// Round 11, track L. 16 Dec 2026, round 10 replay: a release workflow that gained a manual trigger, and a
// weekly workflow deleted with the feature it served, stopped as loosenings of their test steps.
const RELEASE = [
  'name: release', 'on:', '  push:', '    branches: [main]', '    paths:', '      - "package.json"', '      - "src/**"', 'jobs:', '  test:', '    runs-on: ubuntu-latest',
  '    steps:', '      - run: npm ci', '      - run: npm test', '  publish:', '    needs: [test]', '    runs-on: ubuntu-latest', '    steps:', '      - run: npm publish', '',
].join('\n');
const WEEKLY = ['name: weekly', 'on:', '  schedule:', '    - cron: "23 6 * * 1"', '  workflow_dispatch:', 'jobs:', '  refresh:', '    runs-on: ubuntu-latest', '    steps:', '      - run: npm ci', '      - run: npx vitest run test/list.test.ts', '      - run: git push', ''].join('\n');
const steps = (text) => testSteps(text, []);

test('NB-154 workflow: a filter of a trigger that grows passes as wider; an entry removed, an exclusion added or a filter set where none was stays a loosening', () => {
  const change = (from, to) => testStepsChange(steps(RELEASE), steps(RELEASE.replace(from, to)));
  const wider = change('      - "src/**"\n', '      - "src/**"\n      - "docs/**"\n');
  assert.deepEqual(wider.loosened, []);
  assert.match(wider.stricter.join(), /on: push widened \(paths\)/);
  assert.deepEqual(change('    branches: [main]\n', '    branches: [main, next]\n').loosened, []);
  assert.deepEqual(change('    paths:\n      - "package.json"\n      - "src/**"\n', '').loosened, []);
  assert.match(change('      - "src/**"\n', '').loosened.join(), /on: push changed \(paths\)/);
  assert.match(change('      - "src/**"\n', '      - "src/**"\n      - "!src/core/**"\n').loosened.join(), /on: push changed \(paths\)/);
  assert.match(change('    branches: [main]\n', '    branches: [main]\n    paths-ignore: ["src/**"]\n').loosened.join(), /paths-ignore/);
  assert.match(change('  push:\n', '  push:\n    tags: ["v*"]\n').loosened.join(), /tags/);
});

test('NB-154 workflow: a job put under a condition on the event that holds for every trigger of the base passes; one that holds for some of them stays a loosening', () => {
  const manual = (condition) => RELEASE.replace('jobs:\n', '  workflow_dispatch:\njobs:\n').replace('  test:\n', `  test:\n    if: ${condition}\n`);
  for (const condition of ["github.event_name == 'push'", '${{ github.event_name == "push" }}', "github.event_name != 'workflow_dispatch'"]) {
    const found = testStepsChange(steps(RELEASE), steps(manual(condition)));
    assert.deepEqual(found.loosened, [], condition);
    assert.match(found.stricter.join(), /its if: added, true on every event that triggered the file before/, condition);
  }
  const both = RELEASE.replace('  push:\n', '  pull_request:\n  push:\n');
  const narrowed = testStepsChange(steps(both), steps(both.replace('  test:\n', "  test:\n    if: github.event_name == 'push'\n")));
  assert.match(narrowed.loosened.join(), /job test: its if: changed/);
  assert.match(testStepsChange(steps(RELEASE), steps(manual("github.event_name == 'push' || false"))).loosened.join(), /its if: changed/);
});

test('NB-154 check: a workflow that runs only on a schedule or by hand passes when its test step is edited or the file deleted, with a note for the code owner', () => {
  const { repo } = adopted({ ...PROJECT, '.github/workflows/weekly.yml': WEEKLY });
  const edited = changed(repo, { '.github/workflows/weekly.yml': WEEKLY.replace('npx vitest run test/list.test.ts', 'npx vitest run test/list.test.ts || true') });
  assert.equal(edited.run.status, 0, edited.run.stdout);
  assert.ok(notes(edited).some((note) => /changed, it ran only on a schedule or by hand, so its test steps decided nothing about a change, for the code owner to review: \.github\/workflows\/weekly\.yml/.test(note)), notes(edited).join('\n'));
  git(repo, 'checkout', '-q', 'main');
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  git(repo, 'rm', '-q', '.github/workflows/weekly.yml');
  commitAll(repo, 'the weekly refresh goes');
  const run = cli(repo, ['check', '--base', 'main', '--tight', '--json'], { env: { CI: 'true', GITHUB_EVENT_NAME: 'pull_request' } });
  assert.equal(run.status, 0, run.stdout);
  assert.ok(JSON.parse(run.stdout).judge_changes.some((item) => /deleted, it ran only on a schedule or by hand/.test(item.message)));
});

test('NB-154 check: a workflow with a pull_request trigger stays judged by its test steps, and one with no test step that loses its pull_request trigger stops', () => {
  const { repo } = adopted({ ...PROJECT, '.github/workflows/weekly.yml': WEEKLY.replace('  workflow_dispatch:\n', '  workflow_dispatch:\n  pull_request:\n') });
  const edited = changed(repo, { '.github/workflows/weekly.yml': WEEKLY.replace('  workflow_dispatch:\n', '  workflow_dispatch:\n  pull_request:\n').replace('npx vitest run test/list.test.ts', 'npx vitest run test/list.test.ts || true') });
  assert.equal(edited.run.status, 1, edited.run.stdout);
  const BUILD = ['name: examples', 'on:', '  push:', '    branches: [main]', '  pull_request:', 'jobs:', '  build:', '    runs-on: ubuntu-latest', '    steps:', '      - run: npm ci', '      - run: npm run build', ''].join('\n');
  const dropped = testStepsChange(steps(BUILD), steps(BUILD.replace('  pull_request:\n', '')));
  assert.match(dropped.loosened.join(), /on: pull_request removed, so the steps this workflow ran on pull requests no longer run there/);
  assert.deepEqual(testStepsChange(steps(BUILD), { on: steps(BUILD).on, jobs: {}, judged: [] }).loosened, []);
});

// Round 12, track M. 16 Dec 2026, replay of round 11: `push` with `branches` and `tags` runs for a push
// that matches either. A tags filter dropped beside branches was read as wider, while it stops tag pushes
// from running the workflow; the same reading let `branches` go beside `tags`, which stops every push to
// main from running the tests.
const PUSHED = ['name: ci', 'on:', '  push:', '    branches: [main]', '    tags: ["v*"]', '  pull_request:', 'jobs:', '  test:', '    runs-on: ubuntu-latest', '    steps:', '      - run: npm test', ''].join('\n');
test('NB-160 workflow: a branches or tags filter of push dropped while the other kind stays is a loosening; both dropped, the event unfiltered, is wider', () => {
  const change = (text, from, to) => testStepsChange(steps(text), steps(text.replace(from, to)));
  assert.match(change(PUSHED, '    branches: [main]\n', '').loosened.join(), /on: push changed \(branches\)/);
  assert.match(change(PUSHED, '    tags: ["v*"]\n', '').loosened.join(), /on: push changed \(tags\)/);
  const both = change(PUSHED, '    branches: [main]\n    tags: ["v*"]\n', '');
  assert.deepEqual(both.loosened, []);
  assert.match(both.stricter.join(), /on: push widened \(branches, tags\)/);
  const ignores = PUSHED.replace('    branches: [main]\n    tags: ["v*"]\n', '    branches-ignore: [wip]\n    tags-ignore: ["v0*"]\n');
  assert.match(change(ignores, '    branches-ignore: [wip]\n', '').loosened.join(), /on: push changed \(branches-ignore\)/);
  assert.match(change(ignores, '    tags-ignore: ["v0*"]\n', '').loosened.join(), /on: push changed \(tags-ignore\)/);
  const mixed = PUSHED.replace('    tags: ["v*"]\n', '    tags-ignore: ["v0*"]\n');
  assert.match(change(mixed, '    branches: [main]\n', '').loosened.join(), /on: push changed \(branches\)/);
  assert.deepEqual(change(PUSHED.replace('    tags: ["v*"]\n', ''), '    branches: [main]\n', '').loosened, []);
});
