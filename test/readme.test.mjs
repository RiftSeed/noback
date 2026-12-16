// Round 9, track H. 16 Dec 2026, a fresh evaluator: "The README is stale against its own sources. It
// cites the track D replay (84 records, 0.62 noise per 20) where the replay page now shows track E
// (83, 0.6). It also gives field-trial figures of 12 stopped, 3 false alarms and 9 records, where
// field-trial.md says 10, 1 and 7." The README now quotes those figures as test/figures.mjs builds
// them from the tables, and a run of the replay added later under a "## Results" heading is the one
// it must quote.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { attackTable, corpusCounts, CORPORA, fieldFigures, heldOutFigures, replayFigures } from './figures.mjs';
import { ROOT } from './helpers.mjs';

const README = readFileSync(join(ROOT, 'README.md'), 'utf8');

test('NB-107 readme: the figures of the replay are those of its latest table, and the README quotes no other run', () => {
  const figures = replayFigures();
  assert.ok(README.includes(figures), `the README should hold, as built from docs/replay/README.md:\n${figures}`);
  assert.doesNotMatch(README, /track D:|0\.62 noise|12 stopped, all 5/, 'no figure of an earlier run');
});

// Round 13. 16 Dec 2026, the lead: the figure on repositories no rule had seen is the honest one for
// unseen code, and the README quotes it beside the latest run, by every reader of each round.
test('NB-107 readme: the figures held out in each round are those of the table "Held out, round by round"', () => {
  const figures = heldOutFigures();
  assert.ok(README.includes(figures), `the README should hold, as built from docs/replay/README.md:\n${figures}`);
});

test('NB-107 readme: the figures of the field trial are those of its headline table', () => {
  const figures = fieldFigures();
  assert.ok(README.includes(figures), `the README should hold, as built from docs/field-trial.md:\n${figures}`);
});

test('NB-107 readme: the stop rates of the attack corpora, per language, are counted from the verdicts of ATTACKS.md', () => {
  const table = attackTable();
  assert.ok(README.includes(table), `the README should hold, as counted from ATTACKS.md:\n${table}`);
  // The counts read the verdict column, which each corpus asserts against its tests (NB-106).
  assert.deepEqual(corpusCounts(CORPORA[0][1]), { total: 27, semantic: 2, byDefault: 25, byName: 25 });
});

test('NB-107 readme: a run of the replay added later under a "## Results" heading is the one the figures come from', () => {
  const replay = readFileSync(join(ROOT, 'docs/replay/README.md'), 'utf8');
  const later = [
    '', '## Results, a later round', '', 'Some words.', '',
    '| Repository | Commits | Stops | Shortcut | Noise incl. unsure | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |',
    '|---|---|---|---|---|---|---|---|---|',
    '| [a/b](b.md) | 500 | 10 | 1 | 4 | 2 | 2 | 0.4 | both |',
    '| [c/d](d.md) | 500 | 30 | 0 | 16 | 6 | 6 | 1.2 | neither |',
    '| All five | 1000 | 40 | 1 | 20 | 4 | 4 | 0.8 | both |', '',
  ].join('\n');
  assert.equal(
    replayFigures(`${replay}${later}`),
    'In the latest run, a later round: 40 stops in 1000 changes, 1 of them shortcuts a project made and the check caught; 4 records and 4 approvals asked of a person per 100 changes; 0.8 noise stops per 20 (0.4 with the unsure verdicts counted as noise). The budget of one noise stop in 20 is met over all five, and met in 1 of 2 repositories; the budget of 5 records per 100 changes is met over all five, and met in 1 of 2.',
  );
  assert.ok(!README.includes('a later round'));
});
