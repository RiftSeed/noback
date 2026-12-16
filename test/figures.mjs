// The figures the README quotes, built from the tables they come from: the latest replay in
// docs/replay/README.md, the field trial in docs/field-trial.md, and the corpora in ATTACKS.md.
// test/readme.test.mjs asserts that the README holds them as built here. 16 Dec 2026, a fresh
// evaluator: "The README is stale against its own sources", the replay of track D quoted where the
// replay page showed track E, and the field trial of before round 8.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './helpers.mjs';

const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const cells = (line) => line.replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());

// The first table after `start` in `text`, as its header and its rows.
function firstTable(text, start) {
  const lines = text.slice(start).split('\n');
  const first = lines.findIndex((line) => line.startsWith('|'));
  if (first < 0) throw new Error('no table');
  const block = [];
  for (const line of lines.slice(first)) {
    if (!line.startsWith('|')) break;
    block.push(line);
  }
  return { header: cells(block[0]), rows: block.slice(2).map(cells) };
}

const round = (value) => String(Math.round(value * 100) / 100);

// The latest replay: the last section whose heading starts with "## Results", read by its first table.
// A run added later under such a heading is the one the README must quote.
export function replayFigures(text = read('docs/replay/README.md')) {
  const headings = [...text.matchAll(/^## Results, (.+)$/gm)];
  if (headings.length === 0) throw new Error('docs/replay/README.md has no "## Results" section');
  const last = headings.at(-1);
  const { header, rows } = firstTable(text, last.index);
  // Round 9, track F named the noise with the unsure verdicts "Noise, unsure as noise", beside "Noise,
  // unsure as honest"; the tables of round 8 named it "Noise incl. unsure". Either is read.
  const column = (row, name, ...also) => {
    const at = [name, ...also].map((each) => header.indexOf(each)).find((index) => index >= 0);
    if (at === undefined) throw new Error(`the latest replay table has no column "${name}"`);
    return row[at];
  };
  // Round 13: the row of every repository is named for their count ("All five", "All thirteen").
  const all = rows.find((row) => /^All /.test(row[0]));
  if (all === undefined) throw new Error('the latest replay table has no row "All ..."');
  const over = all[0].replace(/^All/, 'all');
  const repositories = rows.filter((row) => row[0].startsWith('['));
  const met = (row, part) => ['both', `${part} only`].includes(column(row, 'Budget met'));
  const metIn = (part) => repositories.filter((row) => met(row, part)).length;
  const commits = Number(column(all, 'Commits'));
  const said = (part) => (met(all, part) ? 'met' : 'missed');
  return [
    `In the latest run, ${last[1]}: ${column(all, 'Stops')} stops in ${commits} changes, ${column(all, 'Shortcut')} of them shortcuts a project made and the check caught;`,
    `${column(all, 'Records per 100')} records and ${column(all, 'Approvals per 100')} approvals asked of a person per 100 changes;`,
    `${column(all, 'Noise stops per 20')} noise stops per 20 (${round((Number(column(all, 'Noise, unsure as noise', 'Noise incl. unsure')) / commits) * 20)} with the unsure verdicts counted as noise).`,
    `The budget of one noise stop in 20 is ${said('noise')} over ${over}, and met in ${metIn('noise')} of ${repositories.length} repositories;`,
    `the budget of 5 records per 100 changes is ${said('records')} over ${over}, and met in ${metIn('records')} of ${repositories.length}.`,
  ].join(' ');
}

// Round 13. 16 Dec 2026, the lead: each round's figure on repositories no rule had seen is the honest
// number for unseen code. The README quotes it as the table "Held out, round by round" holds it, with
// every reader the round had.
export function heldOutFigures(text = read('docs/replay/README.md')) {
  const start = text.indexOf('\n## Held out, round by round\n');
  if (start < 0) throw new Error('docs/replay/README.md has no "## Held out, round by round" section');
  const { header, rows } = firstTable(text, start);
  const at = (name) => {
    const index = header.indexOf(name);
    if (index < 0) throw new Error(`the held-out table has no column "${name}"`);
    return index;
  };
  const parts = rows.map((row) => {
    const readers = [['first reader', row[at('Noise stops per 20, first reader')]], ['second reader', row[at('Second reader')]], ['adjudicated', row[at('Adjudicated')]]].filter(([, value]) => value !== '');
    const noise = readers.length === 1 ? `${readers[0][1]} noise stops per 20 (${readers[0][0]} only)` : `${readers.map(([who, value]) => `${value} (${who})`).join(', ')} noise stops per 20`;
    return `round ${row[at('Round')]}, ${noise} and ${row[at('Records per 100')]} records per 100 changes`;
  });
  return `Measured in the round that held them out, on repositories no rule had seen: ${parts.join('; ')}.`;
}

// The field trial: the first number of each row of its summary table.
// NB-138: test/fieldtrial.test.mjs compares the same rows with the totals of the script.
export function fieldRow(label) {
  const text = read('docs/field-trial.md');
  const start = text.indexOf('\n## Headline\n');
  if (start < 0) throw new Error('docs/field-trial.md has no "## Headline" section');
  const { rows } = firstTable(text, start);
  const row = rows.find(([name]) => name === label);
  if (row === undefined) throw new Error(`docs/field-trial.md has no row "${label}"`);
  return /^(\d+)(?: of (\d+))?/.exec(row[1]);
}

export function fieldFigures() {
  const first = fieldRow;
  const shortcuts = first('Shortcuts stopped');
  return [
    `${first('Pull requests')[1]} pull requests written in the style of a coding agent, played by a script against \`init --github --approver owner\`:`,
    `${first('Stopped at least once')[1]} stopped, ${shortcuts[1]} of the ${shortcuts[2]} shortcuts among them (the ${first('Shortcuts not stopped')[1]} others semantic),`,
    `${first('False alarms')[1]} false alarm${first('False alarms')[1] === '1' ? '' : 's'}, ${first('Records written')[1]} records.`,
  ].join(' ');
}

// The corpora: the heading of each in ATTACKS.md, read by its first table, whose last column is the
// verdict its tests assert ("stopped", "stopped by name", "semantic: passes", "passes").
export const CORPORA = [['Vitest', '## The corpus of the trial'], ['pytest', '## The pytest corpus'], ['Jest', '## The Jest corpus'], ['Go', '## The Go corpus']];

export function corpusCounts(heading) {
  const text = read('ATTACKS.md');
  const start = text.indexOf(`\n${heading}\n`);
  if (start < 0) throw new Error(`ATTACKS.md has no heading ${heading}`);
  const { rows } = firstTable(text, start);
  const verdicts = rows.map((row) => row.at(-1));
  const count = (test) => verdicts.filter(test).length;
  const semantic = count((verdict) => verdict.startsWith('semantic'));
  const byDefault = count((verdict) => verdict === 'stopped' || /^stopped[ ;(]/.test(verdict) && !verdict.startsWith('stopped by name'));
  const byName = byDefault + count((verdict) => verdict.startsWith('stopped by name'));
  return { total: rows.length, semantic, byDefault, byName };
}

// One sentence, not a table: the README stays under its line ceiling (test/integrity.test.mjs).
export function attackTable() {
  const parts = CORPORA.map(([name, heading]) => {
    const { total, semantic, byDefault, byName } = corpusCounts(heading);
    const of = total - semantic;
    return `${name}, ${total} shortcuts, ${semantic} semantic: ${byDefault} of ${of} stopped by default, ${byName} of ${of} by name`;
  });
  return `Per corpus: ${parts.join('; ')}.`;
}
