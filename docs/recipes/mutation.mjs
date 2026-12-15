#!/usr/bin/env node
// Mutants left in the files a change touches, per file, for a `counts` ratchet with `better: lower`.
// Copy it to scripts/noback/mutation.mjs and list it under "judge" (see mutation.md).
//
//   node scripts/noback/mutation.mjs stryker --ratchet mutants-left --base origin/main
//   node scripts/noback/mutation.mjs mutmut --ratchet mutants-left --base origin/main --source src
//
// Only the source files changed since the merge base with --base are mutated. Every other file
// keeps the value the lock holds for it, so a file nobody touched is neither run nor judged.
// While the lock has no entry for the ratchet (`noback tighten` on adoption), every source file is
// mutated once, so that a file touched later is held to what it had, not to zero.
// A mutant left is one that survived the tests, or that no test reached.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { ratchet: { type: 'string' }, base: { type: 'string' }, source: { type: 'string', default: 'src' } },
});
const [tool] = positionals;
if (!['stryker', 'mutmut'].includes(tool) || !values.ratchet || !values.base) {
  process.stderr.write('usage: mutation.mjs <stryker|mutmut> --ratchet <name> --base <ref> [--source <dir>]\n');
  process.exit(2);
}

function run(command, args, { quiet = true } = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', quiet ? 'pipe' : 'inherit'] });
  if (result.error) throw new Error(`${command}: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} exited with ${result.status}: ${String(result.stderr ?? '').trim().split('\n').at(-1)}`);
  return result.stdout;
}

const lines = (text) => text.split('\n').map((line) => line.trim()).filter((line) => line !== '');
const mergeBase = run('git', ['merge-base', values.base, 'HEAD']).trim();
const tracked = new Set(lines(run('git', ['ls-files'])));
const changed = lines(run('git', ['diff', '--name-only', '--diff-filter=AMR', mergeBase])).filter((path) => tracked.has(path));

const isTest = (path) => /(?:^|\/)(?:__tests__|tests?)\//.test(path) || /\.(?:test|spec)\.[^/]+$/.test(path) || /(?:^|\/)(?:test_[^/]*|[^/]*_test)\.py$/.test(path);
const JS = /\.(?:[cm]?[jt]sx?)$/;
const source = values.source.replace(/\/+$/, '');
const isSource = (path) => !isTest(path) && (tool === 'stryker' ? JS.test(path) : path.endsWith('.py') && path.startsWith(`${source}/`));
const all = existsSync('noback.lock.json') ? JSON.parse(readFileSync('noback.lock.json', 'utf8')).ratchets ?? {} : {};
const lock = all[values.ratchet];
const mutated = (lock === undefined ? [...tracked] : changed).filter(isSource);

// Stryker writes one report per run: its files, by path, with the status of each mutant.
function strykerLeft(files) {
  run('npx', ['--no-install', 'stryker', 'run', '--mutate', files.join(','), '--reporters', 'json']);
  const report = JSON.parse(readFileSync('reports/mutation/mutation.json', 'utf8'));
  return Object.fromEntries(files.map((file) => [file, (report.files[file]?.mutants ?? []).filter((mutant) => ['Survived', 'NoCoverage'].includes(mutant.status)).length]));
}

// mutmut 3 names a mutant after its module (`calc.ops.x_big__mutmut_1`): the path of its file from
// the root, or from src/ or source/, with dots. src/calc/ops.py is calc.ops, src/calc/__init__.py calc.
const moduleOf = (path) => path.replace(/^(?:src|source)\//, '').replace(/\.py$/, '').replace(/\/__init__$/, '').replaceAll('/', '.');

function mutmutLeft(files) {
  const modules = new Map(files.map((file) => [moduleOf(file), file]));
  run('mutmut', ['run', ...[...modules.keys()].map((module) => `${module}.x*`)]);
  const left = Object.fromEntries(files.map((file) => [file, 0]));
  for (const line of lines(run('mutmut', ['results']))) {
    const found = /^(.+?)\.x[_ǁ].*:\s*(survived|no tests)$/.exec(line);
    if (found && modules.has(found[1])) left[modules.get(found[1])] += 1;
  }
  return left;
}

const kept = Object.fromEntries(Object.entries(lock ?? {}).filter(([file]) => tracked.has(file) && !mutated.includes(file)));
const measured = mutated.length === 0 ? {} : tool === 'stryker' ? strykerLeft(mutated) : mutmutLeft(mutated);
process.stdout.write(`${JSON.stringify({ ...kept, ...measured })}\n`);
