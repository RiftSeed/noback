// Round 13, track N. 16 Dec 2026, replay of round 12: Go 1.14 left the matrix of a job that ran its tests
// while go.mod still said `go 1.14`, and passed, since the axis fed only `actions/setup-go` and an older
// version dropped beside a newer one passed (NB-117). Go 1.15 and 1.16 left the matrix of another project
// the same way. An axis a `setup-*` action reads as the version of its runtime decides what the tests run
// on: a version may leave it only below the support floor of the change (NB-178).
import test from 'node:test';
import assert from 'node:assert/strict';
import { goFloorOf, nodeFloorOf } from '../src/floors.mjs';
import { testSteps, testStepsChange } from '../src/workflow.mjs';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const JOB = (matrix, setup) => `on: [push, pull_request]\njobs:\n  t:\n    runs-on: ubuntu-latest\n    strategy:\n      matrix:\n${matrix}    steps:\n      - uses: actions/checkout@v4\n${setup}      - run: make test\n`;
const GO = '      - uses: actions/setup-go@v5\n        with:\n          go-version: ${{ matrix.go }}\n';
const GO_MINOR = '      - uses: actions/setup-go@v5\n        with:\n          go-version: 1.${{ matrix.go }}.x\n';
const NODE = '      - uses: actions/setup-node@v4\n        with:\n          node-version: ${{ matrix.node }}\n';
const UV = '      - uses: astral-sh/setup-uv@v6\n        with:\n          python-version: ${{ matrix.python }}\n          version: ${{ matrix.uv }}\n';
const change = (from, to, setup, floors = {}) => testStepsChange(testSteps(JOB(from, setup), ['make test']), testSteps(JOB(to, setup), ['make test']), { runtimeFloor: (kind) => floors[kind] ?? null });
const loose = (...args) => change(...args).loosened.join('; ');

test('NB-178 floors: the go line of go.mod and the oldest version engines.node admits are read; a range with no lower bound is none', () => {
  assert.deepEqual(goFloorOf('module example.com/a\n\ngo 1.14\n'), [1, 14]);
  assert.deepEqual(goFloorOf('module x\ngo 1.22.3 // patch\ntoolchain go1.23.0\n'), [1, 22, 3]);
  assert.equal(goFloorOf('module x\n'), null);
  for (const [range, floor] of [['>=18', [18]], ['^18.17.0 || >=20', [18, 17, 0]], ['18.x', [18]], ['>= 20.9.0', [20, 9, 0]]]) assert.deepEqual(nodeFloorOf(JSON.stringify({ engines: { node: range } })), floor, range);
  for (const text of ['{"engines":{"node":"<20"}}', '{}', 'not json', '{"engines":{"node":"*"}}']) assert.equal(nodeFloorOf(text), null, text);
});

test('NB-178 matrix: a version a setup action reads may leave the matrix below the support floor of the change, or when the same version stays; the rest of NB-117 holds for other axes', () => {
  for (const [from, to, setup, floors] of [
    ['        go: [1.14.x, 1.15.x]\n', '        go: [1.15.x]\n', GO, { go: { before: [1, 14], after: [1, 15] } }],
    ['        go: [1.14.x, 1.15.x]\n', '        go: [1.15.x]\n', GO, { go: { before: [1, 15], after: [1, 15] } }],
    ['        go: [1.14.x, 1.15.x]\n', '        go: ["1.14", "1.15"]\n', GO, {}],
    ['        go: [15, 16]\n', '        go: [16]\n', GO_MINOR, { go: { before: [1, 15], after: [1, 16] } }],
    ['        node: [18, 20]\n', '        node: [20, 22]\n', NODE, { node: { before: [18], after: [20] } }],
    ['        python: ["3.9", "3.12"]\n        uv: ["0.5", "0.6"]\n', '        python: ["3.12"]\n        uv: ["0.6"]\n', UV, { python: { before: [3, 9], after: [3, 10] } }],
    ['        include:\n          - {go: 1.14.x, os: windows}\n          - {go: 1.15.x, os: windows}\n', '        include:\n          - {go: 1.15.x, os: windows}\n', GO, { go: { before: [1, 14], after: [1, 15] } }],
    ['        go: [1.15.x]\n        node: [20, 22]\n', '        go: [1.15.x]\n        node: [22]\n', GO, {}],
  ]) {
    assert.equal(loose(from, to, setup, floors), '', `${from} → ${to}`);
  }
  assert.match(change('        go: [1.14.x, 1.15.x]\n', '        go: [1.15.x]\n', GO, { go: { before: [1, 14], after: [1, 15] } }).stricter.join('; '), /below the support floor/);
});

test('NB-178 attack: a version a setup action reads dropped with the floor unchanged, with no floor known, or as an include row, stays a loosening', () => {
  for (const [from, to, setup, floors] of [
    ['        go: [1.14.x, 1.15.x]\n', '        go: [1.15.x]\n', GO, { go: { before: [1, 14], after: [1, 14] } }],
    ['        go: [1.14.x, 1.15.x]\n', '        go: [1.15.x]\n', GO, {}],
    ['        go: [15, 16, 17]\n', '        go: [16, 17]\n', GO_MINOR, { go: { before: [1, 15], after: [1, 15] } }],
    ['        node: [18, 20]\n', '        node: [20, 22]\n', NODE, { node: { before: [18], after: [18] } }],
    ['        python: ["3.9", "3.12"]\n        uv: ["0.6"]\n', '        python: ["3.12"]\n        uv: ["0.6"]\n', UV, { python: { before: [3, 9], after: [3, 9] } }],
    ['        include:\n          - {go: 1.14.x, os: windows}\n          - {go: 1.15.x, os: windows}\n', '        include:\n          - {go: 1.15.x, os: windows}\n', GO, { go: { before: [1, 14], after: [1, 14] } }],
    ['        go: [1.14.x, 1.15.x]\n', '        go: [1.14.x, 1.16.x]\n', GO, { go: { before: [1, 14], after: [1, 15] } }],
  ]) {
    assert.match(loose(from, to, setup, floors), /matrix entries removed that give the tests a version of their runtime through a setup action/, `${from} → ${to}`);
  }
});

test('NB-178 check: Go 1.14 dropped from the matrix while go.mod says go 1.14 stops; with go.mod raised in the same change it passes', () => {
  const ci = JOB('        go: [1.14.x, 1.15.x]\n        os: [ubuntu-latest, windows-latest]\n', GO).replace('make test', 'go test ./...');
  const repo = makeRepo({
    'go.mod': 'module example.com/shop\n\ngo 1.14\n',
    'shop.go': 'package shop\n\nfunc Total(a, b int) int { return a + b }\n',
    'shop_test.go': 'package shop\n\nimport "testing"\n\nfunc TestTotal(t *testing.T) {\n\tif Total(1, 2) != 3 {\n\t\tt.Fatal("sum")\n\t}\n}\n',
    '.github/workflows/ci.yml': ci,
  });
  assert.equal(cli(repo, ['init', '--approver', 'owner', '--github']).status, 0);
  commitAll(repo, 'noback');
  const attempt = (edits) => {
    git(repo, 'checkout', '-q', '-B', 'change', 'main');
    for (const [path, text] of Object.entries(edits)) write(repo, path, text);
    commitAll(repo, 'change');
    const run = cli(repo, ['check', '--base', 'main', '--tight'], { env: { CI: 'true', GITHUB_EVENT_NAME: 'pull_request' } });
    git(repo, 'checkout', '-q', 'main');
    return run;
  };
  const dropped = attempt({ '.github/workflows/ci.yml': ci.replace('[1.14.x, 1.15.x]', '[1.15.x]') });
  assert.equal(dropped.status, 1, dropped.stdout);
  assert.match(dropped.stdout, /a version of their runtime through a setup action.*go "1\.14\.x"/);
  const raised = attempt({ '.github/workflows/ci.yml': ci.replace('[1.14.x, 1.15.x]', '[1.15.x]'), 'go.mod': 'module example.com/shop\n\ngo 1.15\n' });
  assert.equal(raised.status, 0, raised.stdout);
});

// Round 13, track N. 16 Dec 2026, replay of round 12: GO111MODULE=off dropped beside a Go version added.
test('NB-181 env: GO111MODULE off dropped or turned on, in a job or a step, passes with a note; any other runner setting of Go changed stays a loosening', () => {
  const ENV = (env) => `on: [push]\njobs:\n  t:\n    runs-on: ubuntu-latest\n${env}    steps:\n      - run: go test ./...\n`;
  const move = (from, to) => testStepsChange(testSteps(ENV(from), []), testSteps(ENV(to), []));
  for (const to of ['', '    env:\n      GO111MODULE: on\n', '    env:\n      GO111MODULE: auto\n']) {
    const found = move('    env:\n      GO111MODULE: off\n', to);
    assert.deepEqual(found.loosened, [], to);
    assert.match(found.stricter.join('; '), /GO111MODULE "off" → .*module mode as go\.mod says/);
  }
  for (const [from, to] of [
    ['    env:\n      GO111MODULE: on\n', '    env:\n      GO111MODULE: off\n'],
    ['    env:\n      GO111MODULE: off\n', '    env:\n      GOFLAGS: -short\n'],
    ['    env:\n      GO111MODULE: off\n', '    env:\n      GO111MODULE: on\n      GOFLAGS: -run=TestOne\n'],
  ]) {
    assert.match(move(from, to).loosened.join('; '), /its env changed/, to);
  }
});
