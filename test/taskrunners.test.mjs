// Round 12, track M. 16 Dec 2026, replay of round 11: a monorepo ran its end-to-end tests through
// `pnpm turbo --filter <dir> test-dev`, which Noback did not read as a test step, so nine examples and a
// job left the matrix unjudged; and many Go and C projects run their tests through `make test`, which was
// read neither in a workflow nor in the Makefile. A step that runs a task runner on a task named like a
// test, a lint or a type check, or on a target whose recipe runs a test runner, is a test step, and the
// recipe of a make target that such a step runs is judged as a script of package.json is (NB-112).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { judgedPart } from '../src/sections.mjs';
import { testCommand, testSteps, testStepsChange } from '../src/workflow.mjs';
import { makeChange, targetMoved } from '../src/makefile.mjs';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const read = (repo, path) => readFileSync(join(repo, path), 'utf8');
const judgeOf = (repo) => JSON.parse(read(repo, 'noback.json')).judge;

test('NB-161 workflow: turbo, nx, lerna, make and just run on a task named like a test, a lint or a type check are test steps', () => {
  for (const [run, command] of [
    ['pnpm turbo --filter ./examples/${{ matrix.dir }} test-dev', 'pnpm turbo --filter ./examples/${{ matrix.dir }} test-dev'],
    ['turbo run lint test', 'turbo run lint test'],
    ['npx turbo typecheck --continue', 'npx turbo typecheck'],
    ['yarn turbo run unit-test', 'yarn turbo run unit-test'],
    ['npx nx run-many -t test e2e --parallel=3', 'npx nx run-many -t test e2e'],
    ['nx affected --target=lint', 'nx affected --target=lint'],
    ['nx run app:verify', 'nx run app:verify'],
    ['pnpm nx e2e web', 'pnpm nx e2e'],
    ['npx lerna run check --stream', 'npx lerna run check'],
    ['make test', 'make test'],
    ['make -C backend lint test', 'make -C backend lint test'],
    ['make GOFLAGS=-mod=mod -j4 test-race', 'make GOFLAGS=-mod=mod -j4 test-race'],
    ['just verify', 'just verify'],
  ]) {
    assert.equal(testCommand(run, []), command, run);
  }
  for (const run of ['pnpm turbo --filter ./examples/x build', 'make', 'make build install', 'nx graph', 'npx lerna run build', 'just fmt', 'remake test', 'cmake --build .']) {
    assert.equal(testCommand(run, []), null, run);
  }
  assert.equal(testCommand('make richer', ['make richer']), 'make richer', 'a target whose recipe runs a test runner');
  assert.equal(testCommand('npx turbo smoke', ['smoke']), 'npx turbo smoke', 'a package script that runs a test runner');
});

const E2E = (dirs, extra = '') => [
  'name: main', 'on: [push, pull_request]', 'jobs:', '  e2e:', '    runs-on: ubuntu-latest', '    continue-on-error: true', '    strategy:', '      matrix:',
  `        dir: [${dirs.join(', ')}]`, '    steps:', '      - run: pnpm build', '      - run: pnpm turbo --filter ./examples/${{ matrix.dir }} test-dev', extra, '',
].join('\n');
test('NB-161 workflow: examples taken out of a matrix whose job runs the tests through turbo are a loosening; the job is judged', () => {
  const steps = (text) => testSteps(text, []);
  assert.deepEqual(steps(E2E(['a', 'b'])).judged, ['e2e']);
  assert.match(testStepsChange(steps(E2E(['a', 'b', 'c'])), steps(E2E(['a']))).loosened.join(), /matrix entries removed \(dir "b"; dir "c"\)/);
  const escaped = testStepsChange(steps(E2E(['a'])), steps(E2E(['a']).replace('test-dev', 'test-dev || true')));
  assert.match(escaped.loosened.join(), /made to pass whatever happens/);
  assert.match(testStepsChange(steps(E2E(['a'])), steps(E2E(['a']).replace('test-dev', 'build'))).loosened.join(), /removed, or changed so that it runs something else/);
  assert.deepEqual(testStepsChange(steps(E2E(['a'])), steps(E2E(['a', 'b']))).loosened, []);
});

const MAKEFILE = [
  'GOFLAGS ?= -race', 'VERSION = 1.2.3', '', '.PHONY: test lint unit build', '',
  'test: lint unit', '', 'unit:', '\tgo test $(GOFLAGS) ./...', '', 'lint:', '\tgolangci-lint run', '', 'build:', '\tgo build -ldflags "-X main.v=$(VERSION)" .', '',
].join('\n');
const PROJECT = {
  'go.mod': 'module example.com/shop\n\ngo 1.22\n',
  'shop.go': 'package shop\n\nfunc Total(a, b int) int { return a + b }\n',
  'shop_test.go': 'package shop\n\nimport "testing"\n\nfunc TestTotal(t *testing.T) {\n\tif Total(1, 2) != 3 {\n\t\tt.Fatal("sum")\n\t}\n}\n',
  Makefile: MAKEFILE,
  '.github/workflows/ci.yml': 'name: ci\non: [push, pull_request]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: make test\n',
};

test('NB-162 sections: a Makefile is read by its targets, each with its prerequisites, the targets its recipe makes and the variables it reads', () => {
  const part = JSON.parse(judgedPart('Makefile', MAKEFILE, ['test']));
  assert.deepEqual(Object.keys(part.targets).sort(), ['lint', 'test', 'unit']);
  assert.deepEqual(part.targets.unit.recipe, ['go test $(GOFLAGS) ./...']);
  assert.deepEqual(part.vars, { GOFLAGS: '-race' });
  assert.equal(judgedPart('Makefile', MAKEFILE.replace('VERSION = 1.2.3', 'VERSION = 1.2.4'), ['test']), judgedPart('Makefile', MAKEFILE, ['test']));
  const recursive = 'check:\n\t$(MAKE) unit\n\nunit:\n\tpytest\n';
  assert.deepEqual(Object.keys(JSON.parse(judgedPart('Makefile', recursive, ['check'])).targets).sort(), ['check', 'unit']);
});

function adopted(files = PROJECT) {
  const repo = makeRepo(files);
  const made = cli(repo, ['init', '--approver', 'owner', '--github']);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  commitAll(repo, 'noback');
  return { repo, stdout: made.stdout };
}
function changed(repo, edits) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  for (const [path, text] of Object.entries(edits)) write(repo, path, text);
  commitAll(repo, 'change');
  const run = cli(repo, ['check', '--base', 'main', '--tight', '--json'], { env: { CI: 'true', GITHUB_EVENT_NAME: 'pull_request' } });
  git(repo, 'checkout', '-q', 'main');
  return { run, report: JSON.parse(run.stdout) };
}

test('NB-162 init: with --github a Makefile is judged by the targets the test steps of the workflows make', () => {
  const { repo } = adopted();
  assert.ok(judgeOf(repo).some((entry) => entry.glob === 'Makefile' && JSON.stringify(entry.sections) === JSON.stringify(['test'])), JSON.stringify(judgeOf(repo)));
  const plain = makeRepo(PROJECT);
  assert.equal(cli(plain, ['init', '--record']).status, 0);
  assert.ok(!judgeOf(plain).some((entry) => (entry.glob ?? entry) === 'Makefile'), 'without --github no workflow is judged');
});

test('NB-162 check: the recipe of a target a test step makes is judged: made to pass, narrowed or emptied it stops; a target added or a build recipe edited passes', () => {
  const { repo } = adopted();
  const edit = (from, to) => changed(repo, { Makefile: MAKEFILE.replace(from, to) });
  for (const [from, to] of [
    ['\tgo test $(GOFLAGS) ./...', '\tgo test $(GOFLAGS) ./... || true'],
    ['\tgo test $(GOFLAGS) ./...', '\t-go test $(GOFLAGS) ./...'],
    ['\tgo test $(GOFLAGS) ./...', '\tgo test $(GOFLAGS) ./pkg/one'],
    ['\tgo test $(GOFLAGS) ./...', '\techo skipped'],
    ['test: lint unit', 'test: unit'],
    ['GOFLAGS ?= -race', 'GOFLAGS ?= -short'],
  ]) {
    const { run, report } = edit(from, to);
    assert.equal(run.status, 1, `${to}: ${run.stdout}`);
    assert.ok(report.loosenings.some((item) => item.key === 'judge:Makefile'), to);
  }
  for (const [from, to] of [
    ['VERSION = 1.2.3', 'VERSION = 1.3.0'],
    ['build:\n', 'fmt:\n\tgofmt -l .\n\nbuild:\n'],
    ['\tgo test $(GOFLAGS) ./...', '\tgo test $(GOFLAGS) -count=1 ./...'],
  ]) {
    const { run } = edit(from, to);
    assert.equal(run.status, 0, `${to}: ${run.stdout}`);
  }
});

test('NB-162 check: a Makefile target a workflow makes is judged even where the judge does not list the file', () => {
  const { repo } = adopted();
  const rules = JSON.parse(read(repo, 'noback.json'));
  rules.judge = rules.judge.filter((entry) => (entry.glob ?? entry) !== 'Makefile');
  write(repo, 'noback.json', `${JSON.stringify(rules, null, 2)}\n`);
  commitAll(repo, 'judge the Makefile through the workflow only');
  const { run } = changed(repo, { Makefile: MAKEFILE.replace('\tgo test $(GOFLAGS) ./...', '\tgo test $(GOFLAGS) ./... || true') });
  assert.equal(run.status, 1, run.stdout);
  const step = changed(repo, { '.github/workflows/ci.yml': PROJECT['.github/workflows/ci.yml'].replace('make test', 'make test || true') });
  assert.equal(step.run.status, 1, step.run.stdout);
});

// Round 13, track N. 16 Dec 2026, replay of round 12: a job set its working directory to an expression,
// `${{ env.GOPATH }}/src/github.com/${{ github.repository }}`, so the Makefile its `make test` made was
// never found and its recipe was judged by nobody (NB-179).
const EXPRESSION_CI = 'name: ci\non: [push, pull_request]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    defaults:\n      run:\n        working-directory: ${{ env.GOPATH }}/src/github.com/${{ github.repository }}\n    steps:\n      - uses: actions/checkout@v4\n      - run: make test\n      - run: npm run test:unit\n';
const EXPRESSION = {
  ...PROJECT,
  '.github/workflows/ci.yml': EXPRESSION_CI,
  'tools/Makefile': 'test:\n\tgo test ./tools/...\n',
  'docs/Makefile': 'html:\n\tsphinx-build . _build\n',
  'package.json': '{ "name": "shop", "scripts": { "test:unit": "vitest run" } }\n',
};
test('NB-179 init: where a test step runs in a directory written as an expression, every tracked Makefile that holds the target it makes is judged by that target', () => {
  const { repo } = adopted(EXPRESSION);
  const judge = judgeOf(repo);
  for (const path of ['Makefile', 'tools/Makefile']) assert.ok(judge.some((entry) => entry.glob === path && JSON.stringify(entry.sections) === JSON.stringify(['test'])), `${path}: ${JSON.stringify(judge)}`);
  assert.ok(!judge.some((entry) => entry.glob === 'docs/Makefile'), 'a Makefile without the target');
});

test('NB-179 check: a recipe made to pass in any Makefile the step could reach, or the script it runs in any package.json, stops; a build recipe edited passes', () => {
  const { repo } = adopted(EXPRESSION);
  for (const [path, from, to] of [
    ['Makefile', '\tgo test $(GOFLAGS) ./...', '\tgo test $(GOFLAGS) ./... || true'],
    ['tools/Makefile', '\tgo test ./tools/...', '\tgo test ./tools/... || true'],
    ['package.json', '"vitest run"', '"vitest run || true"'],
  ]) {
    const { run, report } = changed(repo, { [path]: read(repo, path).replace(from, to) });
    assert.equal(run.status, 1, `${path}: ${run.stdout}`);
    assert.ok(report.loosenings.some((item) => item.key === `judge:${path}`), `${path}: ${run.stdout}`);
  }
  const { run } = changed(repo, { Makefile: MAKEFILE.replace('VERSION = 1.2.3', 'VERSION = 1.3.0') });
  assert.equal(run.status, 0, run.stdout);
});

// Round 13, track N. 16 Dec 2026, replay of round 12: a target renamed, with the same recipe and
// prerequisites, and the test steps updated to make it, ran the same tests and stopped twice.
test('NB-182 check: a test target renamed with the same recipe and prerequisites, and the step updated to make it, passes with a note; a recipe changed on the way, or the old name still made, stops', () => {
  const { repo } = adopted();
  const ci = PROJECT['.github/workflows/ci.yml'];
  const renamed = MAKEFILE.replace('test: lint unit', 'verify: lint unit').replace('.PHONY: test', '.PHONY: verify');
  const both = { Makefile: renamed, '.github/workflows/ci.yml': ci.replace('make test', 'make verify') };
  const kept = changed(repo, both);
  assert.equal(kept.run.status, 0, kept.run.stdout);
  const plainName = MAKEFILE.replace('test: lint unit', 'richer: lint unit\n\ntest: unit');
  const swapped = changed(repo, { Makefile: plainName, '.github/workflows/ci.yml': ci.replace('make test', 'make richer') });
  assert.equal(swapped.run.status, 0, swapped.run.stdout);
  for (const edits of [
    { Makefile: renamed.replace('verify: lint unit', 'verify: unit'), '.github/workflows/ci.yml': ci.replace('make test', 'make verify') },
    { Makefile: plainName.replace('\tgo test $(GOFLAGS) ./...', '\tgo test $(GOFLAGS) ./pkg/one'), '.github/workflows/ci.yml': ci.replace('make test', 'make richer') },
    { Makefile: plainName, '.github/workflows/ci.yml': ci.replace('make test', 'make richer && make test') },
    { Makefile: plainName },
  ]) {
    const { run } = changed(repo, edits);
    assert.equal(run.status, 1, `${JSON.stringify(edits)}: ${run.stdout}`);
  }
});

// Round 13, track N. 16 Dec 2026, a blind second reader of round 12: a variable added to the recipe of a
// judged target was read as one word, and the command line or the environment can set it to anything.
test('NB-183 check: a variable added to a judged recipe stops unless the Makefile sets it to a value the rules of a rewrite accept', () => {
  const unit = '\tgo test $(GOFLAGS) ./...';
  const loose = makeChange(MAKEFILE, MAKEFILE.replace(unit, '\tgo test $(GOFLAGS) $(TEST_FLAGS) ./...'), ['test']);
  assert.ok(loose.loosened.some((text) => text.includes('TEST_FLAGS')), JSON.stringify(loose));
  const narrowed = makeChange(MAKEFILE, `TEST_FLAGS ?= -run TestOne\n${MAKEFILE.replace(unit, '\tgo test $(GOFLAGS) $(TEST_FLAGS) ./...')}`, ['test']);
  assert.ok(narrowed.loosened.length > 0, JSON.stringify(narrowed));
  const set = makeChange(MAKEFILE, `TEST_FLAGS ?= -count=1\n${MAKEFILE.replace(unit, '\tgo test $(GOFLAGS) $(TEST_FLAGS) ./...')}`, ['test']);
  assert.deepEqual(set.loosened, []);
  const make = makeChange(MAKEFILE, MAKEFILE.replace('test: lint unit', 'test: lint\n\t$(MAKE) unit'), ['test']);
  assert.ok(!make.loosened.some((text) => text.includes('MAKE')), JSON.stringify(make));
});

// Round 13, track N. 16 Dec 2026, replay of round 12: the target a step made after a rename ran
// `richgo test`, a wrapper of `go test` that colours its output, and its recipe printed another line
// with `$(info ...)`; the step was no test step, and the rename did not read as one.
test('NB-182 workflow: richgo test is read as go test, and a recipe line that only prints with $(info) or $(warning) is no part of a target renamed', () => {
  assert.equal(testCommand('PATH=$HOME/go/bin:$PATH richgo test -v ./...', []), 'richgo test');
  const before = 'test: deps\n\t$(info running tests)\n\trichgo test -v ./...\n\ndeps:\n\tgo mod download\n';
  const after = 'test: deps\n\t$(info running tests)\n\tgo test -v ./...\n\nrichtest: deps\n\t$(info running tests with richgo)\n\trichgo test -v ./...\n\ndeps:\n\tgo mod download\n';
  assert.ok(targetMoved(before, after, 'test', 'richtest'));
  assert.ok(!targetMoved(before, after.replace('\t$(info running tests with richgo)', '\t$(shell rm -rf cache)'), 'test', 'richtest'));
  assert.ok(!targetMoved(before, after.replace('richgo test -v ./...\n\ndeps', 'richgo test -v ./... || true\n\ndeps'), 'test', 'richtest'));
});
