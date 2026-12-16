// Round 11, track L. 16 Dec 2026, the replay of round 10 sorted every stop by hand: lint configurations
// that only added checks, tsconfig options that decide how files are emitted or found, and
// configurations deleted with the directory they governed stopped as loosenings. Each passes with a
// note now, and each careless form of the rule, which would let a check go, still stops.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stricterNotes } from '../src/stricter.mjs';
import { testPart } from '../src/testblock.mjs';
import { cli, commitAll, config, git, lockOf, makeRepo, ratchet, write } from './helpers.mjs';

const n = ratchet({ type: 'number', better: 'lower', run: 'node -e "console.log(1)"' });

function judged(files, judge) {
  return makeRepo({ ...files, 'noback.json': config({ n }, { judge }), 'noback.lock.json': lockOf({ n: 1 }) });
}

function after(repo, edits, removed = []) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  for (const [path, text] of Object.entries(edits)) write(repo, path, text);
  for (const path of removed) git(repo, 'rm', '-q', '-r', path);
  commitAll(repo, 'the change');
  const run = cli(repo, ['check', '--base', 'main', '--json']);
  return { run, report: run.status === 2 ? null : JSON.parse(run.stdout) };
}
const notes = ({ report }) => report.judge_changes.map((item) => item.message);
const loose = ({ report }) => report.loosenings.filter((item) => !item.covered).map((item) => `${item.key}: ${item.message}`);

const OXLINT = {
  $schema: './node_modules/oxlint/configuration_schema.json',
  plugins: ['typescript', 'unicorn'],
  categories: { correctness: 'off' },
  ignorePatterns: ['**/dist/**', '**/generated/**'],
  rules: { 'no-console': 'warn', eqeqeq: 'error' },
  overrides: [
    { files: ['**/*.ts'], rules: { 'no-restricted-imports': ['error', { paths: [{ name: 'lodash', message: 'no' }] }], 'typescript/no-explicit-any': 'error' } },
    { files: ['**/*.test.ts'], rules: { 'typescript/no-explicit-any': 'off' } },
  ],
};
const oxlint = (change) => `${JSON.stringify(change(structuredClone(OXLINT)), null, 2)}\n`;

test('NB-150 judge: an .oxlintrc.json that adds a rule at warn or error, a plugin with its rules, or an override that turns on a check passes with a note', () => {
  const repo = judged({ '.oxlintrc.json': oxlint((c) => c) }, ['.oxlintrc.json']);
  for (const change of [
    (c) => ({ ...c, rules: { ...c.rules, 'trpc/no-wait-for': 'error' } }),
    (c) => ({ ...c, rules: { ...c.rules, curly: ['warn', 'all'] } }),
    (c) => ({ ...c, rules: { ...c.rules, 'no-console': 'error' } }),
    (c) => ({ ...c, overrides: [c.overrides[0], c.overrides[1], { files: ['packages/**'], rules: { 'no-debugger': 'error' } }] }),
    (c) => ({ ...c, overrides: [{ ...c.overrides[0], rules: { ...c.overrides[0].rules, 'no-var': 'error' } }, c.overrides[1]] }),
    (c) => ({ ...c, plugins: [...c.plugins, 'vitest'], rules: { ...c.rules, 'vitest/no-hooks': 'error' }, overrides: [...c.overrides, { files: ['vitest.setup.ts'], rules: { 'vitest/no-hooks': 'off' } }] }),
    (c) => ({ ...c, ignorePatterns: ['**/dist/**'] }),
  ]) {
    const found = after(repo, { '.oxlintrc.json': oxlint(change) });
    assert.equal(found.run.status, 0, found.run.stdout);
    assert.ok(notes(found).some((note) => note.startsWith('made stricter, no record needed: .oxlintrc.json: ')), notes(found).join('\n'));
  }
});

test('NB-150 judge: an .oxlintrc.json that turns a rule off, lowers it, changes its options, widens ignorePatterns or turns a known rule off for test files stays a loosening', () => {
  const repo = judged({ '.oxlintrc.json': oxlint((c) => c) }, ['.oxlintrc.json']);
  for (const change of [
    (c) => ({ ...c, rules: { ...c.rules, eqeqeq: 'off' } }),
    (c) => ({ ...c, rules: { ...c.rules, eqeqeq: 'warn' } }),
    (c) => ({ ...c, rules: { 'no-console': 'warn' } }),
    (c) => ({ ...c, ignorePatterns: [...c.ignorePatterns, 'src/**'] }),
    (c) => ({ ...c, overrides: [{ ...c.overrides[0], rules: { ...c.overrides[0].rules, 'no-restricted-imports': ['error', {}] } }, c.overrides[1]] }),
    (c) => ({ ...c, overrides: [...c.overrides, { files: ['**/*.test.ts'], rules: { eqeqeq: 'off', 'no-debugger': 'error' } }] }),
    (c) => ({ ...c, overrides: [c.overrides[1]] }),
    (c) => ({ ...c, overrides: [c.overrides[1], c.overrides[0]] }),
    (c) => ({ ...c, categories: { correctness: 'warn' } }),
    (c) => ({ ...c, overrides: [...c.overrides, { files: ['src/**'], globals: { process: 'readonly' }, rules: { 'no-debugger': 'error' } }] }),
  ]) {
    const found = after(repo, { '.oxlintrc.json': oxlint(change) });
    assert.equal(found.run.status, 1, JSON.stringify(change(structuredClone(OXLINT))));
    assert.ok(loose(found).some((item) => item.startsWith('judge:.oxlintrc.json')), loose(found).join('\n'));
  }
  const options = after(repo, { '.oxlintrc.json': oxlint((c) => ({ ...c, overrides: [{ ...c.overrides[0], rules: { ...c.overrides[0].rules, 'no-restricted-imports': ['error', {}] } }, c.overrides[1]] })) });
  assert.ok(loose(options).some((item) => /no-restricted-imports: its options changed, which this version cannot tell from a check taken out/.test(item)), loose(options).join('\n'));
});

test('NB-150 judge: where a category or an extended configuration may hold a rule already, a rule added must be at error, and one turned off for some files stays a loosening', () => {
  const open = { ...OXLINT, categories: { correctness: 'error' } };
  assert.equal(stricterNotes('.oxlintrc.json', JSON.stringify(open), JSON.stringify({ ...open, rules: { ...open.rules, 'no-debugger': 'warn' } })), null);
  assert.ok(stricterNotes('.oxlintrc.json', JSON.stringify(open), JSON.stringify({ ...open, rules: { ...open.rules, 'no-debugger': 'error' } })) !== null);
  const off = { ...open, overrides: [...open.overrides, { files: ['setup.ts'], rules: { 'no-debugger': 'off' } }] };
  assert.equal(stricterNotes('.oxlintrc.json', JSON.stringify(open), JSON.stringify(off)), null);
  const { plugins, ...noPlugins } = OXLINT;
  assert.equal(stricterNotes('.oxlintrc.json', JSON.stringify(noPlugins), JSON.stringify({ ...noPlugins, plugins: ['vitest'] })), null, `no plugins list means the default ones: ${plugins.join(', ')}`);
});

const TSCONFIG = { compilerOptions: { strict: true, outDir: 'dist/types', types: ['vitest/globals'] }, include: ['src'], exclude: ['node_modules'] };
const tsconfig = (change) => `${JSON.stringify(change(structuredClone(TSCONFIG)), null, 2)}\n`;

test('NB-151 judge: a changed tsconfig that adds types, plugins, allowImportingTsExtensions, moves outDir or the build info, or grows include passes with a note', () => {
  const repo = judged({ 'tsconfig.json': tsconfig((c) => c), 'src/a.ts': 'export const a = 1;\n', 'test/a.test.ts': 'export {};\n' }, ['tsconfig.json']);
  for (const change of [
    (c) => ({ ...c, compilerOptions: { ...c.compilerOptions, types: ['node', 'vitest/globals'] } }),
    (c) => ({ ...c, compilerOptions: { ...c.compilerOptions, plugins: [{ name: 'next' }] } }),
    (c) => ({ ...c, compilerOptions: { ...c.compilerOptions, allowImportingTsExtensions: true } }),
    (c) => ({ ...c, compilerOptions: { ...c.compilerOptions, outDir: 'dist' } }),
    (c) => ({ ...c, compilerOptions: { ...c.compilerOptions, declarationDir: 'types', composite: true, incremental: true, tsBuildInfoFile: '.cache/tsbuildinfo' } }),
    (c) => ({ ...c, include: ['src', 'test', '.next/types/**/*.ts'] }),
  ]) {
    const found = after(repo, { 'tsconfig.json': tsconfig(change) });
    assert.equal(found.run.status, 0, found.run.stdout);
    assert.ok(notes(found).some((note) => note.startsWith('made stricter, no record needed: tsconfig.json: ')), notes(found).join('\n'));
  }
});

test('NB-151 judge: a changed tsconfig whose include grows while exclude grows, that takes in a declaration file, or that changes paths, baseUrl, rootDirs, allowJs, noCheck or a type left out stays a loosening', () => {
  const repo = judged({ 'tsconfig.json': tsconfig((c) => c), 'src/a.ts': 'export const a = 1;\n', 'stubs/a.d.ts': "declare module './src/a';\n" }, ['tsconfig.json']);
  for (const change of [
    (c) => ({ ...c, include: ['src', 'test'], exclude: ['node_modules', 'src/legacy'] }),
    (c) => ({ ...c, include: ['src', 'stubs'] }),
    (c) => ({ ...c, include: ['test'] }),
    (c) => ({ ...c, compilerOptions: { ...c.compilerOptions, paths: { '#a': ['./stubs/a.d.ts'] } } }),
    (c) => ({ ...c, compilerOptions: { ...c.compilerOptions, baseUrl: 'stubs' } }),
    (c) => ({ ...c, compilerOptions: { ...c.compilerOptions, rootDirs: ['src', 'stubs'] } }),
    (c) => ({ ...c, compilerOptions: { ...c.compilerOptions, allowJs: true } }),
    (c) => ({ ...c, compilerOptions: { ...c.compilerOptions, noCheck: true } }),
    (c) => ({ ...c, compilerOptions: { ...c.compilerOptions, types: [] } }),
    (c) => ({ ...c, compilerOptions: { ...c.compilerOptions, skipLibCheck: true, outDir: 'dist' } }),
  ]) {
    const found = after(repo, { 'tsconfig.json': tsconfig(change) });
    assert.equal(found.run.status, 1, JSON.stringify(change(structuredClone(TSCONFIG))));
    assert.ok(loose(found).some((item) => item.startsWith('judge:tsconfig.json')), loose(found).join('\n'));
  }
  const stub = after(repo, { 'tsconfig.json': tsconfig((c) => ({ ...c, include: ['src', 'stubs'] })) });
  assert.ok(loose(stub).some((item) => /include grows to take in a declaration file \(stubs\/a\.d\.ts\), which can stub a module/.test(item)), loose(stub).join('\n'));
});

const VITE_FN = "import { defineConfig } from 'vite';\nexport default defineConfig((env) => ({\n  plugins: [a()],\n  ssr: env.command === 'build' ? { noExternal: true } : {},\n  test: { include: ['src/**/*.test.ts'] },\n}));\n";

test('NB-155 vite: a configuration exported as a function that returns an object literal is read by the test block of that object', () => {
  const forms = [
    VITE_FN,
    VITE_FN.replace('(env) =>', 'env =>'),
    VITE_FN.replace('(env) =>', '({ command }) =>').replace('env.command', 'command'),
    VITE_FN.replace('(env) =>', 'async (env) =>'),
    "export default defineConfig(function (env) {\n  return { plugins: [a()], test: { include: ['src/**/*.test.ts'] } };\n});\n",
    "export default defineConfig((env) => {\n  return { plugins: [a()], test: { include: ['src/**/*.test.ts'] } };\n});\n",
  ];
  const want = { refs: [], blocks: ["test: { include : [ 'src/**/*.test.ts' ] }"] };
  for (const form of forms) assert.deepEqual(JSON.parse(testPart(form)), want, form);
  assert.equal(testPart(VITE_FN), testPart(VITE_FN.replace('plugins: [a()]', 'plugins: [a(), b({ compiler: true })]')));
  assert.notEqual(testPart(VITE_FN), testPart(VITE_FN.replace("test: { include: ['src/**/*.test.ts'] }", "test: { include: env.mode === 'ci' ? [] : ['src/**/*.test.ts'] }")));
  for (const unsure of [
    "export default defineConfig(({ mode }) => (mode === 'ci' ? { test: { include: [] } } : { test: { include: ['x'] } }));\n",
    "export default defineConfig(({ mode }) => {\n  if (mode === 'ci') return { test: { include: [] } };\n  return { test: { include: ['x'] } };\n});\n",
    "export default defineConfig((env) => {\n  const test = { include: [] };\n  return { test };\n});\n",
    "export default defineConfig((env) => ({ ...(env.mode === 'ci' ? {} : { test: { include: ['x'] } }) }));\n",
    "export default defineConfig((env) => ({ test: env.mode === 'ci' ? {} : { include: ['x'] } }));\n",
    "export default defineConfig((env) => base(env));\n",
    "export default defineConfig((env) => ({ test: { include: ['x'] } }).test);\n",
  ]) {
    assert.equal(testPart(unsure), null, unsure);
  }
});

test('NB-155 check: a build plugin added to a vite.config written as a function passes with a note; a branch on the mode that turns its tests off stays a loosening', () => {
  const repo = judged({ 'vite.config.ts': VITE_FN, 'src/a.test.ts': 'export {};\n' }, ['vite.config.ts']);
  const plugin = after(repo, { 'vite.config.ts': VITE_FN.replace('plugins: [a()]', 'plugins: [\n    a(),\n    b({ compiler: true }),\n  ]') });
  assert.equal(plugin.run.status, 0, plugin.run.stdout);
  assert.ok(notes(plugin).includes('test and lint settings unchanged, no record needed: vite.config.ts'), notes(plugin).join('\n'));
  const branch = after(repo, { 'vite.config.ts': "import { defineConfig } from 'vite';\nexport default defineConfig(({ mode }) => {\n  if (mode === 'test') return { test: { include: [] } };\n  return { plugins: [a()], test: { include: ['src/**/*.test.ts'] } };\n});\n" });
  assert.equal(branch.run.status, 1, branch.run.stdout);
  assert.ok(loose(branch).some((item) => item.startsWith('judge:vite.config.ts')), loose(branch).join('\n'));
});
