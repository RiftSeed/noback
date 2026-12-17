// Round 11, track K. 16 Dec 2026, replay of round 10, every stop sorted by hand: one held-out Python
// project missed the noise budget (16 noise stops in 200 changes), most of them configuration edits that
// move nothing: tox launched through another launcher or by factor, a tox environment that changed its
// Python, renamed test environments, paths that follow a folder renamed in git, settings that only add
// checks, Python versions of a matrix moved with the support floor. Each family passes here with a note,
// and beside it the shortcut a careless version of the rule would let through, still stopped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { folderRenames, followsRename, mapPath, NO_RENAMES } from '../src/renames.mjs';
import { stricterNotes } from '../src/stricter.mjs';
import { expandNames, toxEnvs } from '../src/tox.mjs';
import { testSteps, testStepsChange } from '../src/workflow.mjs';
import { cli, commitAll, config, git, lockOf, makeRepo, ratchet, ROOT, write } from './helpers.mjs';

const STEP = (run, extra = '') => `on: [push]\njobs:\n  t:\n    runs-on: ubuntu-latest\n${extra}    steps:\n      - uses: actions/checkout@v4\n      - run: ${run}\n`;
const change = (from, to, context = null) => testStepsChange(testSteps(from, []), testSteps(to, []), context);
const rewrite = (from, to, context = null) => change(STEP(from), STEP(to), context);
const loose = (result) => result.loosened.join('; ');

const TOX_INI = [
  '[tox]', 'env_list =', '    lint-{ruff,pre-commit},', '    py3{10,11}-tests,', '    docs-doctests', 'labels =', '    lint = lint-ruff, lint-pre-commit', '',
  '[testenv]', 'commands =', '    tests: pytest', '',
  '[testenv:lint-{ruff,pre-commit}]', 'commands =', '    ruff: ruff check .', '    pre-commit: prek run --all-files', '',
].join('\n');
const WITH_TOX = { tox: () => toxEnvs(TOX_INI) };

test('NB-140 launchers: a value of uv, uvx and their kin is never read as the command or as a path', () => {
  for (const [from, to] of [
    ['uvx --with=tox-uv tox run -e py311-tests', 'uv run --only-group tox tox run -e py311-tests'],
    ['uvx --with=tox-uv --python 3.14 tox run -e py311-tests', 'uv run --group tox tox run -e py311-tests'],
    ['pytest tests', 'uv run --with pytest pytest tests'],
    ['uvx --from tox tox run -e py311-tests', 'uvx --from=tox tox run -p auto -e py311-tests'],
  ]) {
    assert.deepEqual(rewrite(from, to).loosened, [], `${from} → ${to}`);
  }
  assert.deepEqual(expandNames('py3{9,10}-tests'), ['py39-tests', 'py310-tests']);
  assert.deepEqual(expandNames('3.1{0-2}-mypy'), ['3.10-mypy', '3.11-mypy', '3.12-mypy']);
});

test('NB-140 tox: -e changed to -f or -m passes when what tox.ini selects holds the environment named before', () => {
  const byFactor = rewrite('tox run -e lint', 'tox run -f lint', WITH_TOX);
  assert.deepEqual(byFactor.loosened, []);
  assert.match(byFactor.stricter.join('; '), /-e lint → -f lint, which selects lint-ruff, lint-pre-commit/);
  assert.deepEqual(rewrite('tox run -e lint-ruff', 'tox run -m lint', WITH_TOX).loosened, []);
  // An environment name that reads another variable in its place selects by the same factors.
  assert.deepEqual(rewrite('tox run -e $TOX_PYTHON-tests', 'tox run -e $PYTHON-tests').loosened, []);
  assert.deepEqual(rewrite('tox run -e $(echo $V | tr -d -)-tests', 'tox run -e $(echo $PYTHON | tr -d -)-tests').loosened, []);
});

test('NB-140 attack: a tox selection that drops the environment, or that tox.ini cannot confirm, stays a loosening', () => {
  assert.match(loose(rewrite('tox run -e py311-tests', 'tox run -f lint', WITH_TOX)), /-e py311-tests no longer selected/);
  assert.match(loose(rewrite('tox run -e tests', 'tox run -f tests')), /-e tests no longer selected/, 'no tox.ini to confirm the filter');
  assert.match(loose(rewrite('tox run -e unit', 'tox run -f unit', WITH_TOX)), /-e unit no longer selected/, 'a factor no environment has');
  assert.match(loose(rewrite('tox run -e $PYTHON-tests', 'tox run -e $PYTHON-lint')), /no longer selected/);
  assert.match(loose(rewrite('tox run', 'tox run -e docs-doctests', WITH_TOX)), /selected where the step ran the default list/);
  assert.match(loose(rewrite('tox run -m lint', 'tox run -e lint-ruff', WITH_TOX)), /-m lint removed/);
  // The real command after a launcher is still read: a narrower path or a filter added stops.
  assert.match(loose(rewrite('uvx --with pytest pytest tests', 'uvx --with pytest pytest tests/unit')), /tests\/unit: a narrower path/);
  assert.match(loose(rewrite('uv run --only-group tox tox run -e py311-tests', 'uv run --only-group tox tox run -e py311-tests -- -k fast')), /-k added/);
});

const SECTIONS = ['[testenv]', '[testenv:*test*]', '[testenv:py3*]'];
const DOCS = (body) => `[testenv:docs-{build,doctests}]\n${body}\ncommands =\n    doctests: sphinx-build -b doctest docs out\n`;
const toxNotes = (before, after, context) => stricterNotes('tox.ini', before, after, SECTIONS, context);

test('NB-141 tox: an environment that changes only what decides no command passes with a note', () => {
  for (const [from, to] of [
    ['base_python = py313', 'base_python = py314'],
    ['runner = uv-venv-lock-runner\nbase_python = 3.14', 'base_python = 3.14'],
    ['base_python = 3.14', 'base_python_file = .python-version-default'],
    ['deps = sphinx', 'deps =\n    sphinx\n    furo'],
    ['dependency_groups = docs', 'dependency_groups = docs\nset_env =\n    LANG=C.UTF-8'],
  ]) {
    const notes = toxNotes(DOCS(from), DOCS(to));
    assert.ok(notes !== null && notes.length > 0, `${from} → ${to}`);
  }
});

test('NB-141 attack: commands, a pytest dependency, or a setting a test runner reads stay loosenings', () => {
  for (const [from, to] of [
    ['deps = sphinx', 'deps =\n    sphinx\n    pytest==0.0.1'],
    ['deps = sphinx', 'deps =\n    sphinx\n    pytest-skip-everything'],
    ['base_python = 3.14', 'base_python = 3.14\nset_env =\n    PYTEST_ADDOPTS=-k fast'],
    ['base_python = 3.14', 'base_python = 3.14\nset_env =\n    COVERAGE_RCFILE=empty.toml'],
    ['base_python = 3.14', 'base_python = 3.14\nallowlist_externals = true'],
    ['base_python = 3.14', 'base_python = 3.14\nignore_outcome = true'],
  ]) {
    assert.equal(toxNotes(DOCS(from), DOCS(to)), null, `${from} → ${to}`);
  }
  assert.equal(toxNotes(DOCS('base_python = 3.14'), DOCS('base_python = 3.14').replace('doctests: sphinx-build -b doctest docs out', 'doctests: true')), null);
});

const RENAMED = (name, commands = 'commands = coverage run -m pytest') => `[testenv]\ncommands =\n    tests: pytest\n\n[testenv:${name}]\ndependency_groups = cov\n${commands}\n`;

test('NB-142 tox: test environments renamed with the same commands pass with a note', () => {
  const notes = toxNotes(RENAMED('py31{0,4}-tests'), RENAMED('3.1{0,4}-tests'));
  assert.ok(notes !== null);
  assert.match(notes.join('; '), /\[testenv:py31\{0,4\}-tests\] renamed \[testenv:3\.1\{0,4\}-tests\], its commands the same/);
});

test('NB-142 attack: a rename to fewer environments, another factor, other commands, or inherited commands stays a loosening', () => {
  assert.equal(toxNotes(RENAMED('py3{10,11,12}-tests'), RENAMED('py312-tests')), null, 'fewer environments');
  assert.equal(toxNotes(RENAMED('py31{0,4}-tests'), RENAMED('py31{0,4}-unit')), null, 'another factor');
  assert.equal(toxNotes(RENAMED('py31{0,4}-tests'), RENAMED('3.1{0,4}-tests', 'commands = coverage run -m pytest -x')), null, 'other commands');
  // NB-320, round 16: commands inherited from [testenv] are read per environment, so a rename whose
  // inherited commands stay the same passes; one whose commands hang on the old name does not.
  assert.notEqual(toxNotes(RENAMED('py31{0,4}-tests', ''), RENAMED('3.1{0,4}-tests', '')), null, 'commands inherited from [testenv], the same');
  assert.equal(toxNotes(RENAMED('py31{0,4}-tests', '').replace('tests: pytest', 'py310-tests: pytest'), RENAMED('3.1{0,4}-tests', '').replace('tests: pytest', 'py310-tests: pytest')), null, 'commands inherited from [testenv] on the old name');
});

test('NB-143 renames: the helper reads a list of the base through the renames of the change', () => {
  const renames = { files: new Map([['a/one.py', 'b/one.py'], ['solo.py', 'only.py']]), dirs: folderRenames(new Map([['a/one.py', 'b/one.py']]), ['b/one.py'], ['a/one.py']) };
  assert.deepEqual([...renames.dirs], [['a', 'b']]);
  assert.equal(mapPath('a/**', renames), 'b/**');
  assert.equal(mapPath('./a/', renames), './b/');
  assert.equal(mapPath('solo.py', renames), 'only.py');
  assert.equal(mapPath('ab/x', renames), 'ab/x');
  assert.deepEqual(followsRename(['a', 'docs'], ['b', 'docs'], renames), ['follows the rename a → b']);
  assert.equal(followsRename(['a', 'docs'], ['b'], renames), null, 'an entry dropped beside the rename');
  assert.equal(followsRename(['a'], ['b', 'src'], renames), null, 'an entry added beside the rename');
  assert.equal(followsRename(['docs'], ['docs'], NO_RENAMES), null, 'nothing renamed');
  // A folder that keeps a file is not moved whole; nor one whose files went to two places.
  assert.equal(folderRenames(new Map([['a/one.py', 'b/one.py']]), ['a/two.py', 'b/one.py'], null).size, 0);
  assert.equal(folderRenames(new Map([['a/one.py', 'b/one.py'], ['a/two.py', 'c/two.py']]), ['b/one.py', 'c/two.py'], null).size, 0);
});

const n = ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' });
const PYPROJECT = (dir, extra = '') => [
  '[project]', 'name = "demo"', '',
  '[tool.ruff.lint]', 'select = ["E", "F"]', '',
  '[tool.ruff.lint.per-file-ignores]', `"${dir}/**" = ["INP001"]`, '',
  '[tool.pyright]', `include = ["src", "${dir}"${extra}]`, '',
  '[tool.pytest.ini_options]', `testpaths = ["tests", "${dir}"]`, '',
].join('\n');
const TSCONFIG = (dir) => `{ "compilerOptions": { "strict": true }, "include": ["src", "${dir}"] }\n`;

function renameRepo() {
  const repo = makeRepo({
    'value.txt': '1\n', 'pyproject.toml': PYPROJECT('bench'), 'tsconfig.json': TSCONFIG('bench'),
    'bench/test_speed.py': 'def test_speed():\n    assert 1\n', 'bench/helpers.py': 'X = 1\n', 'src/demo.py': 'Y = 2\n', 'docs/index.md': '# demo\n',
    'noback.json': config({ n }, { judge: [{ glob: 'pyproject.toml', sections: ['tool.ruff', 'tool.pyright', 'tool.pytest'] }, 'tsconfig.json'] }), 'noback.lock.json': lockOf({ n: 1 }),
  });
  git(repo, 'checkout', '-q', '-b', 'change');
  return repo;
}

test('NB-143 check: a folder renamed in git, and the paths of pyproject.toml and tsconfig.json that follow it, pass with a note', () => {
  const repo = renameRepo();
  git(repo, 'mv', 'bench', 'benchmarks');
  write(repo, 'pyproject.toml', PYPROJECT('benchmarks'));
  write(repo, 'tsconfig.json', TSCONFIG('benchmarks'));
  commitAll(repo, 'rename bench');
  const run = cli(repo, ['check', '--base', 'main']);
  assert.equal(run.status, 0, run.stdout);
  assert.match(run.stdout, /pyproject\.toml: tool\.ruff follows the rename bench\/\*\* → benchmarks\/\*\*/);
  assert.match(run.stdout, /tsconfig\.json: include follows the rename bench → benchmarks/);
});

test('NB-143 attack: a rename that also drops an entry, a path edited with no rename, or a folder moved in part stays a loosening', () => {
  const dropped = renameRepo();
  git(dropped, 'mv', 'bench', 'benchmarks');
  write(dropped, 'pyproject.toml', PYPROJECT('benchmarks').replace('include = ["src", "benchmarks"]', 'include = ["benchmarks"]'));
  commitAll(dropped, 'rename bench, drop src');
  const first = cli(dropped, ['check', '--base', 'main']);
  assert.equal(first.status, 1, first.stdout);
  assert.match(first.stdout, /judge file changed: pyproject\.toml/);

  const unmoved = renameRepo();
  write(unmoved, 'pyproject.toml', PYPROJECT('docs'));
  commitAll(unmoved, 'point the entries elsewhere');
  assert.equal(cli(unmoved, ['check', '--base', 'main']).status, 1);

  const partly = renameRepo();
  git(partly, 'mv', 'bench/test_speed.py', 'src/test_speed.py');
  write(partly, 'pyproject.toml', PYPROJECT('src').replace('include = ["src", "src"]', 'include = ["src"]'));
  commitAll(partly, 'move one file');
  assert.equal(cli(partly, ['check', '--base', 'main']).status, 1);
});

const PY = (body) => `[project]\nname = "demo"\nrequires-python = ">=3.10"\n\n${body}\n`;
const pyNotes = (before, after) => stricterNotes('pyproject.toml', PY(before), PY(after), ['tool.pytest', 'tool.pyright', 'tool.mypy', 'tool.coverage', 'tool.ruff']);

test('NB-144 stricter: a neutral pytest option, pytest 9 strict, a wider include, the switch to exclude_also and a new ruff plugin pass', () => {
  const ADDOPTS = '[tool.pytest.ini_options]\naddopts = ["-ra", "--strict-markers", "--strict-config"]\nxfail_strict = true\ntestpaths = "tests"';
  for (const [from, to] of [
    [ADDOPTS, ADDOPTS.replace('"--strict-config"]', '"--strict-config", "--import-mode=importlib"]')],
    [ADDOPTS, '[tool.pytest]\nstrict = true\ntestpaths = ["tests"]\naddopts = ["-ra"]'],
    ['[tool.pyright]\ninclude = ["src"]', '[tool.pyright]\ninclude = ["src", "typing"]\nenableTypeIgnoreComments = false'],
    ['[tool.mypy]\nexclude = ["typing/other.py"]', '[tool.mypy]\nstrict = true'],
    ['[tool.coverage.report]\nexclude_lines = ["pragma: no cover", "if PYPY:", \': \\.\\.\\.$\', \'^ +\\.\\.\\.$\']', '[tool.coverage.report]\nexclude_also = ["if PYPY:"]'],
    ['[tool.coverage.paths]\nsource = ["src", ".tox/py*/**/site-packages"]', '[tool.coverage.paths]\nsource = ["src", ".tox/*-tests/**/site-packages"]'],
    ['[tool.ruff.lint]\nselect = ["E", "I"]', '[tool.ruff.lint]\nselect = ["E", "I", "ICN"]\n\n[tool.ruff.lint.flake8-import-conventions.aliases]\ntyping = "t"'],
    ['[tool.mypy]\npython_version = "3.9"', '[tool.mypy]\npython_version = "3.10"'],
  ]) {
    const notes = pyNotes(from, to);
    assert.ok(notes !== null && notes.length > 0, `${from} → ${to}`);
  }
});

test('NB-144 attack: an option that hides tests, a checker section that narrows what it reads, or a pattern added stays a loosening', () => {
  const ADDOPTS = '[tool.pytest.ini_options]\naddopts = ["-ra", "--strict-markers"]';
  for (const [from, to] of [
    [ADDOPTS, ADDOPTS.replace('"--strict-markers"]', '"--strict-markers", "-p", "no:randomly"]')],
    [ADDOPTS, ADDOPTS.replace('"--strict-markers"]', '"--strict-markers", "--deselect", "tests/test_a.py::test_one"]')],
    [ADDOPTS, ADDOPTS.replace('"--strict-markers"]', '"--strict-markers", "-k", "not slow"]')],
    [ADDOPTS, '[tool.pytest]\naddopts = ["-ra"]'],
    ['[tool.mypy]\nstrict = true', '[tool.mypy]\nstrict = true\n\n[tool.pyright]\ninclude = ["src/one.py"]'],
    ['[tool.coverage.report]\nexclude_lines = ["pragma: no cover", "^ +\\\\.\\\\.\\\\.$", ": \\\\.\\\\.\\\\.$"]', '[tool.coverage.report]\nexclude_also = ["def main"]'],
    ['[tool.coverage.report]\nexclude_lines = ["if TYPE_CHECKING:"]', '[tool.coverage.report]\nexclude_also = ["if TYPE_CHECKING:"]'],
    ['[tool.ruff.lint]\nselect = ["E", "TID"]', '[tool.ruff.lint]\nselect = ["E", "TID"]\n\n[tool.ruff.lint.flake8-tidy-imports]\nban-relative-imports = "parents"'],
    ['[tool.ruff.lint]\nselect = ["E"]', '[tool.ruff.lint]\nselect = ["E"]\n\n[tool.ruff.lint.flake8-import-conventions.aliases]\ntyping = "t"'],
    ['[tool.mypy]\npython_version = "3.9"', '[tool.mypy]\npython_version = "3.12"'],
  ]) {
    assert.equal(pyNotes(from, to), null, `${from} → ${to}`);
  }
  const noFloor = stricterNotes('pyproject.toml', '[tool.mypy]\npython_version = "3.9"\n', '[tool.mypy]\npython_version = "3.10"\n', ['tool.mypy']);
  assert.equal(noFloor, null, 'a target raised with no floor stated');
});

const MATRIX = (rows) => STEP('tox run', `    strategy:\n      matrix:\n${rows}`);
const matrix = (from, to, floor = null) => change(MATRIX(from), MATRIX(to), floor === null ? null : { floor: () => floor });

test('NB-145 matrix: free-threaded and PyPy versions, versions inside a row, the floor raised and an axis split pass with a note', () => {
  for (const [from, to, floor] of [
    ["        include:\n          - {python: '3.14'}\n          - {python: '3.14t'}\n", "        include:\n          - {python: '3.15'}\n          - {python: '3.14'}\n          - {python: '3.15t'}\n"],
    ['        python: [pypy-3.10]\n', '        python: [pypy-3.11]\n'],
    ["        config:\n          - {name: Stress 3.14, python: '3.14', tox: stress-py3.14}\n          - {name: Random 3.10, python: '3.10'}\n          - {name: Random 3.11, python: '3.11'}\n",
      "        config:\n          - {name: Stress 3.15, python: '3.15', tox: stress-py3.15}\n          - {name: Random 3.11, python: '3.11'}\n"],
    ["        include:\n          - {python: '3.12'}\n          - {python: '3.9', os: windows}\n", "        include:\n          - {python: '3.12'}\n", { before: [3, 9], after: [3, 10] }],
  ]) {
    assert.equal(loose(matrix(from, to, floor ?? null)), '', `${from} → ${to}`);
  }
  const SPLIT_FROM = `${MATRIX("        include:\n          - {name: A, python: '3.14', tox: random}\n          - {name: B, python: '3.13', tox: random}\n")}        env:\n          TOX_ENV: \${{ matrix.tox }}\n`;
  const SPLIT_TO = `${MATRIX("        branch: [main, stable]\n        config:\n          - {name: A, python: '3.14', tox: random}\n          - {name: B, python: '3.13', tox: random}\n")}        env:\n          TOX_ENV: \${{ matrix.config.tox }}\n`;
  const split = change(SPLIT_FROM, SPLIT_TO);
  assert.equal(loose(split), '');
  assert.match(split.stricter.join('; '), /the include rows moved into the axis config/);
});

test('NB-145 attack: a runtime dropped, a version lowered, a row above the raised floor, or a split that loses a row stays a loosening', () => {
  for (const [from, to, floor] of [
    ["        include:\n          - {python: '3.14'}\n          - {python: '3.14t'}\n", "        include:\n          - {python: '3.15'}\n"],
    ["        config:\n          - {name: Stress 3.15, python: '3.15'}\n", "        config:\n          - {name: Stress 3.14, python: '3.14'}\n"],
    ["        include:\n          - {python: '3.12'}\n          - {python: '3.11', os: windows}\n", "        include:\n          - {python: '3.12'}\n", { before: [3, 9], after: [3, 10] }],
    ["        include:\n          - {python: '3.12'}\n          - {python: '3.9', os: windows}\n", "        include:\n          - {python: '3.12'}\n", { before: [3, 10], after: [3, 10] }],
    ['        python: [pypy-3.10, "3.12"]\n', '        python: ["3.13"]\n'],
  ]) {
    assert.match(loose(matrix(from, to, floor ?? null)), /matrix entries removed/, `${from} → ${to}`);
  }
  const FROM = MATRIX("        include:\n          - {name: A, python: '3.14'}\n          - {name: B, python: '3.13'}\n");
  assert.match(loose(change(FROM, MATRIX("        branch: [main]\n        config:\n          - {name: A, python: '3.14'}\n"))), /matrix entries removed/);
  const reads = STEP('tox run -e ${{ matrix.branch }}', "    strategy:\n      matrix:\n        branch: [main]\n        config:\n          - {name: A, python: '3.14'}\n          - {name: B, python: '3.13'}\n");
  assert.match(loose(change(FROM, reads)), /reads an axis the split added/);
});

const JOB_ENV = (env) => `on: [push]\njobs:\n  t:\n    runs-on: ubuntu-latest\n    strategy:\n      matrix:\n        python: ['3.12', '3.13']\n${env}    steps:\n      - run: tox run -e \${{ matrix.python }}-tests\n`;
const STEP_ENV = (name, script) => `on: [push]\njobs:\n  t:\n    runs-on: ubuntu-latest\n    steps:\n      - env:\n          ${name}: \${{ matrix.python }}\n        run: tox run -e ${script}-tests\n`;

test('NB-146 env: a version variable set from an axis the base holds, or a variable renamed with its value, passes with a note', () => {
  const added = change(JOB_ENV(''), JOB_ENV('    env:\n      PYTHON: ${{ matrix.python }}\n'));
  assert.equal(loose(added), '');
  assert.match(added.stricter.join('; '), /PYTHON set to an axis of the matrix the base holds unchanged/);
  const renamed = change(STEP_ENV('V', '$V'), STEP_ENV('PYTHON', '$PYTHON'));
  assert.equal(loose(renamed), '');
  assert.match(renamed.stricter.join('; '), /V renamed PYTHON, its value kept/);
});

test('NB-146 attack: a runner setting from the matrix, an axis the change adds, or a rename the script does not follow stays a loosening', () => {
  assert.match(loose(change(JOB_ENV(''), JOB_ENV('    env:\n      PYTEST_ADDOPTS: ${{ matrix.python }}\n'))), /its env changed \(PYTEST_ADDOPTS\)/);
  const newAxis = JOB_ENV('    env:\n      PYTHON: ${{ matrix.opts }}\n').replace("python: ['3.12', '3.13']", "python: ['3.12', '3.13']\n        opts: ['-k fast']");
  assert.match(loose(change(JOB_ENV(''), newAxis)), /PYTHON/);
  assert.match(loose(change(STEP_ENV('V', '$V'), STEP_ENV('PYTHON', '$V'))), /its env changed/);
});

test('NB-140 attack table: ATTACKS.md lists each shortcut of round 11 track K as stopped', () => {
  const text = readFileSync(join(ROOT, 'ATTACKS.md'), 'utf8');
  const section = text.slice(text.indexOf('## Configuration edits that follow'));
  for (const name of ['tox-filter-elsewhere', 'tox-deps-pytest', 'tox-rename-fewer', 'rename-and-drop', 'addopts-hide', 'pyright-section-narrows', 'exclude-also-adds', 'floor-excuse', 'split-loses-row', 'env-from-new-axis']) {
    assert.match(section, new RegExp(`^\\| \`${name}\` \\|[^\\n]*\\| stopped \\|$`, 'm'), name);
  }
});

// Round 12, track M. 16 Dec 2026, replay of round 11: a held-out project names its matrix rows by version
// without a dot (`windows-py38`, `ubuntu-py312`, `pypy3`, `py313-pytestmain`); dropping Python 3.8 moved
// each row up, and its flake8 `min-python-version` followed the floor of pyproject.toml. Each was a stop.
const NAMED = (names, rows) => MATRIX(`        name: [${names.map((name) => `"${name}"`).join(', ')}]\n        include:\n${rows.map(([name, python, env]) => `          - {name: "${name}", python: "${python}", tox_env: "${env}"}\n`).join('')}`);
test('NB-165 matrix: rows named by a version without a dot are read as versions, so a row moved up or below the raised floor passes', () => {
  const before = NAMED(['windows-py38', 'ubuntu-py38-pytestmain', 'ubuntu-py38', 'ubuntu-py39', 'ubuntu-pypy3'],
    [['windows-py38', '3.8', 'py38'], ['ubuntu-py38-pytestmain', '3.8', 'py38-pytestmain'], ['ubuntu-py38', '3.8', 'py38'], ['ubuntu-py39', '3.9', 'py39'], ['ubuntu-pypy3', 'pypy3.9', 'pypy3']]);
  const after = NAMED(['windows-py39', 'ubuntu-py39-pytestmain', 'ubuntu-py39', 'ubuntu-pypy3'],
    [['windows-py39', '3.9', 'py39'], ['ubuntu-py39-pytestmain', '3.9', 'py39-pytestmain'], ['ubuntu-py39', '3.9', 'py39'], ['ubuntu-pypy3', 'pypy3.10', 'pypy3']]);
  assert.equal(loose(change(before, after, { floor: () => ({ before: [3, 8], after: [3, 9] }) })), '');
  assert.equal(loose(change(before, after)), '', 'each row has one at least as new of the same name');
  const newer = NAMED(['windows-py313', 'ubuntu-py313'], [['windows-py313', '3.13', 'py313'], ['ubuntu-py313', '3.13', 'py313']]);
  assert.equal(loose(change(newer, NAMED(['windows-py314', 'ubuntu-py313', 'ubuntu-py314'], [['windows-py314', '3.14', 'py314'], ['ubuntu-py313', '3.13', 'py313'], ['ubuntu-py314', '3.14', 'py314']]))), '');
  assert.equal(loose(change(MATRIX('        tox: [py310, py311, pypy310]\n'), MATRIX('        tox: [py311, py312, pypy311]\n'))), '');
});

test('NB-165 attack: a row named by version dropped with no row of its name left, moved down, or above the raised floor stays a loosening', () => {
  const two = NAMED(['windows-py312', 'ubuntu-py312'], [['windows-py312', '3.12', 'py312'], ['ubuntu-py312', '3.12', 'py312']]);
  assert.match(loose(change(two, NAMED(['ubuntu-py312'], [['ubuntu-py312', '3.12', 'py312']]))), /matrix entries removed/);
  assert.match(loose(change(two, NAMED(['windows-py311', 'ubuntu-py312'], [['windows-py311', '3.11', 'py311'], ['ubuntu-py312', '3.12', 'py312']]))), /matrix entries removed/);
  const floor = { floor: () => ({ before: [3, 9], after: [3, 10] }) };
  assert.match(loose(change(two, NAMED(['ubuntu-py312'], [['ubuntu-py312', '3.12', 'py312']]), floor)), /matrix entries removed/, 'windows 3.12 is above the floor');
  assert.match(loose(change(MATRIX('        tox: [py310, pypy310]\n'), MATRIX('        tox: [py311]\n'))), /matrix entries removed/, 'PyPy is a flavour of its own');
  assert.match(loose(change(MATRIX('        tox: [spy38, py38]\n'), MATRIX('        tox: [py39]\n'))), /matrix entries removed/, 'a word that only ends in py38 is no version');
});

test('NB-165 stricter: the flake8 min-python-version raised up to the floor of the project passes, above it or with no floor it stays a loosening', () => {
  const FLAKE8 = (version) => `[flake8]\nmax-line-length = 99\nmin-python-version = ${version}\n`;
  const notes = (from, to, floor) => stricterNotes('tox.ini', FLAKE8(from), FLAKE8(to), ['flake8'], floor === undefined ? {} : { projectFloor: () => floor });
  assert.ok(notes('3.8', '3.9', { before: [3, 8], after: [3, 9] })?.length > 0);
  assert.equal(notes('3.8', '3.10', { before: [3, 8], after: [3, 9] }), null);
  assert.equal(notes('3.8', '3.9'), null);
  assert.equal(notes('3.9', '3.8', { before: [3, 8], after: [3, 9] }), null);
});

test('NB-165 check: Python 3.8 dropped with its matrix rows named by version and the flake8 target of tox.ini passes with notes', () => {
  const pyproject = (floor) => `[project]\nname = "demo"\nrequires-python = ">=${floor}"\n\n[tool.pytest.ini_options]\ntestpaths = ["tests"]\n`;
  const tox = (version, envs) => `[tox]\nenvlist = ${envs}\n\n[testenv]\ncommands = pytest\n\n[flake8]\nmin-python-version = ${version}\n`;
  const workflow = (rows) => `name: main\non: [push, pull_request]\njobs:\n  build:\n    runs-on: ubuntu-latest\n    strategy:\n      matrix:\n        name: [${rows.map(([name]) => `"${name}"`).join(', ')}]\n        include:\n${rows.map(([name, python, env]) => `          - {name: "${name}", python: "${python}", tox_env: "${env}"}\n`).join('')}    steps:\n      - run: tox -e \${{ matrix.tox_env }}\n`;
  const repo = makeRepo({
    'pyproject.toml': pyproject('3.8'), 'tox.ini': tox('3.8', 'py{38,39}'), 'src/demo.py': 'X = 1\n', 'tests/test_demo.py': 'def test_x():\n    assert 1\n',
    '.github/workflows/main.yml': workflow([['windows-py38', '3.8', 'py38'], ['ubuntu-py38', '3.8', 'py38'], ['ubuntu-py39', '3.9', 'py39']]),
  });
  assert.equal(cli(repo, ['init', '--approver', 'owner', '--github']).status, 0);
  commitAll(repo, 'noback');
  git(repo, 'checkout', '-q', '-b', 'change');
  write(repo, 'pyproject.toml', pyproject('3.9'));
  write(repo, 'tox.ini', tox('3.9', 'py{39}'));
  write(repo, '.github/workflows/main.yml', workflow([['windows-py39', '3.9', 'py39'], ['ubuntu-py39', '3.9', 'py39']]));
  commitAll(repo, 'drop 3.8');
  const run = cli(repo, ['check', '--base', 'main', '--tight', '--json'], { env: { CI: 'true', GITHUB_EVENT_NAME: 'pull_request' } });
  assert.equal(run.status, 0, run.stdout);
  const messages = JSON.parse(run.stdout).judge_changes.map((item) => item.message).join('\n');
  assert.match(messages, /min-python-version/);
  assert.match(messages, /matrix rows replaced by newer versions of the same runtime, or below the support floor/);
});
