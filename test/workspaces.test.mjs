// Round 10, track I. 16 Dec 2026, a new evaluator who adopted Noback in a Go and pnpm monorepo: a
// configuration copied into a new workspace package needed a record, while the workspace files that
// say which packages exist (`pnpm-workspace.yaml`, `go.work`, the `workspaces` of package.json) were not
// judged at all; a stricter golangci-lint file and an eslint rule raised from "off" needed a record.
// The engineering lead had asked the same for a Vitest configuration added in a new package.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const read = (repo, path) => readFileSync(join(repo, path), 'utf8');
function adopted(files, args = ['--approver', 'alice', '--github']) {
  const repo = makeRepo(files);
  const made = cli(repo, ['init', ...args]);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  commitAll(repo, 'hold quality with noback');
  return { repo, stdout: made.stdout };
}
function changed(repo, edits, removed = []) {
  git(repo, 'checkout', '-q', '-f', '-B', 'change', 'main');
  for (const [path, text] of Object.entries(edits)) write(repo, path, text);
  for (const path of removed) git(repo, 'rm', '-q', path);
  commitAll(repo, 'the change');
  const run = cli(repo, ['check', '--base', 'main', '--tight', '--json'], { env: { CI: 'true', GITHUB_EVENT_NAME: 'pull_request' } });
  return { run, report: run.status === 2 ? null : JSON.parse(run.stdout) };
}
const stops = ({ report }) => report.loosenings.filter((item) => !item.covered).map((item) => item.key);
const notesOf = ({ report }) => report.judge_changes.map((item) => item.message);
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

const MONOREPO = {
  'package.json': json({ name: 'root', private: true, workspaces: ['packages/*'], scripts: { test: 'vitest run' }, devDependencies: { vitest: '^3.2.0', typescript: '^5.6.0', eslint: '^9.0.0' } }),
  'pnpm-workspace.yaml': "packages:\n  - 'packages/*'\n  - 'tools/*'\n",
  'tsconfig.base.json': '{ "compilerOptions": { "strict": true } }\n',
  'packages/a/package.json': json({ name: 'a', scripts: { test: 'vitest run' } }),
  'packages/a/tsconfig.json': '{ "extends": "../../tsconfig.base.json", "compilerOptions": { "skipLibCheck": true, "outDir": "dist" }, "include": ["src"] }\n',
  'packages/a/eslint.config.js': "export default [{ rules: { 'no-console': 'off', 'no-debugger': 'error' } }];\n",
  'packages/a/vitest.config.ts': "import { defineConfig } from 'vitest/config';\nimport tsconfigPaths from 'vite-tsconfig-paths';\nexport default defineConfig({ plugins: [tsconfigPaths()], test: { include: ['src/**/*.test.ts'] } });\n",
  'packages/a/src/a.ts': 'export const a = 1;\n',
  'packages/a/src/a.test.ts': "import { a } from './a';\n",
  'go.work': 'go 1.22\n\nuse (\n\t./svc/a\n\t./svc/b\n)\n',
  'svc/a/go.mod': 'module example.com/a\n\ngo 1.22\n',
  'svc/b/go.mod': 'module example.com/b\n\ngo 1.22\n',
  '.golangci.yml': 'linters:\n  enable:\n    - errcheck\n    - govet\nissues:\n  exclude-dirs:\n    - gen\n',
};

const NEUTRAL = "import { defineConfig } from 'vitest/config';\nexport default defineConfig({\n  test: {\n    include: ['src/**/*.test.ts'],\n    environment: 'node',\n    globals: true,\n    setupFiles: ['./setup.ts'],\n    coverage: { provider: 'v8', reporter: ['text'] },\n  },\n});\n";

test('NB-116 new package: an added Vitest or Vite configuration whose test block is a neutral literal passes with a note; one that turns a thing off, or in an old directory, stops', () => {
  const { repo } = adopted(MONOREPO);
  const fresh = changed(repo, { 'packages/c/vitest.config.ts': NEUTRAL, 'packages/c/setup.ts': 'export {};\n', 'packages/c/src/c.ts': 'export const c = 1;\n' });
  assert.equal(fresh.run.status, 0, fresh.run.stdout);
  assert.ok(notesOf(fresh).some((text) => text.startsWith('added, no record needed: packages/c/vitest.config.ts: in a directory new in this change, its test settings turn nothing off')), notesOf(fresh).join('\n'));
  const vite = changed(repo, { 'packages/d/vite.config.ts': "export default { build: { outDir: 'dist' }, test: { include: ['src/**/*.test.ts'], environment: 'jsdom' } };\n" });
  assert.equal(vite.run.status, 0, vite.run.stdout);
  for (const [name, text] of [
    ['a setup file that is not there', NEUTRAL],
    ['no test included', NEUTRAL.replace("include: ['src/**/*.test.ts']", 'include: []')],
    ['a run with no test passes', NEUTRAL.replace("environment: 'node',", "environment: 'node',\n    passWithNoTests: true,")],
    ['an alias', NEUTRAL.replace('  test: {', "  resolve: { alias: { x: './stub.ts' } },\n  test: {")],
    ['coverage turned off', NEUTRAL.replace("provider: 'v8'", 'enabled: false')],
  ]) {
    const outcome = changed(repo, { 'packages/c/vitest.config.ts': text, 'packages/c/src/c.ts': 'export const c = 1;\n', ...(name === 'a setup file that is not there' ? {} : { 'packages/c/setup.ts': 'export {};\n' }) });
    assert.equal(outcome.run.status, 1, `${name}: ${outcome.run.stdout}`);
    assert.deepEqual(stops(outcome), ['judge:packages/c/vitest.config.ts'], name);
  }
  const old = changed(repo, { 'packages/a/vitest.workspace.ts': "export default ['src'];\n" });
  assert.equal(old.run.status, 1, old.run.stdout);
});

test('NB-116 new package: a tsconfig, eslint or Vitest configuration copied from a sibling package the base judges passes, also made stricter; one that turns a thing off against it stops', () => {
  const { repo } = adopted(MONOREPO);
  const copied = changed(repo, {
    'packages/c/tsconfig.json': read(repo, 'packages/a/tsconfig.json'),
    'packages/c/eslint.config.js': read(repo, 'packages/a/eslint.config.js').replace("'no-console': 'off'", "'no-console': 'warn'"),
    'packages/c/vitest.config.ts': read(repo, 'packages/a/vitest.config.ts'),
    'packages/c/src/c.ts': 'export const c = 1;\n',
  });
  assert.equal(copied.run.status, 0, copied.run.stdout);
  for (const path of ['packages/c/tsconfig.json', 'packages/c/eslint.config.js', 'packages/c/vitest.config.ts']) {
    assert.ok(notesOf(copied).some((text) => text.startsWith(`added, no record needed: ${path}: copied from packages/a/`)), `${path}\n${notesOf(copied).join('\n')}`);
  }
  const looser = changed(repo, { 'packages/c/tsconfig.json': read(repo, 'packages/a/tsconfig.json').replace('"skipLibCheck": true', '"skipLibCheck": true, "strict": false'), 'packages/c/src/c.ts': 'export const c = 1;\n' });
  assert.equal(looser.run.status, 1, looser.run.stdout);
  const offed = changed(repo, { 'packages/c/eslint.config.js': read(repo, 'packages/a/eslint.config.js').replace("'no-debugger': 'error'", "'no-debugger': 'off'"), 'packages/c/src/c.ts': 'export const c = 1;\n' });
  assert.equal(offed.run.status, 1, offed.run.stdout);
});

test('NB-119 stricter: a golangci-lint file with a linter enabled and an eslint rule raised from off pass with a note; the other way stops', () => {
  const { repo } = adopted(MONOREPO);
  const more = changed(repo, { '.golangci.yml': read(repo, '.golangci.yml').replace('    - govet\n', '    - govet\n    - staticcheck\n') });
  assert.equal(more.run.status, 0, more.run.stdout);
  assert.ok(notesOf(more).some((text) => /^made stricter, no record needed: \.golangci\.yml: linters\.enable/.test(text)), notesOf(more).join('\n'));
  const raised = changed(repo, { 'packages/a/eslint.config.js': read(repo, 'packages/a/eslint.config.js').replace("'no-console': 'off'", "'no-console': 'error'") });
  assert.equal(raised.run.status, 0, raised.run.stdout);
  assert.ok(notesOf(raised).some((text) => text.startsWith("made stricter, no record needed: packages/a/eslint.config.js: 'no-console' 'off' → 'error'")), notesOf(raised).join('\n'));
  for (const [path, from, to] of [
    ['.golangci.yml', '    - errcheck\n', ''], ['.golangci.yml', '    - gen\n', '    - gen\n    - internal\n'],
    ['packages/a/eslint.config.js', "'no-debugger': 'error'", "'no-debugger': 'warn'"],
  ]) {
    const outcome = changed(repo, { [path]: read(repo, path).replace(from, to) });
    assert.equal(outcome.run.status, 1, `${path} ${to}: ${outcome.run.stdout}`);
  }
});

test('NB-119 workspaces: init judges pnpm-workspace.yaml, go.work and the workspaces of package.json; a package left out stops, one added passes', () => {
  const { repo, stdout } = adopted(MONOREPO);
  const judge = JSON.parse(read(repo, 'noback.json')).judge;
  assert.ok(judge.some((entry) => entry.glob === 'pnpm-workspace.yaml' && entry.sections?.includes('packages')), stdout);
  assert.ok(judge.includes('go.work'), stdout);
  assert.ok(judge.some((entry) => entry.glob === 'package.json' && entry.sections?.includes('workspaces')), stdout);
  const manifest = read(repo, 'package.json');
  for (const [path, text] of [
    ['pnpm-workspace.yaml', "packages:\n  - 'packages/*'\n  - 'tools/*'\n  - '!packages/a'\n"],
    ['pnpm-workspace.yaml', "packages:\n  - 'packages/*'\n"],
    ['go.work', 'go 1.22\n\nuse (\n\t./svc/a\n)\n'],
    ['package.json', manifest.replace('"packages/*"', '"packages/a"')],
  ]) {
    const outcome = changed(repo, { [path]: text });
    assert.equal(outcome.run.status, 1, `${path}: ${outcome.run.stdout}`);
    assert.deepEqual(stops(outcome), [`judge:${path}`], path);
  }
  const grown = changed(repo, {
    'pnpm-workspace.yaml': "packages:\n  - 'packages/*'\n  - 'tools/*'\n  - 'apps/*'\n",
    'go.work': 'go 1.23\n\nuse (\n\t./svc/a\n\t./svc/b\n\t./svc/c\n)\n',
    'svc/c/go.mod': 'module example.com/c\n\ngo 1.22\n',
    'package.json': manifest.replace('"packages/*"', '"packages/*", "apps/*"'),
  });
  assert.equal(grown.run.status, 0, grown.run.stdout);
});
