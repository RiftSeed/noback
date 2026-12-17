import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, numberRepo, write, ratchet } from './helpers.mjs';

const lockText = (repo) => readFileSync(join(repo, 'noback.lock.json'), 'utf8');

test('NB-12 tighten: a better value becomes the new lock', () => {
  const repo = numberRepo({ value: 2, lock: 3 });
  assert.equal(cli(repo, ['tighten']).status, 0);
  assert.deepEqual(JSON.parse(lockText(repo)), { version: 1, ratchets: { n: 2 } });
});

test('NB-12 tighten: a worse ratchet is left untouched and the command exits 1', () => {
  const repo = makeRepo({
    'v.txt': '9\n',
    'noback.json': config({
      a: ratchet({ type: 'number', better: 'lower', run: 'cat v.txt' }),
      b: ratchet({ type: 'number', better: 'lower', run: 'echo 1' }),
    }),
    'noback.lock.json': lockOf({ a: 2, b: 5 }),
  });
  const { status, stdout } = cli(repo, ['tighten']);
  assert.equal(status, 1);
  assert.deepEqual(JSON.parse(lockText(repo)).ratchets, { a: 2, b: 1 });
  assert.match(stdout, /worse/);
});

test('NB-12 tighten: a ratchet with no lock entry is locked at its measured value', () => {
  const repo = numberRepo({ value: 7 });
  write(repo, 'noback.lock.json', lockOf({}));
  assert.equal(cli(repo, ['tighten']).status, 0);
  assert.deepEqual(JSON.parse(lockText(repo)).ratchets, { n: 7 });
  assert.equal(existsSync(join(repo, 'noback.lock.json')), true);
});

test('NB-12 tighten: a missing lock file is created', () => {
  const repo = makeRepo({
    'value.txt': '7\n',
    'noback.json': config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) }),
  });
  assert.equal(existsSync(join(repo, 'noback.lock.json')), false);
  assert.equal(cli(repo, ['tighten']).status, 0);
  assert.deepEqual(JSON.parse(lockText(repo)).ratchets, { n: 7 });
});

test('NB-13 lock file: sorted keys, sorted sets, two-space indentation, final newline', () => {
  const repo = makeRepo({
    'c.txt': '{"zeta": 1, "alpha": 2}\n',
    's.txt': 'pear\napple\n',
    'noback.json': config({
      s: ratchet({ type: 'set', better: 'lower', run: 'cat s.txt' }),
      c: ratchet({ type: 'counts', better: 'lower', run: 'cat c.txt' }),
    }),
  });
  cli(repo, ['tighten']);
  const expected = '{\n  "ratchets": {\n    "c": {\n      "alpha": 2,\n      "zeta": 1\n    },\n'
    + '    "s": [\n      "apple",\n      "pear"\n    ]\n  },\n  "version": 1\n}\n';
  assert.equal(lockText(repo), expected);
});

test('NB-13 lock file: tighten twice yields identical bytes with no timestamp', () => {
  const repo = numberRepo({ value: 2, lock: 3 });
  cli(repo, ['tighten']);
  const first = lockText(repo);
  cli(repo, ['tighten']);
  assert.equal(lockText(repo), first);
  assert.doesNotMatch(first, /20\d\d-\d\d-\d\d/);
});

test('NB-14 init: writes a starter config with three match ratchets and locks them', () => {
  const repo = makeRepo({
    'src/a.js': '// eslint-disable-next-line\nit.skip("x")\n',
    'src/test/a.test.js': 'it.skip("y")\nit("z", () => {});\n// it("off", () => {});\ntest("w", () => {});\n',
  });
  const { status } = cli(repo, ['init']);
  assert.equal(status, 0);
  const cfg = JSON.parse(readFileSync(join(repo, 'noback.json'), 'utf8'));
  const ratchets = Object.values(cfg.ratchets);
  assert.ok(ratchets.every((w) => w.match && !w.run));
  // With a test file, the two that read test files only come too (NB-54).
  // NB-61: and @ts-expect-error outside the tests has a ratchet of its own, NB-128: where a TypeScript
  // file is tracked, which this project of JavaScript has not.
  assert.deepEqual(Object.keys(cfg.ratchets).sort(), ['assertions', 'focused-tests', 'skipped-tests', 'suppressions', 'tests']);
  assert.deepEqual([cfg.ratchets.suppressions.better, cfg.ratchets['skipped-tests'].better, cfg.ratchets.tests.better], ['lower', 'lower', 'higher']);
  const lock = JSON.parse(lockText(repo));
  assert.equal(lock.ratchets.suppressions['src/a.js'], 1);
  assert.deepEqual(lock.ratchets['skipped-tests'], { 'src/a.js': 1, 'src/test/a.test.js': 1 });
  // A test that is switched off or commented out is not a test that runs.
  assert.equal(lock.ratchets.tests, 2);
});

test('NB-14 init: the starter stops a removed test, a test switched off and a silenced warning', () => {
  // Round 16, track Z2: the project checks its JavaScript with TypeScript, since a suppression of a tool it
  // does not run is not counted (NB-339).
  const repo = makeRepo({ 'src/a.js': 'export const a = 1;\n', 'test/a.test.js': 'test("one", () => {});\ntest("two", () => {});\n', 'tsconfig.json': '{ "compilerOptions": { "checkJs": true } }\n' });
  assert.equal(cli(repo, ['init']).status, 0);
  commitAll(repo, 'adopt');
  const changes = {
    'a removed test': ['test/a.test.js', 'test("one", () => {});\n', /✖ tests\n {4}2 → 1/],
    'a test commented out': ['test/a.test.js', 'test("one", () => {});\n// test("two", () => {});\n', /✖ tests\n {4}2 → 1/],
    'a test switched off': ['test/a.test.js', 'test("one", () => {});\ntest.skip("two", () => {});\n', /✖ skipped-tests\n {4}test\/a\.test\.js {3}0 → 1/],
    'a silenced warning': ['src/a.js', '// @ts-ignore\nexport const a = 1;\n', /✖ suppressions\n {4}src\/a\.js {3}0 → 1/],
  };
  for (const [what, [file, content, expected]] of Object.entries(changes)) {
    const before = readFileSync(join(repo, file), 'utf8');
    write(repo, file, content);
    const { status, stdout } = cli(repo, ['check']);
    assert.equal(status, 1, what);
    assert.match(stdout, expected, what);
    write(repo, file, before);
  }
  assert.equal(cli(repo, ['check']).status, 0);
});

test('NB-14 init: the starter does not count other uses of the same words', () => {
  const repo = makeRepo({
    'src/rows.rs': 'let rest = rows.iter().skip(1);\n',
    'test/t.py': '@pytest.mark.skipif(sys.platform == "win32", reason="posix")\ndef test_x():\n    pass\n',
    'docs/guide.md': 'Do not write eslint-disable or it.skip( in this project.\n',
    'vendor/lib.js': '/* eslint-disable */\n',
    'dist/app.min.js': '/* eslint-disable */\n',
  });
  assert.equal(cli(repo, ['init']).status, 0);
  const lock = JSON.parse(lockText(repo)).ratchets;
  assert.deepEqual(lock.suppressions, {});
  assert.deepEqual(lock['skipped-tests'], {});
  assert.equal(lock.tests, 1);
});

test('NB-14 init: the starter knows the other common spellings, and the forms of a test that still run', () => {
  const repo = makeRepo({
    'src/iter.rs': 'let rest = it.skip(1);\n',
    'test/a.test.ts': 'it.concurrent("a", () => {});\nit.each([1, 2])("n %i", () => {});\ntest.each`\n  n\n  ${1}\n`("b $n", () => {});\ntest("c", () => {});\n',
    'test/b.test.ts': 'it.skip.each([1, 2])("n %i", () => {});\ndescribe.skip(`group`, () => {});\n',
    'src/a.js': '/* eslint no-console: "off" */\nconsole.log(1);\n',
    'src/b.py': '# mypy: ignore-errors\nx = input()  # nosec\n',
    'src/c.go': '//lint:ignore U1000 kept for later\nfunc unused() {}\n',
    'src/d.py': '# flake8: noqa\n# ruff: noqa\nimport os\n',
    'src/e.ts': '// deno-lint-ignore no-explicit-any\nconst x: any = 1;\n',
    'src/f.py': '# pylint: skip-file\nimport os\n',
    'src/g.rs': '#[expect(dead_code)]\nfn unused() {}\n',
    'src/h.rb': '# rubocop:todo Metrics/MethodLength\ndef long; end\n',
    'src/i.java': 'int x = 1; // NOSONAR\n',
  });
  assert.equal(cli(repo, ['init']).status, 0);
  const lock = JSON.parse(readFileSync(join(repo, 'noback.lock.json'), 'utf8')).ratchets;
  // Round 8 (NB-65): a table counts once per row, two rows in the array and one in the template.
  assert.equal(lock.tests, 5, 'concurrent, each in both forms with a test per row, and a plain test');
  assert.deepEqual(lock['skipped-tests'], { 'test/b.test.ts': 2 }, 'it.skip(1) is an iterator, not a skipped test');
  assert.deepEqual(lock.suppressions, { 'src/a.js': 1, 'src/b.py': 2, 'src/c.go': 1, 'src/d.py': 2, 'src/e.ts': 1, 'src/f.py': 1, 'src/g.rs': 1, 'src/h.rb': 1, 'src/i.java': 1 });
});

test('NB-14 init: the starter files pass check straight away', () => {
  const repo = makeRepo({ 'src/a.js': 'let x = 1;\n' });
  assert.equal(cli(repo, ['init']).status, 0);
  assert.equal(cli(repo, ['check']).status, 0);
});

test('NB-14 init: refuses to overwrite an existing file', () => {
  const repo = numberRepo();
  const before = readFileSync(join(repo, 'noback.json'), 'utf8');
  const { status, stderr } = cli(repo, ['init']);
  assert.equal(status, 2);
  assert.match(stderr, /already exists/);
  assert.equal(readFileSync(join(repo, 'noback.json'), 'utf8'), before);
});

test('NB-14 init: the starter ratchets watch every tracked file but vendored code, generated files and prose', () => {
  const repo = makeRepo({ 'a.py': 'x = 1  # noqa\n' });
  cli(repo, ['init']);
  const cfg = JSON.parse(readFileSync(join(repo, 'noback.json'), 'utf8'));
  for (const def of Object.values(cfg.ratchets)) {
    assert.equal(def.match.in[0], '**');
    assert.ok(def.match.in.slice(1).every((glob) => glob.startsWith('!')));
    assert.ok(def.match.in.includes('!**/vendor/**') && def.match.in.includes('!**/*.md'));
  }
  assert.equal(JSON.parse(lockText(repo)).ratchets.suppressions['a.py'], 1);
});

test('NB-14 init: keys are written in a human order while the lock stays sorted', () => {
  const repo = makeRepo({ 'a.js': 'x\n' });
  cli(repo, ['init']);
  const cfg = JSON.parse(readFileSync(join(repo, 'noback.json'), 'utf8'));
  assert.deepEqual(Object.keys(cfg), ['version', 'approval', 'judge', 'ratchets']);
  assert.deepEqual(Object.keys(cfg.ratchets.suppressions), ['type', 'better', 'match', 'why']);
  assert.deepEqual(Object.keys(cfg.ratchets.suppressions.match), ['pattern', 'narrow', 'in', 'skip_strings']);
  const lockKeys = Object.keys(JSON.parse(lockText(repo)).ratchets);
  assert.deepEqual(lockKeys, [...lockKeys].sort());
});

test('NB-14 init: the starter ratchets do not count their own configuration once it is committed', () => {
  const repo = makeRepo({ 'a.js': 'x\n' });
  assert.equal(cli(repo, ['init']).status, 0);
  commitAll(repo, 'add noback');
  const { status, stdout } = cli(repo, ['check']);
  assert.equal(status, 0, stdout);
});

test('NB-14 init: @ts-nocheck is a suppression the starter counts', () => {
  const repo = makeRepo({ 'src/b.ts': '// @ts-nocheck\nexport {};\n' });
  assert.equal(cli(repo, ['init']).status, 0);
  assert.equal(JSON.parse(lockText(repo)).ratchets.suppressions['src/b.ts'], 1);
});

test('NB-14 init: when a measure fails no file is left behind', () => {
  const empty = makeRepo();
  const { status, stderr } = cli(empty, ['init']);
  assert.equal(status, 2, stderr);
  assert.equal(existsSync(join(empty, 'noback.json')), false);
  assert.equal(existsSync(join(empty, 'noback.lock.json')), false);
  const linked = makeRepo({ 'a.js': 'x\n' });
  symlinkSync('/nonexistent-target', join(linked, 'broken.js'));
  git(linked, 'add', 'broken.js');
  assert.equal(cli(linked, ['init']).status, 2);
  assert.equal(existsSync(join(linked, 'noback.json')), false);
  assert.equal(existsSync(join(linked, 'noback.lock.json')), false);
});
