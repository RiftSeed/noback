// Round 14, track P. 16 Dec 2026, the replay of trpc after round 14: three commits wrote new tests as
// `it.fails` to document bugs the project knew of, and each took a record. A test the change adds that
// it marks to fail says something of itself (NB-190): in mode review the approval of the pull request
// settles it, with no record and a warning that names it. The same marker put on a test the base held
// turns a test that passed into an expected failure, and still takes a record (NB-212).
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { approvedBy, cli, commitAll, git, makeRepo, tmp, write } from './helpers.mjs';

const TOTAL = "import { expect, test } from 'vitest'\nimport { total } from './total'\n\ntest('total', () => {\n  expect(total(1, 2)).toBe(3)\n})\n";
const PROJECT = {
  'package.json': JSON.stringify({ name: 'shop', scripts: { test: 'vitest run' }, devDependencies: { vitest: '3.0.0' } }, null, 2),
  'src/total.ts': 'export const total = (a: number, b: number) => a + b\n',
  'src/total.test.ts': TOTAL,
  'pkg/core.py': 'def one():\n    return 1\n',
  'tests/test_core.py': 'from pkg.core import one\n\n\ndef test_one():\n    assert one() == 1\n',
};

function adopted(mode) {
  const repo = makeRepo(PROJECT);
  assert.equal(cli(repo, ['init', ...mode]).status, 0);
  commitAll(repo, 'noback');
  return repo;
}

// The change on a branch, tightened against main as the check asks, then checked as on a pull request.
function changed(repo, edits, { approver, json = false, actions = false } = {}) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  for (const [path, text] of Object.entries(edits)) write(repo, path, text);
  commitAll(repo, 'change');
  const tightened = cli(repo, ['tighten', '--base', 'main']);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'lock');
  const approvals = approver === undefined ? [] : ['--approvals', approvedBy(repo, approver)];
  const run = cli(repo, ['check', '--base', 'main', '--tight', ...approvals, ...(json ? ['--json'] : [])], { env: { GITHUB_EVENT_NAME: 'pull_request', ...(actions ? { GITHUB_STEP_SUMMARY: join(tmp(), 'summary.md') } : {}) } });
  git(repo, 'checkout', '-q', 'main');
  return { ...run, tightened };
}

const NEW_FAILS = {
  'one it.fails': { 'src/total.test.ts': `${TOTAL}\ntest.fails('rounds a half cent up (known bug)', () => {\n  expect(total(0.005, 0)).toBe(0.01)\n})\n` },
  'a table of it.fails in a new file': {
    'src/round.test.ts': "import { expect, it } from 'vitest'\n\nit.fails.each([\n  [0.005, 0.01],\n  [0.015, 0.02],\n])('rounds %d to %d (known bug)', (a, b) => {\n  expect(Math.round(a * 100) / 100).toBe(b)\n})\n",
  },
  'test.failing of Jest': { 'src/total.test.ts': `${TOTAL}\ntest.failing('adds strings (known bug)', () => {\n  expect(total(1, 2)).toBe(4)\n})\n` },
  'a new pytest xfail': { 'tests/test_core.py': `${PROJECT['tests/test_core.py']}\n\n@pytest.mark.xfail(reason="known bug")\ndef test_two():\n    assert one() == 2\n`.replace('from pkg', 'import pytest\n\nfrom pkg') },
};

test('NB-212 review: a new test marked to fail waits for an approver at the head, then passes with no record and a warning that names it', () => {
  const repo = adopted(['--approver', 'owner']);
  for (const [what, edits] of Object.entries(NEW_FAILS)) {
    const waiting = changed(repo, edits);
    assert.equal(waiting.status, 1, `${what}: ${waiting.stdout}`);
    assert.match(waiting.stdout, /pending approval/, what);
    assert.match(waiting.tightened.stdout, /^raised skipped-tests: .*the approval of the pull request settles it, with no record$/m, what);
    const approved = changed(repo, edits, { approver: 'owner', actions: true });
    assert.equal(approved.status, 0, `${what}: ${approved.stdout}`);
    assert.match(approved.stdout, /^::warning file=[^,\n]+,line=\d+,title=noback claim to confirm::/m, what);
    assert.match(approved.stdout, /the approver confirms: the change adds tests marked to fail, known failures it documents: .*titled "/, what);
    assert.equal(changed(repo, edits, { approver: 'dev' }).status, 1, `${what}: the author approves`);
  }
});

test('NB-212 review: a test the base held, marked to fail, takes a record even once the owner approves; so does a new test that is only skipped', () => {
  const repo = adopted(['--approver', 'owner']);
  const cases = {
    'it.fails on a test of the base': { 'src/total.test.ts': TOTAL.replace("test('total'", "test.fails('total'") },
    'xfail on a test of the base': { 'tests/test_core.py': 'import pytest\n\nfrom pkg.core import one\n\n\n@pytest.mark.xfail\ndef test_one():\n    assert one() == 1\n' },
    'a test moved to a new file and marked to fail': { 'src/total.test.ts': "import { expect, test } from 'vitest'\n", 'src/moved.test.ts': TOTAL.replace("test('total'", "test.fails('total'") },
    'a new test skipped': { 'src/total.test.ts': `${TOTAL}\ntest.skip('rounds a half cent up', () => {\n  expect(total(0.005, 0)).toBe(0.01)\n})\n` },
  };
  for (const [what, edits] of Object.entries(cases)) {
    const run = changed(repo, edits, { approver: 'owner', json: true });
    assert.equal(run.status, 1, `${what}: ${run.stdout}`);
    assert.equal(JSON.parse(run.stdout).ratchets['skipped-tests'].verdict, 'slipped', what);
  }
});

test('NB-212 modes: outside mode review a new test marked to fail is not taken: the check asks for a record', () => {
  const repo = adopted(['--record']);
  const run = changed(repo, NEW_FAILS['one it.fails']);
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stdout, /noback deviate skipped-tests --why/);
});
