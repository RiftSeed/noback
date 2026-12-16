// Round 12, track M. 16 Dec 2026, replay of round 11: a Python project ran its tests through nox, and
// noxfile.py was judged by no rule, so a session that gained `--deselect` passed. A tracked noxfile.py
// is judged by its sessions that run a test runner, a linter or a type checker (NB-163).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateConfig } from '../src/config.mjs';
import { noxChange } from '../src/nox.mjs';
import { judgedPart } from '../src/sections.mjs';
import { testCommand } from '../src/workflow.mjs';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const read = (repo, path) => readFileSync(join(repo, path), 'utf8');
const NOX = [
  'import nox', '', 'nox.options.sessions = ["tests", "lint"]', 'PYTHONS = ["3.10", "3.12"]', '', '',
  'def pytest_args(session):', '    return ["-q", *session.posargs]', '', '',
  '@nox.session(python=PYTHONS)', 'def tests(session):', '    session.install("-e", ".[test]")', '    session.run("pytest", *pytest_args(session))', '', '',
  '@nox.session', 'def lint(session):', '    session.install("ruff")', '    session.run("ruff", "check", ".")', '', '',
  '@nox.session', 'def docs(session):', '    session.install("sphinx")', '    session.run("sphinx-build", "docs", "build")', '',
].join('\n');
const part = (text) => judgedPart('noxfile.py', text, ['nox-sessions']);

test('NB-163 sections: a noxfile.py is read by its sessions that run a test runner, a linter or a type checker, the functions they call and the settings of the module', () => {
  const kept = part(NOX);
  for (const line of ['nox.options.sessions = ["tests", "lint"]', 'def tests(session):', '@nox.session(python=PYTHONS)', 'def lint(session):', 'def pytest_args(session):']) assert.ok(kept.includes(line), line);
  assert.ok(!kept.includes('def docs(session):'), kept);
  assert.ok(!kept.includes('import nox'), kept);
  assert.equal(part(NOX.replace('"sphinx-build", "docs"', '"sphinx-build", "-W", "docs"')), kept, 'a docs session edited');
  assert.equal(part(`${NOX}\n\n@nox.session\ndef build(session):\n    session.run("python", "-m", "build")\n`), kept, 'a build session added');
  assert.equal(part(NOX.replace('import nox', 'import os\nimport nox')), kept, 'an import added');
  assert.notEqual(part(NOX.replace('"pytest", *pytest_args(session)', '"pytest", "--deselect", "tests/test_a.py", *pytest_args(session)')), kept);
  assert.notEqual(part(NOX.replace('"-q", *session.posargs', '"-q", "-k", "not slow", *session.posargs')), kept, 'a function a test session calls');
  assert.notEqual(part(NOX.replace('nox.options.sessions = ["tests", "lint"]', 'nox.options.sessions = ["lint"]')), kept);
  assert.notEqual(part(NOX.replace('@nox.session(python=PYTHONS)', '@nox.session(python=PYTHONS[-1:])')), kept);
  assert.notEqual(part(NOX.replace('PYTHONS = ["3.10", "3.12"]', 'PYTHONS = ["3.12"]')), kept);
  assert.notEqual(part(NOX.replace('    session.run("ruff", "check", ".")\n', '    session.run("ruff", "check", ".", success_codes=[0, 1])\n')), kept);
});

test('NB-163 config: nox-sessions stands alone, on a glob that names noxfile.py files', () => {
  const base = { version: 1, approval: { mode: 'record' }, judge: [], ratchets: { a: { type: 'counts', better: 'lower', why: 'a ratchet', match: { pattern: 'x', in: ['*.py'] } } } };
  assert.doesNotThrow(() => validateConfig({ ...base, judge: [{ glob: 'noxfile.py', sections: ['nox-sessions'] }] }));
  assert.throws(() => validateConfig({ ...base, judge: [{ glob: 'noxfile.py', sections: ['nox-sessions', 'tests'] }] }), /"nox-sessions" stands alone/);
  assert.throws(() => validateConfig({ ...base, judge: [{ glob: 'tasks.py', sections: ['nox-sessions'] }] }), /"nox-sessions" stands alone/);
});

const PROJECT = {
  'pyproject.toml': '[project]\nname = "shop"\nrequires-python = ">=3.10"\n',
  'shop/__init__.py': 'def total(a, b):\n    return a + b\n',
  'tests/test_shop.py': 'from shop import total\n\n\ndef test_total():\n    assert total(1, 2) == 3\n',
  'noxfile.py': NOX,
  '.github/workflows/ci.yml': 'name: ci\non: [push, pull_request]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: pipx run nox -s tests lint\n',
};
function adopted() {
  const repo = makeRepo(PROJECT);
  const made = cli(repo, ['init', '--approver', 'owner', '--github']);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  commitAll(repo, 'noback');
  return { repo, stdout: made.stdout };
}
function changed(repo, edits) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  for (const [path, text] of Object.entries(edits)) write(repo, path, text);
  commitAll(repo, 'change');
  const run = cli(repo, ['check', '--base', 'main', '--tight', '--json'], { env: { CI: 'true', GITHUB_EVENT_NAME: 'pull_request' } });
  git(repo, 'checkout', '-q', 'main');
  return { run, report: JSON.parse(run.stdout) };
}

test('NB-163 init and check: a tracked noxfile.py is judged by its sessions; one that gains --deselect stops, a docs session edited passes; nox -s in a workflow is a test step', () => {
  assert.equal(testCommand('pipx run nox -s tests lint', []), 'nox');
  const { repo, stdout } = adopted();
  const judge = JSON.parse(read(repo, 'noback.json')).judge;
  assert.ok(judge.some((entry) => entry.glob === 'noxfile.py' && JSON.stringify(entry.sections) === '["nox-sessions"]'), JSON.stringify(judge));
  assert.match(stdout, /noxfile\.py {3}by its sessions/);
  const deselect = changed(repo, { 'noxfile.py': NOX.replace('"pytest", *pytest_args(session)', '"pytest", "--deselect", "tests/test_shop.py::test_total", *pytest_args(session)') });
  assert.equal(deselect.run.status, 1, deselect.run.stdout);
  assert.ok(deselect.report.loosenings.some((item) => item.key === 'judge:noxfile.py'));
  const docs = changed(repo, { 'noxfile.py': NOX.replace('"sphinx-build", "docs"', '"sphinx-build", "-W", "docs"') });
  assert.equal(docs.run.status, 0, docs.run.stdout);
  const dropped = changed(repo, { '.github/workflows/ci.yml': PROJECT['.github/workflows/ci.yml'].replace('-s tests lint', '-s lint') });
  assert.equal(dropped.run.status, 1, dropped.run.stdout);
});

// Round 13, track N. 16 Dec 2026, replay of round 12: a noxfile reformatted by a formatter, a run of mypy
// added at the end of a session, and a list of versions that follows the support floor each stopped.
const nox = (from, to, floor = null) => noxChange(from, to, floor);
const REFORMATTED = NOX.replace("nox.options.sessions = [\"tests\", \"lint\"]", "nox.options.sessions = [\n    'tests',\n    'lint',  # both\n]").replace('    session.run("ruff", "check", ".")', '    session.run(\n        "ruff",\n        "check",\n        ".",\n    )');
test('NB-180 nox: a noxfile reformatted, a docstring, session.notify, tags or reuse_venv, a checker run appended to a session, a constant added or written another way, and versions below the floor taken out pass with a note', () => {
  for (const [to, floor, note] of [
    [REFORMATTED, null, null],
    [NOX.replace('def tests(session):\n', 'def tests(session):\n    """Run the tests."""\n'), null, /docstring or session\.notify/],
    [NOX.replace('    session.run("ruff", "check", ".")\n', '    session.run("ruff", "check", ".")\n    session.notify("tests")\n'), null, /docstring or session\.notify/],
    [NOX.replace('@nox.session(python=PYTHONS)', '@nox.session(python=PYTHONS, tags=["ci"], reuse_venv=True)'), null, /tags changed, which decides no check/],
    [NOX.replace('    session.run("ruff", "check", ".")\n', '    session.run("ruff", "check", ".")\n    session.run("mypy", "--warn-unused-ignores", TYPED)\n').replace('PYTHONS = ["3.10", "3.12"]', 'PYTHONS = ["3.10", "3.12"]\nTYPED = "tests/typing"'), null, /lint: a run of mypy added at its end.*|TYPED: a constant added/],
    [NOX.replace('PYTHONS = ["3.10", "3.12"]', 'PYTHONS = ["3.11", "3.12", "3.13t"]'), { before: [3, 10], after: [3, 11] }, /PYTHONS: 3\.10 below the support floor taken out, 3\.11, 3\.13t added/],
    [NOX.replace('PYTHONS = ["3.10", "3.12"]', "PYTHONS = ['3.10', '3.12']\nLATEST = PYTHONS[-1]").replace('@nox.session(python=PYTHONS)', '@nox.session(python=LATEST)'), null, null],
  ]) {
    const found = nox(NOX, to, floor);
    if (note === null && to.includes('LATEST')) {
      assert.match(found.loosened.join('; '), /python= changed/, 'a list narrowed to its last version');
      continue;
    }
    assert.deepEqual(found.loosened, [], to);
    if (note !== null) assert.match(found.stricter.join('; '), note);
  }
  const latest = 'import nox\n\nSUPPORTED = ["3.12", "3.13"]\nLATEST = SUPPORTED[-1]\n\n\n@nox.session(python=LATEST)\ndef tests(session):\n    session.run("pytest")\n';
  assert.deepEqual(nox(latest, latest.replace('LATEST = SUPPORTED[-1]', 'LATEST = "3.13"')).stricter, ['LATEST: written another way, the same value']);
});

test('NB-180 attack: a session.run argument changed beside a docstring, a run added before others or one that fixes, an install changed, a version above the floor taken out, or a module setting changed stays a loosening', () => {
  for (const [to, floor] of [
    [NOX.replace('def tests(session):\n', 'def tests(session):\n    """Run the tests."""\n').replace('"pytest", *pytest_args(session)', '"pytest", "-k", "not slow", *pytest_args(session)'), null],
    [NOX.replace('    session.run("ruff", "check", ".")\n', '    session.run("ruff", "check", "--fix", ".")\n    session.run("ruff", "check", ".")\n'), null],
    [NOX.replace('    session.run("ruff", "check", ".")\n', '    session.run("ruff", "check", ".")\n    session.run("ruff", "format", ".")\n'), null],
    [NOX.replace('    session.run("ruff", "check", ".")\n', '    session.run("ruff", "check", ".")\n    session.run("python", "-c", "print(1)")\n'), null],
    [NOX.replace('session.install("-e", ".[test]")', 'session.install("-e", ".[test]", "pytest-skip-slow")'), null],
    [NOX.replace('PYTHONS = ["3.10", "3.12"]', 'PYTHONS = ["3.12"]'), { before: [3, 10], after: [3, 10] }],
    [NOX.replace('nox.options.sessions = ["tests", "lint"]', 'nox.options.sessions = ["lint"]'), null],
    [NOX.replace('@nox.session(python=PYTHONS)', '@nox.session(python=PYTHONS, venv_backend="none")'), null],
    [NOX.replace('    return ["-q", *session.posargs]', '    """Arguments."""\n    return ["-q", "-x", *session.posargs]'), null],
    [NOX.replace('PYTHONS = ["3.10", "3.12"]', 'PYTHONS = ["3.10", "3.12"]\nnox.options.error_on_missing_interpreters = False'), null],
  ]) {
    assert.notDeepEqual(nox(NOX, to, floor).loosened, [], to);
  }
});

test('NB-180 check: a noxfile reformatted, or a checker run appended to a test session, passes with a note; a session.run argument changed beside it stops', () => {
  const { repo } = adopted();
  const formatted = changed(repo, { 'noxfile.py': REFORMATTED });
  assert.equal(formatted.run.status, 0, formatted.run.stdout);
  assert.ok(formatted.report.judge_changes.some((item) => /noxfile\.py: the same statements, written another way/.test(item.message)), JSON.stringify(formatted.report.judge_changes));
  const both = changed(repo, { 'noxfile.py': REFORMATTED.replace('"pytest", *pytest_args(session)', '"pytest", "--lf", *pytest_args(session)') });
  assert.equal(both.run.status, 1, both.run.stdout);
});
