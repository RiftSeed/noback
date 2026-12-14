import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, cli, commitAll, config, git, lockOf, makeRepo, ratchet, write } from './helpers.mjs';

const SCHEMA = JSON.parse(readFileSync(join(ROOT, 'schema', 'noback.report.1.json'), 'utf8'));

const typeOf = (value) => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);

// The part of JSON Schema the file uses, and one rule more: a field the schema does not name is a
// failure, so a field added to the report without its description cannot go unseen.
function problems(value, schema, at = 'report') {
  const node = schema.$ref ? SCHEMA.$defs[schema.$ref.split('/').pop()] : schema;
  const found = [];
  if ('const' in node && value !== node.const) found.push(`${at}: is not ${JSON.stringify(node.const)}`);
  if (node.enum && !node.enum.includes(value)) found.push(`${at}: ${JSON.stringify(value)} is not one of ${JSON.stringify(node.enum)}`);
  if (node.type && ![node.type].flat().includes(typeOf(value))) found.push(`${at}: is a ${typeOf(value)}, not ${[node.type].flat().join(' or ')}`);
  if (typeOf(value) === 'array' && node.items) value.forEach((item, index) => found.push(...problems(item, node.items, `${at}[${index}]`)));
  if (typeOf(value) !== 'object' || (!node.properties && !node.additionalProperties)) return found;
  for (const key of node.required ?? []) if (!(key in value)) found.push(`${at}: "${key}" is missing`);
  for (const [key, item] of Object.entries(value)) {
    const rule = node.properties?.[key] ?? node.additionalProperties;
    if (rule === undefined) found.push(`${at}: "${key}" is not in the schema`);
    else found.push(...problems(item, rule, `${at}.${key}`));
  }
  return found;
}

// One repository where every part of the report has something to say.
function busyRepo() {
  const repo = makeRepo({
    'src/a.js': 'TODO\nTODO\n',
    'tests.txt': 'a\nb\n',
    'value.txt': '3\n',
    'noback.json': config({
      c: ratchet({ type: 'counts', better: 'lower', match: { pattern: 'TODO', in: ['src/**'] } }),
      n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt', refs: ['R-1'] }),
      s: ratchet({ type: 'set', better: 'higher', run: 'cat tests.txt' }),
    }, { judge: ['tests.txt'] }),
    'noback.lock.json': lockOf({ c: { 'src/a.js': 2 }, n: 3, s: ['a', 'b'] }),
  });
  git(repo, 'mv', 'src/a.js', 'src/c.js');
  write(repo, 'value.txt', '5\n');
  write(repo, 'tests.txt', 'a\n');
  return repo;
}

test('NB-24 schema: the published schema describes every field of a report, and nothing else is in a report', () => {
  const repo = busyRepo();
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for now', '--until', '2026-06-01'], { env: { NOBACK_TODAY: '2026-01-01' } }).status, 0);
  const reports = [
    cli(repo, ['check', '--json']),
    cli(repo, ['check', '--base', 'main', '--json', '--tight'], { env: { NOBACK_TODAY: '2026-03-01' } }),
    cli(repo, ['check', '--base', 'main', '--json'], { env: { NOBACK_TODAY: '2026-12-01' } }),
  ].map((run) => JSON.parse(run.stdout));
  for (const report of reports) assert.deepEqual(problems(report, SCHEMA), []);
  const [, inForce, lapsed] = reports;
  assert.equal(inForce.decisions.length, 1);
  assert.equal(inForce.deviations.length, 1);
  assert.deepEqual(inForce.behind, ['c']);
  assert.deepEqual(inForce.ratchets.c.moved, { freed: 2, taken: 2 });
  assert.equal(inForce.ratchets.c.verdict, 'pass', 'the same total in another file is no improvement');
  assert.equal(lapsed.ratchets.n.expired.length, 1);
  assert.ok(inForce.loosenings.some((item) => item.covered) && inForce.loosenings.some((item) => !item.covered));
});

test('NB-24 schema: a record that covers nothing and a set that slipped are described too', () => {
  const repo = busyRepo();
  cli(repo, ['deviate', 'n', '--why', 'accepted for now']);
  commitAll(repo, 'accept');
  write(repo, 'value.txt', '9\n');
  write(repo, 'noback.lock.json', lockOf({ c: { 'src/c.js': 2 }, n: 9, s: ['a'] }));
  const report = JSON.parse(cli(repo, ['check', '--base', 'main', '--json']).stdout);
  assert.deepEqual(problems(report, SCHEMA), []);
  assert.equal(report.exit, 1);
});

test('NB-24 schema: the check of this test refuses a field the schema does not name', () => {
  const report = JSON.parse(cli(busyRepo(), ['check', '--json']).stdout);
  assert.deepEqual(problems({ ...report, extra: 1 }, SCHEMA), ['report: "extra" is not in the schema']);
  assert.match(problems({ ...report, exit: 2 }, SCHEMA)[0], /report\.exit: 2 is not one of/);
});

test('NB-39 moved: the same total in another file is told as such, not as an improvement', () => {
  const repo = busyRepo();
  write(repo, 'value.txt', '3\n');
  write(repo, 'tests.txt', 'a\nb\n');
  const { status, stdout } = cli(repo, ['check']);
  assert.equal(status, 0, stdout);
  assert.match(stdout, /^✔ c {3}2 in 1 file, 2 moved from deleted files {3}same total, elsewhere: run noback tighten$/m);
  assert.doesNotMatch(stdout, /improved/);
});
