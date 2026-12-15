import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, cli, commitAll, git, lockOf, makeRepo, posixOnly, tmp, write } from './helpers.mjs';

const RECIPES = join(ROOT, 'docs', 'recipes');
const page = (name) => readFileSync(join(RECIPES, name), 'utf8');

// The blocks of a page marked ```json noback: the configuration a reader copies.
function blocksOf(name) {
  return [...page(name).matchAll(/```json noback\n([\s\S]*?)```/g)].map((found) => JSON.parse(found[1]));
}

const IGNORED = 'node_modules/\nreports/\nmutants/\n.stryker-tmp/\ncoverage/\n';

// A project set up as the page says: its script in scripts/noback/, its block as noback.json.
function recipeRepo(block, files, lock) {
  const repo = makeRepo();
  mkdirSync(join(repo, 'scripts', 'noback'), { recursive: true });
  for (const script of ['mutation.mjs', 'coverage.mjs']) copyFileSync(join(RECIPES, script), join(repo, 'scripts', 'noback', script));
  for (const [rel, text] of Object.entries(files)) write(repo, rel, text);
  write(repo, '.gitignore', IGNORED);
  write(repo, 'noback.json', { version: 1, approval: { mode: 'record' }, ...block });
  write(repo, 'noback.lock.json', lockOf(lock));
  commitAll(repo, 'start');
  git(repo, 'checkout', '-q', '-b', 'feature');
  return repo;
}

const onMain = (block) => JSON.parse(JSON.stringify(block).replaceAll('--base origin/main', '--base main'));

test('NB-56 recipes: the assertions page points to the starter, in a few lines', () => {
  const text = page('assertions.md');
  assert.match(text, /`assertions`/);
  assert.match(text, /noback init/);
  assert.ok(text.split('\n').length < 40, 'a short page');
});

// Stands in for Stryker: writes the JSON report it would write, with the survivors that
// survivors.json gives each file named by --mutate.
const STRYKER_STUB = `import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
const files = args[args.indexOf('--mutate') + 1].split(',');
const left = JSON.parse(readFileSync('survivors.json', 'utf8'));
const mutant = (status) => ({ id: '1', mutatorName: 'x', status, location: { start: { line: 1, column: 1 }, end: { line: 1, column: 2 } } });
const report = { schemaVersion: '1', thresholds: { high: 80, low: 60 }, files: Object.fromEntries(files.map((file) => [file, { language: 'javascript', source: '', mutants: [mutant('Killed'), ...Array.from({ length: left[file] ?? 0 }, (_, i) => mutant(i % 2 ? 'NoCoverage' : 'Survived'))] }])) };
mkdirSync('reports/mutation', { recursive: true });
writeFileSync('reports/mutation/mutation.json', JSON.stringify(report));
writeFileSync('mutated.txt', files.join('\\n'));
`;

test('NB-56 recipes: mutants left in the changed files, with Stryker, hold per file and leave the other files at their lock', posixOnly, () => {
  const [block] = blocksOf('mutation.md');
  assert.equal(block.ratchets['mutants-left'].type, 'counts');
  assert.ok(block.judge.includes('stryker.config.json') && block.judge.includes('scripts/noback/**'), 'the config and the script are judged');
  const repo = recipeRepo(onMain({ judge: block.judge, ratchets: { 'mutants-left': block.ratchets['mutants-left'] } }), {
    'src/a.js': 'export const a = (x) => x + 1;\n',
    'src/b.js': 'export const b = (x) => x > 1;\n',
    'src/a.test.js': 'test("a", () => {});\n',
    'stryker.config.json': '{ "reporters": ["json"] }\n',
    'survivors.json': '{ "src/a.js": 0, "src/b.js": 1 }\n',
  }, { 'mutants-left': { 'src/b.js': 1 } });
  write(repo, 'node_modules/stryker-stub.mjs', STRYKER_STUB);
  write(repo, 'node_modules/.bin/stryker', '#!/bin/sh\nshift\nexec node "$(dirname "$0")/../stryker-stub.mjs" "$@"\n');
  chmodSync(join(repo, 'node_modules/.bin/stryker'), 0o755);
  write(repo, 'src/a.js', 'export const a = (x) => x + 2;\n');
  write(repo, 'survivors.json', '{ "src/a.js": 2, "src/b.js": 1 }\n');
  commitAll(repo, 'a change the tests do not check');
  const loose = cli(repo, ['check', '--base', 'main']);
  assert.equal(loose.status, 1, loose.stdout + loose.stderr);
  assert.match(loose.stdout, /✖ mutants-left\n {4}src\/a\.js {3}0 → 2/);
  assert.equal(readFileSync(join(repo, 'mutated.txt'), 'utf8'), 'src/a.js', 'only the changed source file is mutated');
  write(repo, 'survivors.json', '{ "src/a.js": 0, "src/b.js": 1 }\n');
  commitAll(repo, 'a test that kills them');
  const held = cli(repo, ['check', '--base', 'main', '--tight']);
  assert.equal(held.status, 0, held.stdout + held.stderr);
});

// Stands in for mutmut 3: `run` does nothing, `results` prints what mutmut-results.txt holds.
const MUTMUT_STUB = '#!/bin/sh\nif [ "$1" = run ]; then shift; printf "%s\\n" "$@" > mutmut-args.txt; exit 0; fi\nif [ "$1" = results ]; then cat mutmut-results.txt; fi\n';

test('NB-56 recipes: mutants left in the changed files, with mutmut, by module mapped back to its file', posixOnly, () => {
  const [, block] = blocksOf('mutation.md');
  assert.ok(block.judge.includes('setup.cfg'), 'the mutmut section is judged');
  const repo = recipeRepo(onMain({ judge: block.judge, ratchets: { 'mutants-left': block.ratchets['mutants-left'] } }), {
    'src/calc/__init__.py': 'def add(a, b):\n    return a + b\n',
    'src/calc/ops.py': 'def big(n):\n    return n > 10\n',
    'tests/test_calc.py': 'def test_add():\n    assert True\n',
    'setup.cfg': '[mutmut]\nsource_paths=src/calc\n',
    'mutmut-results.txt': '',
  }, { 'mutants-left': {} });
  const bin = tmp();
  write(bin, 'mutmut', MUTMUT_STUB);
  chmodSync(join(bin, 'mutmut'), 0o755);
  const env = { PATH: `${bin}:${process.env.PATH}` };
  write(repo, 'src/calc/ops.py', 'def big(n):\n    return n >= 10\n');
  write(repo, 'mutmut-results.txt', '    calc.ops.x_big__mutmut_1: survived\n    calc.ops.x_big__mutmut_2: no tests\n    calc.ops.x_big__mutmut_3: killed\n');
  commitAll(repo, 'a change the tests do not check');
  const loose = cli(repo, ['check', '--base', 'main'], { env });
  assert.equal(loose.status, 1, loose.stdout + loose.stderr);
  assert.match(loose.stdout, /✖ mutants-left\n {4}src\/calc\/ops\.py {3}0 → 2/);
  assert.equal(readFileSync(join(repo, 'mutmut-args.txt'), 'utf8'), 'calc.ops.x*\n');
});

test('NB-56 recipes: coverage as a run ratchet, from the summary of istanbul and of coverage.py', () => {
  const blocks = blocksOf('coverage.md');
  assert.equal(blocks.length, 2);
  const summaries = {
    'coverage/coverage-summary.json': '{ "total": { "lines": { "total": 40, "covered": 30, "pct": 75 } } }\n',
    'coverage.json': '{ "totals": { "percent_covered": 75.123456 } }\n',
  };
  for (const [index, file] of Object.keys(summaries).entries()) {
    const def = blocks[index].ratchets.coverage;
    assert.equal(def.type, 'number');
    assert.equal(def.better, 'higher');
    assert.match(def.run, new RegExp(`node scripts/noback/coverage\\.mjs ${file.replace('.', '\\.')}$`), 'the run ends with the script on the summary');
    // The tests that write the summary are left out: the summary is committed here instead.
    const plumbing = { ...def, run: `node scripts/noback/coverage.mjs ${file}` };
    const judged = Object.fromEntries(blocks[index].judge.filter((glob) => !glob.includes('*')).map((path) => [path, 'x\n']));
    const repo = recipeRepo({ judge: blocks[index].judge, ratchets: { coverage: plumbing } }, { ...judged, [file]: summaries[file], 'src/a.js': 'x\n' }, { coverage: 80 });
    git(repo, 'add', '-f', file);
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'coverage');
    const { status, stdout } = cli(repo, ['check', '--base', 'main']);
    assert.equal(status, 1, file);
    assert.match(stdout, /✖ coverage\n {4}80 → 75(\.12)?\n/, file);
  }
});

const RUNNERS = process.env.NOBACK_RECIPE_RUNNERS;

test('NB-56 recipes: the mutation recipe end to end with the real Stryker and mutmut (set NOBACK_RECIPE_RUNNERS)', { skip: RUNNERS ? false : 'needs NOBACK_RECIPE_RUNNERS, a folder with stryker/node_modules and py/venv' }, () => {
  const [stryker, mutmut] = blocksOf('mutation.md');
  const js = recipeRepo(onMain({ judge: stryker.judge, ratchets: { 'mutants-left': stryker.ratchets['mutants-left'] } }), {
    'package.json': '{ "name": "p", "private": true, "type": "module" }\n',
    'src/calc.js': 'export const add = (a, b) => a + b;\n',
    'src/calc.test.js': "import { test, expect } from 'vitest';\nimport { add } from './calc.js';\ntest('add', () => { expect(add(1, 2)).toBe(3); });\n",
    'stryker.config.json': '{ "testRunner": "vitest", "reporters": ["json"], "plugins": ["@stryker-mutator/vitest-runner"] }\n',
  }, { 'mutants-left': {} });
  symlinkSync(join(RUNNERS, 'stryker', 'node_modules'), join(js, 'node_modules'));
  write(js, 'src/calc.js', 'export const add = (a, b) => a + b;\nexport const isBig = (n) => n > 10;\n');
  commitAll(js, 'code no test checks');
  const left = cli(js, ['check', '--base', 'main']);
  assert.equal(left.status, 1, left.stdout + left.stderr);
  assert.match(left.stdout, /✖ mutants-left\n {4}src\/calc\.js {3}0 → [1-9]/);

  const py = recipeRepo(onMain({ judge: mutmut.judge, ratchets: { 'mutants-left': mutmut.ratchets['mutants-left'] } }), {
    'src/calc/__init__.py': 'def add(a, b):\n    return a + b\n',
    'tests/test_calc.py': 'from calc import add\n\ndef test_add():\n    assert add(1, 2) == 3\n',
    'setup.cfg': '[mutmut]\nsource_paths=src/calc\npytest_add_cli_args_test_selection=tests/\n',
    'pyproject.toml': '[tool.pytest.ini_options]\npythonpath = ["src"]\n',
  }, { 'mutants-left': {} });
  write(py, 'src/calc/__init__.py', 'def add(a, b):\n    return a + b\n\ndef is_big(n):\n    return n > 10\n');
  commitAll(py, 'code no test checks');
  const env = { PATH: `${join(RUNNERS, 'py', 'venv', 'bin')}:${process.env.PATH}` };
  const leftPy = cli(py, ['check', '--base', 'main'], { env });
  assert.equal(leftPy.status, 1, leftPy.stdout + leftPy.stderr);
  assert.match(leftPy.stdout, /✖ mutants-left\n {4}src\/calc\/__init__\.py {3}0 → [1-9]/);
  assert.ok(existsSync(join(py, 'mutants')));
});
