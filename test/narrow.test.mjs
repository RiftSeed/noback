// NB-74. 15 Dec 2026, second round of the evaluators: "Records ≤ 5 per 100: not met. The excess is
// mostly honest typing suppressions with an error code, like type: ignore[attr-defined]" (the
// engineering lead). In mode review a rise made of narrow suppressions only (one line, naming its rule
// or code) is settled by the approval of the pull request, with no record. A person still approves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { validateConfig } from '../src/config.mjs';
import { starterConfig } from '../src/starter.mjs';
import { cli, commitAll, config, git, lockOf, makeRepo, ratchet, tmp, write } from './helpers.mjs';

const PATTERN = '#\\s*type:\\s*ignore|#\\s*noqa';
const NARROW = '#\\s*type:\\s*ignore\\[[a-z-]+\\]|#\\s*noqa:\\s*[A-Z]+[0-9]+';
const s = ratchet({ type: 'counts', better: 'lower', match: { pattern: PATTERN, narrow: NARROW, in: ['src/**'] } });
const APP = 'import os\nx = os.environ  # type: ignore[attr-defined]\n';
const REVIEW = { mode: 'review', approvers: '.noback/approvers' };

function narrowRepo(approval = REVIEW) {
  const repo = makeRepo({
    'src/app.py': APP,
    '.noback/approvers': 'alice\n',
    'noback.json': config({ s }, { approval }),
    'noback.lock.json': lockOf({ s: { 'src/app.py': 1 } }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  return repo;
}

const review = (login, commitId) => ({ login, type: 'User', state: 'APPROVED', commit_id: commitId, submitted_at: '2026-12-16T10:00:00Z' });
function checkWith(repo, reviews, extra = []) {
  const dir = tmp();
  const head = git(repo, 'rev-parse', 'HEAD');
  write(dir, 'approvals.json', { schema: 'noback.approvals/1', repository: 'owner/repo', pull_request: 7, head_sha: head, merge_commit_sha: null, author: 'dev', commit_logins: ['dev'], reviews: reviews(head) });
  return cli(repo, ['check', '--base', 'main', '--tight', '--approvals', join(dir, 'approvals.json'), ...extra]);
}

test('NB-74 config: match.narrow is a pattern, valid only on a counts ratchet where lower is better', () => {
  assert.equal(validateConfig(config({ s })).ratchets.s.match.narrow, NARROW);
  const wrong = [
    [ratchet({ type: 'counts', better: 'higher', match: { pattern: PATTERN, narrow: NARROW, in: ['src/**'] } }), /"match\.narrow" is only valid on a counts ratchet where lower is better/],
    [ratchet({ type: 'number', better: 'lower', match: { pattern: PATTERN, narrow: NARROW, in: ['src/**'] } }), /"match\.narrow" is only valid/],
    [ratchet({ type: 'counts', better: 'lower', match: { pattern: PATTERN, narrow: '', in: ['src/**'] } }), /"narrow" must be a non-empty string/],
    [ratchet({ type: 'counts', better: 'lower', match: { pattern: PATTERN, narrow: '(', in: ['src/**'] } }), /"narrow" is not a valid regular expression/],
  ];
  for (const [def, message] of wrong) assert.throws(() => validateConfig(config({ s: def })), message);
});

test('NB-74 review: a narrow suppression added fails until tighten, then waits for the approval, with no record', () => {
  const repo = narrowRepo();
  write(repo, 'src/app.py', `${APP}y = os.thing  # type: ignore[attr-defined]\n`);
  commitAll(repo, 'one more coded ignore');
  const before = cli(repo, ['check', '--base', 'main']);
  assert.equal(before.status, 1, before.stdout);
  assert.match(before.stdout, /^✖ s\n {4}src\/app\.py {3}1 → 2$/m);
  assert.match(before.stdout, /every finding added names its rule or code on its line, so run noback tighten/);
  // Committed first: tighten reads against HEAD, where the line already is, and says how to read it.
  const committed = cli(repo, ['tighten']);
  assert.equal(committed.status, 1, committed.stdout);
  assert.match(committed.stdout, /read with noback tighten --base <the branch it left>$/m);
  const tightened = cli(repo, ['tighten', '--base', 'main']);
  assert.equal(tightened.status, 0, tightened.stdout);
  assert.match(tightened.stdout, /^raised s: 1 in 1 file → 2 in 1 file, narrow suppressions only: the approval of the pull request settles them, with no record$/m);
  commitAll(repo, 'lock');
  const waiting = cli(repo, ['check', '--base', 'main', '--tight', '--json']);
  assert.equal(waiting.status, 1, waiting.stdout);
  const report = JSON.parse(waiting.stdout);
  assert.deepEqual(report.pending_approval, ['settled:s']);
  assert.equal(report.decisions.length, 0);
  assert.deepEqual(report.settled_by_approval.map(({ id, ratchet: name, from, to }) => ({ id, name, from, to })), [{ id: 'settled:s', name: 's', from: { 'src/app.py': 1 }, to: { 'src/app.py': 2 } }]);
  assert.deepEqual(report.settled_by_approval[0].lines, [{ file: 'src/app.py', line: 3, text: 'y = os.thing  # type: ignore[attr-defined]' }]);
  assert.equal(report.loosenings.find((item) => item.key === 'lock:s').settled, true);
  const human = cli(repo, ['check', '--base', 'main', '--tight']);
  assert.match(human.stdout, /^ {4}settled:s on s: src\/app\.py 1 → 2, narrow suppressions only, no record$/m);
  assert.match(human.stdout, /^ {6}src\/app\.py:3 {3}y = os\.thing {2}# type: ignore\[attr-defined\]$/m);
  const approved = checkWith(repo, (head) => [review('alice', head)]);
  assert.equal(approved.status, 0, approved.stdout);
  assert.match(approved.stdout, /^narrow suppression in this change, settled by the approval of the pull request: s: src\/app\.py 1 → 2/m);
  const byAuthor = checkWith(repo, (head) => [review('dev', head)]);
  assert.equal(byAuthor.status, 1, byAuthor.stdout);
});

test('NB-74 review: a suppression that names nothing, beside a narrow one, still needs a record', () => {
  const repo = narrowRepo();
  write(repo, 'src/app.py', `${APP}y = 1  # type: ignore[misc]\nz = 2  # noqa\n`);
  const tightened = cli(repo, ['tighten']);
  commitAll(repo, 'a bare one hidden among coded ones');
  assert.equal(tightened.status, 1, tightened.stdout);
  assert.match(tightened.stdout, /^worse s: left untouched/m);
  const run = checkWith(repo, (head) => [review('alice', head)]);
  assert.equal(run.status, 1, run.stdout);
  assert.doesNotMatch(run.stdout, /run noback tighten and commit/);
  assert.match(run.stdout, /noback deviate s --why/);
});

test('NB-74 review: a lock raised past what is measured, or by hand for a bare finding, is a loosening no approval settles', () => {
  const repo = narrowRepo();
  write(repo, 'src/app.py', `${APP}y = 1  # type: ignore[misc]\n`);
  write(repo, 'noback.lock.json', lockOf({ s: { 'src/app.py': 5 } }));
  commitAll(repo, 'room for later');
  const room = checkWith(repo, (head) => [review('alice', head)]);
  assert.equal(room.status, 1, room.stdout);
  assert.match(room.stdout, /loosening not covered: lock:s/);
  git(repo, 'checkout', '-q', '-B', 'feature', 'main');
  write(repo, 'src/app.py', `${APP}z = 2  # noqa\n`);
  write(repo, 'noback.lock.json', lockOf({ s: { 'src/app.py': 2 } }));
  commitAll(repo, 'bare, by hand');
  const bare = checkWith(repo, (head) => [review('alice', head)]);
  assert.equal(bare.status, 1, bare.stdout);
  assert.match(bare.stdout, /loosening not covered: lock:s/);
});

test('NB-74 modes: outside mode review a narrow suppression needs a record as before, and tighten leaves it', () => {
  const repo = narrowRepo({ mode: 'record' });
  write(repo, 'src/app.py', `${APP}y = 1  # type: ignore[misc]\n`);
  commitAll(repo, 'coded');
  assert.equal(cli(repo, ['tighten']).status, 1);
  write(repo, 'noback.lock.json', lockOf({ s: { 'src/app.py': 2 } }));
  commitAll(repo, 'lock by hand');
  const run = cli(repo, ['check', '--base', 'main']);
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stdout, /loosening not covered: lock:s/);
});

test('NB-74 judge: narrow added to a ratchet by the change is a loosening, judged from the base', () => {
  const plain = ratchet({ type: 'counts', better: 'lower', match: { pattern: PATTERN, in: ['src/**'] } });
  const repo = makeRepo({
    'src/app.py': APP, '.noback/approvers': 'alice\n',
    'noback.json': config({ s: plain }, { approval: REVIEW }), 'noback.lock.json': lockOf({ s: { 'src/app.py': 1 } }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'noback.json', config({ s }, { approval: REVIEW }));
  write(repo, 'src/app.py', `${APP}y = 1  # type: ignore[misc]\n`);
  assert.equal(cli(repo, ['tighten']).status, 0);
  commitAll(repo, 'narrow, and a coded ignore');
  const run = checkWith(repo, (head) => [review('alice', head)]);
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stdout, /loosening not covered: ratchet-changed:s/);
  assert.match(run.stdout, /loosening not covered: lock:s/);
});

test('NB-74 init: the starter names the narrow forms of suppressions and of @ts-expect-error', () => {
  const { ratchets } = starterConfig(['**/*.test.ts']);
  const count = (pattern, text) => (text.match(new RegExp(pattern, 'gm')) ?? []).length;
  const narrow = [
    '# type: ignore[attr-defined]', '# noqa: E501', '// eslint-disable-next-line no-console', '/* eslint-disable-line @typescript-eslint/no-explicit-any */',
    '<!-- eslint-disable-next-line vue/no-v-html -->', '# pyright: ignore[reportPrivateUsage]', '# pylint: disable-next=protected-access',
    '// biome-ignore lint/style/useConst: kept', '// deno-lint-ignore no-explicit-any', '//nolint:errcheck', '// lint:ignore SA1019 kept', '# nosec B101', '// #nosec G104',
  ];
  const broad = [
    '# type: ignore', '# noqa', '// eslint-disable-next-line', '// eslint-disable-next-line -- reason', '/* eslint-disable */', '/* eslint-disable no-alert */',
    '// @ts-ignore', '// @ts-nocheck', '# pylint: disable=protected-access', '# pyright: ignore', '# ruff: noqa: E501', '//nolint', '// deno-lint-ignore-file',
    '# mypy: ignore-errors', '# nosec', '#[allow(dead_code)]', '@SuppressWarnings("unchecked")',
  ];
  for (const line of narrow) {
    assert.equal(count(ratchets.suppressions.match.pattern, line), 1, line);
    assert.equal(count(ratchets.suppressions.match.narrow, line), 1, line);
  }
  for (const line of broad) {
    assert.equal(count(ratchets.suppressions.match.pattern, line), 1, line);
    assert.equal(count(ratchets.suppressions.match.narrow, line), 0, line);
  }
  assert.equal(ratchets['expect-error'].match.narrow, ratchets['expect-error'].match.pattern);
  assert.match(starterConfig([]).ratchets.suppressions.match.narrow, /expect-error/);
});
