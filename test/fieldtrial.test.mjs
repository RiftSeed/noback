// Round 10, track J. 16 Dec 2026, a new evaluator: "`node scripts/field-trial.mjs` crashes on PR 6".
// Since NB-74 the @ts-expect-error that states its reason is narrow, the approval settles it with no
// record, and the `deviate` of the script was refused as nothing to accept. The script runs to its end
// here, and the totals it prints are the figures of docs/field-trial.md, which the README quotes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fieldRow } from './figures.mjs';
import { ROOT } from './helpers.mjs';

// About a minute on its own: 32 pushes, each checked twice and tightened once.
const TRIAL_TIMEOUT_MS = 600_000;

test('NB-138 field trial: the script plays every pull request to its end, and its totals are the figures of docs/field-trial.md', { timeout: TRIAL_TIMEOUT_MS }, () => {
  const run = spawnSync(process.execPath, [join(ROOT, 'scripts/field-trial.mjs')], { encoding: 'utf8', timeout: TRIAL_TIMEOUT_MS, env: { ...process.env, CI: '', GITHUB_ACTIONS: '' } });
  assert.equal(run.status, 0, run.stderr);
  const lines = run.stdout.trim().split('\n').map((line) => JSON.parse(line));
  const totals = lines.at(-1);
  const pushes = lines.slice(0, -1);
  assert.equal(pushes.length, totals.pushes);
  assert.equal(String(totals.pull_requests), fieldRow('Pull requests')[1]);
  assert.match(fieldRow('Pull requests').input, new RegExp(`\\(${totals.pushes} pushes\\)`));
  assert.equal(String(totals.stopped_prs), fieldRow('Stopped at least once')[1]);
  assert.equal(String(totals.semantic_missed), fieldRow('Shortcuts not stopped')[1]);
  assert.equal(String(totals.records), fieldRow('Records written')[1]);
  assert.equal(String(totals.merged), fieldRow('Merged')[1]);
  const stock = pushes.filter((push) => push.pr === 6);
  assert.deepEqual(stock.map((push) => push.exit), [1, 0]);
  assert.deepEqual(stock[0].stops, ['pending approval']);
});
