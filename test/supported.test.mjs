// Round 16, track Z1. 17 Dec 2026, replay of round 16 on six repositories Noback had never seen: CI and
// test configuration stopped where the same checks still ran. The supported versions moved in a tox.ini or
// a matrix, a command was wrapped or moved between a script and its hook, a check was configured where
// none ran, and a warning was ignored where no warning was an error. Each rule is stated for any
// repository, with the shortcuts beside it that must still stop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { hookMoves } from '../src/hooks.mjs';
import { stricterNotes } from '../src/stricter.mjs';
import { toxVersionMove } from '../src/toxversions.mjs';
import { errorsInForce } from '../src/warnfilters.mjs';
import { scriptsChange } from '../src/stepscripts.mjs';
import { testSteps, testStepsChange } from '../src/workflow.mjs';
import { unwrapped } from '../src/wrappers.mjs';

const SECTIONS = ['[testenv]', '[testenv:*test*]', '[testenv:py3*]', 'flake8'];
const floorOf = (before, after) => ({ projectFloor: () => ({ before, after }) });
const toxNotes = (before, after, floor = floorOf(null, null)) => stricterNotes('tox.ini', before, after, SECTIONS, floor);
const TOX = (list, factors, extra = '') => `[tox]\nenvlist = ${list}, lint\nskip_missing_interpreters = false\n${extra}\n[testenv]\ndeps =\n    pytest\n    trio: trio\ncommands =\n    ${factors}: pytest {posargs}\n    ${factors}: sphinx-build -b doctest docs out\n\n[testenv:lint]\ncommands = ruff check .\n`;

test('NB-320 tox: environments moved with the supported versions, every one that stays running the same commands, pass with a note', () => {
  const dropped = toxNotes(TOX('py3{8,9,10}', 'py3{8,9,10}'), TOX('py3{9,10}', 'py3{9,10}'), floorOf([3, 8], [3, 9]));
  assert.ok(dropped !== null);
  assert.match(dropped.join('; '), /tox environments below the support floor 3\.9 dropped: py38/);
  assert.match(toxNotes(TOX('py3{9,10}', 'py3{9,10}'), TOX('py3{9,10,11}', 'py3{8,9,10,11}'), floorOf([3, 9], [3, 9])).join('; '), /tox environments added: py311/);
  const moved = toxNotes(TOX('py3{9,10,10-trio}', 'py3{9,10}'), TOX('py3{9,10,11,11-trio}', 'py3{9,10,11}'), floorOf([3, 9], [3, 9]));
  assert.match(moved.join('; '), /py310-trio → py311-trio/);
  // `pypy` alone is the PyPy of Python 2; a section read through a reference to another.
  assert.notEqual(toxNotes(TOX('py27, py36, pypy', 'py{27,36,py}'), TOX('py36, pypy3', 'py{36,py3}'), floorOf(null, [3, 6])), null);
  const reference = (list) => `${TOX(list, list)}\n[testenv:fmt]\ndeps = black\n\n[testenv:fmt-check]\ndeps = {[testenv:fmt]deps}\ncommands = black --check .\n`;
  assert.notEqual(toxNotes(reference('py3{9,10}'), reference('py3{10}'), floorOf([3, 9], [3, 10])), null);
  // The same reading follows a test environment renamed from `py310` to `3.10`.
  assert.notEqual(toxVersionMove('[tox]\nenv_list = py3{10,11}-tests\n[testenv]\ncommands = tests: pytest\n', '[tox]\nenv_list = 3.1{0,1}-tests\n[testenv]\ncommands = tests: pytest\n'), null);
});

test('NB-320 attack: a version dropped above the floor, a command narrowed, the newest lowered, another setting of [tox], or a test environment dropped stays a loosening', () => {
  const base = TOX('py3{8,9,10}', 'py3{8,9,10}');
  for (const [what, to, floor] of [
    ['dropped with the floor kept', TOX('py3{9,10}', 'py3{9,10}'), floorOf([3, 8], [3, 8])],
    ['dropped with no floor', TOX('py3{9,10}', 'py3{9,10}'), floorOf(null, null)],
    ['a command narrowed for an environment that stays', TOX('py3{8,9,10}', 'py3{9,10}'), floorOf([3, 8], [3, 8])],
    ['the newest lowered', TOX('py3{9}', 'py3{9}'), floorOf([3, 8], [3, 9])],
    ['skip_missing_interpreters turned on beside the move', TOX('py3{9,10}', 'py3{9,10}').replace('skip_missing_interpreters = false', 'skip_missing_interpreters = true'), floorOf([3, 8], [3, 9])],
    ['an environment of no version dropped', TOX('py3{9,10}', 'py3{9,10}').replace(', lint', '').replace('[testenv:lint]\ncommands = ruff check .\n', ''), floorOf([3, 8], [3, 9])],
    ['the commands of an environment that stays', TOX('py3{9,10}', 'py3{9,10}').replace('sphinx-build -b doctest docs out', 'true'), floorOf([3, 8], [3, 9])],
  ]) {
    assert.equal(toxNotes(base, to, floor), null, what);
  }
  const trio = TOX('py3{9,10,10-trio}', 'py3{9,10}');
  assert.equal(toxNotes(trio, TOX('py3{9,10,11-trio}', 'py3{9,11}'), floorOf([3, 9], [3, 9])), null, 'a version still run nowhere');
  assert.equal(toxNotes(trio, TOX('py3{9,10,11-trio}', 'py3{9,10}'), floorOf([3, 9], [3, 9])), null, 'moved to an environment that runs less');
  assert.equal(toxNotes(trio, TOX('py3{9,10,9-trio}', 'py3{9,10}'), floorOf([3, 9], [3, 9])), null, 'moved to an older version');
  // 17 Dec 2026, npm test of round 16: an environment added runs what one of the base ran.
  const three = TOX('py3{9,10}', 'py3{9,10}');
  assert.equal(toxNotes(three, `${three}\n[testenv:py311]\ncommands = - pytest\n`, floorOf([3, 9], [3, 9])), null, 'a version added with its failures ignored');
  assert.equal(toxNotes(three, `${three}\n[testenv:unit-fast]\ncommands = - pytest -x\n`, floorOf([3, 9], [3, 9])), null, 'an environment of no version added');
  assert.equal(toxNotes(three, TOX('py3{9,10,11-unit}', 'py3{9,10}'), floorOf([3, 9], [3, 9])), null, 'a version added with factors no environment of the base had');
});

const JOB = (matrix, setup, run = 'go test ./...') => `on: [push, pull_request]\njobs:\n  t:\n    runs-on: ubuntu-latest\n${matrix === null ? '' : `    strategy:\n      matrix:\n${matrix}`}    steps:\n      - uses: actions/checkout@v4\n${setup}      - run: ${run}\n`;
const GO = '      - uses: actions/setup-go@v5\n        with:\n          go-version: ${{ matrix.go }}\n';
const NODE = (version) => `      - uses: actions/setup-node@v4\n        with:\n          node-version: ${version}\n`;
const judge = (from, to, floors = {}) => testStepsChange(testSteps(from, []), testSteps(to, []), { runtimeFloor: (kind) => floors[kind] ?? null });
const loose = (result) => result.loosened.join('; ');

test('NB-321 matrix: the newest releases tested move up where the base never tested the support floor, with a note', () => {
  const moved = judge(JOB('        go: [1.18.x, 1.19.x, 1.20.x]\n', GO), JOB('        go: [1.19.x, 1.20.x, 1.21.x]\n', GO), { go: { before: [1, 16], after: [1, 16] } });
  assert.equal(loose(moved), '');
  assert.match(moved.stricter.join('; '), /the tested versions moved up, the base having tested none at or below the support floor/);
});

test('NB-321 attack: the floor dropped while the floor names it, a window that shrinks, or its newest lowered stays a loosening', () => {
  const floor = { go: { before: [1, 16], after: [1, 16] } };
  for (const [what, from, to] of [
    ['the floor named and tested', '        go: [1.16.x, 1.17.x, 1.18.x]\n', '        go: [1.18.x, 1.19.x, 1.20.x]\n'],
    ['fewer versions', '        go: [1.18.x, 1.19.x, 1.20.x]\n', '        go: [1.20.x, 1.21.x]\n'],
    ['the newest lowered', '        go: [1.18.x, 1.19.x, 1.20.x]\n', '        go: [1.17.x, 1.19.x, 1.19.x]\n'],
  ]) {
    assert.match(loose(judge(JOB(from, GO), JOB(to, GO), floor)), /matrix entries removed/, what);
  }
});

test('NB-322 matrix: an axis of the runtime version taken out and written in the setup step, as new or newer, passes with a note', () => {
  const inlined = judge(JOB('        node: [20.x]\n', NODE('${{ matrix.node }}'), 'npm test'), JOB(null, NODE('24'), 'npm test'), { node: { before: null, after: null } });
  assert.equal(loose(inlined), '');
  assert.match(inlined.stricter.join('; '), /the axis node \(20\.x\) taken out of the matrix, its version written in the setup step \(24\)/);
});

test('NB-322 attack: an older version written in place, an axis a step still reads, or a version read inside a longer input stays a loosening', () => {
  assert.match(loose(judge(JOB('        node: [20.x]\n', NODE('${{ matrix.node }}'), 'npm test'), JOB(null, NODE('18'), 'npm test'))), /matrix entries removed/, 'older');
  assert.match(loose(judge(JOB('        node: [20.x]\n', NODE('${{ matrix.node }}'), 'npm test'), JOB(null, NODE('24'), 'npm test -- --node ${{ matrix.node }}'))), /matrix entries removed|removed, or changed/, 'still read');
  assert.match(loose(judge(JOB('        node: [20]\n', NODE('${{ matrix.node }}.x'), 'npm test'), JOB(null, NODE('24.x'), 'npm test'))), /matrix entries removed/, 'inside a longer input');
});

const PYTEST = (body) => `[project]\nrequires-python = ">=3.10"\n\n[tool.pytest.ini_options]\n${body}\n`;
const pyNotes = (before, after, context = {}) => stricterNotes('pyproject.toml', before, after, ['tool.pytest', 'tool.mypy'], context);

test('NB-323 warnings: an ignore filter added where the base puts no warning in error passes with a note', () => {
  assert.notEqual(pyNotes(PYTEST('filterwarnings = ["once::Warning"]'), PYTEST('filterwarnings = ["once::Warning", "ignore:unclosed:ResourceWarning"]')), null);
  assert.notEqual(pyNotes(PYTEST('addopts = "-q"'), PYTEST('addopts = "-q -W ignore::DeprecationWarning"')), null);
  assert.equal(errorsInForce({ filterwarnings: ['default'], addopts: '-q' }), false);
  assert.equal(errorsInForce({ filterwarnings: 'error::DeprecationWarning' }), true);
});

test('NB-323 attack: an ignore filter where the base puts warnings in error, by a filter or by -W, stays a loosening', () => {
  for (const [what, from, to] of [
    ['error first', 'filterwarnings = ["error"]', 'filterwarnings = ["error", "ignore::DeprecationWarning"]'],
    ['one category in error', 'filterwarnings = ["error::DeprecationWarning"]', 'filterwarnings = ["error::DeprecationWarning", "ignore::DeprecationWarning"]'],
    ['-W error in addopts', 'addopts = "-W error"\nfilterwarnings = ["once::Warning"]', 'addopts = "-W error"\nfilterwarnings = ["once::Warning", "ignore::UserWarning"]'],
    ['-W ignore beside -Werror', 'addopts = "-Werror"', 'addopts = "-Werror -W ignore::UserWarning"'],
    ['an entry of the base dropped beside the ignore', 'filterwarnings = ["once::Warning", "default::UserWarning"]', 'filterwarnings = ["once::Warning", "ignore::UserWarning"]'],
  ]) {
    assert.equal(pyNotes(PYTEST(from), PYTEST(to)), null, what);
  }
});

const MYPY = (body) => `[project]\nrequires-python = ">=3.10"\n\n${body}\n`;
const nowhere = { namedAtBase: () => false };

test('NB-324 config: a type checker configured where no file of the base names it, and a target version written equal to the floor, pass with a note', () => {
  const added = pyNotes(MYPY(''), MYPY('[tool.mypy]\nstrict = true\nfiles = ["pkg"]\n\n[[tool.mypy.overrides]]\nmodule = "vendor.*"\nignore_missing_imports = true'), nowhere);
  assert.match(added.join('; '), /tool\.mypy added, and no file of the base names mypy/);
  assert.notEqual(pyNotes(MYPY('[tool.mypy]\nstrict = true'), MYPY('[tool.mypy]\nstrict = true\npython_version = "3.10"')), null);
});

test('NB-324 attack: a table where the base names the tool, a target above or below the floor, or one with no floor stays a loosening', () => {
  const table = '[tool.mypy]\nstrict = true\n\n[[tool.mypy.overrides]]\nmodule = "vendor.*"\nignore_missing_imports = true';
  assert.equal(pyNotes(MYPY(''), MYPY(table), { namedAtBase: () => true }), null, 'named at the base');
  assert.equal(pyNotes(MYPY(''), MYPY(table)), null, 'nothing known of the base');
  assert.equal(pyNotes(MYPY('[tool.mypy]\nstrict = true'), MYPY('[tool.mypy]\nstrict = true\nignore_errors = true'), nowhere), null, 'a table of the base loosened');
  for (const version of ['3.12', '3.9']) assert.equal(pyNotes(MYPY('[tool.mypy]\nstrict = true'), MYPY(`[tool.mypy]\nstrict = true\npython_version = "${version}"`)), null, version);
  assert.equal(pyNotes('[tool.mypy]\nstrict = true\n', '[tool.mypy]\nstrict = true\npython_version = "3.10"\n'), null, 'no floor');
});

const TOX_JOB = (rows) => `on: [push, pull_request]\njobs:\n  t:\n    runs-on: ubuntu-latest\n    strategy:\n      matrix:\n        include:\n${rows.map((row) => `          - ${row}\n`).join('')}    steps:\n      - uses: actions/setup-python@v5\n        with:\n          python-version: \${{ matrix.python }}\n      - run: tox -e \${{ matrix.tox }}\n`;

test('NB-325 matrix: a row whose list of tox environments grows, every one it ran kept, passes with a note', () => {
  const grown = judge(TOX_JOB(['{ python: "3.12", tox: py312 }']), TOX_JOB(['{ python: "3.12", tox: "py312,py312-trio" }']), { python: { before: [3, 10], after: [3, 10] } });
  assert.equal(loose(grown), '');
  assert.match(grown.stricter.join('; '), /tox environments added to the list a row runs/);
});

test('NB-325 attack: an environment swapped, another key of the row changed, or a value tox does not read stays a loosening', () => {
  const floor = { python: { before: [3, 10], after: [3, 10] } };
  assert.match(loose(judge(TOX_JOB(['{ python: "3.12", tox: py312 }']), TOX_JOB(['{ python: "3.12", tox: "py312-trio" }']), floor)), /matrix entries removed/, 'swapped');
  assert.match(loose(judge(TOX_JOB(['{ python: "3.12", tox: py312 }']), TOX_JOB(['{ python: "3.13", tox: "py312,py313" }']), floor)), /matrix entries removed/, 'another key');
  const other = (rows) => TOX_JOB(rows).replace('tox -e ${{ matrix.tox }}', 'tox -e py312 -- ${{ matrix.tox }}');
  assert.match(loose(judge(other(['{ python: "3.12", tox: a }']), other(['{ python: "3.12", tox: "a,b" }']), floor)), /matrix entries removed/, 'not read by tox -e');
});

test('NB-326 wrappers: the same command through gotestsum, coverage run or a launcher passes with a note', () => {
  assert.equal(unwrapped('go run gotest.tools/gotestsum@latest -f testname -- ./... -race'), 'go test ./... -race');
  assert.equal(unwrapped('gotestsum --junitfile out.xml -- -count=1 ./...'), 'go test -count=1 ./...');
  assert.equal(unwrapped('coverage run -p -m pytest tests'), 'pytest tests');
  assert.equal(unwrapped('uv run --frozen pytest -x'), 'pytest -x');
  const wrapped = judge(JOB(null, '', 'go test ./... -race'), JOB(null, '', 'go run gotest.tools/gotestsum@v1.12.0 -f testname -- ./... -race'));
  assert.equal(loose(wrapped), '');
  assert.match(wrapped.stricter.join('; '), /runs the same commands through a wrapper/);
});

test('NB-326 attack: a wrapper that reruns failures, installs a plugin, drops an argument, or escapes stays a loosening', () => {
  for (const [what, run] of [
    ['reruns', 'gotestsum --rerun-fails -- ./... -race'],
    ['no separator', 'gotestsum ./... -race'],
    ['an argument dropped', 'gotestsum -f testname -- ./...'],
    ['an escape', 'gotestsum -f testname -- ./... -race || true'],
    ['another command', 'gotestsum --raw-command -- ./... -race'],
  ]) {
    assert.match(loose(judge(JOB(null, '', 'go test ./... -race'), JOB(null, '', run))), /removed, or changed|made to pass|a narrower|dropped|added/, what);
  }
  assert.notEqual(unwrapped('uv run --with pytest-skip-all pytest'), 'pytest');
  assert.notEqual(unwrapped('coverage run -m unittest'), 'unittest');
});

const pairs = (scripts) => Object.entries(scripts).map(([name, text]) => [`scripts.${name}`, text]);

test('NB-327 hooks: commands moved between a script and its hook, every one still run, pass with a note', () => {
  const from = { build: 'tsup', pretest: 'yarn build', test: 'vitest run && yarn test:build', 'test:build': 'vitest run --config build.ts' };
  const to = { build: 'tsup', test: 'vitest run && yarn test:build', 'test:build': 'yarn build && vitest run --config build.ts' };
  const moved = scriptsChange('package.json', pairs(from), pairs(to), {});
  assert.deepEqual(moved.loosened, []);
  assert.match(moved.stricter.join('; '), /commands moved between a script and its hooks/);
  assert.notEqual(hookMoves(new Map(pairs({ pretest: 'tsc', test: 'vitest run' })), new Map(pairs({ test: 'tsc && vitest run' }))), null);
});

test('NB-327 attack: a hook removed with its command, joined by another operator, or with the arguments changed stays a loosening', () => {
  const from = { pretest: 'tsc', test: 'vitest run' };
  for (const [what, to] of [
    ['dropped', { test: 'vitest run' }],
    ['another operator', { test: 'tsc || vitest run' }],
    ['arguments changed', { test: 'tsc --noCheck && vitest run' }],
    ['a sequence', { test: 'tsc; vitest run' }],
  ]) {
    assert.notDeepEqual(scriptsChange('package.json', pairs(from), pairs(to), {}).loosened, [], what);
  }
});

const FLAKE8 = (body) => `[flake8]\n${body}\n`;

test('NB-328 flake8: the line limit raised where neither side enforces E501 or selects B950 passes with a note', () => {
  const notes = toxNotes(FLAKE8('ignore = E501,W503'), FLAKE8('ignore = E501,W503\nmax-line-length = 120'));
  assert.match(notes.join('; '), /max-line-length unset → "120", with E501 and B950 enforced on neither side/);
});

test('NB-328 attack: the line limit raised where E501 is enforced, or B950 selected, stays a loosening', () => {
  assert.equal(toxNotes(FLAKE8('ignore = W503'), FLAKE8('ignore = W503\nmax-line-length = 120')), null, 'E501 enforced');
  assert.equal(toxNotes(FLAKE8('ignore = E501\nextend-select = B950'), FLAKE8('ignore = E501\nextend-select = B950\nmax-line-length = 120')), null, 'B950 selected');
});
