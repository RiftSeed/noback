// Round 10, track J. 16 Dec 2026, the engineering lead ran `init` in a JavaScript project with a
// vite.config, a Python project and a Go module: "it offers an empty expect-error ratchet where there is
// no TypeScript, says no configuration was found next to a vite.config it judges, and says nothing of
// what it reads in my language".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, makeRepo } from './helpers.mjs';

const read = (repo, path) => JSON.parse(readFileSync(join(repo, path), 'utf8'));

function init(files) {
  const repo = makeRepo(files);
  const made = cli(repo, ['init', '--record']);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  return { repo, out: made.stdout };
}

const JS_TEST = "import { it, expect } from 'vitest';\nit('a', () => {\n  expect(1).toBe(1);\n});\n";

test('NB-128 init: without a TypeScript file no expect-error ratchet is written, and a @ts-expect-error is counted by suppressions', () => {
  const { repo, out } = init({ 'src/a.js': '// @ts-expect-error checked by checkJs\nexport const a = b;\n', 'src/a.test.js': JS_TEST });
  const config = read(repo, 'noback.json');
  assert.equal(config.ratchets['expect-error'], undefined);
  assert.deepEqual(read(repo, 'noback.lock.json').ratchets.suppressions, { 'src/a.js': 1 });
  assert.doesNotMatch(out, /expect-error/);
  assert.match(out, /^These five stop a silenced warning, a test switched off or marked only, a test removed and an assertion deleted\.$/m);
  const python = init({ 'src/a.py': 'A = 1\n', 'tests/test_a.py': 'def test_a():\n    assert True\n' });
  assert.equal(read(python.repo, 'noback.json').ratchets['expect-error'], undefined);
  const typed = init({ 'src/a.ts': 'export const a: number = 1;\n', 'src/a.test.ts': JS_TEST });
  assert.ok(read(typed.repo, 'noback.json').ratchets['expect-error']);
  assert.match(typed.out, /^These six stop a silenced warning \(a @ts-expect-error only outside the tests\)/m);
});

test('NB-129 init: names, for each language found, in one line what the starter reads there', () => {
  const { out } = init({
    'src/a.ts': 'export const a = 1;\n', 'src/a.test.ts': JS_TEST,
    'pkg/m.py': 'A = 1\n', 'tests/test_m.py': 'def test_m():\n    assert True\n',
    'go.mod': 'module x\n\ngo 1.22\n', 'a_test.go': 'package x\n\nimport "testing"\n\nfunc TestA(t *testing.T) {\n\tt.Fail()\n}\n',
  });
  const lines = out.split('\n');
  for (const language of ['JavaScript and TypeScript', 'Python', 'Go']) {
    assert.equal(lines.filter((line) => line.startsWith(`  ${language}: `)).length, 1, `${language} in\n${out}`);
  }
  assert.ok(!lines.some((line) => line.startsWith('  Rust: ')), out);
  const go = init({ 'go.mod': 'module x\n\ngo 1.22\n', 'a.go': 'package x\n', 'a_test.go': 'package x\n\nimport "testing"\n\nfunc TestA(t *testing.T) {\n\tt.Fail()\n}\n' });
  assert.match(go.out, /^ {2}Go: .*t\.Skip/m);
  assert.doesNotMatch(go.out, /JavaScript|Python/);
});

test('NB-130 init: a vite.config that Vitest reads is named as judged by its test and lint settings, with or without a test section', () => {
  const plain = init({
    'package.json': '{"name":"a","devDependencies":{"vitest":"^3.0.0"}}\n',
    'vite.config.ts': "import { defineConfig } from 'vite';\nexport default defineConfig({ plugins: [] });\n",
    'src/a.js': 'export const a = 1;\n', 'src/a.test.js': JS_TEST,
  });
  assert.doesNotMatch(plain.out, /no configuration of a linter/);
  assert.match(plain.out, /^ {2}vite\.config\.ts {3}read by Vitest: a change to its test or lint settings needs a record, one to its aliases, plugins, define or transforms an approval \(a record outside mode review\), any other change passes with a note$/m);
  const withTest = init({
    'package.json': '{"name":"a","devDependencies":{"vitest":"^3.0.0"}}\n',
    'vite.config.ts': "export default {\n  test: { include: ['src/**/*.test.js'] },\n};\n",
    'src/a.js': 'export const a = 1;\n', 'src/a.test.js': JS_TEST,
  });
  assert.doesNotMatch(withTest.out, /version bump included/);
  assert.match(withTest.out, /^ {2}vite\.config\.ts {3}read by Vitest: a change to its test or lint settings needs a record, one to its aliases, plugins, define or transforms an approval \(a record outside mode review\), any other change passes with a note$/m);
});
