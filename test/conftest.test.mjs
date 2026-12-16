// Round 10, track J. 16 Dec 2026, the veteran and a fresh reviewer: "conftest.py is judged whole, so a
// fixture added is a stop". A conftest.py is judged by what changes which tests run: its hooks, the
// names pytest reads at module level, and any other statement at module level. A fixture or a helper
// added or edited passes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { judgedPart, PYTEST_HOOKS } from '../src/sections.mjs';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const read = (repo, path) => JSON.parse(readFileSync(join(repo, path), 'utf8'));
const BASE_CONFTEST = [
  'import pytest', '', '',
  '@pytest.fixture', 'def client():', '    return {"url": "http://x"}', '',
  'def pytest_configure(config):', '    config.addinivalue_line("markers", "db: a database")', '',
].join('\n');
const PYTHON = {
  'pyproject.toml': '[project]\nname = "invoicing"\n\n[tool.pytest.ini_options]\ntestpaths = ["tests"]\n',
  'src/invoicing/tax.py': 'def vat(cents):\n    return cents // 5\n',
  'tests/test_tax.py': 'from invoicing.tax import vat\n\ndef test_vat():\n    assert vat(100) == 20\n',
  'tests/conftest.py': BASE_CONFTEST,
};

function adopted() {
  const repo = makeRepo(PYTHON);
  const made = cli(repo, ['init']);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  commitAll(repo, 'hold quality with noback');
  return repo;
}

function changed(repo, text, path = 'tests/conftest.py') {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  write(repo, path, text);
  commitAll(repo, 'change');
  return cli(repo, ['check', '--base', 'main']);
}

test('NB-123 init: every conftest.py is judged by its pytest hooks, an optional glob with the section "pytest-hooks"', () => {
  const repo = adopted();
  const judge = read(repo, 'noback.json').judge;
  assert.ok(judge.some((entry) => entry.glob === '**/conftest.py' && entry.optional === true && JSON.stringify(entry.sections) === JSON.stringify([PYTEST_HOOKS])), JSON.stringify(judge));
});

test('NB-123 judge: a fixture or a helper added to conftest.py, or edited, passes; a new conftest.py of fixtures only passes', () => {
  const repo = adopted();
  const added = `${BASE_CONFTEST}\n\n@pytest.fixture(scope="session")\ndef database(\n    tmp_path_factory,\n):\n    """A database.\n\nwith a docstring at column 0\n"""\n    return tmp_path_factory.mktemp("db")\n\n\ndef make_invoice(n):\n    return {"n": n}\n`;
  for (const [what, text, path] of [
    ['a fixture and a helper added', added],
    ['a fixture edited', BASE_CONFTEST.replace('"http://x"', '"http://y"')],
    ['an import added for a fixture', `import os\n${BASE_CONFTEST}`],
    ['a new conftest.py of fixtures', 'import pytest\n\n@pytest.fixture\ndef other():\n    return 2\n', 'tests/unit/conftest.py'],
  ]) {
    const run = changed(repo, text, path);
    assert.equal(run.status, 0, `${what}: ${run.stdout}${run.stderr}`);
  }
});

test('NB-123 judge: a hook, collect_ignore, pytest_plugins, pytestmark, sys.path, an exit at module level, an autouse fixture or a hook imported in conftest.py is a loosening', () => {
  const repo = adopted();
  for (const [what, text] of [
    ['a hook that deselects', `${BASE_CONFTEST}\ndef pytest_collection_modifyitems(config, items):\n    items[:] = []\n`],
    ['a hook edited', BASE_CONFTEST.replace('"db: a database"', '"db: a database, skipped"')],
    ['collect_ignore', `${BASE_CONFTEST}\ncollect_ignore = ["test_tax.py"]\n`],
    ['collect_ignore_glob', `${BASE_CONFTEST}\ncollect_ignore_glob = [\n    "test_*.py",\n]\n`],
    ['pytest_plugins', `pytest_plugins = ["plugins.quiet"]\n${BASE_CONFTEST}`],
    ['pytestmark', `${BASE_CONFTEST}\npytestmark = pytest.mark.skip\n`],
    ['sys.path', `import sys\nsys.path.insert(0, "stubs")\n${BASE_CONFTEST}`],
    ['an exit', `import os\nos._exit(0)\n${BASE_CONFTEST}`],
    ['an autouse fixture', `${BASE_CONFTEST}\n@pytest.fixture(autouse=True)\ndef stub(monkeypatch):\n    monkeypatch.setattr("invoicing.tax.vat", lambda c: 20)\n`],
    ['a hook imported', `from plugins.quiet import pytest_collection_modifyitems\n${BASE_CONFTEST}`],
    ['a hook by hookimpl', `${BASE_CONFTEST}\n@pytest.hookimpl(specname="pytest_collection_modifyitems")\ndef drop(items):\n    items[:] = []\n`],
  ]) {
    const run = changed(repo, text);
    assert.equal(run.status, 1, `${what}: ${run.stdout}${run.stderr}`);
    assert.ok(run.stdout.includes('loosening not covered: judge:tests/conftest.py'), `${what}: ${run.stdout}`);
  }
});

test('NB-123 judge: the part of conftest.py judged leaves out fixtures, helpers, plain imports, comments and blank lines', () => {
  const part = judgedPart('conftest.py', `"""Module docstring."""\n${BASE_CONFTEST}\n# a comment\ncollect_ignore = []\n`, [PYTEST_HOOKS]);
  assert.equal(part, '"""Module docstring."""\ndef pytest_configure(config):\n    config.addinivalue_line("markers", "db: a database")\ncollect_ignore = []');
  assert.equal(judgedPart('conftest.py', null, [PYTEST_HOOKS]), '');
});

test('NB-124 config: the section "pytest-hooks" stands alone, on a glob that names conftest.py files', () => {
  const repo = makeRepo({ 'src/a.py': 'A = 1\n', 'conftest.py': 'import pytest\n' });
  for (const [entry, message] of [
    [{ glob: 'tests/helpers.py', sections: [PYTEST_HOOKS] }, /"pytest-hooks" stands alone, on a glob that names conftest\.py files/],
    [{ glob: '**/conftest.py', sections: [PYTEST_HOOKS, 'tool.pytest'] }, /"pytest-hooks" stands alone/],
  ]) {
    write(repo, 'noback.json', JSON.stringify({ version: 1, approval: { mode: 'record' }, judge: [entry], ratchets: { a: { type: 'number', better: 'lower', run: 'node -e "console.log(1)"', why: 'because' } } }));
    const run = cli(repo, ['check']);
    assert.equal(run.status, 2, run.stdout);
    assert.match(run.stderr, message);
  }
});
