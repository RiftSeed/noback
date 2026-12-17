// Round 17, track A1. 17 Dec 2026, the replay of round 17 on six repositories Noback had never seen:
// compiler and test runner settings that decide no check (a target, a worker count, a path alias
// renamed), edits that only add files to a check, and a rule relaxed where the same change takes out its
// inline suppressions, each stopped as a loosening or cost a record. Each rule reads the configuration
// on both commits, and each careless form of it, which would let a check go, still stops. NB-365 to
// NB-377.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { addedNotes, stricterNotes } from '../src/stricter.mjs';
import { runnerChange } from '../src/runnerconfig.mjs';
import { chainedChecks } from '../src/chain.mjs';
import { flatEslint } from '../src/flatconfig.mjs';
import { scriptTokens } from '../src/comments.mjs';
import { neutralAdded } from '../src/testblock.mjs';
import { parseJsonc } from '../src/configdata.mjs';
import { approvedBy, cli, commitAll, git, makeRepo, write } from './helpers.mjs';

// The base and the change of a repository as maps of path to text, read the way the judge reads them.
function trees(base, change, renames = {}) {
  return {
    baseFile: (path) => (Object.hasOwn(base, path) ? { path, text: base[path] } : null),
    basePaths: () => Object.keys(base),
    workingPaths: () => Object.keys(change),
    workingFile: (path) => change[path] ?? null,
    judgedAtBase: (path) => /tsconfig/.test(path),
    isNewDirectory: (dir) => !Object.keys(base).some((path) => path.startsWith(`${dir}/`)),
    renames: { files: new Map(Object.entries(renames)), dirs: new Map() },
    why: [],
  };
}
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const ts = (path, base, change, renames) => {
  const context = trees(base, change, renames);
  return { notes: stricterNotes(path, base[path], change[path], null, context), why: context.why };
};

const SOURCES = { 'src/a.ts': 'export {};\n', 'src/b.ts': 'export {};\n', 'test/a.test.ts': 'export {};\n' };
const ROOT = { compilerOptions: { target: 'es2017', module: 'commonjs', lib: ['es2017', 'dom'], strict: true, esModuleInterop: true }, include: ['src', 'test'] };

test('NB-365 judge: in a changed tsconfig, options that decide emit, the standard library and resolution, verbatimModuleSyntax turned on, and a project reference added pass with a note', () => {
  const base = { 'tsconfig.json': json(ROOT), ...SOURCES };
  const moved = { ...ROOT, compilerOptions: { target: 'es2022', module: 'node16', moduleResolution: 'node16', lib: ['es2022'], strict: true, types: ['node'], verbatimModuleSyntax: true, declaration: true, rootDir: '.' }, references: [{ path: './test' }] };
  const found = ts('tsconfig.json', base, { ...base, 'tsconfig.json': json(moved) });
  assert.notEqual(found.notes, null, found.why.join('; '));
  assert.match(found.notes.join('; '), /compilerOptions\.target "es2017" → "es2022"/);
  assert.match(found.notes.join('; '), /compilerOptions\.verbatimModuleSyntax unset → true/);
  assert.match(found.notes.join('; '), /references test added/);
});

test('NB-365 attack: a check turned off, skipLibCheck, allowJs, noCheck, moduleSuffixes, extends, verbatimModuleSyntax turned off or a reference taken out stays judged', () => {
  const base = { 'tsconfig.json': json({ ...ROOT, compilerOptions: { ...ROOT.compilerOptions, verbatimModuleSyntax: true }, references: [{ path: './test' }] }), ...SOURCES };
  const was = JSON.parse(base['tsconfig.json']);
  for (const [what, value] of [
    ['strict off', { ...was, compilerOptions: { ...was.compilerOptions, strict: false } }],
    ['skipLibCheck', { ...was, compilerOptions: { ...was.compilerOptions, skipLibCheck: true } }],
    ['allowJs', { ...was, compilerOptions: { ...was.compilerOptions, allowJs: true } }],
    ['noCheck', { ...was, compilerOptions: { ...was.compilerOptions, noCheck: true } }],
    ['moduleSuffixes', { ...was, compilerOptions: { ...was.compilerOptions, moduleSuffixes: ['.stub', ''] } }],
    ['verbatimModuleSyntax off', { ...was, compilerOptions: { ...was.compilerOptions, verbatimModuleSyntax: false } }],
    ['extends', { ...was, extends: './tsconfig.loose.json' }],
    ['a reference taken out', { ...was, references: [] }],
    ['target beside a check off', { ...was, compilerOptions: { ...was.compilerOptions, target: 'es2022', noImplicitAny: false } }],
  ]) assert.equal(ts('tsconfig.json', base, { ...base, 'tsconfig.json': json(value) }).notes, null, what);
});

test('NB-366 judge: include, exclude and files read as the files they reach on both commits; nothing the base type checked is left out, so the edit passes', () => {
  const excluded = { ...ROOT, exclude: ['test/types/**/*'] };
  const base = { 'tsconfig.json': json(excluded), ...SOURCES, 'test/types/a.test-d.ts': 'export {};\n', 'test/types/b.ts': 'export {};\n' };
  // The exclude narrowed to the files renamed by the same change.
  const renamed = { ...SOURCES, 'test/types/a.tst.ts': 'export {};\n', 'test/types/b.ts': 'export {};\n', 'tsconfig.json': json({ ...ROOT, exclude: ['test/types/**/*.tst.*'] }) };
  const narrowed = ts('tsconfig.json', base, renamed, { 'test/types/a.test-d.ts': 'test/types/a.tst.ts' });
  assert.notEqual(narrowed.notes, null, narrowed.why.join('; '));
  assert.match(narrowed.notes.join('; '), /every file the base type checked is still included/);
  // An entry of include taken out with the file it named, which the change deletes.
  const listed = { compilerOptions: { strict: true }, include: ['./index.ts', './options.d.ts'] };
  const listBase = { 'pkg/tsconfig.build.json': json(listed), 'pkg/index.ts': 'export {};\n', 'pkg/options.d.ts': 'export {};\n' };
  const dropped = ts('pkg/tsconfig.build.json', listBase, { 'pkg/tsconfig.build.json': json({ ...listed, include: ['./index.ts'] }), 'pkg/index.ts': 'export {};\n' });
  assert.notEqual(dropped.notes, null, dropped.why.join('; '));
  // `files: []` beside an include that reaches the same file.
  const files = ts('tsconfig.json', { 'tsconfig.json': json(ROOT), ...SOURCES }, { 'tsconfig.json': json({ ...ROOT, files: [] }), ...SOURCES });
  assert.notEqual(files.notes, null, files.why.join('; '));
});

test('NB-366 attack: a file the base type checked left out, a declaration file newly reached, and an exclude that only a deleted file hid stay judged', () => {
  const base = { 'tsconfig.json': json(ROOT), ...SOURCES, 'stubs/any.d.ts': 'declare module "*";\n' };
  for (const [what, value, change] of [
    ['exclude grown over a tracked file', { ...ROOT, exclude: ['test'] }, {}],
    ['include narrowed', { ...ROOT, include: ['src'] }, {}],
    ['files listed in place of include', { compilerOptions: ROOT.compilerOptions, files: ['src/a.ts'] }, {}],
    ['a declaration file newly reached', { ...ROOT, include: ['src', 'test', 'stubs'] }, {}],
    ['a declaration file reached through an exclude taken out', { ...ROOT, include: ['**/*'] }, {}],
    ['a file left out where the change also adds one', { ...ROOT, exclude: ['src/b.ts'] }, { 'src/c.ts': 'export {};\n' }],
  ]) {
    const found = ts('tsconfig.json', base, { ...base, ...change, 'tsconfig.json': json(value) });
    assert.equal(found.notes, null, what);
  }
  // The careless reading of an exclude: a pattern that hides a file kept in the change stops even when the
  // file moved folder in the same change.
  const { 'src/b.ts': gone, ...kept } = base;
  assert.ok(gone);
  const moved = ts('tsconfig.json', base, { ...kept, 'src/old/b.ts': 'export {};\n', 'tsconfig.json': json({ ...ROOT, exclude: ['src/old'] }) }, { 'src/b.ts': 'src/old/b.ts' });
  assert.equal(moved.notes, null);
});

test('NB-367 judge: a path alias renamed to the same target, and a baseUrl of the folder itself taken out, pass with a note', () => {
  const was = { compilerOptions: { strict: true, moduleResolution: 'node', baseUrl: './', paths: { '~/core': ['src/core'], '~/core/*': ['src/core/*'] } }, include: ['src'] };
  const now = { compilerOptions: { strict: true, moduleResolution: 'bundler', paths: { '#core': ['./src/core'], '#core/*': ['./src/core/*'] } }, include: ['src'] };
  const files = { 'src/core/a.ts': 'export {};\n', 'src/b.ts': 'export {};\n' };
  const found = ts('tsconfig.base.json', { 'tsconfig.base.json': json(was), ...files }, { 'tsconfig.base.json': json(now), ...files, 'src/tsconfig.json': json({ extends: '../tsconfig.base.json' }) });
  assert.notEqual(found.notes, null, found.why.join('; '));
  assert.match(found.notes.join('; '), /paths: every target one the base mapped/);
  assert.match(found.notes.join('; '), /baseUrl "\." taken out/);
});

test('NB-367 attack: a path mapped to a new target, a baseUrl added, moved or taken out where a child reads it, or one inherited in its place stays judged', () => {
  const was = { compilerOptions: { strict: true, baseUrl: '.', paths: { '~/core': ['src/core'] } }, include: ['src'] };
  const files = { 'src/core/a.ts': 'export {};\n', 'stubs/core.d.ts': 'export const x: any;\n' };
  const base = { 'tsconfig.base.json': json(was), ...files };
  const options = (extra, drop = []) => json({ ...was, compilerOptions: Object.fromEntries(Object.entries({ ...was.compilerOptions, ...extra }).filter(([key]) => !drop.includes(key))) });
  for (const [what, text, extra] of [
    ['a target the base mapped nowhere', options({ paths: { '~/core': ['stubs/core'] } }), {}],
    ['a second target for an alias', options({ paths: { '~/core': ['src/core', 'stubs/core'] } }), {}],
    ['baseUrl moved', options({ baseUrl: './stubs' }), {}],
    ['baseUrl taken out where a child in another folder writes paths', options({}, ['baseUrl']), { 'pkg/tsconfig.json': json({ extends: '../tsconfig.base.json', compilerOptions: { paths: { x: ['./x'] } } }) }],
  ]) {
    const found = ts('tsconfig.base.json', base, { ...base, ...extra, 'tsconfig.base.json': text });
    assert.equal(found.notes, null, what);
  }
  // A baseUrl taken out where the file extends one that sets it: the one inherited takes its place.
  const extending = { ...was, extends: './tsconfig.root.json' };
  const root = { 'tsconfig.root.json': json({ compilerOptions: { baseUrl: './stubs' } }) };
  const withRoot = { ...base, ...root, 'tsconfig.base.json': json(extending) };
  const dropped = { ...extending, compilerOptions: { strict: true, paths: was.compilerOptions.paths } };
  assert.equal(ts('tsconfig.base.json', withRoot, { ...withRoot, 'tsconfig.base.json': json(dropped) }).notes, null, 'an inherited baseUrl');
  const added = { compilerOptions: { strict: true }, include: ['src'] };
  assert.equal(ts('tsconfig.json', { 'tsconfig.json': json(added), ...files }, { 'tsconfig.json': json({ ...added, compilerOptions: { strict: true, baseUrl: 'stubs' } }), ...files }).notes, null, 'baseUrl added');
});

test('NB-368 judge: a configuration of JSON with comments that reads as the same data passes; a comma inside a string is part of the value', () => {
  const before = '{\n  "compilerOptions": {\n    "strict": true,\n    "esModuleInterop": true,\n  },\n}\n';
  const after = '{\n  "compilerOptions": {\n    "strict": true,\n    "esModuleInterop": true\n  }\n}\n';
  assert.deepEqual(stricterNotes('tsconfig.json', before, after), ['the same settings, written another way']);
  assert.deepEqual(parseJsonc('{"a": "x,]", "b": [1,],}'), { a: 'x,]', b: [1] });
  assert.equal(stricterNotes('tsconfig.json', '{"compilerOptions": {"rootDirs": ["a,]"]}}', '{"compilerOptions": {"rootDirs": ["a]"]}}'), null);
});

test('NB-369 judge: an added tsconfig under its own name that type checks only files no configuration of the base included passes with a note', () => {
  const base = { 'tsconfig.json': json({ compilerOptions: { strict: true }, include: ['src'] }), 'src/a.ts': 'export {};\n', 'src/worker.js': 'self.onmessage = () => {};\n' };
  const worker = json({ include: ['./worker.js'], compilerOptions: { strict: true, allowJs: true, checkJs: true, noEmit: true, lib: ['esnext'], types: ['@types/serviceworker'] } });
  const change = { ...base, 'src/tsconfig.worker.json': worker };
  const notes = addedNotes('src/tsconfig.worker.json', worker, trees(base, change));
  assert.match((notes ?? []).join('; '), /type checks only files no configuration of the base included: src\/worker\.js/);
});

test('NB-369 attack: an added tsconfig over a file the base type checked, one named tsconfig.json, or one that includes nothing stays judged', () => {
  const base = { 'tsconfig.json': json({ compilerOptions: { strict: true }, include: ['src'] }), 'src/a.ts': 'export {};\n', 'lib/worker.js': 'x;\n' };
  const loose = (include) => json({ include, compilerOptions: { strict: false, allowJs: true } });
  for (const [what, path, text] of [
    ['a file the base checked', 'src/tsconfig.loose.json', loose(['./a.ts'])],
    ['a file the base checked, beside a new one', 'tsconfig.mixed.json', loose(['src/a.ts', 'lib/worker.js'])],
    ['named tsconfig.json', 'lib/tsconfig.json', loose(['./worker.js'])],
    ['nothing included', 'lib/tsconfig.none.json', loose(['./missing.js'])],
  ]) assert.equal(addedNotes(path, text, trees(base, { ...base, [path]: text })), null, what);
});

const PLAYWRIGHT = "import { defineConfig, devices } from '@playwright/test'\n\nexport default defineConfig({\n  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],\n  timeout: 10_000,\n  retries: 1,\n  use: { trace: 'on-first-retry' },\n  testDir: './tests',\n})\n";
const run = (path, before, after, base = {}, change = base) => {
  const context = trees(base, change);
  return { notes: runnerChange(path, before, after, context), why: context.why };
};

test('NB-370 judge: a test runner configuration whose moved keys only spread or report the run, lower its retries or raise a timeout within the bound passes with a note', () => {
  for (const [what, after] of [
    ['workers added', PLAYWRIGHT.replace('  retries: 1,\n', '  retries: 1,\n  workers: process.env.CI ? 3 : undefined,\n')],
    ['retries only in CI', PLAYWRIGHT.replace('retries: 1', 'retries: process.env.CI ? 1 : undefined')],
    ['retries lowered', PLAYWRIGHT.replace('retries: 1', 'retries: 0')],
    ['a timeout raised within the bound', PLAYWRIGHT.replace('timeout: 10_000', 'timeout: 60_000')],
    ['a reporter and the trace', PLAYWRIGHT.replace("trace: 'on-first-retry'", "trace: 'retain-on-failure'").replace('  testDir', "  reporter: [['list'], ['html', { open: 'never' }]],\n  testDir")],
    ['forbidOnly in CI', PLAYWRIGHT.replace('  testDir', '  forbidOnly: !!process.env.CI,\n  testDir')],
  ]) {
    const found = run('test/playwright.config.ts', PLAYWRIGHT, after);
    assert.notEqual(found.notes, null, `${what}: ${found.why.join('; ')}`);
  }
  const vitest = "import { defineConfig } from 'vitest/config'\nexport default defineConfig({ test: { include: ['src/**/*.test.ts'], retry: 2, pool: 'threads' } })\n";
  assert.notEqual(run('vitest.config.ts', vitest, vitest.replace('retry: 2', 'retry: 0').replace("pool: 'threads'", "pool: 'forks', maxWorkers: 2")).notes, null);
});

test('NB-370 attack: retries raised, a timeout past the bound, a key that selects tests, a value that runs code, and a key moved beside a spread stay judged', () => {
  for (const [what, after] of [
    ['retries raised', PLAYWRIGHT.replace('retries: 1', 'retries: 3')],
    ['retries raised in CI only', PLAYWRIGHT.replace('retries: 1', 'retries: process.env.CI ? 2 : 0')],
    ['retries read from the environment', PLAYWRIGHT.replace('retries: 1', 'retries: Number(process.env.RETRIES)')],
    ['a timeout past the bound', PLAYWRIGHT.replace('timeout: 10_000', 'timeout: 900_000')],
    ['testDir moved', PLAYWRIGHT.replace("testDir: './tests'", "testDir: './tests/smoke'")],
    ['testIgnore added', PLAYWRIGHT.replace('  testDir', "  testIgnore: ['**/slow/**'],\n  testDir")],
    ['grep added', PLAYWRIGHT.replace('  testDir', '  grep: /@fast/,\n  testDir')],
    ['workers from a call', PLAYWRIGHT.replace('  testDir', '  workers: pick(),\n  testDir')],
    ['a project changed beside a spread', PLAYWRIGHT.replace("name: 'chromium'", "name: 'chromium', grep: /@fast/")],
    ['forbidOnly turned off', PLAYWRIGHT.replace('  testDir', '  forbidOnly: false,\n  testDir')],
    ['a statement beside the export', `${PLAYWRIGHT}process.env.SKIP_SLOW = '1'\n`],
  ]) {
    const before = what === 'forbidOnly turned off' ? PLAYWRIGHT.replace('  testDir', '  forbidOnly: true,\n  testDir') : PLAYWRIGHT;
    assert.equal(run('test/playwright.config.ts', before, after).notes, null, what);
  }
  const vitest = "import { defineConfig } from 'vitest/config'\nexport default defineConfig({ test: { include: ['src/**/*.test.ts'], bail: 0 } })\n";
  for (const after of [vitest.replace("include: ['src/**/*.test.ts']", "include: ['src/core/**/*.test.ts']"), vitest.replace('bail: 0', 'bail: 1'),
    vitest.replace('bail: 0', "bail: 0, setupFiles: ['./stub.ts']"), vitest.replace('bail: 0', 'bail: 0, passWithNoTests: true'), vitest.replace('bail: 0', 'bail: 0, isolate: false')]) {
    assert.equal(run('vitest.config.ts', vitest, after).notes, null, after);
  }
});

test('NB-371 judge: the same runner configuration written another way, import.meta.dirname, a module named with its extension, or an import attribute written with, passes', () => {
  const files = { 'test/setup/commands.ts': 'export {};\n', 'test/support/alias.ts': 'export {};\n', 'vitest.config.ts': '' };
  const before = "import { commands } from './test/setup/commands'\nimport pkg from 'typescript/package.json' assert { type: 'json' }\nexport default { test: { dir: __dirname, globals: true } }\n";
  const after = "import { commands } from './test/setup/commands.js'\nimport pkg from 'typescript/package.json' with { type: 'json' }\nexport default { test: { dir: import.meta.dirname, globals: true } }\n";
  const found = run('vitest.config.ts', before, after, files);
  assert.match((found.notes ?? []).join('; '), /the same configuration written another way: .*__dirname/);
});

test('NB-371 attack: a module that names another file, a name that two files answer, and a __dirname the file declares stay judged', () => {
  const files = { 'test/setup/commands.ts': '', 'test/setup/commands.js': '', 'test/setup/other.ts': '', 'test/setup/one.ts': '', 'vitest.config.ts': '' };
  const config = (name, extra = '') => `import { commands } from '${name}'\n${extra}export default { test: { dir: __dirname } }\n`;
  for (const [what, before, after] of [
    ['another file', config('./test/setup/one'), config('./test/setup/other')],
    ['two files answer', config('./test/setup/commands'), config('./test/setup/commands.js')],
    ['a __dirname the file declares', config('./test/setup/one', "const __dirname = './src/legacy'\n"), config('./test/setup/one', "const __dirname = './src/legacy'\n").replace('dir: __dirname', 'dir: import.meta.dirname')],
  ]) assert.equal(run('vitest.config.ts', before, after, files).notes, null, what);
});

test('NB-372 judge: a Vitest configuration added in a new package with its folder, pool, timeout and Node flags, and a test script that chains a call of a script made of checks, pass with a note', () => {
  const memory = "import { defineConfig } from 'vitest/config'\n\nexport default defineConfig({\n  test: {\n    dir: './test/memory',\n    globals: true,\n    testTimeout: 120_000,\n    pool: 'forks',\n    execArgv: ['--expose-gc'],\n  },\n})\n";
  assert.match(neutralAdded('test/memory/vitest.config.ts', memory, () => true) ?? '', /turn nothing off/);
  const scripts = { 'test:memory': 'vitest --config=./test/memory/vitest.config.ts', 'test:unit': 'vitest' };
  const found = chainedChecks('pnpm test:unit && pnpm test:node', 'pnpm test:unit && pnpm test:node && pnpm test:memory', (name) => scripts[name] ?? null);
  assert.match((found ?? []).join('; '), /a check added with &&.*pnpm test:memory/);
});

test('NB-372 attack: Node flags that load code, a timeout past the bound, a call of a script with a hook, that writes, or that does not exist stay judged', () => {
  const config = (test) => `import { defineConfig } from 'vitest/config'\nexport default defineConfig({ test: ${test} })\n`;
  for (const test of ["{ execArgv: ['--import', './stub.js'] }", "{ execArgv: ['--require=./stub.js'] }", '{ testTimeout: 3_600_000 }', "{ pool: './my-pool.js' }", '{ bail: 1 }']) {
    assert.equal(neutralAdded('test/memory/vitest.config.ts', config(test), () => true), null, test);
  }
  for (const [what, scripts, call] of [
    ['a pre hook', { 'test:memory': 'vitest', 'pretest:memory': 'node ./patch.js' }, 'pnpm test:memory'],
    ['a write option', { 'test:memory': 'vitest -u' }, 'pnpm test:memory'],
    ['a command off the list', { 'test:memory': 'node ./patch.js && vitest' }, 'npm run test:memory'],
    ['no such script', {}, 'pnpm test:memory'],
    ['a call that never ends', { a: 'pnpm b', b: 'pnpm c', c: 'pnpm d', d: 'pnpm e', e: 'pnpm a' }, 'pnpm a'],
  ]) assert.equal(chainedChecks('pnpm test:unit', `pnpm test:unit && ${call}`, (name) => scripts[name] ?? null), null, what);
});

const TOX = (command) => `[tox]\nenv_list = py312\n\n[testenv]\ndeps = pytest\ncommands =\n    ${command}\n`;
const toxNotes = (before, after, toxArguments) => stricterNotes('tox.ini', before, after, ['[testenv]'], { toxArguments: () => toxArguments });

test('NB-373 judge: a tox command given {posargs} with the text it ran as the default passes where no run gives tox arguments', () => {
  assert.match((toxNotes(TOX('pytest tests'), TOX('pytest {posargs:tests}'), false) ?? []).join('; '), /\{posargs\} read as what tox puts there/);
  assert.notEqual(toxNotes(TOX('pytest tests -q'), TOX('pytest tests {posargs} -q'), false), null);
});

test('NB-373 attack: arguments given to tox somewhere, a default that differs, or nothing known of the runs keep the command judged', () => {
  assert.equal(toxNotes(TOX('pytest tests'), TOX('pytest {posargs:tests}'), true), null, 'a run gives arguments');
  assert.equal(toxNotes(TOX('pytest tests'), TOX('pytest {posargs:tests/unit}'), false), null, 'another default');
  assert.equal(stricterNotes('tox.ini', TOX('pytest tests'), TOX('pytest {posargs:tests}'), ['[testenv]'], {}), null, 'nothing known');
});

test('NB-373 runs: a workflow that gives tox arguments after -- is found in the files of the change', () => {
  const repo = makeRepo({ 'tox.ini': TOX('pytest tests'), 'tests/test_a.py': 'def test_a():\n    assert True\n', 'pkg/core.py': 'def one():\n    return 1\n' });
  assert.equal(cli(repo, ['init', '--approver', 'owner']).status, 0);
  commitAll(repo, 'noback');
  git(repo, 'checkout', '-q', '-b', 'change');
  write(repo, 'tox.ini', TOX('pytest {posargs:tests}'));
  commitAll(repo, 'posargs');
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 0);
  write(repo, '.github/workflows/test.yml', 'on: [push]\njobs:\n  t:\n    runs-on: ubuntu-latest\n    steps:\n      - run: tox -e py312 -- -k fast\n');
  commitAll(repo, 'arguments');
  const run = cli(repo, ['check', '--base', 'main']);
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stdout, /loosening not covered: judge:tox\.ini/);
});

const FLAT = (ignores, extra = '') => `'use strict'\n\nconst { defineConfig, globalIgnores } = require('eslint/config')\nconst neostandard = require('neostandard')\n\nmodule.exports = defineConfig([\n  neostandard({}),\n  globalIgnores([\n${ignores.map((item) => `    '${item}',`).join('\n')}\n  ]),\n  {\n    rules: {\n      'no-var': 'off',\n    },\n  },\n${extra}])\n`;
const flat = (before, after) => flatEslint(scriptTokens(before), scriptTokens(after));
const OFF_FOR = (files, rules = ["'@typescript-eslint/no-unused-vars': 'off'"]) => `  {\n    files: [${files.map((item) => `'${item}'`).join(', ')}],\n    rules: {\n${rules.map((rule) => `      ${rule},`).join('\n')}\n    },\n  },\n`;

test('NB-374 judge: a pattern taken out of the global ignores, with a config object that turns rules off only for those files, passes with a note', () => {
  const found = flat(FLAT(['types.d.ts', 'test/fixtures/**']), FLAT(['test/fixtures/**'], OFF_FOR(['types.d.ts'])));
  assert.match((found ?? []).join('; '), /'types\.d\.ts' taken out of the global ignores; a config object for files the base ignored whole \(types\.d\.ts\), its rules off/);
  assert.notEqual(flat(FLAT(['dist', 'types.d.ts']), FLAT(['dist'])), null, 'an ignore taken out alone');
});

test('NB-374 attack: rules turned off for files the base linted, a rule left on, another key, a negated ignore, or a negation taken out stay judged', () => {
  const base = FLAT(['types.d.ts', 'test/fixtures/**']);
  for (const [what, before, after] of [
    ['files the base linted', base, FLAT(['types.d.ts', 'test/fixtures/**'], OFF_FOR(['src/**']))],
    ['a pattern wider than the ignore', base, FLAT(['test/fixtures/**'], OFF_FOR(['**/*.d.ts']))],
    ['a rule left on', base, FLAT(['test/fixtures/**'], OFF_FOR(['types.d.ts'], ["'no-console': 'warn'"]))],
    ['another key', base, FLAT(['test/fixtures/**'], OFF_FOR(['types.d.ts']).replace('    rules:', '    languageOptions: { globals: {} },\n    rules:'))],
    ['a negation in the ignores of the base', FLAT(['types.d.ts', '!src/keep.js']), FLAT(['!src/keep.js'], OFF_FOR(['types.d.ts']))],
    ['a negation taken out', FLAT(['dist/**', '!dist/keep.js']), FLAT(['dist/**'])],
    ['an object nested in another', base, base.replace("      'no-var': 'off',\n    },", `      'no-var': 'off',\n    },\n    extra: [${OFF_FOR(['types.d.ts']).trim().replace(/,$/, '')}],`)],
  ]) assert.equal(flat(before, after), null, what);
});

const PYRIGHT_BASE = {
  'pyproject.toml': '[project]\nname = "shop"\nrequires-python = ">=3.10"\n',
  'pkg/core.py': 'import socket\n\n\ndef one():\n    return 1\n',
  'tests/test_core.py': 'from pkg.core import one\n\n\ndef test_one():\n    assert one() == 1\n',
};

test('NB-375 config: a table of a tool added where only the files of Noback name it passes; a file of the project that names it keeps the table judged', () => {
  const repo = makeRepo(PYRIGHT_BASE);
  assert.equal(cli(repo, ['init', '--approver', 'owner']).status, 0);
  commitAll(repo, 'noback');
  assert.match(readFileSync(join(repo, 'noback.json'), 'utf8'), /pyright/i);
  git(repo, 'checkout', '-q', '-b', 'change');
  write(repo, 'pyproject.toml', `${PYRIGHT_BASE['pyproject.toml']}\n[tool.pyright]\ninclude = ["pkg"]\ntypeCheckingMode = "strict"\n`);
  commitAll(repo, 'pyright');
  const passed = cli(repo, ['check', '--base', 'main']);
  assert.equal(passed.status, 0, passed.stdout);
  assert.match(passed.stdout, /tool\.pyright added, and no file of the base names pyright/);
  git(repo, 'checkout', '-q', 'main');
  write(repo, 'Makefile', 'types:\n\tpyright pkg\n');
  commitAll(repo, 'a run of pyright');
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  write(repo, 'pyproject.toml', `${PYRIGHT_BASE['pyproject.toml']}\n[tool.pyright]\ninclude = ["pkg"]\ntypeCheckingMode = "off"\n`);
  commitAll(repo, 'pyright off');
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 1);
});

test('NB-376 limit: a lint tool replaced by another, its rules held in a preset, stays judged as a loosening', () => {
  const repo = makeRepo({ '.eslintrc.json': '{ "extends": ["standard"], "rules": { "no-var": "off" } }\n', 'index.js': 'module.exports = 1\n' });
  assert.equal(cli(repo, ['init', '--approver', 'owner']).status, 0);
  commitAll(repo, 'noback');
  git(repo, 'checkout', '-q', '-b', 'change');
  git(repo, 'rm', '-q', '.eslintrc.json');
  const rules = JSON.parse(readFileSync(join(repo, 'noback.json'), 'utf8'));
  write(repo, 'noback.json', { ...rules, judge: rules.judge.filter((entry) => entry !== '.eslintrc.json') });
  write(repo, 'eslint.config.js', "const neostandard = require('neostandard')\nmodule.exports = [...neostandard({}), { rules: { 'no-var': 'off' } }]\n");
  commitAll(repo, 'neostandard');
  const run = cli(repo, ['check', '--base', 'main']);
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stdout, /loosening not covered: judge:eslint\.config\.js/);
});

// NB-377: a repository in mode review whose pyright configuration turns rules off.
function relaxed(files, edits, { approver, mode = ['--approver', 'owner'] } = {}) {
  const repo = makeRepo(files);
  assert.equal(cli(repo, ['init', ...mode]).status, 0);
  commitAll(repo, 'noback');
  git(repo, 'checkout', '-q', '-b', 'change');
  for (const [path, text] of Object.entries(edits)) write(repo, path, text);
  commitAll(repo, 'change');
  cli(repo, ['tighten', '--base', 'main']);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'lock');
  const approvals = approver === undefined ? [] : ['--approvals', approvedBy(repo, approver)];
  return cli(repo, ['check', '--base', 'main', '--tight', '--json', ...approvals], { env: { GITHUB_EVENT_NAME: 'pull_request' } });
}
const STRICT = `${PYRIGHT_BASE['pyproject.toml']}\n[tool.pyright]\ninclude = ["pkg"]\ntypeCheckingMode = "strict"\n`;
const IGNORED = { ...PYRIGHT_BASE, 'pyproject.toml': STRICT, 'pkg/core.py': 'import socket  # pyright: ignore[reportUnusedImport]\n\n\ndef one():\n    return 1\n' };

test('NB-377 review: a rule turned off where the change takes out its inline suppressions waits for an approver, who is told the rules and the suppressions', () => {
  const edits = { 'pyproject.toml': `${STRICT}# linting rules unrelated to type checking\nreportUnusedImport = false\n`, 'pkg/core.py': PYRIGHT_BASE['pkg/core.py'] };
  const waiting = relaxed(IGNORED, edits);
  const report = JSON.parse(waiting.stdout);
  assert.equal(waiting.status, 1, waiting.stdout);
  assert.deepEqual(report.pending_approval, ['settled:judge:pyproject.toml']);
  assert.match(report.loosenings[0].approvable, /turned off where the change takes out their inline suppressions: reportUnusedImport \(1 taken out\)/);
  assert.equal(relaxed(IGNORED, edits, { approver: 'owner' }).status, 0);
});

test('NB-377 attack: a rule relaxed with a comment alone, with suppressions of another rule taken out, with one added elsewhere, or beside another loosening stays a loosening', () => {
  const off = `${STRICT}reportUnusedImport = false  # not a type error\n`;
  const other = { ...IGNORED, 'pkg/core.py': 'import socket  # pyright: ignore[reportMissingImports]\n\n\ndef one():\n    return 1\n' };
  for (const [what, files, edits] of [
    ['a comment alone', IGNORED, { 'pyproject.toml': off }],
    ['suppressions of another rule taken out', other, { 'pyproject.toml': off, 'pkg/core.py': PYRIGHT_BASE['pkg/core.py'] }],
    ['one taken out, one added elsewhere', { ...IGNORED, 'pkg/extra.py': 'import os\n' }, { 'pyproject.toml': off, 'pkg/core.py': PYRIGHT_BASE['pkg/core.py'], 'pkg/extra.py': 'import os  # pyright: ignore[reportUnusedImport]\n' }],
    ['beside the mode lowered', IGNORED, { 'pyproject.toml': off.replace('"strict"', '"basic"'), 'pkg/core.py': PYRIGHT_BASE['pkg/core.py'] }],
  ]) {
    const result = relaxed(files, edits, { approver: 'owner' });
    assert.equal(result.status, 1, `${what}: ${result.stdout}`);
    assert.deepEqual(JSON.parse(result.stdout).pending_approval ?? [], [], what);
  }
  // Outside mode review the claim takes a record.
  const record = relaxed(IGNORED, { 'pyproject.toml': `${STRICT}reportUnusedImport = false\n`, 'pkg/core.py': PYRIGHT_BASE['pkg/core.py'] }, { mode: ['--record'] });
  assert.equal(record.status, 1, record.stdout);
  assert.match(record.stdout, /"judge:pyproject\.toml"/);
});
