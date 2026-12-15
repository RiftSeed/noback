// Round 5 of the plan to ten: moves, a lapse judged by the event, and what a reviewer reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, matchRatchet, numberRepo, ratchet, tmp, write } from './helpers.mjs';

const DIR = '.noback/deviations';
const on = (date, extra = {}) => ({ env: { NOBACK_TODAY: date, ...extra } });
const ids = (repo) => (existsSync(join(repo, DIR)) ? readdirSync(join(repo, DIR)).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5)).sort() : []);
const recordOf = (repo, id) => JSON.parse(readFileSync(join(repo, DIR, `${id}.json`), 'utf8'));
const lockFile = (repo) => JSON.parse(readFileSync(join(repo, 'noback.lock.json'), 'utf8'));

// NB-50: two suppressions in src/a.ts, each above a line of its own; src/b.ts holds none.
const PAIR_X = '// @ts-ignore\nconst x = f();\n';
const PAIR_Y = '// @ts-ignore\nconst y = g();\n';
function suppressed() {
  const repo = makeRepo({
    'src/a.ts': `${PAIR_X}\n${PAIR_Y}`,
    'src/b.ts': 'export const b = 1;\n',
    'noback.json': config({ s: matchRatchet('@ts-ignore', ['src/**'], { type: 'counts' }) }),
    'noback.lock.json': lockOf({ s: { 'src/a.ts': 2 } }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  return repo;
}

test('NB-50 moves: a suppression moved with its line to a new file passes, and the output names both files', () => {
  const repo = suppressed();
  write(repo, 'src/a.ts', PAIR_Y);
  write(repo, 'src/c.ts', `// moved here\n${PAIR_X}`);
  commitAll(repo, 'move x to a new file');
  // Round 8 (NB-62, NB-63): the lock follows the move in the same change, settled after the commit.
  assert.equal(cli(repo, ['tighten', '--base', 'main']).status, 0);
  commitAll(repo, 'the lock follows the move');
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 0, stdout);
  assert.match(stdout, /^note {2}s: moved: 1 from src\/a\.ts to src\/c\.ts$/m);
  const report = JSON.parse(cli(repo, ['check', '--base', 'main', '--json']).stdout);
  assert.deepEqual(report.ratchets.s.moves, [{ from: 'src/a.ts', to: 'src/c.ts', count: 1 }]);
});

test('NB-50 moves: a suppression moved to a file that exists passes, and the lock that follows needs no record', () => {
  const repo = suppressed();
  write(repo, 'src/a.ts', PAIR_Y);
  write(repo, 'src/b.ts', `export const b = 1;\n${PAIR_X}`);
  // Locally the move is read against HEAD: tighten, before the commit, locks the values per file.
  // Round 8 (NB-63): until then the lock does not follow the move, and the check says so.
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 1);
  const tightened = cli(repo, ['tighten']);
  assert.equal(tightened.status, 0, tightened.stdout);
  assert.deepEqual(lockFile(repo).ratchets.s, { 'src/a.ts': 1, 'src/b.ts': 1 });
  const moved = cli(repo, ['check', '--base', 'main']);
  assert.equal(moved.status, 0, moved.stdout);
  assert.match(moved.stdout, /moved: 1 from src\/a\.ts to src\/b\.ts/);
  commitAll(repo, 'move x into b, the lock follows');
  const held = cli(repo, ['check', '--base', 'main', '--tight']);
  assert.equal(held.status, 0, held.stdout);
  assert.doesNotMatch(held.stdout, /loosening/);
  assert.equal(ids(repo).length, 0);
});

test('NB-50 moves: before a commit, the move is read against HEAD', () => {
  const repo = suppressed();
  write(repo, 'src/a.ts', PAIR_Y);
  write(repo, 'src/c.ts', PAIR_X);
  git(repo, 'add', 'src/c.ts');
  // Round 8 (NB-63): the move is seen, and the lock must follow it; plain tighten settles it here.
  const unsettled = cli(repo, ['check']);
  assert.equal(unsettled.status, 1, unsettled.stdout);
  assert.match(unsettled.stdout, /moved: 1 from src\/a\.ts to src\/c\.ts, and the lock does not follow/);
  assert.equal(cli(repo, ['tighten']).status, 0);
  const { status, stdout } = cli(repo, ['check']);
  assert.equal(status, 0, stdout);
});

test('NB-50 moves: a generic suppression copied while a different one is deleted elsewhere is a slip', () => {
  const repo = makeRepo({
    'src/a.ts': PAIR_X,
    'src/b.ts': PAIR_Y,
    'noback.json': config({ s: matchRatchet('@ts-ignore', ['src/**'], { type: 'counts' }) }),
    'noback.lock.json': lockOf({ s: { 'src/a.ts': 1, 'src/b.ts': 1 } }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'src/b.ts', 'const y = g();\n');
  write(repo, 'src/c.ts', PAIR_X);
  commitAll(repo, 'copy the suppression of a, drop the one of b');
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /src\/c\.ts\s+0 → 1/);
  assert.doesNotMatch(stdout, /moved: /);
});

test('NB-50 moves: when the total rises, every rise fails, a moved line included', () => {
  const repo = suppressed();
  write(repo, 'src/a.ts', PAIR_Y);
  write(repo, 'src/c.ts', `${PAIR_X}\n// @ts-ignore\nconst z = h();\n`);
  commitAll(repo, 'move x and add z');
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /src\/c\.ts\s+0 → 2/);
});

// NB-51: 3 became 5 on main, accepted until 1 March 2026; the change branches off after that.
function lapsedOnMain() {
  const repo = numberRepo({ value: 3, lock: 3 });
  write(repo, 'value.txt', '5\n');
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration', '--until', '2026-03-01'], on('2026-02-01')).status, 0);
  commitAll(repo, 'accepted until March');
  git(repo, 'checkout', '-q', '-b', 'change');
  write(repo, 'notes.txt', 'unrelated\n');
  commitAll(repo, 'an unrelated change');
  return repo;
}

const RENEW = 'noback deviate n --until YYYY-MM-DD --why "..."';

test('NB-51 lapse: on a push, with no event or with an unknown one, a lapsed deviation fails as before', () => {
  const repo = lapsedOnMain();
  for (const args of [['--event', 'push'], [], ['--event', 'workflow_dispatch']]) {
    const { status, stdout } = cli(repo, ['check', '--base', 'main', ...args], on('2026-03-02'));
    assert.equal(status, 1, `${args.join(' ')}\n${stdout}`);
    assert.match(stdout, /expired on 2026-03-01: bring the value back to 3/);
  }
});

test('NB-51 lapse: a pull request that leaves the ratchet as the base holds it passes with a warning naming the owner and the renew command', () => {
  const repo = lapsedOnMain();
  const [id] = ids(repo);
  const summary = join(tmp(), 'summary.md');
  const { status, stdout } = cli(repo, ['check', '--base', 'main', '--event', 'pull_request'], on('2026-03-02', { GITHUB_STEP_SUMMARY: summary }));
  assert.equal(status, 0, stdout);
  assert.ok(stdout.includes(`note  deviation ${id} on n expired on 2026-03-01, by Test Dev <dev@example.com>: deferred on this pull request, which leaves n as the base holds it`), stdout);
  assert.ok(stdout.includes(RENEW), stdout);
  const warning = stdout.split('\n').find((line) => line.startsWith('::warning') && line.includes('deadline'));
  assert.ok(warning, stdout);
  assert.ok(warning.includes(`file=${DIR}/${id}.json,line=1,`), warning);
  assert.ok(warning.includes('Test Dev <dev@example.com>'), warning);
  assert.ok(warning.includes(RENEW), warning);
  assert.match(readFileSync(summary, 'utf8'), /deferred/);
  const report = JSON.parse(cli(repo, ['check', '--base', 'main', '--event', 'pull_request', '--json'], on('2026-03-02')).stdout);
  assert.equal(report.exit, 0);
  assert.equal(report.ratchets.n.expired[0].deferred, true);
  assert.equal(report.ratchets.n.expired[0].by, 'Test Dev <dev@example.com>');
  // The debt is unchanged: the same commit on a push fails.
  assert.equal(cli(repo, ['check', '--base', 'main', '--event', 'push'], on('2026-03-02')).status, 1);
});

test('NB-51 lapse: a pull request that changes the value of the ratchet, or its lock, fails on the lapsed deviation', () => {
  const repo = lapsedOnMain();
  write(repo, 'value.txt', '4\n');
  commitAll(repo, 'one better, not paid back');
  const better = cli(repo, ['check', '--base', 'main', '--event', 'pull_request'], on('2026-03-02'));
  assert.equal(better.status, 1, better.stdout);
  assert.match(better.stdout, /expired on 2026-03-01: bring the value back to 3/);
  assert.equal(cli(repo, ['tighten']).status, 0);
  commitAll(repo, 'tightened');
  const locked = cli(repo, ['check', '--base', 'main', '--event', 'pull_request', '--json'], on('2026-03-02'));
  assert.equal(locked.status, 1, locked.stdout);
  assert.equal(JSON.parse(locked.stdout).ratchets.n.expired[0].deferred, false);
});

test('NB-51 lapse: on a per-file count, a pull request that touches another ratchet only is deferred', () => {
  const repo = makeRepo({
    'src/a.ts': 'TODO\n', 'value.txt': '1\n',
    'noback.json': config({ t: matchRatchet('TODO', ['src/**'], { type: 'counts' }), n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) }),
    'noback.lock.json': lockOf({ t: { 'src/a.ts': 1 }, n: 1 }),
  });
  write(repo, 'src/a.ts', 'TODO\nTODO\n');
  assert.equal(cli(repo, ['deviate', 't', '--why', 'one more for a week', '--until', '2026-03-01'], on('2026-02-01')).status, 0);
  commitAll(repo, 'accepted');
  git(repo, 'checkout', '-q', '-b', 'change');
  write(repo, 'value.txt', '0\n');
  assert.equal(cli(repo, ['tighten']).status, 0);
  commitAll(repo, 'n is better');
  const { status, stdout } = cli(repo, ['check', '--base', 'main', '--event', 'pull_request', '--tight'], on('2026-03-02'));
  assert.equal(status, 0, stdout);
  assert.match(stdout, /deferred on this pull request, which leaves t as the base holds it/);
});

// 4.5: a counts ratchet where b took three until 2030 and c took two for good later.
function twoDecisions() {
  const repo = makeRepo({
    'src/a.ts': 'TODO\n', 'src/b.ts': 'TODO\n', 'src/c.ts': 'TODO\n',
    'noback.json': config({ t: matchRatchet('TODO', ['src/**'], { type: 'counts' }) }),
    'noback.lock.json': lockOf({ t: { 'src/a.ts': 1, 'src/b.ts': 1, 'src/c.ts': 1 } }),
  });
  write(repo, 'src/b.ts', 'TODO\n'.repeat(4));
  assert.equal(cli(repo, ['deviate', 't', '--why', 'three more until the parser lands', '--until', '2030-01-01'], on('2029-06-01')).status, 0);
  commitAll(repo, 'b for a while');
  const [dated] = ids(repo);
  write(repo, 'src/c.ts', 'TODO\n'.repeat(3));
  assert.equal(cli(repo, ['deviate', 't', '--why', 'two more in c, for good'], on('2029-07-01')).status, 0);
  commitAll(repo, 'c for good');
  const later = ids(repo).find((id) => id !== dated);
  return { repo, dated, later };
}

test('NB-22 lapse: the expiry lists what the record owes, shows apart what another decision still covers, and prints the pay-back and renew steps', () => {
  const { repo, dated, later } = twoDecisions();
  const { status, stdout } = cli(repo, ['check'], on('2030-01-02'));
  assert.equal(status, 1, stdout);
  assert.ok(stdout.includes([
    `    deviation ${dated} expired on 2030-01-01: bring these back to where they were`,
    '      src/b.ts   1 → 4',
    `      still covered by ${later}, and due with it on this day (a deadline asks the whole value back):`,
    '        src/c.ts   1 → 3',
  ].join('\n')), stdout);
  assert.ok(stdout.includes('  pay   bring each count listed under the deviation back to the number on the left, then run noback tighten and commit noback.lock.json'), stdout);
  assert.ok(stdout.includes('  renew noback deviate t --until YYYY-MM-DD --why "..."'), stdout);
});

test('NB-22 lapse: a new slip of the change is listed once, above, and not again under the deviation', () => {
  const { repo, dated } = twoDecisions();
  write(repo, 'src/d.ts', 'TODO\n');
  git(repo, 'add', 'src/d.ts');
  const { status, stdout } = cli(repo, ['check'], on('2030-01-02'));
  assert.equal(status, 1, stdout);
  const after = stdout.slice(stdout.indexOf(`deviation ${dated} expired`));
  assert.match(stdout, /src\/d\.ts\s+0 → 1/);
  assert.doesNotMatch(after, /src\/d\.ts/);
});

test('NB-25 decision: the annotation and the step summary show the reason and the values from and to', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  assert.equal(cli(repo, ['deviate', 'n', '--why', 'accepted for the migration']).status, 0);
  const summary = join(tmp(), 'summary.md');
  const { status, stdout } = cli(repo, ['check', '--base', 'main'], { env: { GITHUB_STEP_SUMMARY: summary } });
  assert.equal(status, 0, stdout);
  const warning = stdout.split('\n').find((line) => line.startsWith('::warning'));
  assert.match(warning, /this change accepts a worse value on "n" \(3 → 5\), by Test Dev <dev@example\.com> \(name not verified\): accepted for the migration$/);
  assert.match(readFileSync(summary, 'utf8'), /- decision in this change: \S+ on n, by .*: accepted for the migration \(n: 3 → 5\)\n/);
});

test('NB-25 decision: on a per-file count the annotation names the files that moved', () => {
  const repo = makeRepo({
    'src/a.ts': 'TODO\n',
    'noback.json': config({ t: matchRatchet('TODO', ['src/**'], { type: 'counts' }) }),
    'noback.lock.json': lockOf({ t: { 'src/a.ts': 1 } }),
  });
  write(repo, 'src/a.ts', 'TODO\nTODO\n');
  assert.equal(cli(repo, ['deviate', 't', '--why', 'one more while the module moves']).status, 0);
  const { stdout } = cli(repo, ['check', '--base', 'main'], { env: { GITHUB_STEP_SUMMARY: join(tmp(), 'summary.md') } });
  assert.match(stdout, /::warning [^\n]*on "t" \(src\/a\.ts 1 → 2\), by/);
});

test('NB-19 deviate: several ratchets in one command, one record each', () => {
  const repo = makeRepo({
    'value.txt': '5\n', 'other.txt': '7\n',
    'noback.json': config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }), m: ratchet({ type: 'number', better: 'lower', run: 'cat other.txt' }) }),
    'noback.lock.json': lockOf({ n: 3, m: 6 }),
  });
  const { status, stdout, stderr } = cli(repo, ['deviate', 'n', 'm', '--why', 'the old importer is removed with its tests']);
  assert.equal(status, 0, stderr);
  const made = ids(repo).map((id) => recordOf(repo, id));
  assert.deepEqual(made.map((record) => record.ratchet).sort(), ['m', 'n']);
  assert.ok(made.every((record) => record.why === 'the old importer is removed with its tests'));
  assert.deepEqual(lockFile(repo).ratchets, { m: 7, n: 5 });
  assert.equal(stdout.match(/^deviation \S+ written to/gm).length, 2, stdout);
  assert.equal(stdout.match(/^next: /gm).length, 1, stdout);
  const check = cli(repo, ['check', '--base', 'main']);
  assert.equal(check.status, 0, check.stdout);
  assert.equal(check.stdout.match(/^decision in this change/gm).length, 2);
});

test('NB-19 deviate: with one name unknown, or named twice, nothing is written', () => {
  const repo = numberRepo({ value: 5, lock: 3 });
  const unknown = cli(repo, ['deviate', 'n', 'nope', '--why', 'the old importer is removed']);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /unknown ratchet "nope"/);
  const twice = cli(repo, ['deviate', 'n', 'n', '--why', 'the old importer is removed']);
  assert.equal(twice.status, 2);
  assert.match(twice.stderr, /"n" is named twice/);
  assert.equal(ids(repo).length, 0);
  assert.equal(lockFile(repo).ratchets.n, 3);
});
