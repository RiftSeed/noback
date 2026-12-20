import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, cli, commitAll, config, git, lockOf, makeRepo, matchRatchet, tmp, write } from './helpers.mjs';
import { stringify } from '../src/util.mjs';

// Round 6 of the plan to ten (15 Dec 2026, the engineering lead: "tested against real git; clean
// merge means do nothing but check; a conflict resolves in three commands or fewer, never ends in
// 'covers nothing', works locally and with origin/main"). The commands are read from the README.

const SECTION = '## Two branches that both moved the lock';
const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');

function blocks() {
  assert.ok(readme.includes(`\n${SECTION}\n`), `the README has the section "${SECTION}"`);
  const section = readme.slice(readme.indexOf(SECTION)).split('\n## ')[0];
  const found = Object.fromEntries([...section.matchAll(/```sh (merge|clean|conflict)\n([\s\S]*?)```/g)].map((match) => [match[1], match[2].trim().split('\n')]));
  return { section, ...found };
}

const todo = (count) => 'TODO\n'.repeat(count) || 'clean\n';
const lines = (...items) => `${items.join('\n')}\n`;
const lockText = (ratchets) => stringify(lockOf(ratchets));
const perFile = () => matchRatchet('TODO', ['src/**'], { type: 'counts' });

// One command of the README, as a reader types it. `npx @riftseed/noback` is this copy of the tool.
function run(dir, line) {
  const words = line.split(' ');
  if (words[0] === 'npx' && words[1] === '@riftseed/noback') return cli(dir, words.slice(2));
  assert.equal(words[0], 'git', `a command of the recipe: ${line}`);
  const result = spawnSync('git', words.slice(1), { cwd: dir, encoding: 'utf8', env: { ...process.env, GIT_EDITOR: 'true' } });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

// The four cases. Each starts on main, makes its commits on `feature` and on `main`, and ends on `feature`.
const CASES = {
  'two branches tighten different files of the same per-file count': (repo) => {
    setUp(repo, { 'src/a.ts': todo(2), 'src/b.ts': todo(1), 'src/c.ts': lines('TODO', 'keep', 'TODO') }, { t: perFile() }, { t: { 'src/a.ts': 2, 'src/b.ts': 1, 'src/c.ts': 2 } });
    commitOn(repo, 'feature', { 'src/a.ts': todo(1), 'noback.lock.json': lockText({ t: { 'src/a.ts': 1, 'src/b.ts': 1, 'src/c.ts': 2 } }) });
    commitOn(repo, 'main', { 'src/c.ts': lines('done', 'keep', 'TODO'), 'noback.lock.json': lockText({ t: { 'src/a.ts': 2, 'src/b.ts': 1, 'src/c.ts': 1 } }) });
    return 'conflict';
  },
  'both branches tighten the same number': (repo) => {
    setUp(repo, { 't/a.js': 'test(1)\n', 't/b.js': 'test(2)\n' }, { tests: matchRatchet('^test\\(', ['t/**'], { better: 'higher' }) }, { tests: 2 });
    commitOn(repo, 'feature', { 't/c.js': 'test(3)\n', 'noback.lock.json': lockText({ tests: 3 }) });
    commitOn(repo, 'main', { 't/d.js': 'test(4)\ntest(5)\n', 'noback.lock.json': lockText({ tests: 4 }) });
    return 'conflict';
  },
  'one branch brings a record while the other tightened': (repo) => {
    setUp(repo, { 'src/a.ts': todo(2), 'src/b.ts': todo(1), 'src/c.ts': lines('TODO', 'keep', 'TODO') }, { t: perFile() }, { t: { 'src/a.ts': 2, 'src/b.ts': 1, 'src/c.ts': 2 } });
    git(repo, 'checkout', '-q', 'feature');
    write(repo, 'src/a.ts', todo(3));
    assert.equal(cli(repo, ['deviate', 't', '--why', 'the importer keeps one marker until it is rewritten', '--until', '2099-01-01']).status, 0);
    commitAll(repo, 'one more in a, on record');
    commitOn(repo, 'main', { 'src/c.ts': lines('done', 'keep', 'TODO'), 'noback.lock.json': lockText({ t: { 'src/a.ts': 2, 'src/b.ts': 1, 'src/c.ts': 1 } }) });
    return 'conflict';
  },
  'only one branch moved the lock': (repo) => {
    setUp(repo, { 'src/a.ts': todo(2), 'docs.txt': 'one\n' }, { t: perFile() }, { t: { 'src/a.ts': 2 } });
    commitOn(repo, 'feature', { 'src/a.ts': todo(1), 'noback.lock.json': lockText({ t: { 'src/a.ts': 1 } }) });
    commitOn(repo, 'main', { 'docs.txt': 'two\n' });
    return 'clean';
  },
};

// main holds the rules, the lock and the attribute `init` writes; `feature` starts from it.
function setUp(repo, files, ratchets, lock) {
  for (const [path, text] of Object.entries({ ...files, '.gitattributes': 'noback.lock.json merge=binary\n', 'noback.json': config(ratchets) })) write(repo, path, text);
  write(repo, 'noback.lock.json', lockText(lock));
  commitAll(repo, 'start');
  git(repo, 'branch', 'feature');
}

function commitOn(repo, branch, files) {
  git(repo, 'checkout', '-q', branch);
  for (const [path, text] of Object.entries(files)) write(repo, path, text);
  commitAll(repo, `on ${branch}`);
}

// The feature branch, in a clone of a bare remote, with no local main: the merge takes origin/main.
function cloned(repo) {
  const bare = join(tmp(), 'origin.git');
  git(repo, 'clone', '-q', '--bare', repo, bare);
  const work = join(tmp(), 'work');
  git(repo, 'clone', '-q', bare, work);
  for (const [key, value] of [['user.name', 'Test Dev'], ['user.email', 'dev@example.com'], ['commit.gpgsign', 'false']]) git(work, 'config', key, value);
  git(work, 'checkout', '-q', 'feature');
  if (git(work, 'branch', '--list', 'main') !== '') git(work, 'branch', '-D', 'main');
  git(work, 'fetch', '-q', 'origin');
  return work;
}

function followRecipe(dir, expected, base) {
  const recipe = blocks();
  const local = (line) => line.replaceAll('origin/main', base);
  for (const line of recipe.merge.map(local)) run(dir, line);
  const conflicted = git(dir, 'diff', '--name-only', '--diff-filter=U') !== '';
  assert.equal(conflicted ? 'conflict' : 'clean', expected);
  if (conflicted) {
    for (const line of recipe.conflict.map(local)) {
      const result = run(dir, line);
      assert.equal(result.status, 0, `${line}\n${result.stdout}${result.stderr}`);
      assert.doesNotMatch(result.stdout, /covers nothing/);
    }
  }
  for (const line of recipe.clean.map(local)) {
    const result = run(dir, line);
    assert.equal(result.status, 0, `${line}\n${result.stdout}${result.stderr}`);
    assert.doesNotMatch(result.stdout, /covers nothing/);
  }
  assert.equal(git(dir, 'status', '--porcelain'), '', 'the merge is committed, and nothing is left over');
}

test('NB-58 recipe: the README says what to do after a clean merge and after a conflict, in three commands or fewer', () => {
  const { section, merge, clean, conflict } = blocks();
  assert.deepEqual(merge, ['git merge origin/main']);
  assert.deepEqual(clean, ['npx @riftseed/noback check --base origin/main --tight']);
  assert.deepEqual(conflict, ['npx @riftseed/noback merge-lock --resolve', 'git commit --no-edit']);
  assert.ok(conflict.length <= 3);
  assert.match(section, /noback\.lock\.json merge=binary/);
  assert.match(section, /git config merge\.noback\.driver "npx @riftseed\/noback merge-lock %O %A %B"/);
  assert.match(section, /merge queue/);
  assert.match(section, /ssh-keygen -Y sign/);
});

for (const [name, setUpCase] of Object.entries(CASES)) {
  test(`NB-58 recipe: merging local main, ${name}, ends in a check that passes`, () => {
    const repo = makeRepo();
    const expected = setUpCase(repo);
    git(repo, 'checkout', '-q', 'feature');
    followRecipe(repo, expected, 'main');
  });

  test(`NB-58 recipe: merging origin/main of a cloned remote, ${name}, ends in a check that passes`, () => {
    const repo = makeRepo();
    const expected = setUpCase(repo);
    git(repo, 'checkout', '-q', 'feature');
    followRecipe(cloned(repo), expected, 'origin/main');
  });
}
