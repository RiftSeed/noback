import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BIN, cli, commitAll, config, git, lockOf, makeRepo, matchRatchet, ratchet, tmp, write } from './helpers.mjs';
import { mergeValue } from '../src/mergelock.mjs';
import { stringify } from '../src/util.mjs';

// Round 6 of the plan to ten (15 Dec 2026, the engineering lead: "no hand-resolved conflict in
// noback.lock.json"). NB-58: `noback merge-lock`, as a git merge driver and after a conflict.

const todo = (count) => 'TODO\n'.repeat(count) || 'clean\n';
const lines = (...items) => `${items.join('\n')}\n`;
const read = (repo, path) => readFileSync(join(repo, path), 'utf8');
const lockIn = (repo) => JSON.parse(read(repo, 'noback.lock.json')).ratchets;
const recordsIn = (repo) => (existsSync(join(repo, '.noback/deviations')) ? readdirSync(join(repo, '.noback/deviations')).sort() : []);
const BINARY = 'noback.lock.json merge=binary\n';
const perFile = () => matchRatchet('TODO', ['src/**'], { type: 'counts' });
// As the tool writes it, so that a text merge of two locks is a merge of the lines that changed.
const lockText = (ratchets) => stringify(lockOf(ratchets));

// A merge that may stop on a conflict: the status, and the paths git left unmerged.
function merge(repo, ref) {
  const result = spawnSync('git', ['merge', '-q', '--no-edit', ref], { cwd: repo, encoding: 'utf8', env: { ...process.env, GIT_EDITOR: 'true' } });
  const unmerged = git(repo, 'diff', '--name-only', '--diff-filter=U');
  return { status: result.status, unmerged: unmerged === '' ? [] : unmerged.split('\n') };
}

// main holds the rules, the files and the lock; `feature` and `main` then each take their own commits.
function twoBranches(files, ratchets, lock, { attributes = BINARY, extra = {} } = {}) {
  const repo = makeRepo({ ...files, ...(attributes ? { '.gitattributes': attributes } : {}), 'noback.json': config(ratchets, extra), 'noback.lock.json': lockText(lock) });
  git(repo, 'checkout', '-q', '-b', 'feature');
  return repo;
}

function onBranch(repo, branch, files, message) {
  git(repo, 'checkout', '-q', branch);
  for (const [path, text] of Object.entries(files)) write(repo, path, text);
  return commitAll(repo, message);
}

// On main a holds 2, b holds 1 and c holds 3. The feature accepts one more in a with a record; main
// cleans c. b sits between them in the lock, so that a text merge of the two locks is clean.
function recordAgainstTightening({ attributes = BINARY, until = null } = {}) {
  const files = { 'src/a.ts': todo(2), 'src/b.ts': todo(1), 'src/c.ts': lines('TODO', 'keep', 'keep', 'TODO', 'keep', 'keep', 'TODO') };
  const repo = twoBranches(files, { t: perFile() }, { t: { 'src/a.ts': 2, 'src/b.ts': 1, 'src/c.ts': 3 } }, { attributes });
  write(repo, 'src/a.ts', todo(3));
  const why = ['deviate', 't', '--why', 'the parser keeps its marker until the next release', ...(until ? ['--until', until] : [])];
  assert.equal(cli(repo, why).status, 0);
  commitAll(repo, 'one more in a, on record');
  onBranch(repo, 'main', { 'src/c.ts': lines('done', 'keep', 'keep', 'TODO', 'keep', 'keep', 'TODO'), 'noback.lock.json': lockText({ t: { 'src/a.ts': 2, 'src/b.ts': 1, 'src/c.ts': 2 } }) }, 'one less in c, tightened');
  git(repo, 'checkout', '-q', 'feature');
  return repo;
}

test('NB-58 merge-lock: as a merge driver it takes, ratchet by ratchet, the side that moved, writes the result to the file of this side and exits 0', () => {
  const repo = makeRepo({ 'noback.json': config({ a: matchRatchet('x', ['*']), b: matchRatchet('y', ['*']) }), 'v.txt': 'x\n' });
  const dir = tmp();
  const file = (name, ratchets) => {
    writeFileSync(join(dir, name), JSON.stringify(lockOf(ratchets), null, 2));
    return join(dir, name);
  };
  const [ancestor, ours, theirs] = [file('o', { a: 5, b: 5 }), file('a', { a: 4, b: 5 }), file('b', { a: 5, b: 3 })];
  const { status, stderr } = cli(repo, ['merge-lock', ancestor, ours, theirs]);
  assert.equal(status, 0, stderr);
  assert.deepEqual(JSON.parse(readFileSync(ours, 'utf8')), lockOf({ a: 4, b: 3 }));
});

test('NB-58 merge-lock: as a merge driver it leaves a ratchet that both sides moved to a conflict, since a record of either side may name the entry it replaced', () => {
  const repo = makeRepo({ 'noback.json': config({ t: perFile() }), 'src/a.ts': 'x\n' });
  const dir = tmp();
  const file = (name, ratchets) => {
    writeFileSync(join(dir, name), JSON.stringify(lockOf(ratchets), null, 2));
    return join(dir, name);
  };
  const ours = file('a', { t: { 'src/a.ts': 3, 'src/b.ts': 3 } });
  const before = readFileSync(ours, 'utf8');
  const { status, stdout } = cli(repo, ['merge-lock', file('o', { t: { 'src/a.ts': 2, 'src/b.ts': 3 } }), ours, file('b', { t: { 'src/a.ts': 2, 'src/b.ts': 2 } })]);
  assert.equal(status, 1);
  assert.equal(readFileSync(ours, 'utf8'), before, 'the file of this side is left as it was');
  assert.match(stdout, /^noback merge-lock: t was moved on both sides: run noback merge-lock --resolve$/m);
});

test('NB-58 merge-lock: configured as the driver of git, two branches that tightened different ratchets merge with no conflict', () => {
  const repo = twoBranches({ 'src/a.ts': todo(2), 'b.txt': 'TODO\nTODO\n' }, { a: matchRatchet('TODO', ['src/**']), b: matchRatchet('TODO', ['b.txt']) }, { a: 2, b: 2 }, { attributes: 'noback.lock.json merge=noback\n' });
  git(repo, 'config', 'merge.noback.driver', `"${process.execPath}" "${BIN}" merge-lock %O %A %B`);
  onBranch(repo, 'feature', { 'src/a.ts': todo(1), 'noback.lock.json': lockText({ a: 1, b: 2 }) }, 'a tightened');
  onBranch(repo, 'main', { 'b.txt': 'TODO\n', 'noback.lock.json': lockText({ a: 2, b: 1 }) }, 'b tightened');
  git(repo, 'checkout', '-q', 'feature');
  const merged = merge(repo, 'main');
  assert.equal(merged.status, 0);
  assert.deepEqual(lockIn(repo), { a: 1, b: 1 });
  const { status, stdout } = cli(repo, ['check', '--base', 'main', '--tight']);
  assert.equal(status, 0, stdout);
});

test('NB-58 merge-lock: without the attribute git merges a record beside a tightening of other files of the same ratchet, and the check then fails', () => {
  const repo = recordAgainstTightening({ attributes: null });
  const merged = merge(repo, 'main');
  assert.equal(merged.status, 0, 'the text of the lock merged cleanly');
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /loosening not covered: lock:t/);
});

test('NB-58 merge-lock: with noback.lock.json merge=binary the same merge stops on the lock, and merge-lock --resolve writes the record again against the merged lock', () => {
  const repo = recordAgainstTightening();
  const [old] = recordsIn(repo);
  const merged = merge(repo, 'main');
  assert.notEqual(merged.status, 0);
  assert.deepEqual(merged.unmerged, ['noback.lock.json']);
  const { status, stdout } = cli(repo, ['merge-lock', '--resolve']);
  assert.equal(status, 0, stdout);
  assert.deepEqual(lockIn(repo), { t: { 'src/a.ts': 3, 'src/b.ts': 1, 'src/c.ts': 2 } });
  const now = recordsIn(repo);
  assert.equal(now.length, 1);
  assert.notEqual(now[0], old);
  assert.match(stdout, new RegExp(`^wrote ${old.slice(0, -5)} again as ${now[0].slice(0, -5)}: t is held against the lock of the base`, 'm'));
  const record = JSON.parse(read(repo, `.noback/deviations/${now[0]}`));
  assert.equal(record.why, 'the parser keeps its marker until the next release');
  assert.deepEqual([record.from, record.to], [{ 'src/a.ts': 2 }, { 'src/a.ts': 3 }]);
  assert.deepEqual(git(repo, 'diff', '--name-only', '--diff-filter=U'), '', 'nothing is left unmerged');
  const staged = git(repo, 'diff', '--cached', '--name-status', '--no-renames').split('\n');
  assert.ok(staged.includes(`D\t.noback/deviations/${old}`) && staged.includes(`A\t.noback/deviations/${now[0]}`) && staged.includes('M\tnoback.lock.json'), staged.join('\n'));
  git(repo, 'commit', '-q', '--no-edit');
  const check = cli(repo, ['check', '--base', 'main', '--tight']);
  assert.equal(check.status, 0, check.stdout);
  assert.doesNotMatch(check.stdout, /covers nothing/);
});

test('NB-58 merge-lock: a record with an end date keeps its date and its whole values when it is written again', () => {
  const repo = recordAgainstTightening({ until: '2099-01-01' });
  merge(repo, 'main');
  assert.equal(cli(repo, ['merge-lock', '--resolve']).status, 0);
  const [file] = recordsIn(repo);
  const record = JSON.parse(read(repo, `.noback/deviations/${file}`));
  assert.equal(record.until, '2099-01-01');
  assert.deepEqual([record.from, record.to], [{ 'src/a.ts': 2, 'src/b.ts': 1, 'src/c.ts': 2 }, { 'src/a.ts': 3, 'src/b.ts': 1, 'src/c.ts': 2 }]);
  git(repo, 'commit', '-q', '--no-edit');
  const check = cli(repo, ['check', '--base', 'main', '--tight']);
  assert.equal(check.status, 0, check.stdout);
});

test('NB-58 merge-lock: when both sides moved a number it keeps the less strict, then the value measured where that is better', () => {
  const tests = matchRatchet('^test\\(', ['t/**'], { better: 'higher' });
  const repo = twoBranches({ 't/a.js': 'test(1)\n', 't/b.js': 'test(2)\n' }, { tests }, { tests: 2 });
  onBranch(repo, 'feature', { 't/c.js': 'test(3)\n', 'noback.lock.json': lockText({ tests: 3 }) }, 'one test more');
  onBranch(repo, 'main', { 't/d.js': 'test(4)\ntest(5)\n', 'noback.lock.json': lockText({ tests: 4 }) }, 'two tests more');
  git(repo, 'checkout', '-q', 'feature');
  assert.deepEqual(merge(repo, 'main').unmerged, ['noback.lock.json']);
  const { status, stdout } = cli(repo, ['merge-lock', '--resolve']);
  assert.equal(status, 0, stdout);
  assert.match(stdout, /^tests: moved on both sides \(this branch 3, the base 4\), the less strict kept: 3$/m);
  assert.match(stdout, /^tightened tests: 3 → 5$/m);
  assert.deepEqual(lockIn(repo), { tests: 5 });
});

test('NB-58 merge-lock: a per-file count that both sides moved is merged file by file', () => {
  const repo = twoBranches(
    { 'src/a.ts': todo(2), 'src/b.ts': todo(2), 'deps.txt': 'x\ny\n' },
    { t: perFile(), deps: ratchet({ type: 'set', better: 'lower', run: 'cat deps.txt' }) },
    { t: { 'src/a.ts': 2, 'src/b.ts': 2 }, deps: ['x', 'y'] },
  );
  onBranch(repo, 'feature', { 'src/a.ts': todo(1), 'noback.lock.json': lockText({ t: { 'src/a.ts': 1, 'src/b.ts': 2 }, deps: ['x', 'y'] }) }, 'a tightened');
  onBranch(repo, 'main', { 'src/b.ts': todo(1), 'deps.txt': 'x\n', 'noback.lock.json': lockText({ t: { 'src/a.ts': 2, 'src/b.ts': 1 }, deps: ['x'] }) }, 'b and deps tightened');
  git(repo, 'checkout', '-q', 'feature');
  merge(repo, 'main');
  const { status, stdout } = cli(repo, ['merge-lock', '--resolve']);
  assert.equal(status, 0, stdout);
  assert.match(stdout, /^t: moved on both sides, merged file by file$/m);
  assert.match(stdout, /^deps: taken from the base$/m);
  assert.deepEqual(lockIn(repo), { t: { 'src/a.ts': 1, 'src/b.ts': 1 }, deps: ['x'] });
});

test('NB-58 merge-lock: the rule of the merge, shape by shape: the side that moved, else the less strict of the two', () => {
  const def = (type, better) => ({ type, better });
  assert.deepEqual(mergeValue(def('number', 'lower'), 5, 4, 5), { value: 4, how: 'ours' });
  assert.deepEqual(mergeValue(def('number', 'lower'), 5, 5, 3), { value: 3, how: 'theirs' });
  assert.deepEqual(mergeValue(def('number', 'lower'), 5, 4, 3), { value: 4, how: 'both' });
  assert.deepEqual(mergeValue(def('number', 'higher'), 5, 6, 7), { value: 6, how: 'both' });
  assert.deepEqual(mergeValue(def('number', 'lower'), 5, 3, 3), { value: 3, how: 'same' });
  assert.deepEqual(mergeValue(def('counts', 'lower'), { a: 2, b: 2, c: 5 }, { a: 1, b: 2, c: 4 }, { a: 2, b: 1, c: 3 }), { value: { a: 1, b: 1, c: 4 }, how: 'both' });
  assert.deepEqual(mergeValue(def('counts', 'higher'), { a: 2, c: 5 }, { a: 3, c: 6 }, { a: 2, c: 7 }), { value: { a: 3, c: 6 }, how: 'both' });
  assert.deepEqual(mergeValue(def('set', 'lower'), ['x', 'y', 'z'], ['x', 'y'], ['x', 'z']), { value: ['x', 'y', 'z'], how: 'both' });
  assert.deepEqual(mergeValue(def('set', 'higher'), ['x'], ['x', 'y'], ['x', 'z']), { value: ['x'], how: 'both' });
  assert.deepEqual(mergeValue(def('set', 'higher'), undefined, ['x', 'y'], ['x', 'z']), { value: ['x'], how: 'both' });
});

test('NB-58 merge-lock: a value worse than the lock of the base that no record of this branch accepts is never taken: the entry of the base stays, and deviate is named', () => {
  const n = ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' });
  const repo = twoBranches({ 'value.txt': '5\n', 'note.txt': 'a\n' }, { n }, { n: 5 });
  onBranch(repo, 'feature', { 'value.txt': '4\n', 'noback.lock.json': lockText({ n: 4 }) }, 'down to 4');
  onBranch(repo, 'main', { 'value.txt': '3\n', 'noback.lock.json': lockText({ n: 3 }) }, 'down to 3');
  git(repo, 'checkout', '-q', 'feature');
  const merged = merge(repo, 'main');
  assert.deepEqual(merged.unmerged.sort(), ['noback.lock.json', 'value.txt']);
  const refused = cli(repo, ['merge-lock', '--resolve']);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /value\.txt is not merged yet: resolve it first \(git status\), then run noback merge-lock --resolve/);
  write(repo, 'value.txt', '4\n');
  git(repo, 'add', 'value.txt');
  const { status, stdout } = cli(repo, ['merge-lock', '--resolve']);
  assert.equal(status, 1, stdout);
  assert.deepEqual(lockIn(repo), { n: 3 });
  assert.match(stdout, /^✖ n: the merge measures 4, worse than 3 in the lock of the base, and no record of this branch accepts it$/m);
  assert.match(stdout, /fix {3}Fix it. Or a person accepts it, on record: noback deviate n --why "\.\.\."/);
});

test('NB-58 merge-lock: a record of this branch that accepted less than the merge asks is removed, and deviate is named with its reason', () => {
  const five = lines('TODO', 'k', 'TODO', 'k', 'TODO', 'k', 'TODO', 'k', 'TODO');
  const repo = twoBranches({ 'src/a.ts': todo(2), 'src/k.ts': five }, { t: perFile() }, { t: { 'src/a.ts': 2, 'src/k.ts': 5 } });
  write(repo, 'src/a.ts', todo(3));
  write(repo, 'src/k.ts', lines('done', 'k', 'TODO', 'k', 'TODO', 'k', 'TODO', 'k', 'TODO'));
  assert.equal(cli(repo, ['deviate', 't', '--why', 'one marker for the migration']).status, 0);
  commitAll(repo, 'one more in a on record, one less in k');
  onBranch(repo, 'main', { 'src/k.ts': lines('TODO', 'k', 'done', 'k', 'done', 'k', 'TODO', 'k', 'TODO'), 'noback.lock.json': lockText({ t: { 'src/a.ts': 2, 'src/k.ts': 3 } }) }, 'two less in k');
  git(repo, 'checkout', '-q', 'feature');
  merge(repo, 'main');
  // The merge of k, settled by hand, keeps four: worse than the base, and no record made k worse.
  write(repo, 'src/k.ts', lines('done', 'k', 'TODO', 'k', 'TODO', 'k', 'TODO', 'k', 'TODO'));
  git(repo, 'add', 'src/k.ts');
  const { status, stdout } = cli(repo, ['merge-lock', '--resolve']);
  assert.equal(status, 1, stdout);
  assert.deepEqual(recordsIn(repo), []);
  assert.deepEqual(lockIn(repo), { t: { 'src/a.ts': 2, 'src/k.ts': 3 } });
  assert.match(stdout, /^removed \S+: it accepted less than the merge asks on t \(one marker for the migration\)$/m);
  assert.match(stdout, /noback deviate t --why "\.\.\."/);
});

test('NB-58 merge-lock: a record of this branch that the merged lock no longer needs is removed', () => {
  const repo = twoBranches({ 'src/a.ts': lines('TODO', 'keep', 'keep', 'TODO', 'keep', 'keep', 'TODO') }, { t: perFile() }, { t: { 'src/a.ts': 2 } });
  assert.equal(cli(repo, ['tighten']).status, 1, 'a holds 3: worse than the lock');
  assert.equal(cli(repo, ['deviate', 't', '--why', 'three markers for a while']).status, 0);
  commitAll(repo, 'three in a, on record');
  onBranch(repo, 'main', { 'src/a.ts': lines('done', 'keep', 'keep', 'TODO', 'keep', 'keep', 'done'), 'noback.lock.json': lockText({ t: { 'src/a.ts': 1 } }) }, 'two cleaned');
  git(repo, 'checkout', '-q', 'feature');
  merge(repo, 'main');
  const { status, stdout } = cli(repo, ['merge-lock', '--resolve']);
  assert.equal(status, 0, stdout);
  assert.deepEqual(recordsIn(repo), []);
  assert.match(stdout, /^removed \S+: t is no worse than the lock of the base, so the record would do nothing$/m);
  git(repo, 'commit', '-q', '--no-edit');
  const check = cli(repo, ['check', '--base', 'main', '--tight']);
  assert.equal(check.status, 0, check.stdout);
});

test('NB-58 merge-lock: --resolve outside a conflict on the lock writes nothing, and noback.json left unmerged is for a person', () => {
  const repo = twoBranches({ 'src/a.ts': todo(1) }, { t: perFile() }, { t: { 'src/a.ts': 1 } });
  const quiet = cli(repo, ['merge-lock', '--resolve']);
  assert.equal(quiet.status, 0);
  assert.match(quiet.stdout, /^nothing to resolve: noback\.lock\.json has no merge conflict$/m);
  onBranch(repo, 'feature', { 'noback.json': config({ t: perFile(), u: matchRatchet('FIXME', ['src/**']) }), 'noback.lock.json': lockText({ t: { 'src/a.ts': 1 }, u: 0 }) }, 'u added');
  onBranch(repo, 'main', { 'noback.json': config({ t: perFile(), v: matchRatchet('XXX', ['src/**']) }), 'noback.lock.json': lockText({ t: { 'src/a.ts': 1 }, v: 0 }) }, 'v added');
  git(repo, 'checkout', '-q', 'feature');
  merge(repo, 'main');
  const { status, stderr } = cli(repo, ['merge-lock', '--resolve']);
  assert.equal(status, 2);
  assert.match(stderr, /noback\.json is not merged yet: resolve it by hand, the rules of both sides are decisions, then run noback merge-lock --resolve/);
});

test('NB-58 merge-lock: in mode signed the records written again are not signed, and the output prints the command that signs each one', () => {
  const dir = tmp();
  const keyPath = join(dir, 'key');
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', '', '-f', keyPath]);
  const [type, blob] = readFileSync(`${keyPath}.pub`, 'utf8').trim().split(/\s+/);
  const signed = { approval: { mode: 'signed', signers: '.noback/allowed_signers' } };
  const repo = twoBranches(
    { 'src/a.ts': todo(2), 'src/b.ts': lines('TODO', 'keep', 'keep', 'TODO'), '.noback/allowed_signers': `dev@example.com namespaces="noback" ${type} ${blob}\n` },
    { t: perFile() }, { t: { 'src/a.ts': 2, 'src/b.ts': 2 } }, { extra: signed },
  );
  write(repo, 'src/a.ts', todo(3));
  assert.equal(cli(repo, ['deviate', 't', '--why', 'signed for the migration', '--sign', '--key', keyPath]).status, 0);
  commitAll(repo, 'a on record, signed');
  onBranch(repo, 'main', { 'src/b.ts': lines('done', 'keep', 'keep', 'TODO'), 'noback.lock.json': lockText({ t: { 'src/a.ts': 2, 'src/b.ts': 1 } }) }, 'b tightened');
  git(repo, 'checkout', '-q', 'feature');
  merge(repo, 'main');
  const { status, stdout } = cli(repo, ['merge-lock', '--resolve']);
  assert.equal(status, 0, stdout);
  const [file] = recordsIn(repo).filter((name) => name.endsWith('.json'));
  assert.deepEqual(recordsIn(repo).filter((name) => name.endsWith('.sig')), [], 'the old signature went with its record');
  const sign = `ssh-keygen -Y sign -f <your key> -n noback .noback/deviations/${file}`;
  assert.ok(stdout.includes(`sign: ${sign}`), stdout);
  assert.ok(stdout.includes('then: git add .noback'), stdout);
  execFileSync('ssh-keygen', ['-Y', 'sign', '-f', keyPath, '-n', 'noback', join(repo, '.noback/deviations', file)], { stdio: 'ignore' });
  git(repo, 'add', '.noback');
  git(repo, 'commit', '-q', '--no-edit');
  const check = cli(repo, ['check', '--base', 'main', '--tight']);
  assert.equal(check.status, 0, check.stdout);
});

test('NB-58 merge-lock: it takes three files or --resolve, and nothing else', () => {
  const repo = makeRepo({ 'noback.json': config({ t: perFile() }), 'src/a.ts': 'x\n' });
  for (const args of [['merge-lock'], ['merge-lock', 'a', 'b'], ['merge-lock', '--resolve', 'a'], ['merge-lock', '--tight']]) {
    const { status } = cli(repo, args);
    assert.equal(status, 2, args.join(' '));
  }
  assert.match(cli(repo, ['--help']).stdout, /noback merge-lock --resolve/);
});

test('NB-58 init: it writes .gitattributes with noback.lock.json merge=binary when there is none, and names the line an existing one misses', () => {
  const fresh = makeRepo({ 'src/a.js': 'export const a = 1;\n' });
  const made = cli(fresh, ['init', '--approver', 'alice']);
  assert.equal(made.status, 0, made.stdout);
  assert.match(read(fresh, '.gitattributes'), /^noback\.lock\.json merge=binary$/m);
  assert.match(made.stdout, /^wrote \.gitattributes: noback\.lock\.json merge=binary, so that two branches that both moved the lock meet in a conflict, which noback merge-lock --resolve settles$/m);
  const existing = makeRepo({ 'src/a.js': 'export const a = 1;\n', '.gitattributes': '*.png binary\n' });
  const told = cli(existing, ['init', '--approver', 'alice', '--github']);
  assert.equal(told.status, 0, told.stdout);
  assert.equal(read(existing, '.gitattributes'), '*.png binary\n', 'an existing file is left as it is');
  assert.match(told.stdout, /^\.gitattributes has no merge rule for noback\.lock\.json; add this line to it: noback\.lock\.json merge=binary$/m);
  const tryout = makeRepo({ 'src/a.js': 'export const a = 1;\n' });
  assert.equal(cli(tryout, ['init', '--record']).status, 0);
  assert.equal(existsSync(join(tryout, '.gitattributes')), false, '--record writes only the two files of the rules');
});
