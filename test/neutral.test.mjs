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
  const repo = judged({ 'tsconfig.json': tsconfig((c) => c), 'src/a.ts': 'export const a = 1;\n', 'src/legacy/old.ts': 'export const old = 1;\n', 'stubs/a.d.ts': "declare module './src/a';\n" }, ['tsconfig.json']);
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
  const withPlugin = { 'vite.config.ts': VITE_FN.replace('plugins: [a()]', 'plugins: [\n    a(),\n    b({ compiler: true }),\n  ]') };
  // Round 14, track O: in a package with tests Vitest reads this file, and a plugin can rewrite the code
  // under test, so a plugin added takes a record in this mode (an approval in mode review, NB-194). In a
  // package with no tests it passes with the note, as before.
  const plugin = after(repo, withPlugin);
  assert.equal(plugin.run.status, 1, plugin.run.stdout);
  assert.ok(plugin.report.loosenings.some((item) => item.key === 'judge:vite.config.ts' && /plugins changed in a Vite configuration that Vitest reads/.test(item.message)), plugin.run.stdout);
  const untested = after(judged({ 'vite.config.ts': VITE_FN, 'src/a.ts': 'export {};\n' }, ['vite.config.ts']), withPlugin);
  assert.equal(untested.run.status, 0, untested.run.stdout);
  assert.ok(notes(untested).includes('test and lint settings unchanged, no record needed: vite.config.ts'), notes(untested).join('\n'));
  const branch = after(repo, { 'vite.config.ts': "import { defineConfig } from 'vite';\nexport default defineConfig(({ mode }) => {\n  if (mode === 'test') return { test: { include: [] } };\n  return { plugins: [a()], test: { include: ['src/**/*.test.ts'] } };\n});\n" });
  assert.equal(branch.run.status, 1, branch.run.stdout);
  assert.ok(loose(branch).some((item) => item.startsWith('judge:vite.config.ts')), loose(branch).join('\n'));
});

const PACKAGE_TS = `${JSON.stringify({ compilerOptions: { strict: true }, include: ['src'] }, null, 2)}\n`;
const PACKAGE_FILES = {
  'tsconfig.json': `${JSON.stringify({ compilerOptions: { strict: true } }, null, 2)}\n`,
  'packages/a/package.json': '{ "name": "a" }\n',
  'packages/a/tsconfig.json': PACKAGE_TS,
  'packages/a/src/index.ts': 'export const a = 1;\n',
  'packages/a/src/a.test.ts': "import { a } from './index';\nexport const t = a;\n",
  'packages/b/package.json': '{ "name": "b" }\n',
  'packages/b/src/b.ts': 'export const b = 1;\n',
};

test('NB-152 judge: a configuration deleted with every tracked file of its package passes with a note, and so does the judge glob that named it alone', () => {
  const literal = judged(PACKAGE_FILES, ['tsconfig.json', 'packages/a/tsconfig.json']);
  const gone = after(literal, { 'noback.json': config({ n }, { judge: ['tsconfig.json'] }) }, ['packages/a']);
  assert.equal(gone.run.status, 0, gone.run.stdout);
  assert.ok(notes(gone).includes('deleted with packages/a, every tracked file of which the change deletes, no record needed: packages/a/tsconfig.json'), notes(gone).join('\n'));
  assert.ok(notes(gone).includes('removed from the judge globs with the files they named, deleted with their package or moved inline: packages/a/tsconfig.json'), notes(gone).join('\n'));
  const pattern = judged({ ...PACKAGE_FILES, 'packages/a/test/tsconfig.json': PACKAGE_TS }, ['**/tsconfig.json']);
  const nested = after(pattern, {}, ['packages/a']);
  assert.equal(nested.run.status, 0, nested.run.stdout);
  assert.ok(notes(nested).includes('deleted with packages/a, every tracked file of which the change deletes, no record needed: packages/a/test/tsconfig.json'), notes(nested).join('\n'));
});

test('NB-152 judge: a package deleted but one file, a folder with no manifest or no code, a dot folder, a tsconfig that reached out, and a pattern removed from the judge stay loosenings', () => {
  const cases = [
    { files: PACKAGE_FILES, judge: ['tsconfig.json', 'packages/a/tsconfig.json'], removed: ['packages/a/package.json', 'packages/a/tsconfig.json', 'packages/a/src/index.ts'], key: 'judge:packages/a/tsconfig.json' },
    { files: { ...PACKAGE_FILES, 'checks/tsconfig.json': PACKAGE_TS, 'checks/src/a.ts': 'export {};\n' }, judge: ['tsconfig.json', 'checks/tsconfig.json'], removed: ['checks'], key: 'judge:checks/tsconfig.json' },
    { files: { ...PACKAGE_FILES, 'tools/cfg/package.json': '{}\n', 'tools/cfg/vitest.config.ts': 'export default {};\n', 'tools/cfg/tsconfig.json': PACKAGE_TS }, judge: ['tsconfig.json', '**/vitest.config.ts', 'tools/cfg/tsconfig.json'], removed: ['tools/cfg/package.json', 'tools/cfg/tsconfig.json'], key: 'judge:tools/cfg/tsconfig.json' },
    { files: { ...PACKAGE_FILES, '.config/package.json': '{}\n', '.config/index.js': 'export {};\n', '.config/tsconfig.json': PACKAGE_TS }, judge: ['tsconfig.json', '.config/tsconfig.json'], removed: ['.config'], key: 'judge:.config/tsconfig.json' },
    { files: { ...PACKAGE_FILES, 'packages/a/tsconfig.json': `${JSON.stringify({ compilerOptions: { strict: true }, include: ['src', '../b/src'] })}\n` }, judge: ['tsconfig.json', 'packages/a/tsconfig.json'], removed: ['packages/a'], key: 'judge:packages/a/tsconfig.json' },
  ];
  for (const { files, judge, removed, key } of cases) {
    const repo = judged(files, judge);
    const kept = judge.filter((glob) => !removed.some((path) => glob === path || glob.startsWith(`${path}/`)));
    const found = after(repo, { 'noback.json': config({ n }, { judge: kept }) }, removed);
    assert.equal(found.run.status, 1, `${key}\n${found.run.stdout}`);
    assert.ok(loose(found).some((item) => item.startsWith(key)), `${key}\n${loose(found).join('\n')}`);
  }
  const repo = judged(PACKAGE_FILES, ['tsconfig.json', 'packages/a/*.json']);
  const found = after(repo, { 'noback.json': config({ n }, { judge: ['tsconfig.json'] }) }, ['packages/a']);
  assert.equal(found.run.status, 1, found.run.stdout);
  assert.ok(loose(found).some((item) => item === 'judge: removed from the judge globs: packages/a/*.json'), loose(found).join('\n'));
});

// The data of the JSON file and of the block moved inline, without its `$schema`, which is no setting.
const LINT_JSON = { $schema: './node_modules/oxlint/configuration_schema.json', plugins: ['typescript'], rules: { eqeqeq: 'error', 'no-console': ['warn', { allow: ['error'] }] }, ignorePatterns: ['dist/'] };
const VITE_IMPORT = "import { defineConfig } from 'vite-plus';\nimport lintConfig from './.oxlintrc.json' with { type: 'json' };\nexport default defineConfig({\n  lint: lintConfig,\n  test: { include: ['src/**/*.test.ts'] },\n});\n";
const inline = (lint) => `import { defineConfig } from 'vite-plus';\nexport default defineConfig({\n  lint: ${JSON.stringify(lint, null, 2).replace(/"([a-zA-Z]+)":/g, '$1:').replaceAll('"', "'")},\n  test: { include: ['src/**/*.test.ts'] },\n});\n`;

test('NB-157 judge: a lint block moved from an imported JSON file into the vite.config with the same data passes with a note, and so does the JSON file deleted with it', () => {
  const repo = judged({ 'vite.config.ts': VITE_IMPORT, '.oxlintrc.json': `${JSON.stringify(LINT_JSON, null, 2)}\n`, 'src/a.test.ts': 'export {};\n' }, ['vite.config.ts', '.oxlintrc.json']);
  const data = Object.fromEntries(Object.entries(LINT_JSON).filter(([key]) => key !== '$schema'));
  const moved = after(repo, { 'vite.config.ts': inline(data), 'noback.json': config({ n }, { judge: ['vite.config.ts'] }) }, ['.oxlintrc.json']);
  assert.equal(moved.run.status, 0, moved.run.stdout);
  assert.ok(notes(moved).includes('test and lint settings read the same, no record needed: vite.config.ts: lint moved from .oxlintrc.json into the file'), notes(moved).join('\n'));
  assert.ok(notes(moved).includes('test and lint settings read the same, no record needed: .oxlintrc.json: lint moved into vite.config.ts with the same data'), notes(moved).join('\n'));
  assert.ok(notes(moved).includes('removed from the judge globs with the files they named, deleted with their package or moved inline: .oxlintrc.json'), notes(moved).join('\n'));
});

test('NB-157 judge: a lint block moved inline with a rule turned off, with the test block changed beside it, or with an escape in a string stays a loosening, for both files', () => {
  const repo = judged({ 'vite.config.ts': VITE_IMPORT, '.oxlintrc.json': `${JSON.stringify(LINT_JSON, null, 2)}\n`, 'src/a.test.ts': 'export {};\n' }, ['vite.config.ts', '.oxlintrc.json']);
  const data = Object.fromEntries(Object.entries(LINT_JSON).filter(([key]) => key !== '$schema'));
  for (const text of [
    inline({ ...data, rules: { ...data.rules, eqeqeq: 'off' } }),
    inline({ ...data, ignorePatterns: ['dist/', 'src/'] }),
    inline(data).replace("include: ['src/**/*.test.ts']", "include: ['src/**/*.test.ts'], passWithNoTests: true"),
    inline(data).replace("'dist/'", "'dis\\u0074/'"),
  ]) {
    const found = after(repo, { 'vite.config.ts': text, 'noback.json': config({ n }, { judge: ['vite.config.ts'] }) }, ['.oxlintrc.json']);
    assert.equal(found.run.status, 1, `${text}\n${found.run.stdout}`);
    const keys = loose(found).map((item) => item.split(':')[0] + ':' + item.split(':')[1]);
    assert.ok(keys.includes('judge:vite.config.ts') && keys.includes('judge:.oxlintrc.json'), loose(found).join('\n'));
    assert.ok(loose(found).includes('judge: removed from the judge globs: .oxlintrc.json'), loose(found).join('\n'));
  }
});

test('NB-154 check: a workflow step that runs a package script whose text runs a test runner is a test step, whatever the name of the script', () => {
  const workflow = 'on: [pull_request]\njobs:\n  verify:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm run verify\n';
  const repo = judged({
    'package.json': '{ "scripts": { "verify": "vitest run", "build": "node build.mjs" } }\n',
    '.github/workflows/verify.yml': workflow,
    '.github/workflows/build.yml': workflow.replace('npm run verify', 'npm run build'),
  }, [{ glob: '.github/workflows/*.yml', sections: ['test-steps'] }, { glob: 'package.json', sections: ['scripts.test'] }]);
  const escaped = after(repo, { '.github/workflows/verify.yml': workflow.replace('npm run verify', 'npm run verify || true') });
  assert.equal(escaped.run.status, 1, escaped.run.stdout);
  assert.ok(loose(escaped).some((item) => item.startsWith('judge:.github/workflows/verify.yml') && item.includes('made to pass whatever happens')), loose(escaped).join('\n'));
  const script = after(repo, { 'package.json': '{ "scripts": { "verify": "vitest run || true", "build": "node build.mjs" } }\n' });
  assert.equal(script.run.status, 1, script.run.stdout);
  const build = after(repo, { '.github/workflows/build.yml': workflow.replace('npm run verify', 'npm run build || true') });
  assert.equal(build.run.status, 0, build.run.stdout);
});
