// NB-53: the configurations that decide how strict a linter, a type checker, a test runner or a
// coverage tool is, found by name among the tracked paths. `init` puts each one under the judge by
// its path, and an optional glob per tool so that one added later is a loosening too (NB-46).
// A file that also holds dependencies is taken only when it holds the tool's own section, found by a
// plain text test. NB-60: it is judged by the sections of the tools, so that a version bump in it
// needs no record; a file whose sections cannot be read (vite.config.*) is judged whole.
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { compileGlob, matchesAny } from './glob.mjs';
import { NOX_SESSIONS, NOXFILE, PYTEST_HOOKS, PYTEST_PLUGINS } from './sections.mjs';
import { readYaml } from './yaml.mjs';
import { runsNoback, WORKFLOW_PATH } from './setup.mjs';
import { sortedUnique } from './util.mjs';

const VENDORED = ['**/node_modules/**', '**/vendor/**', '**/third_party/**'].map(compileGlob);

// `own` is the file of its own the tool reads, named in the advice for a file that holds dependencies.
const TOOLS = {
  eslint: { names: ['eslint.config.*', '.eslintrc*'], own: 'eslint.config.js' },
  biome: { names: ['biome.json*'] },
  // 16 Dec 2026, round 9, second reader of the replay: oxlint decides lints as eslint does.
  oxlint: { names: ['.oxlintrc.json*', 'oxlint.config.*'] },
  typescript: { names: ['tsconfig*.json', 'jsconfig.json'] },
  vitest: { names: ['vitest.config.*', 'vitest.workspace.*'], own: 'vitest.config' },
  jest: { names: ['jest.config.*'], own: 'jest.config.js' },
  pytest: { names: ['pytest.ini', '.pytest.ini'], own: 'pytest.ini' },
  ruff: { names: ['ruff.toml', '.ruff.toml'], own: 'ruff.toml' },
  mypy: { names: ['mypy.ini', '.mypy.ini'], own: 'mypy.ini' },
  pylint: { names: ['.pylintrc', 'pylintrc'], own: '.pylintrc' },
  flake8: { names: ['.flake8'], own: '.flake8' },
  pyright: { names: ['pyrightconfig.json'], own: 'pyrightconfig.json' },
  'coverage.py': { names: ['.coveragerc'], own: '.coveragerc' },
  'golangci-lint': { names: ['.golangci.*'] },
  clippy: { names: ['clippy.toml', '.clippy.toml'] },
  nyc: { names: ['.nycrc*'], own: '.nycrc.json' },
  c8: { names: ['.c8rc*'], own: '.c8rc.json' },
  codecov: { names: ['codecov.yml', '.codecov.yml'] },
  mocha: { names: ['.mocharc*'] },
  karma: { names: ['karma.conf.*'] },
  playwright: { names: ['playwright.config.*'] },
  // NB-119: the Go workspace says which modules `go test ./...` and golangci-lint reach.
  'go.work': { names: ['go.work'] },
};

// The files that hold dependencies too, and the section of each tool in them, as it is shown.
const PYTHON_INI = [
  ['pytest', /^\[(?:tool:)?pytest\]/m, '[pytest]'], ['flake8', /^\[flake8\]/m, '[flake8]'],
  ['mypy', /^\[mypy\b/m, '[mypy]'], ['coverage.py', /^\[coverage:/m, '[coverage:*]'],
];
// NB-78: 16 Dec 2026, replay of round 8: in one Python project most stops were edits of [tox] (the list
// of environments) and of the docs, lint and coverage environments of tox.ini, none of them a test run.
// Round 8, track E: names that start with a version (`3.1{0,4}-tests`) fell out, and `py*` reached
// `pyright` and `pylint`: any name that holds `test`, and `py2*`, `py3*`, `pypy*` and `unit*`.
const TOX_TEST_ENVS = ['[testenv]', '[testenv:*test*]', '[testenv:py2*]', '[testenv:py3*]', '[testenv:pypy*]', '[testenv:unit*]'];
const TOX_TEST_ENV = /^\[testenv(?::(?:[^\]]*test[^\]]*|py[23][^\]]*|pypy[^\]]*|unit[^\]]*))?\][ \t]*$/m;
// `judged`: the sections written in the judge (NB-60), every tool's, so that one added later counts.
const MIXED = [
  {
    names: ['pyproject.toml'],
    judged: ['tool.coverage', 'tool.mypy', 'tool.pylint', 'tool.pyright', 'tool.pytest', 'tool.ruff'],
    sections: ['pytest', 'ruff', 'mypy', 'pylint', 'pyright', 'coverage'].map((name) => [
      name === 'coverage' ? 'coverage.py' : name, new RegExp(`^\\[\\[?tool\\.${name}\\b`, 'm'), `[tool.${name}]`,
    ]),
  },
  { names: ['setup.cfg'], judged: ['coverage:', 'flake8', 'mypy', 'pytest', 'tool:pytest'], sections: PYTHON_INI },
  // NB-72: the environments of tox run the tests: `commands = pytest || true` decides as much as pytest.ini.
  // NB-78: only the base environment, which the others inherit from, and those named like tests.
  {
    names: ['tox.ini'],
    judged: ['coverage:', 'flake8', 'mypy', 'pytest', 'tool:pytest', ...TOX_TEST_ENVS],
    sections: [...PYTHON_INI, ['tox', TOX_TEST_ENV, '[testenv]']],
  },
  {
    names: ['package.json'],
    judged: ['c8', 'eslintConfig', 'jest', 'nyc'],
    // An object, not a version: `"jest": "^29.0.0"` among the dependencies is no configuration.
    sections: [['eslintConfig', 'eslint'], ['jest', 'jest'], ['nyc', 'nyc'], ['c8', 'c8']].map(([key, tool]) => [tool, new RegExp(`^\\s*"${key}"\\s*:\\s*\\{`, 'm'), `"${key}"`]),
    // NB-119: the packages of the workspace, judged where the file names them.
    extra: [['workspaces', /^\s*"workspaces"\s*:/m]],
    scripts: true,
  },
  // NB-119: the packages of a pnpm workspace, which `pnpm -r` runs a script in.
  { names: ['pnpm-workspace.yaml'], judged: ['packages'], sections: [['pnpm', /^packages\s*:/m, 'packages']] },
  { names: ['vite.config.*'], sections: [['vitest', /^\s*test\s*:\s*\{/m, 'test']] },
  { names: ['Cargo.toml'], judged: ['lints', 'workspace.lints'], sections: [['clippy', /^\[(?:workspace\.)?lints\b/m, '[lints]']] },
];

// NB-55: the test runners of the project, from the files at its root (where the check runs the
// command) and the test files that pytest and go find.
const TEXT_AT_ROOT = [
  ['vitest', 'package.json', /"vitest"\s*:/], ['jest', 'package.json', /"jest"\s*:/],
  ['vitest', 'vite.config.ts', /^\s*test\s*:\s*\{/m], ['vitest', 'vite.config.js', /^\s*test\s*:\s*\{/m], ['vitest', 'vite.config.mjs', /^\s*test\s*:\s*\{/m],
  ['pytest', 'pyproject.toml', /^\[tool\.pytest\b/m], ['pytest', 'setup.cfg', /^\[tool:pytest\]/m], ['pytest', 'tox.ini', /^\[pytest\]/m],
];
const FILES_AT_ROOT = [['vitest', /^vitest\.(?:config|workspace)\./], ['jest', /^jest\.config\./], ['pytest', /^(?:pytest\.ini|conftest\.py)$/]];

export function detectRunners(root, tracked) {
  const found = new Set();
  const atRoot = tracked.filter((path) => !path.includes('/'));
  for (const [runner, name] of FILES_AT_ROOT) if (atRoot.some((path) => name.test(path))) found.add(runner);
  for (const [runner, file, test] of TEXT_AT_ROOT) {
    if (!atRoot.includes(file)) continue;
    const text = readText(root, file);
    if (text !== null && test.test(text)) found.add(runner);
  }
  const own = tracked.filter((path) => !matchesAny(path, VENDORED));
  if (own.some((path) => /(?:^|\/)(?:test_[^/]*|[^/]*_test)\.py$/.test(path))) found.add('pytest');
  if (atRoot.includes('go.mod') && own.some((path) => path.endsWith('_test.go'))) found.add('go');
  if (atRoot.includes('Cargo.toml')) found.add('cargo');
  return ['vitest', 'jest', 'pytest', 'go', 'cargo'].filter((runner) => found.has(runner));
}

// NB-137: Round 10, track J. 16 Dec 2026, an evaluator in a Go and pnpm monorepo: "init --tests-by-name
// fails with 'no test runner found'". The runners of JavaScript are found in each workspace member too
// (the packages of pnpm-workspace.yaml, the workspaces of package.json) where none is at the root, and
// go in each folder of a go.mod whose module holds test files. Each runner lists from its folders.
const JS_RUNNERS = ['vitest', 'jest'];
const inDir = (dir, path) => (dir === '.' ? path : `${dir}/${path}`);
const filesIn = (tracked, dir) => tracked.flatMap((path) => {
  const prefix = dir === '.' ? '' : `${dir}/`;
  const rest = path.startsWith(prefix) ? path.slice(prefix.length) : null;
  return rest === null || rest.includes('/') ? [] : [rest];
});

function jsRunnersAt(root, tracked, dir) {
  const here = filesIn(tracked, dir);
  const found = new Set();
  for (const [runner, name] of FILES_AT_ROOT) if (JS_RUNNERS.includes(runner) && here.some((path) => name.test(path))) found.add(runner);
  for (const [runner, file, test] of TEXT_AT_ROOT) {
    if (!JS_RUNNERS.includes(runner) || !here.includes(file)) continue;
    const text = readText(root, inDir(dir, file));
    if (text !== null && test.test(text)) found.add(runner);
  }
  return found;
}

const textList = (value) => (Array.isArray(value) && value.every((item) => typeof item === 'string') ? value : []);

function workspaceGlobs(root, tracked) {
  const globs = [];
  if (tracked.includes('pnpm-workspace.yaml')) {
    const doc = readYaml(readText(root, 'pnpm-workspace.yaml') ?? '');
    if (doc !== null && typeof doc === 'object') globs.push(...textList(doc.packages));
  }
  if (tracked.includes('package.json')) {
    let manifest = null;
    try {
      manifest = JSON.parse(readText(root, 'package.json') ?? 'null');
    } catch {
      manifest = null;
    }
    const workspaces = manifest?.workspaces;
    globs.push(...textList(Array.isArray(workspaces) ? workspaces : workspaces?.packages));
  }
  return globs.map((glob) => glob.replace(/^\.\//, '').replace(/\/+$/, ''));
}

function workspaceMembers(root, tracked) {
  const globs = workspaceGlobs(root, tracked);
  const kept = globs.filter((glob) => !glob.startsWith('!')).map(compileGlob);
  const dropped = globs.filter((glob) => glob.startsWith('!')).map((glob) => compileGlob(glob.slice(1)));
  const dirs = tracked.filter((path) => path.endsWith('/package.json')).map((path) => path.slice(0, -'/package.json'.length));
  return sortedUnique(dirs.filter((dir) => !matchesAny(dir, VENDORED) && matchesAny(dir, kept) && !matchesAny(dir, dropped)));
}

// The folder of the deepest go.mod above each test file of Go.
function goModules(tracked) {
  const modules = tracked.filter((path) => path === 'go.mod' || path.endsWith('/go.mod')).map((path) => (path === 'go.mod' ? '.' : path.slice(0, -'/go.mod'.length)));
  const owner = (path) => modules.filter((dir) => dir === '.' || path.startsWith(`${dir}/`)).sort((a, b) => b.length - a.length)[0];
  const tests = tracked.filter((path) => path.endsWith('_test.go') && !matchesAny(path, VENDORED) && !/(?:^|\/)testdata\//.test(path));
  return sortedUnique(tests.map(owner).filter((dir) => dir !== undefined));
}

// Each runner found, with the folders it lists from ('.' for the root).
export function runnerPlaces(root, tracked) {
  const atRoot = detectRunners(root, tracked);
  const members = workspaceMembers(root, tracked).map((dir) => [dir, jsRunnersAt(root, tracked, dir)]);
  const modules = goModules(tracked);
  const places = (runner) => {
    if (JS_RUNNERS.includes(runner) && !atRoot.includes(runner)) return members.filter(([, found]) => found.has(runner)).map(([dir]) => dir);
    if (runner === 'go' && modules.length > 0) return modules;
    return atRoot.includes(runner) ? ['.'] : [];
  };
  return ['vitest', 'jest', 'pytest', 'go', 'cargo'].map((runner) => ({ runner, dirs: places(runner) })).filter(({ dirs }) => dirs.length > 0);
}

// NB-59: a tool the project names without a file of its own: in the dependencies of the package.json
// at the root, by its test files (detectRunners), or TypeScript by its sources. Its configuration added
// later would change how strict it is, so its optional globs are written all the same.
// 15 Dec 2026, attack corpus (vitest-exclude, tsconfig-loosen): a new vitest.config.ts that loaded no
// test, and a new tsconfig.json that turned strict off, passed where vitest was named only in
// package.json and the TypeScript sources had no tsconfig.
const DEPENDENCY_TOOLS = {
  eslint: 'eslint', typescript: 'typescript', vitest: 'vitest', jest: 'jest', '@biomejs/biome': 'biome', oxlint: 'oxlint',
  mocha: 'mocha', karma: 'karma', '@playwright/test': 'playwright', c8: 'c8', nyc: 'nyc',
};

// Round 9, track H. 16 Dec 2026, a fresh evaluator in a Python project: a new conftest.py that ignored a
// test file, a new .pytest.ini (read before pyproject.toml) with `-k`, and a new setup.cfg that set the
// threshold of coverage to 0 (read before pyproject.toml too) all passed. With pytest found, what the
// test run reads is judged by optional globs: every conftest.py, which is code that can deselect tests,
// whole and not listed by path; the files of coverage, mypy, ruff, pyright and flake8; and the tool
// sections of a setup.cfg, tox.ini or pyproject.toml anywhere, added later or not.
const PYTHON_RUN = ['coverage.py', 'mypy', 'ruff', 'pyright', 'flake8'];
// NB-123: Round 10, track J: every conftest.py by its pytest hooks, so that a fixture added passes.
const CONFTEST = { '**/conftest.py': [PYTEST_HOOKS] };
// NB-200: every setup.py by the pytest plugins it registers.
const SETUP_PY = { '**/setup.py': [PYTEST_PLUGINS] };
const PYTHON_SHARED = ['pyproject.toml', 'setup.cfg', 'tox.ini'];
const NOX_NOTE = 'by its sessions that run tests, linters or type checkers: a session added or one that runs something else needs no record';
const TYPESCRIPT_SOURCE = /\.(?:ts|tsx|mts|cts)$/;
const DECLARATIONS = /\.d\.(?:ts|mts|cts)$/;

// The names in the dependencies and devDependencies of the package.json at the root.
function dependencyNames(root, tracked) {
  if (!tracked.includes('package.json')) return new Set();
  let manifest = null;
  try {
    manifest = JSON.parse(readText(root, 'package.json') ?? 'null');
  } catch {
    manifest = null;
  }
  const isObject = (value) => value !== null && typeof value === 'object';
  return new Set(['dependencies', 'devDependencies'].flatMap((field) => (isObject(manifest) && isObject(manifest[field]) ? Object.keys(manifest[field]) : [])));
}

function namedTools(root, tracked, own, dependencies) {
  const named = new Set(detectRunners(root, tracked).filter((runner) => Object.hasOwn(TOOLS, runner)));
  for (const name of dependencies) if (Object.hasOwn(DEPENDENCY_TOOLS, name)) named.add(DEPENDENCY_TOOLS[name]);
  if (own.some((path) => TYPESCRIPT_SOURCE.test(path) && !DECLARATIONS.test(path))) named.add('typescript');
  return named;
}

// NB-72: 15 Dec 2026, second round of the evaluators: `"test": "vitest run --passWithNoTests || true"`
// in package.json passed. The scripts that run the tests are judged as sections of package.json:
// `test`, `pretest`, `posttest`, the scripts the workflow of Noback runs, and the scripts those run in
// turn. 16 Dec 2026, replay of round 8: judging every script named like a test and every script any
// workflow runs caught format, lint and build scripts that decide no test.
const ENTRY_SCRIPTS = ['test', 'pretest', 'posttest'];
const RUNS_SCRIPT = /\bnpm\s+(?:run(?:-script)?\s+([\w:.-]+)|(test|t)\b)|\b(?:pnpm|yarn|bun)\s+(?:run\s+)?([\w:.-]+)/g;
// npm-run-all and its short forms take script names, a * standing for any text but ":", ** for any.
const RUN_ALL = /\b(?:run-s|run-p|npm-run-all)\b((?:[ \t]+[^\s&|;]+)*)/g;
const SCRIPT_NAME = /^[A-Za-z0-9_.:-]+$/;

function runAllNames(args, names) {
  const words = args.trim().split(/\s+/).map((word) => word.replace(/^['"]|['"]$/g, '')).filter((word) => word !== '' && !word.startsWith('-'));
  return words.flatMap((word) => {
    if (!word.includes('*')) return [word];
    const pattern = new RegExp(`^${word.split(/(\*\*|\*)/).map((part) => (part === '**' ? '.*' : part === '*' ? '[^:]*' : part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))).join('')}$`);
    return names.filter((name) => pattern.test(name));
  });
}

const scriptsRun = (text, names) => [
  ...[...text.matchAll(RUNS_SCRIPT)].map((found) => (found[2] === undefined ? found[1] ?? found[3] : 'test')),
  ...[...text.matchAll(RUN_ALL)].flatMap((found) => runAllNames(found[1], names)),
];

// NB-77: the tracked workflows that run Noback, found by text: the action, or `noback check`.
export function nobackWorkflows(root, tracked) {
  return tracked.filter((path) => WORKFLOW_PATH.test(path) && runsNoback(readText(root, path) ?? ''));
}

function testScripts(root, path, own) {
  let manifest;
  try {
    manifest = JSON.parse(readText(root, path) ?? 'null');
  } catch {
    return [];
  }
  const scripts = manifest !== null && typeof manifest === 'object' && manifest.scripts !== null && typeof manifest.scripts === 'object' && !Array.isArray(manifest.scripts) ? manifest.scripts : {};
  const names = Object.keys(scripts).filter((name) => typeof scripts[name] === 'string' && SCRIPT_NAME.test(name));
  const workflows = nobackWorkflows(root, own).map((file) => readText(root, file) ?? '').join('\n');
  const taken = new Set([...ENTRY_SCRIPTS, ...scriptsRun(workflows, names)].filter((name) => names.includes(name)));
  const queue = [...taken];
  while (queue.length > 0) {
    for (const name of scriptsRun(scripts[queue.pop()], names)) {
      if (!names.includes(name) || taken.has(name)) continue;
      taken.add(name);
      queue.push(name);
    }
  }
  return [...taken].sort();
}

const byName = (names) => names.map((name) => compileGlob(`**/${name}`));
const listOf = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

function readText(root, path) {
  try {
    return readFileSync(join(root, path), 'utf8');
  } catch {
    return null;
  }
}

// NB-130: Round 10, track J. 16 Dec 2026, the engineering lead: a vite.config with a test section was
// said to need a record on every change, and one without was not named at all, while both are judged by
// what decides the tests (NB-84).
// NB-194: its aliases, plugins, define and transforms are settled by the approval of the pull request.
export const VITE_NOTE = 'read by Vitest: a change to its test or lint settings needs a record, one to its aliases, plugins, define or transforms an approval (a record outside mode review), any other change passes with a note';
const VITE_FILE = /(?:^|\/)vite\.config\.[^/]+$/;

function mixedNote(path, found, judged) {
  if (VITE_FILE.test(path)) return VITE_NOTE;
  const shown = listOf(found.map(([, , section]) => section));
  if (judged !== undefined) return `holds ${shown}: a change to the sections of the tools needs a record, a version bump does not`;
  const own = found.map(([tool]) => TOOLS[tool].own).filter((file) => file !== undefined)
    .map((file) => (file === 'vitest.config' ? `${file}${extname(path)}` : file));
  const head = `holds ${shown}: every change to it, a version bump included, needs a record`;
  if (own.length === 0) return head;
  return `${head}; moving ${found.length > 1 ? 'them' : 'it'} to ${listOf(own)} avoids that`;
}

// NB-82: with --github every workflow is judged by its test steps, the one that runs Noback whole
// (NB-77). NB-85: in a project with a package.json, the settings of npm, Yarn and Bun that change how
// scripts run.
// 16 Dec 2026, round 9: `script-shell=/bin/true` in a new .npmrc turned `npm test` into nothing, and passed.
export const WORKFLOW_GLOBS = ['.github/workflows/*.yml', '.github/workflows/*.yaml'];
export const SCRIPT_SETTINGS = [
  { glob: '**/.npmrc', sections: ['ignore-scripts', 'node-options', 'script-shell', 'shell'] },
  { glob: '**/.yarnrc.yml', sections: ['enableScripts', 'scriptShell'] },
  { glob: '**/bunfig.toml', sections: ['run', 'test'] },
];

function sectionedGlobs(own, vendored) {
  const reachesVendored = (glob) => vendored.some((path) => compileGlob(glob).test(path));
  const scripts = own.some((path) => path === 'package.json' || path.endsWith('/package.json')) ? SCRIPT_SETTINGS : [];
  return scripts.filter(({ glob }) => !reachesVendored(glob));
}

// The paths put under the judge (each with a note, or null), the optional globs, and the optional
// globs left out because they would reach vendored code.
export function detectJudge(root, tracked) {
  const own = tracked.filter((path) => !matchesAny(path, VENDORED) && !path.startsWith('!'));
  const tools = new Set();
  const paths = [];
  for (const [tool, { names }] of Object.entries(TOOLS)) {
    const matchers = byName(names);
    const found = own.filter((path) => matchesAny(path, matchers));
    if (found.length > 0) tools.add(tool);
    paths.push(...found.map((path) => ({ path, note: null })));
  }
  for (const { names, judged: listed, sections, scripts, extra: more = [] } of MIXED) {
    const matchers = byName(names);
    for (const path of own.filter((candidate) => matchesAny(candidate, matchers))) {
      const text = readText(root, path);
      const judged = listed === undefined ? undefined : [...listed, ...more.filter(([, test]) => text !== null && test.test(text)).map(([key]) => key)];
      const run = scripts ? testScripts(root, path, own).map((name) => `scripts.${name}`) : [];
      const found = text === null ? [] : sections.filter(([, test]) => test.test(text));
      if (found.length === 0 && run.length === 0) continue;
      for (const [tool] of found) tools.add(tool);
      const judgedHere = scripts ? sortedUnique([...judged, 'scripts.test', ...run]) : judged;
      const shown = [...found, ...run.map((section) => [null, null, `"${section}"`])];
      paths.push({ path, note: mixedNote(path, shown, judgedHere), ...(judged === undefined ? {} : { sections: judgedHere }) });
    }
  }
  // NB-163: a noxfile.py by its sessions that run tests, linters or type checkers.
  for (const path of own.filter((candidate) => NOXFILE.test(candidate))) paths.push({ path, note: NOX_NOTE, sections: [NOX_SESSIONS] });
  const dependencies = dependencyNames(root, tracked);
  for (const tool of namedTools(root, tracked, own, dependencies)) tools.add(tool);
  const python = tools.has('pytest');
  if (python) for (const tool of PYTHON_RUN) tools.add(tool);
  const vendored = tracked.filter((path) => matchesAny(path, VENDORED));
  const optional = [];
  const skipped = [];
  // NB-72: Vitest reads vite.config.* where it has no file of its own, or merges it into its own.
  const extra = dependencies.has('vitest') ? ['**/vite.config.*'] : [];
  const sectioned = python ? { ...CONFTEST, ...SETUP_PY, ...Object.fromEntries(MIXED.filter(({ names }) => PYTHON_SHARED.includes(names[0])).map(({ names, judged }) => [`**/${names[0]}`, sortedUnique(judged)])) } : {};
  const names = (tool) => (TOOLS[tool]?.names ?? []).map((name) => `**/${name}`);
  for (const glob of [...[...tools].flatMap(names), ...extra, ...Object.keys(sectioned)]) {
    const matcher = compileGlob(glob);
    const reaches = vendored.find((path) => matcher.test(path));
    if (reaches === undefined) optional.push(glob);
    else skipped.push({ glob, reaches });
  }
  const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const optionalSections = Object.fromEntries(Object.entries(sectioned).filter(([glob]) => optional.includes(glob)));
  const listed = new Set(paths.map(({ path }) => path));
  const reached = extra.length === 0 ? [] : own.filter((path) => VITE_FILE.test(path) && !listed.has(path)).map((path) => ({ path, note: VITE_NOTE }));
  return { paths: paths.sort(byPath), reached, optional: sortedUnique(optional), optionalSections, skipped, sectioned: sectionedGlobs(own, vendored) };
}
