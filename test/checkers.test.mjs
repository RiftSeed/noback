// Round 12, track M. 16 Dec 2026, replay of round 11: an update of the pre-commit hooks raised mypy, and
// the same change appended `# type: ignore[union-attr]` to a line the new version flags. A coded
// suppression of a checker appended, with no other edit of its line, in the change that raises that
// checker passes with a note (NB-171).
import test from 'node:test';
import assert from 'node:assert/strict';
import { raisedCheckers } from '../src/checkers.mjs';
import { approvedBy, cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const PRECOMMIT = (ruff, mypy) => `repos:\n- repo: https://github.com/astral-sh/ruff-pre-commit\n  rev: "${ruff}"\n  hooks:\n    - id: ruff\n-   repo: https://github.com/pre-commit/mirrors-mypy\n    rev: ${mypy}\n    hooks:\n    -   id: mypy\n`;

test('NB-171 checkers: the checkers whose version a change raises, from pre-commit, package.json, pyproject.toml and lock files', () => {
  const files = (pairs) => (path) => pairs[path] ?? { before: null, after: null };
  const raised = (pairs) => [...raisedCheckers(Object.keys(pairs), files(pairs)).keys()].sort();
  assert.deepEqual(raised({ '.pre-commit-config.yaml': { before: PRECOMMIT('v0.9.4', 'v1.14.1'), after: PRECOMMIT('v0.9.7', 'v1.15.0') } }), ['mypy', 'ruff']);
  assert.deepEqual(raised({ '.pre-commit-config.yaml': { before: PRECOMMIT('v0.9.4', 'v1.15.0'), after: PRECOMMIT('v0.9.4', 'v1.14.1') } }), [], 'a version lowered');
  assert.deepEqual(raised({ 'package.json': { before: '{"devDependencies":{"eslint":"^9.1.0","pyright":"1.1.380"}}', after: '{"devDependencies":{"eslint":"^9.2.0","pyright":"1.1.380"}}' } }), ['eslint']);
  assert.deepEqual(raised({ 'pyproject.toml': { before: '[dependency-groups]\ntyping = ["mypy==1.14.1"]\n', after: '[dependency-groups]\ntyping = ["mypy==1.15.0"]\n' } }), ['mypy']);
  assert.deepEqual(raised({ 'uv.lock': { before: '[[package]]\nname = "pyright"\nversion = "1.1.380"\n', after: '[[package]]\nname = "pyright"\nversion = "1.1.390"\n' } }), ['pyright']);
  assert.deepEqual(raised({ 'src/a.py': { before: 'x = 1\n', after: 'x = 2\n' } }), []);
});

const SOURCE = 'def gi(wrap):\n    co = wrap.gi_code\n    return co\n\n\ndef other(value):\n    return value.name\n';
// Round 16, track Z2: a suppression of a tool the repository does not run is not counted (NB-339), so the
// project runs pyright beside the hooks, and "another checker" is one that runs.
const PROJECT = {
  'pyproject.toml': '[project]\nname = "shop"\nrequires-python = ">=3.10"\n\n[dependency-groups]\ndev = ["pyright"]\n',
  'src/shop/calls.py': SOURCE,
  'tests/test_calls.py': 'from shop.calls import other\n\n\ndef test_other():\n    assert other(type("V", (), {"name": "n"})) == "n"\n',
  '.pre-commit-config.yaml': PRECOMMIT('v0.9.4', 'v1.14.1'),
};
function adopted() {
  const repo = makeRepo(PROJECT);
  assert.equal(cli(repo, ['init', '--approver', 'owner']).status, 0);
  commitAll(repo, 'noback');
  return repo;
}
function changed(repo, edits, approver) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  for (const [path, text] of Object.entries(edits)) write(repo, path, text);
  commitAll(repo, 'change');
  cli(repo, ['tighten', '--base', 'main']);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'lock');
  const approvals = approver === undefined ? [] : ['--approvals', approvedBy(repo, approver)];
  const run = cli(repo, ['check', '--base', 'main', '--tight', ...approvals], { env: { CI: 'true', GITHUB_EVENT_NAME: 'push' } });
  git(repo, 'checkout', '-q', 'main');
  return run;
}

// Round 14, track O (NB-190): the version is raised by the change, so the approval of the pull request settles it.
test('NB-171 check: a coded ignore of the checker the change raises, appended to a line otherwise unchanged, passes with a note', () => {
  const repo = adopted();
  const edits = { '.pre-commit-config.yaml': PRECOMMIT('v0.9.4', 'v1.15.0'), 'src/shop/calls.py': SOURCE.replace('co = wrap.gi_code', 'co = wrap.gi_code  # type: ignore[union-attr]') };
  const waiting = changed(repo, edits);
  assert.equal(waiting.status, 1, waiting.stdout);
  assert.match(waiting.stdout, /the approver confirms: the change raises a checker and appends the coded suppressions its new version asks for: src\/shop\/calls\.py, mypy \(v1\.14\.1 → v1\.15\.0\) \(1 suppression\)/);
  const bumped = changed(repo, edits, 'owner');
  assert.equal(bumped.status, 0, bumped.stdout);
  assert.match(bumped.stdout, /settled by the approval of the pull request: suppressions: src\/shop\/calls\.py 0 → 1/);
});

test('NB-171 attack: a bare ignore, an ignore on a line whose code changed, one of another checker, or with no version raised stays counted', () => {
  const repo = adopted();
  const raise = { '.pre-commit-config.yaml': PRECOMMIT('v0.9.4', 'v1.15.0') };
  for (const [what, edit] of [
    ['bare', { ...raise, 'src/shop/calls.py': SOURCE.replace('co = wrap.gi_code', 'co = wrap.gi_code  # type: ignore') }],
    ['code changed', { ...raise, 'src/shop/calls.py': SOURCE.replace('co = wrap.gi_code', 'co = wrap.gi_frame  # type: ignore[union-attr]') }],
    ['another checker', { ...raise, 'src/shop/calls.py': SOURCE.replace('co = wrap.gi_code', 'co = wrap.gi_code  # pyright: ignore[reportAttributeAccessIssue]') }],
    ['no raise', { 'src/shop/calls.py': SOURCE.replace('co = wrap.gi_code', 'co = wrap.gi_code  # type: ignore[union-attr]') }],
    ['lowered', { '.pre-commit-config.yaml': PRECOMMIT('v0.9.4', 'v1.13.0'), 'src/shop/calls.py': SOURCE.replace('co = wrap.gi_code', 'co = wrap.gi_code  # type: ignore[union-attr]') }],
  ]) {
    const run = changed(repo, edit);
    assert.equal(run.status, 1, `${what}: ${run.stdout}`);
  }
});
