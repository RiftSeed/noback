// Round 17, track A2. 17 Dec 2026, replay of round 17 on six repositories Noback had never seen: CI
// upkeep stopped where every test of the base still ran. A runner pinned within its family, versions
// named by an alias, a pre-release allowed to fail, an exclude of a version added, a toolchain kept local,
// a job needed swapped, a shell set for one plain command, a preview workflow whose tests the CI workflow
// runs on every pull request, and versions dropped with the support the change declares. Each rule is
// stated for any repository, with the shortcuts beside it that must still stop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { expandMatrix, holdsFor } from '../src/tuples.mjs';
import { testSteps, testStepsChange } from '../src/workflow.mjs';
import { approvedBy, cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const judge = (from, to, context = {}) => testStepsChange(testSteps(from, []), testSteps(to, []), { runtimeFloor: () => null, ...context });
const loose = (result) => result.loosened.join('; ');
const notes = (result) => result.stricter.join('; ');
const floors = (map) => ({ runtimeFloor: (kind) => map[kind] ?? null });

// A job of a Python library on three runners, with its test step and what the rows add.
const PY = ({ versions = '["3.8", "3.9", "3.10"]', more = '', job = '', step = '', run = 'pytest' } = {}) => `on: [push, pull_request]
jobs:
  test:
    runs-on: \${{ matrix.os }}
${job}    strategy:
      fail-fast: false
      matrix:
        python-version: ${versions}
        os: [ubuntu-latest, macOS-latest, windows-latest]
${more}    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: \${{ matrix.python-version }}
      - run: ${run}
${step}`;
const PIN = '        exclude:\n          - { python-version: "3.8", os: "macos-latest" }\n        include:\n          - { python-version: "3.8", os: "macos-13" }\n';

test('NB-380 matrix: a version pinned to another runner of the same family, or the pin taken out, passes with a note', () => {
  const pinned = judge(PY(), PY({ more: PIN }));
  assert.equal(loose(pinned), '');
  assert.match(notes(pinned), /job test: every combination of the matrix of the base still runs \(9 at the base, 9 now\), on a runner of the same family/);
  assert.equal(loose(judge(PY({ more: PIN }), PY())), '');
  // A matrix of one runner written in place.
  const one = (matrix) => `on: [push, pull_request]\njobs:\n  lint:\n    runs-on: ${matrix ? '${{ matrix.platform }}' : 'ubuntu-22.04'}\n${matrix ? '    strategy:\n      matrix:\n        platform: [ubuntu-latest]\n' : ''}    steps:\n      - uses: golangci/golangci-lint-action@v9\n`;
  assert.equal(loose(judge(one(true), one(false))), '');
  assert.deepEqual(expandMatrix({ matrix: { a: [1, 2], b: ['x'], exclude: [{ a: 2 }], include: [{ a: 1, c: 'y' }, { a: 3, b: 'z' }] } }), [{ a: 1, b: 'x', c: 'y' }, { a: 3, b: 'z' }]);
});

test('NB-387 attack: an OS family dropped for a version, a version dropped above the floor, a value a test step reads, or a failure let pass stays a loosening', () => {
  for (const [what, more, extra = {}] of [
    ['excluded with no other runner', '        exclude:\n          - { python-version: "3.8", os: "macos-latest" }\n'],
    ['moved to another family', '        exclude:\n          - { python-version: "3.8", os: "macos-latest" }\n        include:\n          - { python-version: "3.8", os: "ubuntu-22.04" }\n'],
  ]) {
    assert.match(loose(judge(PY(), PY({ more, ...extra }))), /matrix entries removed/, what);
  }
  // The runner a test step reads by its value is no runner of the same family.
  const reads = { step: '      - run: pytest --os ${{ matrix.os }}\n' };
  assert.match(loose(judge(PY(reads), PY({ ...reads, more: PIN }))), /matrix entries removed/, 'read by a test step');
  // So is one another step reads, an install step under a condition on the runner.
  const brew = { step: "      - run: brew install openssl\n        if: matrix.os == 'macOS-latest'\n" };
  assert.match(loose(judge(PY(brew), PY({ ...brew, more: PIN }))), /matrix entries removed/, 'read by another step');
  assert.match(loose(judge(PY(), PY({ versions: '["3.9", "3.10"]' }), floors({ python: { before: [3, 8], after: [3, 8] } }))), /matrix entries removed/, 'above the floor');
  assert.match(loose(judge(PY(), PY({ versions: '["3.8", "3.9", "3.10", "3.11"]', job: '    continue-on-error: true\n' }))), /continue-on-error/, 'every failure');
  assert.match(loose(judge(PY(), PY({ versions: '["3.8", "3.9", "3.10", "3.11"]', job: "    continue-on-error: ${{ matrix.python-version == '3.9' }}\n" }))), /continue-on-error/, 'a version of the base');
  const go = (versions) => `on: [push, pull_request]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    strategy:\n      matrix:\n        go-version: [${versions}]\n    steps:\n      - uses: actions/setup-go@v5\n        with:\n          go-version: \${{ matrix.go-version }}\n      - run: go test ./...\n`;
  assert.match(loose(judge(go('1.14.x, 1.15.x, 1.16.x'), go('1.17.x'), floors({ go: { before: [1, 13], after: [1, 13] } }))), /support floor not raised past them/, 'Go cut to one newer version, the floor kept');
  const node = (exclude) => `on: [push, pull_request]\njobs:\n  test:\n    runs-on: \${{ matrix.os }}\n    strategy:\n      matrix:\n        node-version: ['18.18', '20']\n        os: [ubuntu-latest, windows-latest]\n${exclude}    steps:\n      - uses: actions/setup-node@v4\n        with:\n          node-version: \${{ matrix.node-version }}\n      - run: npm test\n`;
  assert.match(loose(judge(node(''), node("        exclude:\n          - os: windows-latest\n            node-version: '18.18'\n"))), /matrix entries removed \(exclude/, 'a pair of the base excluded');
});

const GO = (versions, floorNamed = '') => `on: [push, pull_request]\njobs:\n  build:\n    runs-on: ubuntu-latest\n    strategy:\n      matrix:\n        go_version:\n${versions.map((item) => `          - "${item}"\n`).join('')}    steps:\n      - uses: actions/setup-go@v5\n        with:\n          go-version: \${{ matrix.go_version }}\n      - run: go test -v -race ./...${floorNamed}\n`;

test('NB-381 alias: stable and oldstable stand for the two newest releases the base names, and lts/* for the newest long-term line it names', () => {
  const moved = judge(GO(['1.20', '1.21']), GO(['stable', 'oldstable']), floors({ go: { before: [1, 17], after: [1, 17] } }));
  assert.equal(loose(moved), '');
  assert.match(notes(moved), /oldstable as 1\.20, stable as 1\.21/);
  const node = (values) => `on: [push, pull_request]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    strategy:\n      matrix:\n        node: [${values}]\n    steps:\n      - uses: actions/setup-node@v4\n        with:\n          node-version: \${{ matrix.node }}\n      - run: npm test\n`;
  assert.equal(loose(judge(node('22, 23'), node("'lts/*', 23"))), '');
});

test('NB-381 attack: an alias for a version the base does not name, for the floor, or for a line not yet long-term stays a loosening', () => {
  assert.match(loose(judge(GO(['1.17', '1.21']), GO(['stable', 'oldstable']), floors({ go: { before: [1, 17], after: [1, 17] } }))), /matrix entries removed/, 'the version before the newest not named');
  assert.match(loose(judge(GO(['1.20', '1.21']), GO(['stable', 'oldstable']), floors({ go: { before: [1, 20], after: [1, 20] } }))), /matrix entries removed/, 'oldstable for the floor');
  const node = (values) => `on: [push, pull_request]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    strategy:\n      matrix:\n        node: [${values}]\n    steps:\n      - uses: actions/setup-node@v4\n        with:\n          node-version: \${{ matrix.node }}\n      - run: npm test\n`;
  assert.match(loose(judge(node('20, 22'), node("'lts/*'"))), /matrix entries removed/, 'lts/* for the newest line named');
  assert.match(loose(judge(GO(['1.20', '1.21']), GO(['latest', 'oldstable']))), /matrix entries removed/, 'another word');
});

test('NB-382 failure: continue-on-error that holds only for combinations the change adds passes with a note', () => {
  const pre = judge(PY({ versions: '["3.12", "3.13-dev"]' }), PY({ versions: '["3.12", "3.13", "3.14-dev"]', job: "    continue-on-error: ${{ matrix.python-version == '3.14-dev' }}\n" }));
  assert.equal(loose(pre), '');
  assert.match(notes(pre), /every combination of the matrix of the base still runs/);
  assert.equal(holdsFor("${{ matrix.v == 'A' || matrix.os != 'linux' }}", { v: 'a', os: 'linux' }), true);
  assert.equal(holdsFor("${{ startsWith(matrix.v, '3') }}", { v: '3' }), null);
});

test('NB-383 exclude: an exclude entry that matches no combination the base ran passes with a note', () => {
  const added = judge(PY({ versions: '["3.10", "pypy-3.10"]' }), PY({ versions: '["3.10", "pypy-3.10", "pypy-3.11"]', more: '        exclude:\n          - { python-version: "pypy-3.11", os: "windows-latest" }\n' }));
  assert.equal(loose(added), '');
  assert.match(notes(added), /exclude entries added that match no combination the base ran/);
  // The case of a runner does not hide a pair of the base.
  assert.match(loose(judge(PY({ versions: '["3.10", "pypy-3.10"]' }), PY({ versions: '["3.10", "pypy-3.10"]', more: '        exclude:\n          - { python-version: "pypy-3.10", os: "Windows-Latest" }\n' }))), /matrix entries removed/);
});

const FILE_ENV = (env) => `on: [push, pull_request]\n${env}jobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/setup-go@v5\n        with:\n          go-version: '1.22'\n      - run: go test ./...\n`;

test('NB-384 toolchain: GOTOOLCHAIN set to local, so go runs the version set up, passes with a note', () => {
  const local = judge(FILE_ENV(''), FILE_ENV('env:\n  GOTOOLCHAIN: local\n'));
  assert.equal(loose(local), '');
  assert.match(notes(local), /GOTOOLCHAIN set to local/);
  for (const [what, from, to] of [['another toolchain', '', 'env:\n  GOTOOLCHAIN: go1.23.0\n'], ['local taken out', 'env:\n  GOTOOLCHAIN: local\n', ''], ['auto', '', 'env:\n  GOTOOLCHAIN: auto\n']]) {
    assert.match(loose(judge(FILE_ENV(from), FILE_ENV(to))), /GOTOOLCHAIN/, what);
  }
});

const NEEDS = (needs, gate = '', gateA = '') => `on: [push, pull_request]\njobs:\n  build-a:\n    runs-on: ubuntu-latest\n${gateA}    steps:\n      - run: npm run build\n  build-b:\n    runs-on: ubuntu-latest\n${gate}    steps:\n      - run: npm run build\n  test:\n    runs-on: ubuntu-latest\n    needs: ${needs}\n    steps:\n      - run: npm test\n`;

test('NB-385 needs: a job needed swapped for another job of the base that runs on every trigger passes with a note', () => {
  const swapped = judge(NEEDS('build-a'), NEEDS('build-b'));
  assert.equal(loose(swapped), '');
  assert.match(notes(swapped), /needs build-b in place of build-a/);
});

test('NB-385 attack: a job needed added, or swapped for one under a condition or that needs one, stays a loosening', () => {
  assert.match(loose(judge(NEEDS('build-a'), NEEDS('[build-a, build-b]'))), /needs build-b added/, 'added');
  assert.match(loose(judge(NEEDS('build-a'), NEEDS('build-b', "    if: github.event_name == 'push'\n"))), /needs build-b added/, 'a condition');
  assert.match(loose(judge(NEEDS('build-a'), NEEDS('build-b', '    needs: build-a\n', "    if: github.event_name == 'push'\n"))), /needs build-b added/, 'needs a job under a condition');
});

const SHELL = (shell, run = 'go test -race -v ./...') => `on: [push, pull_request]\njobs:\n  test:\n    runs-on: \${{ matrix.os }}\n${shell}    strategy:\n      matrix:\n        os: [ubuntu-latest, windows-latest]\n    steps:\n      - uses: actions/setup-go@v5\n        with:\n          go-version: '1.22'\n      - run: ${run}\n`;

test('NB-386 shell: the run shell of a job set where each test step is one command of plain words passes with a note', () => {
  const bash = judge(SHELL(''), SHELL('    defaults:\n      run:\n        shell: bash\n'));
  assert.equal(loose(bash), '');
  assert.match(notes(bash), /its run shell changed \(null → "bash"\), where each test step it runs is one command of plain words/);
});

test('NB-386 attack: a pipe, two lines, a variable, or a shell outside the plain ones stays a loosening', () => {
  for (const [what, shell, run] of [
    ['a pipe', 'bash', 'go test ./... | tee out.txt'],
    ['two lines', 'bash', '|\n          go vet ./...\n          go test ./...'],
    ['a variable', 'bash', 'go test $PKGS'],
    ['another shell', 'python', 'go test ./...'],
    ['a shell that goes on after a failure', 'bash {0}', 'go test ./...'],
  ]) {
    assert.match(loose(judge(SHELL('', run), SHELL(`    defaults:\n      run:\n        shell: ${shell}\n`, run))), /run shell changed/, what);
  }
});

// A repository with a CI workflow on every pull request and a preview workflow that also tests.
const CI_FLOW = (lint = '      - run: npm run lint\n', on = '  pull_request:\n') => `name: ci\non:\n  push:\n    branches: [main]\n${on}jobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n${lint}      - run: npm run test:unit\n      - run: npm run test:node\n`;
const PREVIEW = (on) => `name: preview\non:\n${on}  workflow_dispatch:\njobs:\n  publish:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm run lint\n      - run: npm test\n      - run: npx publish-preview\n`;
const SITE = {
  'package.json': JSON.stringify({ name: 'kit', scripts: { lint: 'eslint .', test: 'npm run test:unit && npm run test:node', 'test:unit': 'vitest run', 'test:node': 'vitest run --project node' }, devDependencies: { vitest: '3.0.0', eslint: '9.0.0' } }, null, 2),
  '.github/workflows/ci.yml': CI_FLOW(),
  '.github/workflows/preview.yml': PREVIEW('  pull_request:\n  push:\n    branches: ["**"]\n'),
  'src/total.ts': 'export const total = (a: number, b: number) => a + b\n',
  'src/total.test.ts': "import { expect, test } from 'vitest'\nimport { total } from './total'\n\ntest('total', () => {\n  expect(total(1, 2)).toBe(3)\n})\n",
};
function adopted(files, mode = ['--approver', 'owner', '--github']) {
  const repo = makeRepo(files);
  const made = cli(repo, ['init', ...mode]);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  commitAll(repo, 'noback');
  return repo;
}
function changed(repo, edits, { approver, json = false } = {}) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  for (const [path, text] of Object.entries(edits)) write(repo, path, text);
  commitAll(repo, 'change');
  cli(repo, ['tighten', '--base', 'main']);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'lock');
  const approvals = approver === undefined ? [] : ['--approvals', approvedBy(repo, approver)];
  const run = cli(repo, ['check', '--base', 'main', '--tight', ...approvals, ...(json ? ['--json'] : [])], { env: { GITHUB_EVENT_NAME: 'pull_request' } });
  git(repo, 'checkout', '-q', 'main');
  return run;
}

test('NB-388 triggers: a trigger narrowed where another workflow runs every test step of it on every pull request passes with a note', () => {
  const repo = adopted(SITE);
  for (const on of ['  push:\n    branches: ["**", "!main"]\n', '  pull_request_review:\n    types: [submitted]\n']) {
    const run = changed(repo, { '.github/workflows/preview.yml': PREVIEW(on) });
    assert.equal(run.status, 0, run.stdout);
    assert.match(run.stdout, /another workflow runs every test step of this one on every pull request \("npm run lint", "npm test"\)/);
  }
});

test('NB-389 attack: a test step the other workflow does not run, runs only on some pull requests, or stops running stays a loosening', () => {
  const repo = adopted(SITE);
  const narrowed = { '.github/workflows/preview.yml': PREVIEW('  push:\n    branches: ["**"]\n') };
  for (const [what, ci] of [
    ['lint not run there', CI_FLOW('')],
    ['only on some paths', CI_FLOW(undefined, '  pull_request:\n    paths: ["src/**"]\n')],
    ['pull requests dropped there too', CI_FLOW(undefined, '')],
    ['a test step of it under a condition', CI_FLOW("      - run: npm run lint\n        if: github.event_name == 'push'\n")],
  ]) {
    const run = changed(repo, { ...narrowed, '.github/workflows/ci.yml': ci });
    assert.equal(run.status, 1, what);
    assert.match(run.stdout, /preview\.yml: on: pull_request removed/, what);
  }
  const script = changed(repo, { ...narrowed, 'package.json': SITE['package.json'].replace('npm run test:unit && npm run test:node', 'npm run test:unit && npm run test:e2e') });
  assert.equal(script.status, 1, 'a script that runs a command the other workflow does not');
});

const SETUP = (floor, classifiers) => `from setuptools import setup\n\nsetup(\n    name="kit",\n    python_requires=">=${floor}",\n    classifiers=[\n${classifiers.map((item) => `        "Programming Language :: Python :: ${item}",\n`).join('')}    ],\n)\n`;
const RUNS = (versions) => `name: tests\non: [push, pull_request]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    strategy:\n      matrix:\n        python-version: [${versions}]\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-python@v5\n        with:\n          python-version: \${{ matrix.python-version }}\n      - run: pytest\n`;
const PACKAGE = {
  'setup.py': SETUP('3.8', ['3.8', '3.9', '3.10']),
  '.github/workflows/tests.yml': RUNS('"3.8", "3.9", "3.10", "3.11-dev"'),
  'kit/core.py': 'def one():\n    return 1\n',
  'tests/test_core.py': 'from kit.core import one\n\n\ndef test_one():\n    assert one() == 1\n',
};

test('NB-390 support: versions dropped from CI below the support the change declares wait for the approval of the pull request, with no record', () => {
  const repo = adopted(PACKAGE);
  const raised = { 'setup.py': SETUP('3.9', ['3.9', '3.10', '3.11']), '.github/workflows/tests.yml': RUNS('"3.9", "3.10", "3.11"') };
  const waiting = changed(repo, raised, { json: true });
  assert.equal(waiting.status, 1, waiting.stdout);
  const report = JSON.parse(waiting.stdout);
  assert.deepEqual(report.pending_approval, ['settled:judge:.github/workflows/tests.yml']);
  assert.match(report.settled_by_approval[0].asks[0], /the change raises the support it declares and drops from CI only what falls below it: job test: matrix entries removed below the support the change declares \(python-version "3\.8": python 3\.8, below 3\.9 \(setup\.py python_requires\); python-version "3\.11-dev" replaced by its release\)/);
  assert.equal(changed(repo, raised, { approver: 'owner' }).status, 0);
  // Outside mode review it takes a record.
  const recorded = adopted(PACKAGE, ['--record', '--github']);
  const record = changed(recorded, raised);
  assert.equal(record.status, 1, record.stdout);
  assert.match(record.stdout, /loosening not covered: judge:\.github\/workflows\/tests\.yml/);
});

test('NB-391 attack: a version dropped that the declared support still covers, or with no support raised, stays a loosening the approval does not settle', () => {
  const repo = adopted(PACKAGE);
  for (const [what, edits] of [
    ['a supported version dropped beside', { 'setup.py': SETUP('3.9', ['3.9', '3.10']), '.github/workflows/tests.yml': RUNS('"3.10", "3.11"') }],
    ['no support raised', { '.github/workflows/tests.yml': RUNS('"3.9", "3.10", "3.11"') }],
    ['support raised in a comment only', { 'setup.py': `${PACKAGE['setup.py']}# python_requires=">=3.9"\n`, '.github/workflows/tests.yml': RUNS('"3.9", "3.10", "3.11"') }],
  ]) {
    const run = changed(repo, edits, { approver: 'owner' });
    assert.equal(run.status, 1, `${what}: ${run.stdout}`);
    assert.match(run.stdout, /loosening not covered: judge:\.github\/workflows\/tests\.yml/, what);
  }
});
