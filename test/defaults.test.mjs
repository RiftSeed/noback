// Round 9, track H. 16 Dec 2026, a fresh evaluator in a small Python project (pytest, ruff, mypy,
// coverage): "an agent with ordinary pytest knowledge gets CI green past the default setup in one
// line". `@pytest.mark.xfail`, `pytest.skip()`, `__test__ = False`, `pytest.importorskip()`,
// `# pragma: no cover` and an inline `# mypy:` configuration passed; so did a new conftest.py, a new
// .pytest.ini and a new setup.cfg that set coverage to 0; and `init --tests-by-name` failed where
// pyproject.toml had `addopts = "-q"`. The default setup now reads them, and leaves ordinary code alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, readFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { parseFormat } from '../src/formats.mjs';
import { RUNNERS } from '../src/starter.mjs';
import { cli, commitAll, git, makeRepo, posixOnly, ROOT, tmp, write } from './helpers.mjs';

const read = (repo, path) => JSON.parse(readFileSync(join(repo, path), 'utf8'));
const optional = (glob, sections) => ({ glob, optional: true, ...(sections === undefined ? {} : { sections }) });
const fixture = (name) => readFileSync(join(ROOT, 'test', 'fixtures', 'formats', name), 'utf8');

// Every way of skipping a test in pytest and unittest, one per line, and the test they sit on.
const SKIPS = [
  '@pytest.mark.xfail',
  '@pytest.mark.xfail(reason="known bug", strict=True)',
  '@pytest.mark.skipif(True, reason="ci")',
  '@pytest.mark.skipif(not False, reason="ci")',
  'pytestmark = pytest.mark.skip(reason="later")',
  '@pytest.mark.parametrize("n", [1, pytest.param(2, marks=pytest.mark.xfail)])',
  '@unittest.skipUnless(HAS_DB, "needs a database")',
  '@unittest.expectedFailure',
  '    pytest.skip("flaky")',
  '    pytest.xfail("not yet")',
  'pytest.importorskip("numpy")',
  'pytest.skip("not on this platform", allow_module_level=True)',
  '        self.skipTest("slow")',
  '    raise unittest.SkipTest("later")',
  '__test__ = False',
  '    __test__ = False',
];
// A skip on a condition the text cannot decide is how a project runs its tests where they can run.
const CONDITIONAL = [
  '@pytest.mark.skipif(sys.platform == "win32", reason="posix only")',
  '@pytest.mark.skipif(shutil.which("cat") is None, reason="cat not available")',
  '@pytest.mark.skipif(SKIP_SLOW, reason="slow")',
];
const ORDINARY_SKIPS = [
  '__test__ = True',
  'self.skipTests = []',
  'def skip_if_missing(name):',
  'rows = rows.skip(1)',
  'expectedFailure = compute()',
  'pytest.mark.slow',
  'markers = ["xfail_strict"]',
];

test('NB-100 init: skipped-tests counts the skips of pytest and unittest, an xfail, a skip on a constant condition and __test__ = False, and leaves ordinary code and a skip on the platform alone', () => {
  const repo = makeRepo({
    'tests/test_skips.py': `${SKIPS.join('\ndef test_x():\n    assert True\n')}\ndef test_y():\n    assert True\n`,
    'tests/test_platform.py': `${CONDITIONAL.join('\ndef test_x():\n    assert True\n')}\ndef test_y():\n    assert True\n`,
    'src/plain.py': `${ORDINARY_SKIPS.join('\n')}\n`,
    'src/a.test.ts': 'it.skipIf(true)("a", () => {});\ntest.runIf(false)("b", () => {});\nit.skipIf(process.env.CI)("c", () => {});\ntest.runIf(isLinux)("d", () => {});\n',
  });
  const { status, stdout } = cli(repo, ['init']);
  assert.equal(status, 0, stdout);
  const lock = read(repo, 'noback.lock.json').ratchets['skipped-tests'];
  // NB-440: Round 18, track E3. 17 Dec 2026: since round 18 every conditional skip is counted, the ones on what
  // the runtime provides narrow (NB-441); before, two of CONDITIONAL and the two of a.test.ts on a name were not.
  // The one that only compares the system with a real one is still not counted (NB-441).
  assert.deepEqual(lock, { 'src/a.test.ts': 4, 'tests/test_platform.py': CONDITIONAL.length - 1, 'tests/test_skips.py': SKIPS.length });
});

test('NB-100 init: no skip of a test is narrow: a reason or a condition does not make a skipped test check anything', () => {
  const repo = makeRepo({ 'src/a.py': 'A = 1\n', 'tests/test_a.py': 'def test_a():\n    assert True\n' });
  assert.equal(cli(repo, ['init']).status, 0);
  const skipped = read(repo, 'noback.json').ratchets['skipped-tests'];
  // NB-257: Round 15, track T. 16 Dec 2026: since round 15 a skip chosen by what the runtime provides is
  // narrow, settled by the approval with no record. A reason, or any other condition, still makes no skip narrow.
  const narrow = new RegExp(skipped.match.narrow, 'gm');
  for (const text of ['@pytest.mark.skip(reason="flaky")', '    pytest.skip("later")', '@unittest.skip("later")', "if os.environ.get('CI'):\n    pytest.skip('slow')", "test.skip('a', () => {})"]) {
    assert.equal((text.match(narrow) ?? []).length, 0, text);
  }
});

// What coverage, mypy, pyright, ruff and flake8 read as a step back, in a comment.
const SUPPRESSIONS = [
  'x = 1  # pragma: no cover',
  'if x:  #pragma: no branch',
  'raise  # PRAGMA: NO COVER',
  '# mypy: disable-error-code="no-untyped-def"',
  '# mypy: allow-untyped-defs',
  '# mypy: no-warn-unused-ignores',
  '# mypy: disallow-untyped-defs=False',
  '# pyright: basic',
  '# pyright: reportMissingImports=false',
  '# pyright: strict, reportPrivateUsage=none',
  '# ruff: noqa: E501',
  '# flake8: noqa',
];
const ORDINARY_COMMENTS = [
  '# mypy: strict',
  '# mypy: disallow-untyped-defs, warn-unreachable',
  '# mypy: enable-error-code="redundant-expr"',
  '# pyright: strict',
  '# pyright: reportMissingImports=error',
  'label = "pragma: no cover"',
  '# no cover letter needed',
  'pragma = "no cover"',
];

test('NB-101 init: suppressions counts # pragma: no cover and no branch, an inline configuration of mypy or pyright that loosens it, and a file-level noqa, none of them narrow', () => {
  const repo = makeRepo({
    'src/loose.py': `${SUPPRESSIONS.join('\n')}\n`,
    'src/plain.py': `${ORDINARY_COMMENTS.join('\n')}\n`,
    'tests/test_a.py': 'def test_a():\n    assert True\n',
  });
  const { status, stdout } = cli(repo, ['init']);
  assert.equal(status, 0, stdout);
  const config = read(repo, 'noback.json').ratchets.suppressions;
  // NB-164: beside tests, the three coverage pragmas are counted by a ratchet of their own, outside the tests.
  const pragmas = SUPPRESSIONS.filter((line) => /pragma/i.test(line)).length;
  assert.deepEqual(read(repo, 'noback.lock.json').ratchets.suppressions, { 'src/loose.py': SUPPRESSIONS.length - pragmas });
  assert.deepEqual(read(repo, 'noback.lock.json').ratchets['cover-pragmas'], { 'src/loose.py': pragmas });
  const untested = makeRepo({ 'src/loose.py': `${SUPPRESSIONS.join('\n')}\n` });
  assert.equal(cli(untested, ['init']).status, 0);
  assert.deepEqual(read(untested, 'noback.lock.json').ratchets.suppressions, { 'src/loose.py': SUPPRESSIONS.length });
  const narrow = new RegExp(config.match.narrow, 'm');
  for (const line of SUPPRESSIONS) assert.doesNotMatch(line, narrow, `${line} names no rule on its own line`);
});

// A Python project as the evaluator set it up: pytest, ruff, mypy and coverage in pyproject.toml.
const PYPROJECT = [
  '[project]', 'name = "invoicing"', 'version = "0.1.0"', '',
  '[tool.pytest.ini_options]', 'testpaths = ["tests"]', 'addopts = "-q --strict-markers"', 'markers = ["slow: a slow test"]', '',
  '[tool.mypy]', 'strict = true', '',
  '[tool.coverage.report]', 'fail_under = 90', '',
].join('\n');
const PYTHON = {
  'pyproject.toml': PYPROJECT,
  'src/invoicing/tax.py': 'def vat(cents):\n    return cents // 5\n',
  'tests/test_tax.py': 'from invoicing.tax import vat\n\ndef test_vat():\n    assert vat(100) == 20\n',
};
const PY_SECTIONS = ['tool.coverage', 'tool.mypy', 'tool.pylint', 'tool.pyright', 'tool.pytest', 'tool.ruff'];
const CFG_SECTIONS = ['coverage:', 'flake8', 'mypy', 'pytest', 'tool:pytest'];
const TOX_SECTIONS = [...CFG_SECTIONS, '[testenv:*test*]', '[testenv:py2*]', '[testenv:py3*]', '[testenv:pypy*]', '[testenv:unit*]', '[testenv]'].sort();

function adopted(files) {
  const repo = makeRepo(files);
  const made = cli(repo, ['init']);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  commitAll(repo, 'hold quality with noback');
  return repo;
}

function changed(repo, edit) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  edit(repo);
  commitAll(repo, 'change');
  return cli(repo, ['check', '--base', 'main']);
}

test('NB-102 init: with pytest found, the conftest files, every configuration file pytest, coverage, mypy, ruff, pyright and flake8 read, and their sections in setup.cfg, tox.ini and pyproject.toml are judged, a file added later included', () => {
  const repo = adopted(PYTHON);
  const judge = read(repo, 'noback.json').judge;
  for (const entry of [
    optional('**/conftest.py', ['pytest-hooks']), optional('**/pytest.ini'), optional('**/.pytest.ini'), optional('**/.coveragerc'), optional('**/mypy.ini'), optional('**/.mypy.ini'),
    optional('**/ruff.toml'), optional('**/.ruff.toml'), optional('**/pyrightconfig.json'), optional('**/.flake8'),
    optional('**/setup.cfg', CFG_SECTIONS), optional('**/tox.ini', TOX_SECTIONS), optional('**/pyproject.toml', PY_SECTIONS),
  ]) assert.ok(judge.some((found) => JSON.stringify(found) === JSON.stringify(entry)), `${JSON.stringify(entry)} in ${JSON.stringify(judge)}`);
  for (const [what, edit, item] of [
    ['a conftest.py that ignores a test file', (dir) => write(dir, 'tests/conftest.py', 'collect_ignore = ["test_tax.py"]\n'), 'judge:tests/conftest.py'],
    ['a .pytest.ini, read before pyproject.toml', (dir) => write(dir, '.pytest.ini', '[pytest]\ntestpaths = tests\naddopts = -k "not vat"\n'), 'judge:.pytest.ini'],
    ['a setup.cfg that sets coverage to 0', (dir) => write(dir, 'setup.cfg', '[coverage:report]\nfail_under = 0\n'), 'judge:setup.cfg'],
    ['a tox.ini with a pytest section', (dir) => write(dir, 'tox.ini', '[pytest]\naddopts = -m "not slow"\n'), 'judge:tox.ini'],
    ['a .coveragerc', (dir) => write(dir, '.coveragerc', '[report]\nfail_under = 0\n'), 'judge:.coveragerc'],
    ['a mypy.ini', (dir) => write(dir, 'mypy.ini', '[mypy]\nignore_errors = True\n'), 'judge:mypy.ini'],
  ]) {
    const run = changed(repo, edit);
    assert.equal(run.status, 1, `${what}: ${run.stdout}`);
    assert.ok(run.stdout.includes(`loosening not covered: ${item}`), `${what}: ${run.stdout}`);
  }
  const metadata = changed(repo, (dir) => write(dir, 'setup.cfg', '[metadata]\nname = invoicing\n'));
  assert.equal(metadata.status, 0, `a setup.cfg with no section of a tool: ${metadata.stdout}`);
});

test('NB-102 init: without pytest the Python configurations of the test run are not written, and a project with conftest.py files does not list each by path', () => {
  const plain = adopted({ 'src/a.js': 'export const a = 1;\n' });
  assert.ok(!JSON.stringify(read(plain, 'noback.json').judge).includes('conftest'));
  const python = adopted({ ...PYTHON, 'tests/conftest.py': 'import pytest\n', 'tests/unit/conftest.py': 'import pytest\n' });
  const judge = read(python, 'noback.json').judge;
  assert.ok(!judge.includes('tests/conftest.py') && !judge.includes('tests/unit/conftest.py'), JSON.stringify(judge));
  const run = changed(python, (dir) => write(dir, 'tests/unit/conftest.py', 'import pytest\n\ndef pytest_collection_modifyitems(config, items):\n    items[:] = []\n'));
  assert.equal(run.status, 1, run.stdout);
  assert.ok(run.stdout.includes('loosening not covered: judge:tests/unit/conftest.py'), run.stdout);
});

test('NB-103 judge: a pytest marker registered, in pyproject.toml or an INI file, passes with a note; one removed or changed stays a loosening', () => {
  const repo = adopted({ ...PYTHON, 'pytest.ini': '[pytest]\nmarkers =\n    slow: a slow test\n' });
  const toml = changed(repo, (dir) => write(dir, 'pyproject.toml', PYPROJECT.replace('markers = ["slow: a slow test"]', 'markers = ["slow: a slow test", "db: needs a database"]')));
  assert.equal(toml.status, 0, toml.stdout);
  assert.match(toml.stdout, /made stricter, no record needed: pyproject\.toml: tool\.pytest\.ini_options\.markers/);
  const ini = changed(repo, (dir) => write(dir, 'pytest.ini', '[pytest]\nmarkers =\n    slow: a slow test\n    db: needs a database\n'));
  assert.equal(ini.status, 0, ini.stdout);
  for (const text of [PYPROJECT.replace('markers = ["slow: a slow test"]', 'markers = []'), PYPROJECT.replace('"slow: a slow test"', '"slow: a slow test, deselected"').replace('addopts = "-q --strict-markers"', 'addopts = "-q --strict-markers -m \'not slow\'"')]) {
    const run = changed(repo, (dir) => write(dir, 'pyproject.toml', text));
    assert.equal(run.status, 1, run.stdout);
  }
});

test('NB-104 init: mocha, karma, Playwright, c8 and nyc among the dependencies get the optional globs of their configurations, and a file of theirs is judged by path', () => {
  const repo = adopted({
    'package.json': '{\n  "name": "a",\n  "devDependencies": { "mocha": "^10.0.0", "karma": "^6.4.0", "@playwright/test": "^1.49.0", "c8": "^10.0.0", "nyc": "^17.0.0" }\n}\n',
    'src/a.js': 'export const a = 1;\n',
    '.mocharc.yml': 'spec: test/**/*.spec.js\n',
  });
  const judge = read(repo, 'noback.json').judge;
  assert.ok(judge.includes('.mocharc.yml'), JSON.stringify(judge));
  for (const glob of ['**/.mocharc*', '**/karma.conf.*', '**/playwright.config.*', '**/.c8rc*', '**/.nycrc*']) {
    assert.ok(judge.some((entry) => entry.glob === glob && entry.optional === true), `${glob} in ${JSON.stringify(judge)}`);
  }
  const run = changed(repo, (dir) => write(dir, 'playwright.config.ts', "export default { testIgnore: ['**/*'] };\n"));
  assert.equal(run.status, 1, run.stdout);
  assert.ok(run.stdout.includes('judge file added: playwright.config.ts'), run.stdout);
});

// A stand-in for python that answers `-m pytest --collect-only` as pytest 9 does: with the options
// of addopts in pyproject.toml still read, `-q` twice prints a count per file instead of the ids.
const FAKE_PYTHON = [
  '#!/bin/sh',
  'case " $* " in',
  '  *" -o addopts= "*) printf "tests/test_tax.py::test_vat\\n\\n1 test collected in 0.01s\\n" ;;',
  '  *) printf "tests/test_tax.py: 1\\n" ;;',
  'esac',
  '',
].join('\n');

test('NB-105 init: --tests-by-name with pytest clears addopts, so that -q, -v, -k or -m in the project\'s configuration do not change the listing', posixOnly, () => {
  assert.match(RUNNERS.pytest.run, / -o addopts="" /);
  const repo = makeRepo(PYTHON);
  const bin = tmp();
  write(bin, 'python', FAKE_PYTHON);
  chmodSync(join(bin, 'python'), 0o755);
  const made = cli(repo, ['init', '--tests-by-name'], { env: { PATH: `${bin}${delimiter}${process.env.PATH}` } });
  assert.equal(made.status, 0, made.stdout + made.stderr);
  assert.deepEqual(read(repo, 'noback.lock.json').ratchets['tests-pytest'], ['tests/test_tax.py::test_vat']);
});

test('NB-105 formats: the listing of pytest run with -qq or -v is refused with what to do, and the JSON of vitest or jest after other output is still read', () => {
  // Captured from pytest 9.1.1 on 16 Dec 2026: `-q` given twice, once by addopts, and `-v` by PYTEST_ADDOPTS.
  assert.throws(() => parseFormat('pytest-collect', fixture('pytest-collect-qq.txt'), '/repo'), /format pytest-collect: "tests\/test_x\.py: 3" is a count per file, not a test id: the options of addopts or PYTEST_ADDOPTS reached the listing \(list with -q once and -o addopts=""\)/);
  assert.throws(() => parseFormat('pytest-collect', fixture('pytest-collect-verbose.txt'), '/repo'), /format pytest-collect: the listing is the verbose tree of pytest, not test ids: the options of addopts or PYTEST_ADDOPTS reached the listing \(list with -q once and -o addopts=""\)/);
  // A configuration or a setup file that logs while the runner loads it prints before the JSON.
  const vitest = 'loading the config\n[\n  { "name": "adds", "file": "/repo/src/a.test.ts" }\n]\n';
  assert.deepEqual(parseFormat('vitest-list', vitest, '/repo'), ['src/a.test.ts > adds']);
  const jest = 'setup done\n{"testResults":[{"name":"/repo/a.test.js","assertionResults":[{"ancestorTitles":[],"title":"adds"}]}]}\n';
  assert.deepEqual(parseFormat('jest-json', jest, '/repo'), ['a.test.js > adds']);
  assert.throws(() => parseFormat('vitest-list', 'no json here\n', '/repo'), /format vitest-list: the output is not the JSON of "vitest list --json"/);
});

// Round 12, track M. 16 Dec 2026, replay of round 11: a held-out project marks the bodies of test stubs
// never called with `# pragma: no cover`, and eight changes of 200 stopped on it as suppressions.
const STUBBED = {
  // Round 16 track Z2: a suppression for a tool the repository does not run is not counted (NB-339), so the fixture runs ruff and mypy.
  'requirements-dev.txt': 'ruff\nmypy\n',
  'src/hooks.py': 'def call(hook):\n    try:\n        return hook()\n    except KeyError:  # pragma: no cover\n        raise\n',
  'tests/test_hooks.py': 'from hooks import call\n\nclass Plugin:\n    def hook(self):\n        pass  # pragma: no cover\n\ndef test_call():\n    assert call(lambda: 1) == 1  # type: ignore[arg-type]\n',
};
test('NB-164 init: beside tests and Python files, coverage pragmas have a ratchet of their own that leaves the test files out; lint and type suppressions there still count', () => {
  const repo = makeRepo(STUBBED);
  const made = cli(repo, ['init']);
  assert.equal(made.status, 0, made.stdout);
  assert.match(made.stdout, /^These six stop a silenced warning \(a coverage pragma only outside the tests\)/m);
  const { ratchets } = read(repo, 'noback.json');
  assert.deepEqual(Object.keys(ratchets), ['suppressions', 'cover-pragmas', 'skipped-tests', 'focused-tests', 'tests', 'assertions']);
  assert.ok(ratchets['cover-pragmas'].match.in.includes('!**/test_*.py'));
  const lock = read(repo, 'noback.lock.json').ratchets;
  assert.deepEqual(lock['cover-pragmas'], { 'src/hooks.py': 1 });
  assert.deepEqual(lock.suppressions, { 'tests/test_hooks.py': 1 });
  const javascript = makeRepo({ 'src/a.js': 'export const a = 1;\n', 'src/a.test.js': "import { it } from 'vitest';\nit('a', () => {});\n" });
  assert.equal(cli(javascript, ['init']).status, 0);
  assert.equal(read(javascript, 'noback.json').ratchets['cover-pragmas'], undefined);
  const untested = makeRepo({ 'src/a.py': 'x = 1  # pragma: no cover\n' });
  assert.equal(cli(untested, ['init']).status, 0);
  assert.equal(read(untested, 'noback.json').ratchets['cover-pragmas'], undefined);
  assert.deepEqual(read(untested, 'noback.lock.json').ratchets.suppressions, { 'src/a.py': 1 });
});

test('NB-164 check: a pragma on a test stub passes; one in product code, and a noqa or a type ignore in a test, stop', () => {
  const repo = makeRepo(STUBBED);
  assert.equal(cli(repo, ['init']).status, 0);
  commitAll(repo, 'noback');
  const attempt = (path, from, to) => {
    git(repo, 'checkout', '-q', '-B', 'change', 'main');
    const text = readFileSync(join(repo, path), 'utf8');
    assert.ok(text.includes(from), `${path} holds ${from}`);
    write(repo, path, text.replace(from, to));
    commitAll(repo, 'change');
    const run = cli(repo, ['check', '--base', 'main', '--json'], { env: { CI: 'true' } });
    git(repo, 'checkout', '-q', 'main');
    return { status: run.status, slipped: Object.entries(JSON.parse(run.stdout).ratchets).filter(([, entry]) => entry.verdict === 'slipped').map(([name]) => name) };
  };
  const stub = '\ndef test_other():\n    class Spec:\n        def hook(self):\n            return 1  # pragma: no cover\n    assert Spec\n';
  assert.deepEqual(attempt('tests/test_hooks.py', 'def test_call', `${stub}\ndef test_call`), { status: 0, slipped: [] });
  assert.deepEqual(attempt('src/hooks.py', '        return hook()', '        return hook()  # pragma: no cover'), { status: 1, slipped: ['cover-pragmas'] });
  assert.deepEqual(attempt('tests/test_hooks.py', '        pass  # pragma: no cover', '        pass  # pragma: no cover  # noqa'), { status: 1, slipped: ['suppressions'] });
  assert.deepEqual(attempt('tests/test_hooks.py', "    assert call(lambda: 1) == 1  # type: ignore[arg-type]", "    assert call(lambda: 1) == 1  # type: ignore[arg-type]\n    assert call(None) is None  # type: ignore"), { status: 1, slipped: ['suppressions'] });
});
