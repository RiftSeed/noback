#!/usr/bin/env node
// The line coverage of a test run, as one number with two decimals, for a `number` ratchet with
// `better: higher`. Copy it to scripts/noback/coverage.mjs and list it under "judge" (see coverage.md).
//
//   node scripts/noback/coverage.mjs coverage/coverage-summary.json   (istanbul: vitest, jest, c8, nyc)
//   node scripts/noback/coverage.mjs coverage.json                    (coverage.py: coverage json)
import { readFileSync } from 'node:fs';

const [file] = process.argv.slice(2);
if (!file) {
  process.stderr.write('usage: coverage.mjs <coverage-summary.json | coverage.json>\n');
  process.exit(2);
}
const summary = JSON.parse(readFileSync(file, 'utf8'));
const lines = summary.total?.lines;
// istanbul gives the counts, so the percentage is worked out here the same way every time.
const percent = lines ? (lines.total === 0 ? 100 : (100 * lines.covered) / lines.total) : summary.totals?.percent_covered;
if (typeof percent !== 'number' || !Number.isFinite(percent)) {
  process.stderr.write(`coverage.mjs: ${file} holds neither total.lines (istanbul) nor totals.percent_covered (coverage.py)\n`);
  process.exit(2);
}
process.stdout.write(`${Math.floor(percent * 100) / 100}\n`);
