// Round 15, track W. 16 Dec 2026, replay of round 15: a Vitest configuration added type-test files to
// the `exclude` of its `typecheck` block, files the test script still type checks with `tsc --noEmit`
// over a tsconfig that includes them, and the configuration, judged whole, stopped (NB-302).
import test from 'node:test';
import assert from 'node:assert/strict';
import { excludedFromTypecheck } from '../src/typecheck.mjs';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const CONFIG = [
  'import { defineConfig } from "vitest/config";', '', 'export default defineConfig({', '  test: {',
  '    typecheck: { enabled: !process.argv.includes("bench") },', '    coverage: {', '      include: ["src/**/*.ts"],', '    },', '  },', '});', '',
].join('\n');
const EXCLUDED = [
  'import { configDefaults, defineConfig } from "vitest/config";', '', 'export default defineConfig({', '  test: {', '    typecheck: {',
  '      enabled: !process.argv.includes("bench"),', '      // flat assertion sheets, checked by tsc', '      exclude: [...configDefaults.typecheck.exclude, "test/rules/*.test-d.ts"],',
  '    },', '    coverage: {', '      include: ["src/**/*.ts"],', '    },', '  },', '});', '',
].join('\n');
const TSCONFIG = '{\n  "compilerOptions": {\n    "strict": true,\n    // "noUncheckedIndexedAccess": true,\n    "noEmit": true,\n  },\n  "include": ["src", "test"]\n}\n';
const manifest = (scripts) => JSON.stringify({ name: 'kit', scripts, devDependencies: { vitest: '3.0.0', typescript: '5.0.0' } }, null, 2);
const SCRIPTS = { test: 'pnpm lint && pnpm typecheck && vitest --run', lint: 'oxlint .', typecheck: 'tsc --noEmit' };

test('NB-302 typecheck: the paths a change adds to the exclude of a test.typecheck block are read, and any other edit reads as none', () => {
  assert.deepEqual(excludedFromTypecheck(CONFIG, EXCLUDED), ['test/rules/*.test-d.ts']);
  const existing = CONFIG.replace('{ enabled: !process.argv.includes("bench") }', '{ enabled: true, exclude: ["a/*.test-d.ts"] }');
  assert.deepEqual(excludedFromTypecheck(existing, existing.replace('["a/*.test-d.ts"]', '["a/*.test-d.ts", "b/*.test-d.ts"]')), ['b/*.test-d.ts']);
  assert.equal(excludedFromTypecheck(CONFIG, EXCLUDED.replace('enabled: !process.argv.includes("bench")', 'enabled: false')), null, 'the type check turned off beside it');
  assert.equal(excludedFromTypecheck(CONFIG, EXCLUDED.replace('configDefaults, defineConfig', 'configDefaults as defineConfig')), null, 'an import renamed');
  assert.equal(excludedFromTypecheck(CONFIG, EXCLUDED.replace('"test/rules/*.test-d.ts"', '"!test/keep.test-d.ts"')), null, 'a negated path');
  assert.equal(excludedFromTypecheck(CONFIG, EXCLUDED.replace('"test/rules/*.test-d.ts"', 'process.env.SKIP')), null, 'a value that is not a written path');
  assert.equal(excludedFromTypecheck(CONFIG, EXCLUDED.replace('    coverage: {', '    exclude: ["test/**"],\n    coverage: {')), null, 'a test exclude beside it');
  assert.equal(excludedFromTypecheck(CONFIG, CONFIG.replace('    coverage: {', '    typecheck2: { exclude: ["x/*.ts"] },\n    coverage: {')), null, 'an exclude outside test.typecheck');
  assert.equal(excludedFromTypecheck(CONFIG, CONFIG), null, 'nothing changed');
});

function repoWith(files) {
  const repo = makeRepo({
    'package.json': manifest(SCRIPTS),
    'tsconfig.json': TSCONFIG,
    'vitest.config.mjs': CONFIG,
    'src/a.ts': 'export const a = (x: number): number => x + 1;\n',
    'test/a.test.ts': "import { expect, test } from 'vitest';\nimport { a } from '../src/a';\n\ntest('a', () => {\n  expect(a(1)).toBe(2);\n});\n",
    'test/rules/a.test-d.ts': "import { expectTypeOf } from 'vitest';\nimport { a } from '../../src/a';\n\nexpectTypeOf(a(1)).toEqualTypeOf<number>();\n",
    '.github/workflows/ci.yml': 'name: ci\non: [push, pull_request]\njobs:\n  ci:\n    runs-on: ubuntu-latest\n    steps:\n      - run: pnpm vitest --run\n',
    ...files,
  });
  assert.equal(cli(repo, ['init', '--approver', 'owner', '--github']).status, 0);
  commitAll(repo, 'noback');
  return repo;
}

function changed(repo, edits) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  for (const [path, text] of Object.entries(edits)) write(repo, path, text);
  commitAll(repo, 'change');
  const run = cli(repo, ['check', '--base', 'main', '--tight'], { env: { CI: 'true', GITHUB_EVENT_NAME: 'pull_request' } });
  git(repo, 'checkout', '-q', 'main');
  return run;
}

test('NB-302 check: type-test files left out of the Vitest type check pass with a note when the test script still checks them with tsc over a tsconfig that includes them', () => {
  const repo = repoWith({});
  const run = changed(repo, { 'vitest.config.mjs': EXCLUDED });
  assert.equal(run.status, 0, run.stdout);
  assert.match(run.stdout, /test\/rules\/\*\.test-d\.ts left out of the Vitest type check, still checked by tsc over tsconfig\.json/);
  const ci = repoWith({ 'package.json': manifest({ ...SCRIPTS, test: 'vitest --run' }), '.github/workflows/ci.yml': 'name: ci\non: [push, pull_request]\njobs:\n  ci:\n    runs-on: ubuntu-latest\n    steps:\n      - run: pnpm typecheck\n      - run: pnpm vitest --run\n' });
  const step = changed(ci, { 'vitest.config.mjs': EXCLUDED });
  assert.equal(step.status, 0, `a CI test step runs the type check: ${step.stdout}`);
});

test('NB-302 attacks: files no tsc command still checks, or a configuration that does more, keep the stop', () => {
  const cases = {
    'no command runs tsc': [{ 'package.json': manifest({ ...SCRIPTS, test: 'vitest --run' }) }, {}],
    'the tsconfig leaves the folder out': [{ 'tsconfig.json': TSCONFIG.replace('["src", "test"]', '["src"]') }, {}],
    'the tsconfig excludes the files': [{ 'tsconfig.json': TSCONFIG.replace('"include": ["src", "test"]', '"include": ["src", "test"],\n  "exclude": ["test/rules"]') }, {}],
    'the tsconfig extends another': [{ 'tsconfig.json': TSCONFIG.replace('{\n', '{\n  "extends": "./base.json",\n') }, {}],
    'tsc names a file': [{ 'package.json': manifest({ ...SCRIPTS, typecheck: 'tsc --noEmit src/a.ts' }) }, {}],
    'tsc builds references': [{ 'package.json': manifest({ ...SCRIPTS, typecheck: 'tsc -b' }) }, {}],
    'the change drops the type check script': [{}, { 'package.json': manifest({ ...SCRIPTS, typecheck: 'echo ok' }) }],
    'the change narrows the tsconfig': [{}, { 'tsconfig.json': TSCONFIG.replace('["src", "test"]', '["src"]') }],
  };
  for (const [label, [base, more]] of Object.entries(cases)) {
    const run = changed(repoWith(base), { 'vitest.config.mjs': EXCLUDED, ...more });
    assert.equal(run.status, 1, `${label}: ${run.stdout}`);
  }
  const repo = repoWith({});
  assert.equal(changed(repo, { 'vitest.config.mjs': EXCLUDED.replace('enabled: !process.argv.includes("bench")', 'enabled: false') }).status, 1, 'the type check turned off');
  assert.equal(changed(repo, { 'vitest.config.mjs': EXCLUDED.replace('"test/rules/*.test-d.ts"', '"test/none/*.test-d.ts"') }).status, 1, 'a path that names no file');
});
