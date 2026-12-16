import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, makeRepo, posixOnly, write } from './helpers.mjs';

const read = (repo, path) => JSON.parse(readFileSync(join(repo, path), 'utf8'));
// NB-217: the install named is the one of the project (no lockfile here: npm install); NB-222: a test
// moved or renamed with the same body passes.
const COST = /^tests-vitest runs "npx --no-install vitest list --json" on every check: that runs code of the change, so CI installs the dependencies first \(npm install --ignore-scripts\); a test moved or renamed with the same body passes, any other test that goes needs a record$/m;

// A project that names vitest, with a stand-in for it in node_modules/.bin that lists one test.
function vitestProject(listing = '[{"name":"adds","file":"%s/src/a.test.ts"}]') {
  const repo = makeRepo({
    'package.json': '{\n  "devDependencies": { "vitest": "^3.2.0" }\n}\n',
    'src/a.ts': 'export const a = 1;\n',
    'src/a.test.ts': 'test("adds", () => {\n  expect(1).toBe(1);\n});\n',
  });
  write(repo, 'node_modules/.bin/vitest', `#!/bin/sh\nprintf '${listing}\\n' "$PWD"\n`);
  chmodSync(join(repo, 'node_modules/.bin/vitest'), 0o755);
  return repo;
}

test('NB-55 init: a test runner found is offered as tests by name, with what it costs, and not written', posixOnly, () => {
  const repo = vitestProject();
  const { status, stdout } = cli(repo, ['init']);
  assert.equal(status, 0, stdout);
  assert.equal(read(repo, 'noback.json').ratchets['tests-vitest'], undefined);
  assert.match(stdout, /^tests by name: vitest found; noback init --tests-by-name adds tests-vitest, which runs code of the change on every check \(see the README\)$/m);
});

test('NB-55 init: --tests-by-name writes a set read with the format of the runner, keeps the count of tests, and says what it costs', posixOnly, () => {
  const repo = vitestProject();
  const { status, stdout, stderr } = cli(repo, ['init', '--tests-by-name']);
  assert.equal(status, 0, stdout + stderr);
  const ratchets = read(repo, 'noback.json').ratchets;
  assert.deepEqual(ratchets['tests-vitest'], {
    type: 'set', better: 'higher', run: 'npx --no-install vitest list --json', format: 'vitest-list', timeout: 900,
    why: 'A test may be added, never removed or renamed without a decision.',
  });
  assert.ok(ratchets.tests, 'the count of tests stays: it runs no code of the change');
  assert.deepEqual(read(repo, 'noback.lock.json').ratchets['tests-vitest'], ['src/a.test.ts > adds']);
  assert.match(stdout, COST);
  assert.equal(cli(repo, ['check']).status, 0);
});

test('NB-55 init: --tests-by-name with no runner found is an error, and a runner that fails leaves no file behind', posixOnly, () => {
  const none = makeRepo({ 'src/a.js': 'export const a = 1;\n' });
  const refused = cli(none, ['init', '--tests-by-name']);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /--tests-by-name: no test runner found \(vitest, jest, pytest, go, cargo\)/);
  const broken = vitestProject('not json');
  const failed = cli(broken, ['init', '--tests-by-name']);
  assert.equal(failed.status, 2);
  assert.match(failed.stderr, /ratchet "tests-vitest": format vitest-list: the output is not the JSON of "vitest list --json"/);
  for (const file of ['noback.json', 'noback.lock.json', '.noback/approvers']) {
    assert.throws(() => readFileSync(join(broken, file)), /ENOENT/, file);
  }
});

test('NB-55 init: each runner is offered with its own command', () => {
  const cases = [
    [{ 'jest.config.js': 'module.exports = {};\n' }, 'jest'],
    [{ 'pytest.ini': '[pytest]\n', 'tests/test_a.py': 'def test_a():\n    assert True\n' }, 'pytest'],
    [{ 'go.mod': 'module example.com/a\n', 'a_test.go': 'package a\n' }, 'go'],
    [{ 'Cargo.toml': '[package]\nname = "a"\n', 'src/lib.rs': 'pub fn a() {}\n' }, 'cargo'],
  ];
  for (const [files, runner] of cases) {
    const repo = makeRepo({ 'README.txt': 'x\n', 'src/x.js': 'x\n', ...files });
    const { status, stdout } = cli(repo, ['init']);
    assert.equal(status, 0, stdout);
    assert.match(stdout, new RegExp(`^tests by name: ${runner} found; noback init --tests-by-name adds tests-${runner},`, 'm'), runner);
  }
});
