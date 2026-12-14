import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, ratchet, tmp, write } from './helpers.mjs';

const DIR = '.noback/deviations';
const recordFiles = (repo) => readdirSync(join(repo, DIR)).filter((name) => name.endsWith('.json'));

test('NB-07 own files: a reason that names what a ratchet counts is not counted', () => {
  const repo = makeRepo({ 'src/a.ts': 'export const a = 1;\n' });
  assert.equal(cli(repo, ['init']).status, 0);
  commitAll(repo, 'adopt');
  write(repo, 'src/a.ts', '// @ts-ignore\nexport const a = 1;\n');
  const why = 'The @ts-ignore in src/a.ts stays until the vendor ships types, and it.skip( is not used';
  assert.equal(cli(repo, ['deviate', 'suppressions', '--why', why]).status, 0);
  commitAll(repo, 'accept');
  const { status, stdout } = cli(repo, ['check', '--base', 'main~1']);
  assert.equal(status, 0, stdout);
  assert.doesNotMatch(stdout, /\.noback/);
  const report = JSON.parse(cli(repo, ['check', '--json']).stdout);
  assert.deepEqual(Object.keys(report.ratchets.suppressions.measured), ['src/a.ts']);
});

test('NB-07 own files: noback.json, the lock and .noback are never searched, whatever the globs say', () => {
  const repo = makeRepo({
    'a.txt': 'TODO\n',
    '.noback/notes.txt': 'TODO TODO\n',
    'noback.json': config({ t: ratchet({ type: 'counts', better: 'lower', match: { pattern: 'TODO', in: ['**', '.noback/**', 'noback*'] }, why: 'no TODO left behind' }) }),
    'noback.lock.json': lockOf({ t: { 'a.txt': 1 } }),
  });
  const report = JSON.parse(cli(repo, ['check', '--json']).stdout);
  assert.deepEqual(report.ratchets.t.measured, { 'a.txt': 1 });
});

test('NB-07 globs: one glob among several that reaches no file is an error that names it', () => {
  const files = { 'src/a.ts': 'TODO\n', 'lib/b.ts': 'TODO\n' };
  for (const [glob, hint] of [['tset/**', /the glob "tset\/\*\*" reaches no tracked file/], ['lib/**/*.{ts,tsx}', /no braces/], ['./lib/**', /no leading \.\//]]) {
    const repo = makeRepo({
      ...files,
      'noback.json': config({ t: ratchet({ type: 'counts', better: 'lower', match: { pattern: 'TODO', in: ['src/**', glob] } }) }),
      'noback.lock.json': lockOf({ t: { 'src/a.ts': 1 } }),
    });
    const { status, stderr } = cli(repo, ['check']);
    assert.equal(status, 2, glob);
    assert.match(stderr, hint, glob);
  }
});

test('NB-07 globs: a directory emptied by the change leaves its glob with nothing to reach, and that is an error', () => {
  const repo = makeRepo({
    'src/a.ts': 'x\n', 'legacy/b.ts': 'TODO\n',
    'noback.json': config({ t: ratchet({ type: 'counts', better: 'lower', match: { pattern: 'TODO', in: ['src/**', 'legacy/**'] } }) }),
    'noback.lock.json': lockOf({ t: { 'legacy/b.ts': 1 } }),
  });
  git(repo, 'mv', 'legacy/b.ts', 'elsewhere.ts');
  const { status, stderr } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 2);
  assert.match(stderr, /the glob "legacy\/\*\*" reaches no tracked file/);
});

test('NB-06 run: a command that prints nothing where the lock held something passes with a note', () => {
  const repo = makeRepo({
    'list.txt': 'a\nb\n',
    'noback.json': config({ s: ratchet({ type: 'set', better: 'lower', run: 'cat list.txt' }) }),
    'noback.lock.json': lockOf({ s: ['a', 'b'] }),
  });
  assert.doesNotMatch(cli(repo, ['check']).stdout, /printed nothing/);
  write(repo, 'list.txt', '');
  const { status, stdout } = cli(repo, ['check']);
  assert.equal(status, 0);
  assert.match(stdout, /^note {2}s: the command printed nothing, and the lock holds 2 items: check that it still measures$/m);
});

// What Git for Windows does by default: text files are checked out with CRLF line endings.
function cloneWithCrlf(origin) {
  const dir = join(tmp(), 'clone');
  git(origin, 'clone', '-q', '-c', 'core.autocrlf=true', origin, dir);
  git(dir, 'config', 'user.name', 'Test Dev');
  git(dir, 'config', 'user.email', 'dev@example.com');
  return dir;
}

test('NB-18 line endings: a record checked out with CRLF line endings is not an altered record', () => {
  const origin = makeRepo({
    'value.txt': '3\n', 'scripts/measure.sh': 'cat value.txt\n',
    'noback.json': config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) }, { judge: ['scripts/**'] }),
    'noback.lock.json': lockOf({ n: 3 }),
  });
  write(origin, 'value.txt', '5\n');
  assert.equal(cli(origin, ['deviate', 'n', '--why', 'accepted for the migration']).status, 0);
  commitAll(origin, 'accept');
  const clone = cloneWithCrlf(origin);
  const [name] = recordFiles(clone);
  assert.ok(readFileSync(join(clone, DIR, name)).includes('\r\n'), 'the checkout did convert the record');
  const { status, stdout, stderr } = cli(clone, ['check', '--base', 'origin/main']);
  assert.equal(status, 0, stdout + stderr);
  assert.doesNotMatch(stdout, /deviation-altered|judge:/);
});

test('NB-33 line endings: a record on the judge written where files have CRLF covers the same change everywhere', () => {
  const origin = makeRepo({
    'value.txt': '3\n', 'scripts/measure.sh': 'cat value.txt\n',
    'noback.json': config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) }, { judge: ['scripts/**'] }),
    'noback.lock.json': lockOf({ n: 3 }),
  });
  const clone = cloneWithCrlf(origin);
  write(clone, 'scripts/measure.sh', 'cat value.txt\r\n# one more line\r\n');
  assert.equal(cli(clone, ['deviate', '--judge', '--base', 'origin/main', '--why', 'the measure gains a comment']).status, 0);
  commitAll(clone, 'edit the measure');
  assert.equal(cli(clone, ['check', '--base', 'origin/main']).status, 0);
  // The same commit on a machine that converts nothing.
  const plain = join(tmp(), 'plain');
  git(clone, 'clone', '-q', clone, plain);
  const { status, stdout, stderr } = cli(plain, ['check', '--base', 'origin/main~1']);
  assert.equal(status, 0, stdout + stderr);
  assert.match(stdout, /loosening judge:scripts\/measure\.sh covered by/);
});

test('NB-19 size: a record without an end date keeps only what the decision changed', () => {
  const names = Array.from({ length: 400 }, (_, index) => `test number ${index} with a long descriptive title`);
  const repo = makeRepo({
    'tests.txt': `${names.join('\n')}\n`,
    'noback.json': config({ tests: ratchet({ type: 'set', better: 'higher', run: 'cat tests.txt' }) }),
    'noback.lock.json': lockOf({ tests: names }),
  });
  write(repo, 'tests.txt', `${[...names.slice(1), 'a new title for the first test'].join('\n')}\n`);
  assert.equal(cli(repo, ['deviate', 'tests', '--why', 'the first test was renamed']).status, 0);
  const [name] = recordFiles(repo);
  const record = JSON.parse(readFileSync(join(repo, DIR, name), 'utf8'));
  assert.deepEqual(record.from, [names[0]]);
  assert.deepEqual(record.to, ['a new title for the first test']);
  assert.ok(statSync(join(repo, DIR, name)).size < 1000);
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 0);
});

test('NB-19 size: with an end date both values are whole, because the old one is due back', () => {
  const repo = makeRepo({
    'src/a.ts': 'TODO\n', 'src/b.ts': 'TODO\n',
    'noback.json': config({ t: ratchet({ type: 'counts', better: 'lower', match: { pattern: 'TODO', in: ['src/**'] } }) }),
    'noback.lock.json': lockOf({ t: { 'src/a.ts': 1, 'src/b.ts': 1 } }),
  });
  write(repo, 'src/a.ts', 'TODO\nTODO\n');
  cli(repo, ['deviate', 't', '--why', 'accepted for the migration', '--until', '2099-01-01']);
  const dated = JSON.parse(readFileSync(join(repo, DIR, recordFiles(repo)[0]), 'utf8'));
  assert.deepEqual(dated.from, { 'src/a.ts': 1, 'src/b.ts': 1 });
  assert.deepEqual(dated.to, { 'src/a.ts': 2, 'src/b.ts': 1 });
  const undated = makeRepo({
    'src/a.ts': 'TODO\n', 'src/b.ts': 'TODO\n',
    'noback.json': config({ t: ratchet({ type: 'counts', better: 'lower', match: { pattern: 'TODO', in: ['src/**'] } }) }),
    'noback.lock.json': lockOf({ t: { 'src/a.ts': 1, 'src/b.ts': 1 } }),
  });
  write(undated, 'src/a.ts', 'TODO\nTODO\n');
  write(undated, 'src/c.ts', 'TODO\n');
  git(undated, 'add', 'src/c.ts');
  cli(undated, ['deviate', 't', '--why', 'accepted for the migration']);
  const record = JSON.parse(readFileSync(join(undated, DIR, recordFiles(undated)[0]), 'utf8'));
  assert.deepEqual(record.from, { 'src/a.ts': 1 });
  assert.deepEqual(record.to, { 'src/a.ts': 2, 'src/c.ts': 1 });
});
