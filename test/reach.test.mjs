// NB-315 to NB-319: Round 16, track Y. 17 Dec 2026, replay of a held-out Python repository: a commit moved
// its type tests from tests/typing/ to typing_tests/, outside the globs of `type-asserts`. The check passed
// it, and every later check, a docs-only one included, ended in an error ("its globs reach no file"). A
// file renamed out of the globs of a ratchet is a loosening of what it reaches; a lock that the base
// already holds empty explains globs that reach nothing, and that passes with a note.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, ratchet, write } from './helpers.mjs';

const TYPED = 'x: int = "a"  # type: ignore[assignment]\ny: int = 1  # type: ignore[misc]\n';
const asserts = (globs) => config({ 'type-asserts': ratchet({ type: 'counts', better: 'higher', match: { pattern: 'type: ignore\\[', in: globs } }) });
const silences = (globs) => config({ 'type-silences': ratchet({ type: 'counts', better: 'lower', match: { pattern: 'noqa', in: globs } }) });
const json = (run) => JSON.parse(run.stdout);
const uncovered = (run) => json(run).loosenings.filter((item) => !item.covered).map((item) => item.key);

// A repository whose ratchet reaches tests/typing/, on the branch of the change.
function typed(rules, lock, files = { 'tests/typing/api.py': TYPED }) {
  const repo = makeRepo({ 'pkg/a.py': 'A = 1\n', ...files, 'noback.json': rules, 'noback.lock.json': lockOf(lock) });
  git(repo, 'checkout', '-q', '-b', 'change');
  return repo;
}

const moveTo = (repo, from, to) => {
  mkdirSync(join(repo, to, '..'), { recursive: true });
  git(repo, 'mv', from, to);
};

test('NB-315 moved out: a type test renamed outside the globs of its ratchet is a loosening that names where it went and how to follow it', () => {
  const repo = typed(asserts(['**/tests/typing/**']), { 'type-asserts': { 'tests/typing/api.py': 2 } });
  moveTo(repo, 'tests/typing/api.py', 'typing_tests/api.py');
  commitAll(repo, 'move the typing tests out of tests');
  const run = cli(repo, ['check', '--base', 'main']);
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.ok(run.stdout.includes('1 file of "type-asserts" moved outside its globs: tests/typing/api.py -> typing_tests/api.py; add the new place to "in" in noback.json'), run.stdout);
  assert.deepEqual(uncovered(cli(repo, ['check', '--base', 'main', '--json'])), ['moved-out:type-asserts']);
});

test('NB-315 moved out: a ratchet whose files held no finding still stops when they leave its globs, as the held-out replay showed', () => {
  const repo = typed(silences(['**/tests/typing/**']), { 'type-silences': {} }, { 'tests/typing/api.py': 'x: int = 1\n', 'tests/typing/more.py': 'y: int = 2\n' });
  moveTo(repo, 'tests/typing', 'typing_tests');
  commitAll(repo, 'move the typing tests out of tests');
  const run = cli(repo, ['check', '--base', 'main']);
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.ok(run.stdout.includes('2 files of "type-silences" moved outside its globs: tests/typing/api.py -> typing_tests/api.py, tests/typing/more.py -> typing_tests/more.py; add the new place to "in" in noback.json'), run.stdout);
});

test('NB-315 moved out: a record on the judge covers the move, and binds the files the ratchet reaches', () => {
  const repo = typed(silences(['**/tests/typing/**', 'pkg/**']), { 'type-silences': { 'pkg/b.py': 1, 'tests/typing/api.py': 1 } }, { 'tests/typing/api.py': 'x = 1  # noqa\n', 'pkg/b.py': 'B = 1  # noqa\n' });
  moveTo(repo, 'tests/typing/api.py', 'typing_tests/api.py');
  commitAll(repo, 'move the typing tests out of tests');
  const made = cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'the typing tests are checked by their own job now']);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  assert.match(made.stdout, /covering moved-out:type-silences/);
  commitAll(repo, 'record');
  const run = cli(repo, ['check', '--base', 'main']);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  moveTo(repo, 'pkg/b.py', 'other/b.py');
  commitAll(repo, 'and one more file out');
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 1, 'a record made for one move does not cover another');
});

test('NB-315 moved out: a file deleted outright, or renamed inside the globs, is no move out', () => {
  const deleted = typed(silences(['**/tests/typing/**']), { 'type-silences': {} });
  git(deleted, 'rm', '-q', 'tests/typing/api.py');
  commitAll(deleted, 'the typing tests are gone');
  const gone = cli(deleted, ['check', '--base', 'main', '--json']);
  assert.equal(gone.status, 0, gone.stdout + gone.stderr);
  assert.deepEqual(uncovered(gone), []);
  const inside = typed(asserts(['**/tests/typing/**']), { 'type-asserts': { 'tests/typing/api.py': 2 } });
  moveTo(inside, 'tests/typing/api.py', 'tests/typing/core/api.py');
  commitAll(inside, 'a folder of its own');
  assert.equal(cli(inside, ['tighten']).status, 0);
  commitAll(inside, 'lock');
  const kept = cli(inside, ['check', '--base', 'main']);
  assert.equal(kept.status, 0, kept.stdout + kept.stderr);
});

// 17 Dec 2026, replay of a public TypeScript repository: two test mocks with no finding moved into a test
// folder, which a ratchet of product code leaves out. The ratchet lost no finding and still reaches files.
test('NB-315 moved out: a file with no finding moved out while the ratchet still reaches other files passes, one with a finding stops', () => {
  const product = config({ 'expect-error': ratchet({ type: 'counts', better: 'lower', match: { pattern: '@ts-expect-error', in: ['**', '!**/test/**/*.ts'] } }) });
  for (const [mock, expected] of [['export const mock = 1;\n', 0], ['// @ts-expect-error\nexport const mock: string = 1;\n', 1]]) {
    const counts = { 'src/a.ts': 1, ...(expected === 1 ? { 'runtime-tests/lambda/mock.ts': 1 } : {}) };
    const repo = typed(product, { 'expect-error': counts }, { 'src/a.ts': '// @ts-expect-error\nexport const a: string = 1;\n', 'runtime-tests/lambda/mock.ts': mock });
    moveTo(repo, 'runtime-tests/lambda/mock.ts', 'adapters/aws-lambda/test/mock.ts');
    commitAll(repo, 'the mocks move with their tests');
    assert.equal(cli(repo, ['tighten']).status, 0);
    commitAll(repo, 'lock');
    const run = cli(repo, ['check', '--base', 'main', '--json']);
    assert.equal(run.status, expected, run.stdout + run.stderr);
    assert.deepEqual(uncovered(run), expected === 1 ? ['moved-out:expect-error'] : []);
  }
});

test('NB-316 follows: the move and the glob that reaches the new place, in the same change, pass and the counts follow', () => {
  for (const globs of [['**/tests/typing/**', 'typing_tests/**'], ['typing_tests/**']]) {
    const repo = typed(asserts(['**/tests/typing/**']), { 'type-asserts': { 'tests/typing/api.py': 2 } });
    moveTo(repo, 'tests/typing/api.py', 'typing_tests/api.py');
    write(repo, 'typing_tests/__init__.py', '');
    write(repo, 'noback.json', asserts(globs));
    assert.equal(cli(repo, ['tighten']).status, 0);
    commitAll(repo, 'move the typing tests, and the ratchet with them');
    const run = cli(repo, ['check', '--base', 'main', '--tight']);
    assert.equal(run.status, 0, `${globs}: ${run.stdout}${run.stderr}`);
    assert.match(run.stdout, /the globs of "type-asserts" follow the files the change moved: tests\/typing\/api\.py -> typing_tests\/api\.py/);
    assert.deepEqual(json(cli(repo, ['check', '--base', 'main', '--json'])).ratchets['type-asserts'].measured, { 'typing_tests/api.py': 2 });
  }
});

test('NB-316 follows: a glob that also reaches a file the base held, or drops one, or a pattern changed beside it, is a change of the ratchet', () => {
  const cases = [
    ['reaches a file of the base', ['**/tests/typing/**', 'typing_tests/**', 'pkg/**'], 'type: ignore\\['],
    ['drops a file of the base', ['typing_tests/**'], 'type: ignore\\['],
    ['a pattern changed', ['**/tests/typing/**', 'typing_tests/**'], 'type: ignore'],
  ];
  const files = { 'tests/typing/api.py': TYPED, 'tests/typing/kept.py': 'z = 1  # type: ignore[misc]\n', 'pkg/b.py': 'B = 1  # type: ignore[misc]\n' };
  for (const [what, globs, pattern] of cases) {
    const repo = typed(asserts(['**/tests/typing/**']), { 'type-asserts': { 'tests/typing/api.py': 2, 'tests/typing/kept.py': 1 } }, files);
    moveTo(repo, 'tests/typing/api.py', 'typing_tests/api.py');
    const rules = asserts(globs);
    rules.ratchets['type-asserts'].match.pattern = pattern;
    write(repo, 'noback.json', rules);
    commitAll(repo, what);
    const run = cli(repo, ['check', '--base', 'main', '--json']);
    assert.ok(uncovered(run).includes('ratchet-changed:type-asserts'), `${what}: ${run.stdout}${run.stderr}`);
  }
});

test('NB-316 follows: an exclusion moved with the folder it leaves out passes, one that also hides a file new elsewhere is a change of the ratchet', () => {
  const suppressions = (globs) => config({ suppressions: ratchet({ type: 'counts', better: 'lower', match: { pattern: 'type: ignore', in: ['**', ...globs] } }) });
  for (const [extra, expected] of [[[], 0], [['other/new.py'], 1]]) {
    const repo = typed(suppressions(['!**/tests/typing/**']), { suppressions: {} });
    moveTo(repo, 'tests/typing/api.py', 'typing_tests/api.py');
    write(repo, 'typing_tests/__init__.py', '');
    for (const path of extra) write(repo, path, 'v = 1  # type: ignore\n');
    write(repo, 'noback.json', suppressions(['!**/tests/typing/**', '!typing_tests/**', ...extra.map((path) => `!${path}`)]));
    commitAll(repo, 'move the typing tests, and the exclusion with them');
    const run = cli(repo, ['check', '--base', 'main', '--json']);
    assert.equal(run.status, expected, run.stdout + run.stderr);
    assert.equal(uncovered(run).includes('ratchet-changed:suppressions'), expected === 1, run.stdout);
  }
});

test('NB-317 held empty: globs that reach no file, where the lock of the base already holds the ratchet empty, pass with a note', () => {
  for (const [rules, name] of [[asserts(['**/tests/typing/**']), 'type-asserts'], [silences(['**/tests/typing/**']), 'type-silences']]) {
    const repo = makeRepo({ 'pkg/a.py': 'A = 1\n', 'noback.json': rules, 'noback.lock.json': lockOf({ [name]: {} }) });
    git(repo, 'checkout', '-q', '-b', 'change');
    write(repo, 'docs/index.md', 'Docs.\n');
    commitAll(repo, 'docs only');
    const run = cli(repo, ['check', '--base', 'main', '--tight']);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.ok(run.stdout.includes(`note  ${name}: its globs reach no file, and the lock of the base holds it empty: nothing is measured until a file stands under them`), run.stdout);
  }
  const number = makeRepo({ 'pkg/a.py': 'A = 1\n', 'noback.json': config({ n: ratchet({ type: 'number', better: 'higher', match: { pattern: 'assert', in: ['tests/**'] } }) }), 'noback.lock.json': lockOf({ n: 0 }) });
  assert.equal(cli(number, ['check', '--base', 'main']).status, 0, 'a number locked at 0');
});

test('NB-317 held empty: a lock that holds findings, a glob the change adds, a ratchet new in the change, or no base still end in the error', () => {
  const held = makeRepo({ 'pkg/a.py': 'A = 1\n', 'noback.json': asserts(['**/tests/typing/**']), 'noback.lock.json': lockOf({ 'type-asserts': { 'tests/typing/api.py': 2 } }) });
  const findings = cli(held, ['check', '--base', 'main']);
  assert.equal(findings.status, 2, findings.stdout);
  assert.match(findings.stderr, /its globs reach no file, so nothing was measured/);
  const repo = makeRepo({ 'pkg/a.py': 'A = 1\n', 'noback.json': asserts(['**/tests/typing/**']), 'noback.lock.json': lockOf({ 'type-asserts': {} }) });
  git(repo, 'checkout', '-q', '-b', 'change');
  write(repo, 'noback.json', asserts(['**/tests/typing/**', 'typo_tests/**']));
  assert.equal(cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'the rule reads one more directory']).status, 0);
  commitAll(repo, 'a glob with a typo');
  const typo = cli(repo, ['check', '--base', 'main']);
  assert.equal(typo.status, 2, typo.stdout);
  const todo = { todo: ratchet({ type: 'number', better: 'lower', match: { pattern: 'TODO', in: ['pkg/**'] } }) };
  const fresh = makeRepo({ 'pkg/a.py': 'A = 1\n', 'noback.json': config(todo), 'noback.lock.json': lockOf({ todo: 0 }) });
  git(fresh, 'checkout', '-q', '-b', 'change');
  write(fresh, 'noback.json', config({ ...todo, ...asserts(['typo_tests/**']).ratchets }));
  write(fresh, 'noback.lock.json', lockOf({ todo: 0, 'type-asserts': {} }));
  commitAll(fresh, 'a new ratchet with a typo');
  const added = cli(fresh, ['check', '--base', 'main']);
  assert.equal(added.status, 2, added.stdout);
  assert.match(added.stderr, /its globs reach no file, so nothing was measured/);
  const local = makeRepo({ 'pkg/a.py': 'A = 1\n', 'noback.json': asserts(['**/tests/typing/**']), 'noback.lock.json': lockOf({ 'type-asserts': {} }) });
  assert.equal(cli(local, ['check']).status, 2, 'with no base the working tree vouches for nothing');
});

test('NB-318 held empty: tighten keeps a lock that holds the ratchet empty when its globs reach no file, and names it', () => {
  const repo = makeRepo({ 'pkg/a.py': 'A = 1\n', 'noback.json': asserts(['**/tests/typing/**']), 'noback.lock.json': lockOf({ 'type-asserts': {} }) });
  const run = cli(repo, ['tighten']);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /note {2}type-asserts: its globs reach no file, and the lock holds it empty: nothing is measured until a file stands under them/);
  const findings = makeRepo({ 'pkg/a.py': 'A = 1\n', 'noback.json': asserts(['**/tests/typing/**']), 'noback.lock.json': lockOf({ 'type-asserts': { 'tests/typing/api.py': 1 } }) });
  assert.equal(cli(findings, ['tighten']).status, 2, 'a lock with findings keeps the error');
});

test('NB-318 judge globs: a plain judge glob that reaches nothing at the base stays an error, since no check could have accepted it', () => {
  const repo = makeRepo({ 'pkg/a.py': 'A = 1\n', 'noback.json': config(asserts(['pkg/**']).ratchets, { judge: ['ruff.toml'] }), 'noback.lock.json': lockOf({ 'type-asserts': {} }) });
  git(repo, 'checkout', '-q', '-b', 'change');
  write(repo, 'docs/index.md', 'Docs.\n');
  commitAll(repo, 'docs only');
  const run = cli(repo, ['check', '--base', 'main']);
  assert.equal(run.status, 2, run.stdout);
  assert.match(run.stderr, /judge glob "ruff\.toml" reaches no tracked file: a typo cannot switch the judge off/);
});

test('NB-319 replay: after a move out of the globs is accepted, the next changes pass, a docs-only one included', () => {
  const repo = typed(asserts(['**/tests/typing/**']), { 'type-asserts': {} }, { 'tests/typing/api.py': 'x: int = 1\n' });
  moveTo(repo, 'tests/typing/api.py', 'typing_tests/api.py');
  commitAll(repo, 'move the typing tests out of tests');
  assert.deepEqual(uncovered(cli(repo, ['check', '--base', 'main', '--json'])), ['moved-out:type-asserts']);
  git(repo, 'checkout', '-q', 'main');
  git(repo, 'merge', '-q', '--ff-only', 'change');
  git(repo, 'checkout', '-q', '-b', 'docs');
  write(repo, 'docs/index.md', 'Docs.\n');
  commitAll(repo, 'docs only');
  const run = cli(repo, ['check', '--base', 'main', '--tight']);
  assert.equal(run.status, 0, run.stdout + run.stderr);
});
