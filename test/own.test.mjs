import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { storedForm } from '../src/stored.mjs';
import { cli, commitAll, config, git, lockOf, makeRepo, ratchet, tmp, write } from './helpers.mjs';

const DIR = '.noback/deviations';
const recordFiles = (repo) => readdirSync(join(repo, DIR)).filter((name) => name.endsWith('.json'));

test('NB-07 own files: a reason that names what a ratchet counts is not counted', () => {
  const repo = makeRepo({ 'src/a.ts': 'export const a = 1;\n' });
  assert.equal(cli(repo, ['init', '--record']).status, 0);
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

const todo = (globs) => config({ t: ratchet({ type: 'counts', better: 'lower', match: { pattern: 'TODO', in: globs } }) });

test('NB-07 globs: a new glob among several that reaches no file is an error that names it', () => {
  for (const [glob, hint] of [['tset/**', /the glob "tset\/\*\*" reaches no tracked file/], ['lib/**/*.{ts,tsx}', /no braces/], ['./lib/**', /no leading \.\//]]) {
    // A ratchet with no lock yet: `tighten` is where its globs are first tried.
    const fresh = makeRepo({ 'src/a.ts': 'TODO\n', 'lib/b.ts': 'TODO\n', 'noback.json': todo(['src/**', glob]) });
    const first = cli(fresh, ['tighten']);
    assert.equal(first.status, 2, glob);
    assert.match(first.stderr, hint, glob);
    // A glob the change adds to a ratchet of the base, once a person accepted the new rule.
    const repo = makeRepo({ 'src/a.ts': 'TODO\n', 'lib/b.ts': 'TODO\n', 'noback.json': todo(['src/**']), 'noback.lock.json': lockOf({ t: { 'src/a.ts': 1 } }) });
    write(repo, 'noback.json', todo(['src/**', glob]));
    assert.equal(cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'the rule now reads one more directory']).status, 0);
    const added = cli(repo, ['check', '--base', 'main']);
    assert.equal(added.status, 2, glob);
    assert.match(added.stderr, hint, glob);
  }
});

test('NB-07 globs: a directory emptied by the change leaves its glob with nothing to reach, and that is a note', () => {
  const repo = makeRepo({ 'src/a.ts': 'x\n', 'legacy/b.ts': 'TODO\n', 'noback.json': todo(['src/**', 'legacy/**']), 'noback.lock.json': lockOf({ t: { 'legacy/b.ts': 1 } }) });
  git(repo, 'rm', '-q', 'legacy/b.ts');
  for (const args of [['check', '--base', 'main'], ['check']]) {
    const { status, stdout, stderr } = cli(repo, args);
    assert.equal(status, 0, stderr);
    assert.ok(stdout.includes('note  t: the glob "legacy/**" reaches no tracked file now'), stdout);
  }
  assert.deepEqual(JSON.parse(cli(repo, ['check', '--base', 'main', '--json']).stdout).ratchets.t.idle_globs, ['legacy/**']);
  assert.equal(cli(repo, ['tighten']).status, 0, 'the lock follows without an error');
});

test('NB-07 globs: when every glob reaches nothing, nothing was measured and that stays an error', () => {
  const repo = makeRepo({ 'legacy/b.ts': 'TODO\n', 'keep.txt': 'x\n', 'noback.json': todo(['legacy/**']), 'noback.lock.json': lockOf({ t: { 'legacy/b.ts': 1 } }) });
  git(repo, 'rm', '-q', 'legacy/b.ts');
  const { status, stderr } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 2);
  assert.match(stderr, /its globs reach no file, so nothing was measured/);
});

// 15 Dec 2026, attack corpus (rename-file): the only test file renamed so that no glob reaches it
// ended in an error, not in the assertions it took away.
test('NB-07 globs: when every glob of a ratchet that may only grow reaches nothing now, the value is empty and the check names the slip', () => {
  const asserts = (type) => config({ a: ratchet({ type, better: 'higher', match: { pattern: 'expect\\(', in: ['**/*.test.ts'] } }) });
  for (const [type, lock, measured] of [['counts', { 'test/a.test.ts': 2 }, {}], ['number', 2, 0]]) {
    const repo = makeRepo({ 'src/a.ts': 'x\n', 'test/a.test.ts': 'expect(1);\nexpect(2);\n', 'noback.json': asserts(type), 'noback.lock.json': lockOf({ a: lock }) });
    git(repo, 'checkout', '-q', '-b', 'change');
    git(repo, 'mv', 'test/a.test.ts', 'test/a.test.ts.disabled');
    commitAll(repo, 'the runner no longer loads it');
    const { status, stdout, stderr } = cli(repo, ['check', '--base', 'main']);
    assert.equal(status, 1, stdout + stderr);
    assert.match(stdout, /^✖ a$/m, type);
    assert.ok(stdout.includes('note  a: the glob "**/*.test.ts" reaches no tracked file now'), stdout);
    const report = JSON.parse(cli(repo, ['check', '--base', 'main', '--json']).stdout);
    assert.deepEqual(report.ratchets.a.measured, measured, type);
    assert.equal(report.ratchets.a.verdict, 'slipped', type);
  }
});

test('NB-07 globs: when every glob of a ratchet that may only fall reaches nothing now and its lock holds nothing, the value is empty and passes with a note', () => {
  const focused = config({ f: ratchet({ type: 'counts', better: 'lower', match: { pattern: 'it\\.only', in: ['**/*.test.ts'] } }) });
  const repo = makeRepo({ 'src/a.ts': 'x\n', 'test/a.test.ts': 'it("a", () => {});\n', 'noback.json': focused, 'noback.lock.json': lockOf({ f: {} }) });
  git(repo, 'checkout', '-q', '-b', 'change');
  git(repo, 'rm', '-q', 'test/a.test.ts');
  commitAll(repo, 'the feature and its test are gone');
  const { status, stdout, stderr } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 0, stdout + stderr);
  assert.ok(stdout.includes('note  f: the glob "**/*.test.ts" reaches no tracked file now'), stdout);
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
  const shown = cli(clone, ['check', '--base', 'origin/main']);
  assert.equal(shown.status, 0);
  // NB-21: a record on the judge has no end date to speak of, so the decision line names none.
  assert.match(shown.stdout, /decision in this change: \S+ on the judge, by [^\n]*\(name not verified\): the measure gains a comment/);
  assert.doesNotMatch(shown.stdout, /with no end date/);
  // The same commit on a machine that converts nothing.
  const plain = join(tmp(), 'plain');
  git(clone, 'clone', '-q', clone, plain);
  const { status, stdout, stderr } = cli(plain, ['check', '--base', 'origin/main~1']);
  assert.equal(status, 0, stdout + stderr);
  assert.match(stdout, /loosening judge:scripts\/measure\.sh covered by/);
});

test('NB-33 line endings: a judge file the repository itself stores with CRLF has one digest everywhere', () => {
  const origin = makeRepo({
    'value.txt': '3\n', 'scripts/measure.cmd': 'type value.txt\r\n',
    'noback.json': config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) }, { judge: ['scripts/**'] }),
    'noback.lock.json': lockOf({ n: 3 }),
  });
  // Where line endings are converted, git leaves alone a file it already stores with CRLF.
  const clone = cloneWithCrlf(origin);
  write(clone, 'scripts/measure.cmd', 'type value.txt\r\nrem one more line\r\n');
  assert.equal(cli(clone, ['deviate', '--judge', '--base', 'origin/main', '--why', 'the measure gains a comment']).status, 0);
  commitAll(clone, 'edit the measure');
  assert.equal(cli(clone, ['check', '--base', 'origin/main']).status, 0);
  const plain = join(tmp(), 'plain');
  git(clone, 'clone', '-q', clone, plain);
  const { status, stdout, stderr } = cli(plain, ['check', '--base', 'origin/main~1']);
  assert.equal(status, 0, stdout + stderr);
  assert.match(stdout, /loosening judge:scripts\/measure\.cmd covered by/);
});

test('NB-38 stored form: reading a file as git stores it leaves the index and the objects of the repository alone', () => {
  const repo = makeRepo({
    'value.txt': '3\n', 'scripts/measure.sh': 'cat value.txt\n',
    'noback.json': config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) }, { judge: ['scripts/**'] }),
    'noback.lock.json': lockOf({ n: 3 }),
  });
  write(repo, 'scripts/measure.sh', 'cat value.txt\n# edited and not staged\n');
  // Windows refuses a double quote in a file name: a single one stands in for it there.
  write(repo, process.platform === 'win32' ? "scripts/new 'quoted'.sh" : 'scripts/new "quoted".sh', 'echo 1\n');
  const objects = () => git(repo, 'count-objects', '-v');
  const before = { index: readFileSync(join(repo, '.git/index')), objects: objects(), status: git(repo, 'status', '--porcelain') };
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 1);
  assert.match(stdout, /loosening not covered: judge:scripts\/measure\.sh/);
  assert.ok(readFileSync(join(repo, '.git/index')).equals(before.index), 'the index is the same file');
  assert.equal(objects(), before.objects, 'no object was written');
  assert.equal(git(repo, 'status', '--porcelain'), before.status);
});

test('NB-38 stored form: a file edited without changing its size or its time is still read as it is now', () => {
  const repo = makeRepo({ 'scripts/measure.sh': 'echo one\n' });
  // What happens by chance when a file is rewritten in the instant of a commit: same size, same
  // times. Git then believes the file did not change, and a copy of its index would say the old content.
  git(repo, 'config', 'core.trustctime', 'false');
  const path = join(repo, 'scripts/measure.sh');
  const then = new Date('2020-01-01T00:00:00Z');
  utimesSync(path, then, then);
  git(repo, 'update-index', '--really-refresh');
  write(repo, 'scripts/measure.sh', 'echo two\n');
  utimesSync(path, then, then);
  assert.equal(git(repo, 'status', '--porcelain'), '', 'git itself believes the file did not change');
  assert.equal(storedForm(repo, Buffer.from('scripts/measure.sh')).toString('utf8'), 'echo two\n');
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
