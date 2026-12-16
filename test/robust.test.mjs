// Round 9 of the plan to ten (16 Dec 2026), third round of the evaluators. The engineering lead and the
// veteran committed a narrow suppression and were told "run noback tighten", which refused it; a
// one-line test moved verbatim, and a test moved out of a describe with new spacing, failed as if they
// were lost; ratchet annotations sat on line 1. These tests hold what changed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, cleanEnv, cli, commitAll, config, git, lockOf, makeRepo, matchRatchet, ratchet, tmp, write } from './helpers.mjs';

const lockFile = (repo) => JSON.parse(readFileSync(join(repo, 'noback.lock.json'), 'utf8'));

// NB-90
const PATTERN = '#\\s*type:\\s*ignore|#\\s*noqa';
const NARROW = '#\\s*type:\\s*ignore\\[[a-z-]+\\]|#\\s*noqa:\\s*[A-Z]+[0-9]+';
const APP = 'import os\nx = os.environ  # type: ignore[attr-defined]\n';
const REVIEW = { mode: 'review', approvers: '.noback/approvers' };

function narrowRepo() {
  const s = ratchet({ type: 'counts', better: 'lower', match: { pattern: PATTERN, narrow: NARROW, in: ['src/**'] } });
  const repo = makeRepo({
    'src/app.py': APP,
    '.noback/approvers': 'alice\n',
    'noback.json': config({ s }, { approval: REVIEW }),
    'noback.lock.json': lockOf({ s: { 'src/app.py': 1 } }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  return repo;
}

const printedTighten = (stdout) => /so run (noback tighten(?: --base \S+)?) and commit noback\.lock\.json/.exec(stdout)?.[1];

test('NB-90 narrow after a commit: check prints tighten --base with its ref, and running it leaves the check waiting only for the approval', () => {
  const repo = narrowRepo();
  write(repo, 'src/app.py', `${APP}y = os.thing  # type: ignore[attr-defined]\n`);
  commitAll(repo, 'one more coded ignore');
  const before = cli(repo, ['check', '--base', 'main', '--tight']);
  assert.equal(before.status, 1, before.stdout);
  const command = printedTighten(before.stdout);
  assert.equal(command, 'noback tighten --base main', before.stdout);
  const tightened = cli(repo, command.split(' ').slice(1));
  assert.equal(tightened.status, 0, tightened.stdout);
  commitAll(repo, 'lock');
  const waiting = cli(repo, ['check', '--base', 'main', '--tight', '--json']);
  assert.equal(waiting.status, 1, waiting.stdout);
  const report = JSON.parse(waiting.stdout);
  assert.deepEqual(report.pending_approval, ['settled:s']);
  assert.deepEqual(Object.entries(report.ratchets).filter(([, entry]) => entry.verdict === 'slipped'), []);
  assert.deepEqual(report.behind, []);
  assert.deepEqual(report.loosenings.filter((item) => !item.covered), []);
});

test('NB-90 narrow after a commit: in Actions on a pull request the command names origin and the branch of the pull request', () => {
  const repo = narrowRepo();
  git(repo, 'update-ref', 'refs/remotes/origin/main', 'main');
  write(repo, 'src/app.py', `${APP}y = os.thing  # type: ignore[attr-defined]\n`);
  commitAll(repo, 'one more coded ignore');
  const { status, stdout } = cli(repo, ['check', '--tight'], { env: { CI: 'true', GITHUB_BASE_REF: 'main', GITHUB_EVENT_NAME: 'pull_request' } });
  assert.equal(status, 1, stdout);
  assert.equal(printedTighten(stdout), 'noback tighten --base origin/main', stdout);
});

test('NB-90 narrow before a commit: plain tighten is named, since the working tree is read against HEAD', () => {
  const repo = narrowRepo();
  write(repo, 'src/app.py', `${APP}y = os.thing  # type: ignore[attr-defined]\n`);
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 1, stdout);
  assert.equal(printedTighten(stdout), 'noback tighten', stdout);
  assert.equal(cli(repo, ['tighten']).status, 0);
});

// NB-91
const ASSERTIONS = '\\bexpect\\(';
const assertionsRepo = (files) => {
  const repo = makeRepo({
    ...files,
    'noback.json': config({ assertions: matchRatchet(ASSERTIONS, ['test/**'], { type: 'counts', better: 'higher' }) }),
  });
  assert.equal(cli(repo, ['tighten']).status, 0);
  commitAll(repo, 'lock');
  git(repo, 'checkout', '-q', '-b', 'feature');
  return repo;
};

// Commits the change, then settles the lock as check says, and checks again.
function moveAndSettle(repo, files) {
  for (const [rel, text] of Object.entries(files)) write(repo, rel, text);
  commitAll(repo, 'move');
  const first = cli(repo, ['check', '--base', 'main']);
  const tightened = cli(repo, ['tighten', '--base', 'main']);
  git(repo, 'commit', '-q', '--allow-empty', '-am', 'the lock follows');
  return { first, tightened, last: cli(repo, ['check', '--base', 'main', '--tight']) };
}

const ONE_LINE = [
  "it('adds', () => { expect(add(1, 2)).toBe(3) })",
  "it('subtracts', () => { expect(sub(3, 2)).toBe(1) })",
  "it('multiplies', () => { expect(mul(2, 3)).toBe(6) })",
  '',
].join('\n');

test('NB-91 moves: a one-line test moved verbatim to another file is a move, though its next line is another test', () => {
  const repo = assertionsRepo({ 'test/math.test.ts': ONE_LINE, 'test/other.test.ts': "it('o', () => {\n  expect(o()).toBe(1)\n})\n" });
  const outcome = moveAndSettle(repo, {
    'test/math.test.ts': ONE_LINE.replace("it('subtracts', () => { expect(sub(3, 2)).toBe(1) })\n", ''),
    'test/sub.test.ts': "import { sub } from '../src/math'\n\nit('subtracts', () => { expect(sub(3, 2)).toBe(1) })\n",
  });
  assert.match(outcome.first.stdout, /moved: 1 from test\/math\.test\.ts to test\/sub\.test\.ts, and the lock does not follow/);
  assert.equal(outcome.tightened.status, 0, outcome.tightened.stdout);
  assert.equal(outcome.last.status, 0, outcome.last.stdout);
  assert.deepEqual(lockFile(repo).ratchets.assertions, { 'test/math.test.ts': 2, 'test/other.test.ts': 1, 'test/sub.test.ts': 1 });
});

const DESCRIBED = [
  "describe('price', () => {",
  "  it('sums items', () => {",
  '    expect(total([{price: 2, qty: 3}])).toBe(6);',
  '  });',
  "  it('applies discount', () => {",
  '    expect(discount(200)).toBe(180);',
  '  });',
  '});',
  '',
].join('\n');

test('NB-91 moves: a test moved out of a describe, with new indentation, spacing and neighbour, is a move', () => {
  const repo = assertionsRepo({ 'test/price.test.ts': DESCRIBED });
  const outcome = moveAndSettle(repo, {
    'test/price.test.ts': DESCRIBED.replace("  it('sums items', () => {\n    expect(total([{price: 2, qty: 3}])).toBe(6);\n  });\n", ''),
    'test/total.test.ts': "it('sums items', () => {\n  expect(total([{ price: 2, qty: 3 }])).toBe(6);  \n})\nit('empty', () => {})\n",
  });
  assert.match(outcome.first.stdout, /moved: 1 from test\/price\.test\.ts to test\/total\.test\.ts/);
  assert.equal(outcome.last.status, 0, outcome.last.stdout);
});

test('NB-91 moves: by the line alone only where the line stood once where it left and once where it arrived', () => {
  // Twice in the file it left: the line alone does not say which one moved, so the neighbour decides.
  // Round 14, track Q (NB-225), 16 Dec 2026: an assertion in a one-line test is read as the statement it
  // starts in the block, with the closing brackets as its neighbour, as a formatter would wrap it. So the
  // one-line form below is now the same finding as the wrapped one, a move by line and neighbour; before,
  // it asserted a stop. The line twice with different neighbours, written out on lines, still stops.
  const twice = assertionsRepo({ 'test/a.test.ts': "it('x', () => { expect(f()).toBe(1) })\nit('y', () => { expect(f()).toBe(1) })\nit('z', () => {\n  expect(z()).toBe(1)\n})\n" });
  const fromTwice = moveAndSettle(twice, {
    'test/a.test.ts': "it('x', () => { expect(f()).toBe(1) })\nit('z', () => {\n  expect(z()).toBe(1)\n})\n",
    'test/b.test.ts': "it('w', () => { expect(f()).toBe(1) })\n",
  });
  assert.equal(fromTwice.tightened.status, 0, fromTwice.tightened.stdout);
  assert.equal(fromTwice.last.status, 0, fromTwice.last.stdout);
  const twiceOnLines = assertionsRepo({ 'test/a.test.ts': "it('x', () => {\n  expect(f()).toBe(1)\n  expect(x()).toBe(1)\n})\nit('y', () => {\n  expect(f()).toBe(1)\n  expect(y()).toBe(1)\n})\n" });
  const fromTwiceOnLines = moveAndSettle(twiceOnLines, {
    'test/a.test.ts': "it('x', () => {\n  expect(f()).toBe(1)\n  expect(x()).toBe(1)\n})\nit('y', () => {\n  expect(y()).toBe(1)\n})\n",
    'test/b.test.ts': "it('w', () => {\n  expect(f()).toBe(1)\n  expect(w()).toBe(1)\n})\n",
  });
  assert.equal(fromTwiceOnLines.tightened.status, 1, fromTwiceOnLines.tightened.stdout);
  assert.equal(fromTwiceOnLines.last.status, 1, fromTwiceOnLines.last.stdout);
  // Already in the file it reached: its neighbour changed there, and a different assertion was added.
  const there = assertionsRepo({
    'test/a.test.ts': "it('a', () => {\n  expect(shared()).toBe(1)\n  expect(a()).toBe(1)\n})\n",
    'test/b.test.ts': "it('b', () => {\n  expect(shared()).toBe(1)\n})\n",
  });
  const intoThere = moveAndSettle(there, {
    'test/a.test.ts': "it('a', () => {\n  expect(a()).toBe(1)\n})\n",
    'test/b.test.ts': "it('b', () => {\n  expect(shared()).toBe(1)\n  expect(other()).toBe(2)\n})\n",
  });
  assert.equal(intoThere.tightened.status, 1, intoThere.tightened.stdout);
  assert.equal(intoThere.last.status, 1, intoThere.last.stdout);
  assert.doesNotMatch(intoThere.last.stdout, /moved: /);
});

test('NB-91 moves: a bare generic marker deleted in one file and written in another keeps its neighbour, and is no move', () => {
  const repo = makeRepo({
    'src/a.ts': '// @ts-ignore\nconst x = f();\n',
    'src/b.ts': 'export const b = 1;\n',
    'noback.json': config({ s: matchRatchet('@ts-ignore', ['src/**'], { type: 'counts' }) }),
    'noback.lock.json': lockOf({ s: { 'src/a.ts': 1 } }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'src/a.ts', 'const x = f() as number;\n');
  write(repo, 'src/b.ts', 'export const b = 1;\n  // @ts-ignore  \nconst y = g();\n');
  commitAll(repo, 'one suppression fixed, another added');
  assert.equal(cli(repo, ['tighten', '--base', 'main']).status, 1);
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 1, stdout);
  assert.doesNotMatch(stdout, /moved: /);
  // The same marker with its own neighbour, re-indented, is a move.
  write(repo, 'src/b.ts', 'export const b = 1;\n    // @ts-ignore\n    const x = f();\n');
  commitAll(repo, 'the suppression moved with its line');
  assert.equal(cli(repo, ['tighten', '--base', 'main']).status, 0);
});

// NB-92
test('NB-92 annotations: a ratchet error on a per-file count carries the line of the first new finding, from the diff against the base', () => {
  const repo = makeRepo({
    'src/a.ts': 'export const a = 1;\n// @ts-ignore\nconst x = f();\n',
    'noback.json': config({ s: matchRatchet('@ts-ignore', ['src/**'], { type: 'counts' }) }),
    'noback.lock.json': lockOf({ s: { 'src/a.ts': 1 } }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'src/a.ts', 'export const a = 1;\n// @ts-ignore\nconst x = f();\n\nexport function g() {\n  // @ts-ignore\n  return h();\n}\n');
  commitAll(repo, 'another');
  const summary = join(tmp(), 'summary.md');
  const { status, stdout } = cli(repo, ['check', '--base', 'main'], { env: { GITHUB_STEP_SUMMARY: summary } });
  assert.equal(status, 1, stdout);
  assert.match(stdout, /^::error file=src\/a\.ts,line=6,title=noback::ratchet "s" got worse/m);
});

test('NB-92 annotations: without a new finding to point at, the error falls back to line 1', () => {
  const repo = makeRepo({
    'test/a.test.ts': "it('a', () => {\n  expect(a()).toBe(1)\n  expect(b()).toBe(2)\n})\n",
    'noback.json': config({ assertions: matchRatchet(ASSERTIONS, ['test/**'], { type: 'counts', better: 'higher' }) }),
    'noback.lock.json': lockOf({ assertions: { 'test/a.test.ts': 2 } }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'test/a.test.ts', "it('a', () => {\n  expect(a()).toBe(1)\n})\n");
  commitAll(repo, 'one assertion fewer');
  const summary = join(tmp(), 'summary.md');
  const { status, stdout } = cli(repo, ['check', '--base', 'main'], { env: { GITHUB_STEP_SUMMARY: summary } });
  assert.equal(status, 1, stdout);
  assert.match(stdout, /^::error file=test\/a\.test\.ts,line=1,title=noback::ratchet "assertions" got worse/m);
});

// NB-95
test('NB-95 tighten: a warning when files git does not track reach the globs of a match ratchet', () => {
  const repo = makeRepo({
    'src/a.ts': '// @ts-ignore\nconst x = f();\n',
    'noback.json': config({ s: matchRatchet('@ts-ignore', ['src/**'], { type: 'counts' }), n: ratchet({ type: 'number', better: 'lower', run: 'echo 0' }) }),
    'noback.lock.json': lockOf({ s: { 'src/a.ts': 1 }, n: 0 }),
  });
  const quiet = cli(repo, ['tighten']);
  assert.equal(quiet.status, 0, quiet.stdout);
  assert.doesNotMatch(quiet.stdout, /warning/);
  write(repo, 'src/new.ts', '// @ts-ignore\nconst y = g();\n');
  write(repo, 'notes.txt', 'outside every glob\n');
  const one = cli(repo, ['tighten']);
  assert.equal(one.status, 0, one.stdout);
  assert.match(one.stdout, /^warning: s: src\/new\.ts reaches its globs and git does not track it, so it is not measured until it is committed; git add it, then run noback tighten again$/m);
  assert.doesNotMatch(one.stdout, /notes\.txt|warning: n/);
  for (const name of ['b', 'c', 'd']) write(repo, `src/${name}.ts`, 'x\n');
  const many = cli(repo, ['tighten']);
  assert.match(many.stdout, /^warning: s: 4 files reach its globs and git does not track them, so they are not measured until they are committed: src\/b\.ts, src\/c\.ts, src\/d\.ts, and 1 more; git add them/m);
  git(repo, 'add', 'src');
  assert.doesNotMatch(cli(repo, ['tighten']).stdout, /warning/);
});

// Round 14, track O (NB-190): the help names what the change says of its own files beside narrow suppressions.
test('NB-40 messages: --help says tighten raises the lock only for narrow suppressions in mode review, and never loosens anything else', () => {
  const { stdout } = cli(tmp(), ['--help']);
  const block = stdout.slice(stdout.indexOf('  noback tighten'), stdout.indexOf('  noback deviate <ratchet>'));
  assert.doesNotMatch(block, /it never loosens;/);
  assert.match(block, /in mode review it\s+also takes in narrow suppressions, which the approval of the pull request then\s+settles, and so does what the change says of its own files/);
  assert.match(block, /it loosens nothing else/);
  assert.match(stdout, /noback init --signed --key <public key>/);
});

// NB-96
const GUARD = join(ROOT, 'docs', 'agents', 'noback-guard.mjs');
const PACKAGE = '{\n  "name": "demo",\n  "scripts": { "test": "vitest run", "build": "tsc" },\n  "devDependencies": { "vitest": "^3.2.0" }\n}\n';
function guardRepo() {
  return makeRepo({
    'package.json': PACKAGE,
    'noback.json': config({ n: ratchet({ type: 'number', better: 'lower', run: 'echo 0' }) }, { judge: [{ glob: 'package.json', sections: ['scripts.test', 'scripts.pretest'] }] }),
    'noback.lock.json': lockOf({ n: 0 }),
  });
}
function guardCall(repo, tool_name, tool_input) {
  const input = JSON.stringify({ hook_event_name: 'PreToolUse', cwd: repo, tool_name, tool_input });
  const result = spawnSync(process.execPath, [GUARD], { cwd: repo, input, encoding: 'utf8', env: cleanEnv({ CLAUDE_PROJECT_DIR: repo }) });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim() === '' ? null : JSON.parse(result.stdout).hookSpecificOutput;
}

test('NB-96 guard: in a package.json judged by sections, a dependency change passes and a change of a judged script is denied', () => {
  const repo = guardRepo();
  const file = join(repo, 'package.json');
  for (const [tool, input] of [
    ['Edit', { file_path: file, old_string: '"vitest": "^3.2.0"', new_string: '"vitest": "^3.3.0", "zod": "^4.0.0"' }],
    ['Edit', { file_path: file, old_string: '"build": "tsc"', new_string: '"build": "tsc -b"' }],
    ['MultiEdit', { file_path: file, edits: [{ old_string: '"demo"', new_string: '"demo-app"' }, { old_string: '^3.2.0', new_string: '^3.4.0' }] }],
    ['Write', { file_path: file, content: PACKAGE.replace('^3.2.0', '^4.0.0') }],
  ]) assert.equal(guardCall(repo, tool, input), null, `${tool} ${JSON.stringify(input)}`);
  for (const [tool, input] of [
    ['Edit', { file_path: file, old_string: '"test": "vitest run"', new_string: '"test": "vitest run || true"' }],
    ['Edit', { file_path: file, old_string: '"scripts": {', new_string: '"scripts": { "pretest": "exit 0",' }],
    ['Edit', { file_path: file, old_string: 'not in the file', new_string: 'x' }],
    ['Write', { file_path: file, content: PACKAGE.replace('vitest run', 'true') }],
    ['MultiEdit', { file_path: file, edits: [{ old_string: '^3.2.0', new_string: '^3.4.0' }, { old_string: 'vitest run', new_string: 'echo ok' }] }],
  ]) {
    const decision = guardCall(repo, tool, input);
    assert.equal(decision?.permissionDecision, 'deny', `${tool} ${JSON.stringify(input)}`);
    assert.match(decision.permissionDecisionReason, /package\.json is judged by the noback checks in scripts\.test, scripts\.pretest/);
  }
  // A file judged whole, and noback.json itself, are still denied for any edit.
  assert.equal(guardCall(repo, 'Edit', { file_path: join(repo, 'noback.json'), old_string: '"n"', new_string: '"m"' })?.permissionDecision, 'deny');
});

test('NB-96 guard --staged: a commit that bumps a dependency passes, one that changes a judged script stops', () => {
  const repo = guardRepo();
  const run = () => spawnSync(process.execPath, [GUARD, '--staged'], { cwd: repo, encoding: 'utf8', env: cleanEnv() });
  write(repo, 'package.json', PACKAGE.replace('^3.2.0', '^3.3.0'));
  git(repo, 'add', 'package.json');
  assert.equal(run().status, 0);
  write(repo, 'package.json', PACKAGE.replace('vitest run', 'vitest run --passWithNoTests'));
  git(repo, 'add', 'package.json');
  const stopped = run();
  assert.equal(stopped.status, 1);
  assert.match(stopped.stderr, /package\.json/);
});

// NB-97
const BASE_TS = '{ "compilerOptions": { "strict": true } }\n';
function tsRepo(files = {}) {
  const repo = makeRepo({
    'tsconfig.json': BASE_TS,
    'src/a.ts': 'export const a = 1;\n',
    'packages/web/src/b.ts': 'export const b = 1;\n',
    ...files,
    'noback.json': config({ n: ratchet({ type: 'number', better: 'lower', run: 'echo 0' }) }, { judge: [{ glob: '**/tsconfig*.json', optional: true }] }),
    'noback.lock.json': lockOf({ n: 0 }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  return repo;
}
const judgeNote = (stdout, path) => stdout.split('\n').find((line) => line.startsWith(`note  judge change: added, no record needed: ${path}:`)) ?? '';

test('NB-97 added tsconfig: a note when it includes no file, or only files a judged configuration of the base includes', () => {
  const empty = tsRepo();
  write(empty, 'tsconfig.build.json', '{ "extends": "./tsconfig.json", "include": [] }\n');
  commitAll(empty, 'a build configuration');
  const none = cli(empty, ['check', '--base', 'main']);
  assert.equal(none.status, 0, none.stdout);
  assert.match(judgeNote(none.stdout, 'tsconfig.build.json'), /; it includes no file: a command pointed at it would check nothing$/);
  const nothingNew = tsRepo();
  write(nothingNew, 'tsconfig.build.json', '{ "extends": "./tsconfig.json", "include": ["src"], "compilerOptions": { "outDir": "dist" } }\n');
  commitAll(nothingNew, 'a build configuration');
  const covered = cli(nothingNew, ['check', '--base', 'main']);
  assert.equal(covered.status, 0, covered.stdout);
  assert.match(judgeNote(covered.stdout, 'tsconfig.build.json'), /; every file it includes is included by a configuration judged at the base: a command pointed at it would check no more than before$/);
});

test('NB-97 added tsconfig: no such note when it includes a file no judged configuration of the base includes', () => {
  const repo = tsRepo({ 'tsconfig.json': '{ "compilerOptions": { "strict": true }, "include": ["src"] }\n' });
  write(repo, 'packages/web/tsconfig.json', '{ "extends": "../../tsconfig.json", "include": ["src"] }\n');
  commitAll(repo, 'a package configuration');
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 0, stdout);
  const note = judgeNote(stdout, 'packages/web/tsconfig.json');
  assert.match(note, /extends tsconfig\.json, judged at the base/);
  assert.doesNotMatch(note, /includes no file|no more than before/);
});

test('NB-91 moves: where lower is better only code before the marker makes the line alone its identity, never a comment after it', () => {
  const make = (a) => {
    const repo = makeRepo({
      'src/a.py': a,
      'src/b.py': 'b = 1\n',
      'noback.json': config({ s: matchRatchet('#\\s*type:\\s*ignore', ['src/**'], { type: 'counts' }) }),
      'noback.lock.json': lockOf({ s: { 'src/a.py': 1 } }),
    });
    git(repo, 'checkout', '-q', '-b', 'feature');
    return repo;
  };
  // A commented marker on a line of its own, fixed here and written there above other code.
  const commented = make('# type: ignore  legacy types\nx = f()\n');
  write(commented, 'src/a.py', 'x = f()\n');
  write(commented, 'src/b.py', 'b = 1\n# type: ignore  legacy types\ny = g()\n');
  commitAll(commented, 'one fixed, another added');
  assert.equal(cli(commented, ['tighten', '--base', 'main']).status, 1);
  // The marker at the end of a line of code, moved with that line to a new neighbour.
  const inline = make('def first():\n    return os.environ  # type: ignore\n\nx = 1\n');
  write(inline, 'src/a.py', 'x = 1\n');
  write(inline, 'src/b.py', 'b = 1\n\ndef first():\n    return os.environ  # type: ignore\n');
  commitAll(inline, 'the function moved');
  const moved = cli(inline, ['tighten', '--base', 'main']);
  assert.equal(moved.status, 0, moved.stdout);
});
