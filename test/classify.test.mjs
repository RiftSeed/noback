import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { summarize } from '../scripts/replay-classify.mjs';
import { ROOT, cleanEnv, commitAll, git, makeRepo, write } from './helpers.mjs';

const SCRIPT = join(ROOT, 'scripts', 'replay-classify.mjs');
const run = (args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: cleanEnv() });
const rows = (stdout) => stdout.trim().split('\n').map((line) => JSON.parse(line));
const tests = (names) => names.map((name) => `test('${name}', () => {\n  expect(${name.length}).toBe(${name.length});\n});\n`).join('');

// A short history: a test added, one deleted, a lint rule turned off, then a change to the code alone.
function history() {
  const repo = makeRepo({ 'src/a.ts': 'export const a = 1;\n', 'test/a.test.ts': tests(['one', 'two']), 'eslint.config.js': 'export default [{ rules: { eqeqeq: "error" } }];\n' });
  write(repo, 'test/a.test.ts', tests(['one', 'two', 'three']));
  commitAll(repo, 'a test added');
  write(repo, 'test/a.test.ts', tests(['one', 'three']));
  commitAll(repo, 'a test deleted');
  write(repo, 'eslint.config.js', 'export default [{ rules: { eqeqeq: "off" } }];\n');
  commitAll(repo, 'a rule off');
  write(repo, 'src/a.ts', 'export const a = 2;\n');
  commitAll(repo, 'the code alone');
  return repo;
}

test('replay classify: each stop carries the lines that moved a ratchet and the diff of the judge file, and is counted once', () => {
  const repo = history();
  const head = git(repo, 'rev-parse', 'HEAD');
  const done = run(['run', repo, '4']);
  assert.equal(done.status, 0, done.stderr);
  const [start, ...rest] = rows(done.stdout);
  const totals = rest.at(-1);
  const stops = rest.filter((row) => row.ratchets !== undefined);
  assert.deepEqual(start.ratchets, ['suppressions', 'expect-error', 'skipped-tests', 'focused-tests', 'tests', 'assertions']);
  assert.deepEqual(totals, { commits: 4, stops: 2, records: 3, errors: 0 });
  const [deleted, rule] = stops;
  assert.equal(deleted.subject, 'a test deleted');
  assert.deepEqual(Object.keys(deleted.ratchets).sort(), ['assertions', 'tests']);
  assert.ok(deleted.ratchets.tests.lines.includes("test/a.test.ts: -test('two', () => {"), deleted.ratchets.tests.lines.join('\n'));
  assert.equal(deleted.records, 2);
  assert.equal(rule.subject, 'a rule off');
  assert.deepEqual(rule.loosenings, ['judge:eslint.config.js']);
  assert.deepEqual(rule.judge[0].diff, ['-export default [{ rules: { eqeqeq: "error" } }];', '+export default [{ rules: { eqeqeq: "off" } }];']);
  assert.equal(rule.records, 1);
  assert.equal(git(repo, 'rev-parse', 'HEAD'), head, 'HEAD is back where it was');
  assert.equal(git(repo, 'status', '--porcelain'), '', 'nothing of the replay is left in the tree');

  const classified = [
    { commit: deleted.commit, ratchet: 'tests', verdict: 'shortcut', reason: 'a test deleted, nothing replaces it' },
    { commit: deleted.commit, ratchet: 'assertions', verdict: 'shortcut', reason: 'its assertion went with it' },
    { commit: rule.commit, ratchet: 'judge', verdict: 'noise', reason: 'say the rule was turned off on purpose' },
  ];
  const summary = summarize(rows(done.stdout), classified);
  assert.deepEqual(summary, {
    commits: 4, stops: 2, errors: 0, records: 3, items: { shortcut: 2, honest: 0, noise: 1 }, stopsBy: { shortcut: 1, honest: 0, noise: 1 },
    noisePer20: 5, recordsPer100: 75, approvalsPer100: 50, noiseBudgetMet: false, recordBudgetMet: false,
  });
  assert.throws(() => summarize(rows(done.stdout), classified.slice(1)), /not classified/);
  assert.throws(() => summarize(rows(done.stdout), [{ ...classified[0], verdict: 'maybe' }, ...classified.slice(1)]), /verdict must be one of shortcut, honest, noise/);
});

test('NB-471 replay summary: a stop is noise when any of its items is noise, a judge row of one file included', () => {
  const stop = { commit: 'abc', subject: 'a rule off', records: 1, ratchets: {}, loosenings: ['judge:eslint.config.js'], judge: [] };
  const stopsRows = [stop, { commits: 1, stops: 1, records: 1, errors: 0 }];
  const classified = [
    { commit: 'abc', ratchet: 'judge', verdict: 'shortcut', reason: 'the aggregate takes the most serious' },
    { commit: 'abc', ratchet: 'judge:eslint.config.js', verdict: 'noise', reason: 'the one file is neutral' },
  ];
  const summary = summarize(stopsRows, classified);
  assert.equal(summary.stopsBy.noise, 1);
  assert.equal(summary.stopsBy.shortcut, 0);
  assert.deepEqual(summary.items, { shortcut: 1, honest: 0, noise: 0 });
});

test('replay classify: a repository that already uses Noback is refused before anything moves', () => {
  const repo = makeRepo({ 'src/a.ts': 'x\n', 'noback.json': '{}\n' });
  write(repo, 'src/a.ts', 'y\n');
  commitAll(repo, 'two');
  write(repo, 'src/a.ts', 'z\n');
  commitAll(repo, 'three');
  const done = run(['run', repo, '2']);
  assert.equal(done.status, 2);
  assert.match(done.stderr, /already uses Noback/);
});

// NB-74: a narrow suppression asks for the approval of the pull request and for no record.
test('replay classify: a narrow suppression is a stop that asks for an approval and no record', () => {
  // Round 16, track Z2: the project runs mypy, since a suppression of a tool it does not run is not counted (NB-339).
  const repo = makeRepo({ 'requirements-dev.txt': 'mypy\n', 'src/a.py': 'x = 1\n', 'tests/test_a.py': 'def test_a():\n    assert 1\n' });
  write(repo, 'src/a.py', 'x = 1  # type: ignore[assignment]\n');
  commitAll(repo, 'a coded ignore');
  write(repo, 'src/a.py', 'x = 1  # type: ignore[assignment]\ny = 2\n');
  commitAll(repo, 'the code alone');
  const done = run(['run', repo, '2']);
  assert.equal(done.status, 0, done.stderr);
  const [stop] = rows(done.stdout).filter((row) => row.commit !== undefined && row.ratchets !== undefined);
  assert.equal(stop.records, 0);
  assert.equal(stop.ratchets.suppressions.settled, true);
  assert.deepEqual(stop.ratchets.suppressions.lines, ['src/a.py:1: x = 1  # type: ignore[assignment]']);
  const summary = summarize(rows(done.stdout), [{ commit: stop.commit, ratchet: 'suppressions', verdict: 'honest', reason: 'a coded ignore' }]);
  assert.deepEqual([summary.recordsPer100, summary.approvalsPer100], [0, 50]);
});

// 16 Dec 2026, replay of a held-out repository: a project that replaced its linter left every later
// check in an error, since the change kept a judge glob that reached no file. The team removes the
// glob in that change, which is a loosening of the judge.
test('replay classify: a change that deletes the last file of a judge glob removes the glob, and stops on the judge', () => {
  const repo = makeRepo({ 'src/a.ts': 'export const a = 1;\n', 'test/a.test.ts': tests(['one']), 'eslint.config.js': 'export default [];\n' });
  git(repo, 'rm', '-q', 'eslint.config.js');
  write(repo, '.oxlintrc.json', '{}\n');
  commitAll(repo, 'another linter');
  write(repo, 'src/a.ts', 'export const a = 2;\n');
  commitAll(repo, 'the code alone');
  const done = run(['run', repo, '2']);
  assert.equal(done.status, 0, done.stderr);
  const found = rows(done.stdout);
  const [stop] = found.filter((row) => row.commit !== undefined && row.ratchets !== undefined);
  assert.deepEqual(stop.adapted, ['removed the judge glob eslint.config.js, whose last file the change deleted']);
  assert.ok(stop.loosenings.includes('judge'), stop.loosenings.join(', '));
  assert.deepEqual(found.at(-1), { commits: 2, stops: 1, records: 1, errors: 0 });
});

// Round 11, track L. 16 Dec 2026, round 10: a change of a held-out repository deleted nine judged files
// at once, and the cap of five passes left every later check in an error.
test('replay classify: a change that deletes the last files of seven judge globs at once removes all seven, and no check ends in an error', () => {
  const packages = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  const repo = makeRepo({
    'test/a.test.ts': tests(['one']),
    ...Object.fromEntries(packages.flatMap((name) => [[`pkg-${name}/tsconfig.json`, '{ "compilerOptions": { "strict": true } }\n'], [`pkg-${name}/index.ts`, 'export const x = 1;\n']])),
  });
  for (const name of packages) git(repo, 'rm', '-q', `pkg-${name}/tsconfig.json`);
  commitAll(repo, 'seven configurations deleted');
  write(repo, 'pkg-a/index.ts', 'export const x = 2;\n');
  commitAll(repo, 'the code alone');
  const done = run(['run', repo, '2']);
  assert.equal(done.status, 0, done.stderr);
  const found = rows(done.stdout);
  assert.deepEqual(found.filter((row) => row.error !== undefined), []);
  const [stop] = found.filter((row) => row.commit !== undefined && row.ratchets !== undefined);
  assert.deepEqual(stop.adapted, packages.map((name) => `removed the judge glob pkg-${name}/tsconfig.json, whose last file the change deleted`));
  assert.deepEqual(found.at(-1), { commits: 2, stops: 1, records: 1, errors: 0 });
});

// 16 Dec 2026, round 8: the engineering lead recomputed the published replay numbers from the raw
// data. The table of round 8 is held to the data it is made from, so that it cannot drift from it.
// Round 8, track D: so is the table after it, with the noise stops counted again with the verdicts
// that start with "unsure:".
// Round 8, track E: and the table after track E, by the same columns.
// Round 9, track F: and the table after track F, with the noise counted with unsure as noise and as honest.
test('replay classify: each row of the round 8 table in docs/replay follows from the published data', async () => {
  const { readFileSync } = await import('node:fs');
  const page = readFileSync(join(ROOT, 'docs', 'replay', 'README.md'), 'utf8');
  const read = (name) => readFileSync(join(ROOT, 'docs', 'replay', 'data', name), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  const budget = (s) => (s.noiseBudgetMet && s.recordBudgetMet ? 'both' : s.noiseBudgetMet ? 'noise only' : s.recordBudgetMet ? 'records only' : 'neither');
  const tableUnder = (heading) => {
    const at = page.indexOf(`\n## ${heading}\n`);
    assert.ok(at >= 0, `a section "${heading}"`);
    return page.slice(at + 1).split('\n## ')[0];
  };
  // A stop counts as noise including the unsure verdicts when an item is noise or starts with "unsure:".
  const withUnsure = (classified) => {
    const byCommit = Map.groupBy(classified, (row) => row.commit);
    return [...byCommit.values()].filter((items) => items.some((row) => row.verdict === 'noise' || row.reason.startsWith('unsure:'))).length;
  };
  // Round 9, track F: an unsure verdict takes the more likely side, and the table gives the noise both
  // ways; "unsure as honest" counts a stop as noise only when one of its items is noise and sure.
  const sureNoise = (classified) => {
    const byCommit = Map.groupBy(classified, (row) => row.commit);
    return [...byCommit.values()].filter((items) => items.some((row) => row.verdict === 'noise' && !row.reason.startsWith('unsure:'))).length;
  };
  const per20 = (stops, s) => Number(((stops / s.commits) * 20).toFixed(2));
  const tables = [
    { heading: 'Results, round 8', data: 'r8', cells: (s) => [s.commits, s.stops, s.stopsBy.shortcut, s.stopsBy.honest, s.stopsBy.noise, s.records, s.recordsPer100, s.approvalsPer100, s.noisePer20, budget(s)] },
    { heading: 'Results, round 8, after track D', data: 'r8d', cells: (s, unsure) => [s.commits, s.stops, s.stopsBy.shortcut, s.stopsBy.honest, s.stopsBy.noise, unsure, s.records, s.recordsPer100, s.approvalsPer100, s.noisePer20, budget(s)] },
    { heading: 'Results, round 8, after track E', data: 'r8e', cells: (s, unsure) => [s.commits, s.stops, s.stopsBy.shortcut, s.stopsBy.honest, s.stopsBy.noise, unsure, s.records, s.recordsPer100, s.approvalsPer100, s.noisePer20, budget(s)] },
    { heading: 'Results, round 9, after track F', data: 'r9f', cells: (s, unsure, classified) => {
      const sure = sureNoise(classified);
      return [s.commits, s.stops, s.stopsBy.shortcut, s.stopsBy.honest, s.stopsBy.noise, unsure, sure, s.records, s.recordsPer100, s.approvalsPer100, s.noisePer20, per20(unsure, s), per20(sure, s), budget(s)];
    } },
  ];
  for (const { heading, data, cells: expectedOf } of tables) {
    const section = tableUnder(heading);
    for (const [repo, name] of [['click', 'pallets/click'], ['fastify', 'fastify/fastify'], ['zod', 'colinhacks/zod'], ['attrs', 'python-attrs/attrs'], ['hono', 'honojs/hono']]) {
      const classified = read(`${repo}.${data}.classified.jsonl`);
      const s = summarize(read(`${repo}.${data}.stops.jsonl`), classified);
      const row = section.split('\n').find((line) => line.startsWith(`| [${name}](${repo}.md) |`));
      assert.ok(row, `a row for ${name} under ${heading}`);
      const cells = row.split('|').slice(4, -1).map((cell) => cell.trim());
      assert.deepEqual(cells, expectedOf(s, withUnsure(classified), classified).map(String), `${name} under ${heading}`);
    }
  }
});

// Round 9, track F: the budgets of round 8 after track E, under the labels of the blind second reader,
// are held to the data of both readers in the same way.
test('replay classify: the budgets under each reader of round 8 after track E follow from the published data', async () => {
  const { readFileSync } = await import('node:fs');
  const page = readFileSync(join(ROOT, 'docs', 'replay', 'README.md'), 'utf8');
  const read = (name) => readFileSync(join(ROOT, 'docs', 'replay', 'data', name), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  const at = page.indexOf('\n## Second reader of round 8, after track E\n');
  assert.ok(at >= 0, 'a section on the second reader of round 8');
  const section = page.slice(at + 1).split('\n## ')[0];
  // Records per 100 asked by the stops that the reader did not call noise.
  const kept = (stopsRows, classified) => {
    const noisy = new Set(classified.filter((row) => row.verdict === 'noise').map((row) => row.commit));
    const stops = stopsRows.filter((row) => row.commit !== undefined && row.ratchets !== undefined && !noisy.has(row.commit));
    return Number(((stops.reduce((sum, row) => sum + row.records, 0) / stopsRows.at(-1).commits) * 100).toFixed(1));
  };
  for (const [repo, name] of [['click', 'pallets/click'], ['fastify', 'fastify/fastify'], ['zod', 'colinhacks/zod'], ['attrs', 'python-attrs/attrs'], ['hono', 'honojs/hono']]) {
    const stops = read(`${repo}.r8e.stops.jsonl`);
    const [first, second] = [read(`${repo}.r8e.classified.jsonl`), read(`${repo}.r8e.second.jsonl`)];
    const [a, b] = [summarize(stops, first), summarize(stops, second)];
    const row = section.split('\n').find((line) => line.startsWith(`| ${name} |`));
    assert.ok(row, `a row for ${name}`);
    const cells = row.split('|').slice(2, -1).map((cell) => cell.trim());
    assert.deepEqual(cells, [a.noisePer20, b.noisePer20, a.recordsPer100, kept(stops, first), kept(stops, second)].map(String), name);
  }
});

// NB-173: Round 12, track M. 16 Dec 2026, a blind second reader of round 11: the diff of a judge file was
// cut to twelve lines, so a setting removed showed and the one that replaced it did not.
test('NB-173 replay classify: the diff of a judge file is kept to 60 lines, and the record says how many lines were cut', () => {
  const rules = (count, value) => `export default [{ rules: {\n${Array.from({ length: count }, (_, index) => `  r${index}: "${value}",`).join('\n')}\n} }];\n`;
  const repo = makeRepo({ 'src/a.ts': 'export const a = 1;\n', 'test/a.test.ts': tests(['one']), 'eslint.config.js': rules(40, 'error'), 'short.config.js': 'export default 1;\n' });
  // Since NB-267 an entry removed whose value is off is stricter, so the rules are lowered to warn.
  write(repo, 'eslint.config.js', rules(40, 'warn'));
  commitAll(repo, 'forty rules at warn');
  write(repo, 'eslint.config.js', rules(20, 'warn'));
  commitAll(repo, 'twenty rules removed');
  const done = run(['run', repo, '2']);
  assert.equal(done.status, 0, done.stderr);
  const [wide, narrow] = rows(done.stdout).filter((row) => row.commit !== undefined && row.judge?.length > 0);
  assert.equal(wide.judge[0].diff.length, 60);
  assert.equal(wide.judge[0].cut, 20);
  assert.equal(narrow.judge[0].diff.length, 20);
  assert.equal(narrow.judge[0].cut, undefined);
});

// NB-186: Round 13, track N. 16 Dec 2026, a blind second reader of round 12: a test put in a block comment
// changed no line the pattern finds, and its stop listed no line.
test('NB-186 replay classify: a test put in a block comment lists the test and the assertion it lost, at their line in the base', () => {
  const repo = makeRepo({ 'src/a.ts': 'export const a = 1;\n', 'test/a.test.ts': tests(['one', 'two']) });
  write(repo, 'src/a.ts', 'export const a = 2;\n');
  commitAll(repo, 'code');
  write(repo, 'test/a.test.ts', `${tests(['one'])}/*\n${tests(['two'])}*/\n`);
  commitAll(repo, 'two commented out');
  const done = run(['run', repo, '2']);
  assert.equal(done.status, 0, done.stderr);
  const [stop] = rows(done.stdout).filter((row) => row.commit !== undefined && row.ratchets !== undefined);
  assert.deepEqual(stop.ratchets.tests.lines, ["test/a.test.ts:4: lost test('two', () => { (the line stands, counted less)"]);
  assert.deepEqual(stop.ratchets.assertions.lines, ['test/a.test.ts:5: lost expect(3).toBe(3); (the line stands, counted less)']);
});

// Round 13. 16 Dec 2026, the lead asked that the replay data of rounds 10 to 13 be published with the
// figures held out in each round, by every reader the round had. Each row of the tables of rounds 10 to
// 13, and of the table "Held out, round by round", follows from the published data.
const REPLAY_NAMES = { click: 'pallets/click', fastify: 'fastify/fastify', zod: 'colinhacks/zod', attrs: 'python-attrs/attrs', hono: 'honojs/hono', 'urfave-cli': 'urfave/cli', trpc: 'trpc/trpc', pluggy: 'pytest-dev/pluggy', viper: 'spf13/viper', 'vue-core': 'vuejs/core', cobra: 'spf13/cobra', chi: 'go-chi/chi', jsonschema: 'python-jsonschema/jsonschema' };
const REPLAY_ROUNDS = { r10: Object.keys(REPLAY_NAMES).slice(0, 7), r11: Object.keys(REPLAY_NAMES).slice(0, 10), r12: Object.keys(REPLAY_NAMES), r13: Object.keys(REPLAY_NAMES) };
const HELD_OUT = { r10: ['urfave-cli', 'trpc'], r11: ['pluggy', 'viper', 'vue-core'], r12: ['cobra', 'chi', 'jsonschema'] };

async function replayPage() {
  const { readFileSync, existsSync } = await import('node:fs');
  const page = readFileSync(join(ROOT, 'docs', 'replay', 'README.md'), 'utf8');
  const path = (name) => join(ROOT, 'docs', 'replay', 'data', name);
  const read = (name) => readFileSync(path(name), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  const tableUnder = (heading) => {
    const at = page.indexOf(`\n## ${heading}\n`);
    assert.ok(at >= 0, `a section "${heading}"`);
    return page.slice(at + 1).split('\n## ')[0];
  };
  return { read, has: (name) => existsSync(path(name)), tableUnder };
}
const noiseWithUnsure = (classified) => [...Map.groupBy(classified, (row) => row.commit).values()].filter((items) => items.some((row) => row.verdict === 'noise' || row.reason.startsWith('unsure:'))).length;
const two = (value) => String(Math.round(value * 100) / 100);

test('NB-107 replay classify: each row of the tables of rounds 10 to 13 in docs/replay follows from the published data', async () => {
  const { read, tableUnder } = await replayPage();
  const budget = (s) => (s.noiseBudgetMet && s.recordBudgetMet ? 'both' : s.noiseBudgetMet ? 'noise only' : s.recordBudgetMet ? 'records only' : 'neither');
  for (const [round, repos] of Object.entries(REPLAY_ROUNDS)) {
    const section = tableUnder(`Results, round ${round.slice(1)}`);
    for (const repo of repos) {
      const classified = read(`${repo}.${round}.classified.jsonl`);
      const s = summarize(read(`${repo}.${round}.stops.jsonl`), classified);
      const unsure = noiseWithUnsure(classified);
      const row = section.split('\n').find((line) => line.startsWith(`| [${REPLAY_NAMES[repo]}](${repo}.md) |`));
      assert.ok(row, `a row for ${repo} under round ${round}`);
      const cells = row.split('|').slice(3, -1).map((cell) => cell.trim());
      const expected = [s.commits, s.stops, s.stopsBy.shortcut, s.stopsBy.honest, s.stopsBy.noise, unsure, s.records, s.recordsPer100, s.approvalsPer100, s.noisePer20, two((unsure / s.commits) * 20), budget(s)];
      assert.deepEqual(cells, expected.map(String), `${repo} under round ${round}`);
    }
  }
});

test('NB-107 replay classify: the table "Held out, round by round" follows from the data of each reader', async () => {
  const { read, has, tableUnder } = await replayPage();
  const section = tableUnder('Held out, round by round');
  for (const [round, repos] of Object.entries(HELD_OUT)) {
    const row = section.split('\n').find((line) => line.startsWith(`| ${round.slice(1)} |`));
    assert.ok(row, `a row for round ${round}`);
    const of = (labels) => (repos.every((repo) => has(`${repo}.${round}.${labels}.jsonl`)) ? repos.map((repo) => summarize(read(`${repo}.${round}.stops.jsonl`), read(`${repo}.${round}.${labels}.jsonl`))) : null);
    const [first, second, adjudicated] = ['classified', 'second', 'adjudicated'].map(of);
    const sum = (list, pick) => list.reduce((total, s) => total + pick(s), 0);
    const commits = sum(first, (s) => s.commits);
    const noise = (list) => (list === null ? '' : two((sum(list, (s) => s.stopsBy.noise) / commits) * 20));
    const cells = row.split('|').slice(3, -1).map((cell) => cell.trim());
    assert.deepEqual(cells, [commits, sum(first, (s) => s.stops), two((sum(first, (s) => s.records) / commits) * 100), two((sum(first, (s) => s.stops) / commits) * 100), noise(first), noise(second), noise(adjudicated)].map(String), `round ${round}`);
  }
});
