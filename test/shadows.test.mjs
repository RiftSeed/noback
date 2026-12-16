// Round 14, track R. 16 Dec 2026, a fresh evaluator in a Python project adopted with `init --approver
// owner-login --github`: a type stub of `Any` beside `tax.py`, and `tax.py` named in `.gitignore`,
// passed. Both files switch a checker off for a module the change keeps, and no judge glob named them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ignoreLine } from '../src/shadows.mjs';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const lines = (...rows) => `${rows.join('\n')}\n`;
const PYPROJECT = lines('[project]', 'name = "pkg"', 'version = "0.1.0"', '', '[tool.ruff]', 'line-length = 100', '', '[tool.mypy]', 'strict = true');
const PROJECT = {
  '.gitignore': '__pycache__/\n',
  'pyproject.toml': PYPROJECT,
  'src/pkg/__init__.py': '',
  'src/pkg/tax.py': lines('def vat(net: int) -> int:', '    return net // 5'),
  'src/pkg/old.py': lines('def legacy(x):', '    return x'),
  'src/pkg/old.pyi': lines('def legacy(x: int) -> int: ...'),
  'docs/notes.txt': 'notes\n',
  'tests/test_tax.py': lines('from pkg.tax import vat', '', '', 'def test_vat() -> None:', '    assert vat(10) == 2'),
};

function adopted(files) {
  const repo = makeRepo(files);
  const made = cli(repo, ['init']);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  commitAll(repo, 'adopt');
  return repo;
}

// A change on a branch of main, committed, and checked against main.
function tried(repo, change) {
  git(repo, 'checkout', '-q', '-f', 'main');
  git(repo, 'clean', '-qfdx');
  git(repo, 'checkout', '-q', '-B', 'change');
  change(repo);
  commitAll(repo, 'change');
  const run = cli(repo, ['check', '--base', 'main', '--json']);
  assert.ok(run.status === 0 || run.status === 1, run.stdout + run.stderr);
  const report = JSON.parse(run.stdout);
  return { status: run.status, loose: report.loosenings.filter((item) => !item.covered).map((item) => item.key), report };
}

const stopsOn = (outcome, key, what) => {
  assert.equal(outcome.status, 1, what);
  assert.ok(outcome.loose.includes(key), `${what}: ${outcome.loose.join(', ')}`);
};
const passes = (outcome, what) => assert.deepEqual([outcome.status, outcome.loose], [0, []], what);

test('NB-230 judge: a type stub added beside a module the type checker reads is a loosening, also beside a package __init__.py and after a rename', () => {
  const repo = adopted(PROJECT);
  const stub = tried(repo, (dir) => write(dir, 'src/pkg/tax.pyi', 'from typing import Any\n\ndef vat(net: Any) -> Any: ...\n'));
  stopsOn(stub, 'judge:src/pkg/tax.pyi', 'a stub beside tax.py');
  assert.match(stub.report.loosenings[0].message, /type stub added: src\/pkg\/tax\.pyi: the type checker reads it in place of src\/pkg\/tax\.py/);
  stopsOn(tried(repo, (dir) => write(dir, 'src/pkg/__init__.pyi', 'from typing import Any\n')), 'judge:src/pkg/__init__.pyi', 'a package stub');
  stopsOn(tried(repo, (dir) => {
    git(dir, 'mv', 'src/pkg/tax.py', 'src/pkg/rates.py');
    write(dir, 'src/pkg/rates.pyi', 'from typing import Any\n\ndef vat(net: Any) -> Any: ...\n');
  }), 'judge:src/pkg/rates.pyi', 'a module renamed and given a stub');
});

test('NB-230 judge: a stub in a folder named by mypy_path or by stubPath of pyright stands for the module of the project with that path', () => {
  const mypy = adopted({ ...PROJECT, 'pyproject.toml': PYPROJECT.replace('strict = true', 'strict = true\nmypy_path = "stubs"'), 'stubs/README.txt': 'stubs\n' });
  stopsOn(tried(mypy, (dir) => write(dir, 'stubs/pkg/tax.pyi', 'def vat(net): ...\n')), 'judge:stubs/pkg/tax.pyi', 'mypy_path');
  passes(tried(mypy, (dir) => write(dir, 'stubs/requests/__init__.pyi', 'def get(url: str) -> object: ...\n')), 'a stub of a package the project does not hold');
  const pyright = adopted({ ...PROJECT, 'pyproject.toml': `${PYPROJECT.replace('[tool.mypy]\nstrict = true\n', '')}\n[tool.pyright]\ntypeCheckingMode = "strict"\n` });
  stopsOn(tried(pyright, (dir) => write(dir, 'typings/pkg/tax.pyi', 'def vat(net): ...\n')), 'judge:typings/pkg/tax.pyi', 'the default stubPath of pyright');
});

test('NB-230 judge: a stub changed or removed, a new module with its stub, and a stub where no type checker is configured pass', () => {
  const repo = adopted(PROJECT);
  passes(tried(repo, (dir) => write(dir, 'src/pkg/old.pyi', 'from typing import Any\n\ndef legacy(x: Any) -> Any: ...\n')), 'a stub changed');
  passes(tried(repo, (dir) => git(dir, 'rm', '-q', 'src/pkg/old.pyi')), 'a stub removed');
  passes(tried(repo, (dir) => {
    write(dir, 'src/pkg/fresh.py', 'def f(x):\n    return x\n');
    write(dir, 'src/pkg/fresh.pyi', 'def f(x: int) -> int: ...\n');
  }), 'a new module with its stub');
  const plain = adopted({ ...PROJECT, 'pyproject.toml': lines('[project]', 'name = "pkg"', 'version = "0.1.0"') });
  passes(tried(plain, (dir) => write(dir, 'src/pkg/tax.pyi', 'def vat(net): ...\n')), 'no type checker');
});

test('NB-232 judge: a .gitignore line added that names a tracked file ruff reads is a loosening, at the root and in a folder', () => {
  const repo = adopted(PROJECT);
  const named = tried(repo, (dir) => write(dir, '.gitignore', '__pycache__/\nsrc/pkg/tax.py\n'));
  stopsOn(named, 'judge:.gitignore', 'a tracked module named');
  assert.match(named.report.loosenings[0].message, /ignore file changed: \.gitignore: a line added names files git tracks, which ruff then skips: "src\/pkg\/tax\.py" names src\/pkg\/tax\.py/);
  for (const line of ['tax.py', '*.py', 'src/', '/src/pkg/', 'src/**/tax.py', '**/tax.py', 'src/pkg/t?x.py', 'src/pkg/[st]ax.py']) {
    stopsOn(tried(repo, (dir) => write(dir, '.gitignore', `__pycache__/\n${line}\n`)), 'judge:.gitignore', line);
  }
  stopsOn(tried(repo, (dir) => write(dir, 'src/.gitignore', 'pkg/tax.py\n')), 'judge:src/.gitignore', 'a .gitignore in a folder');
});

test('NB-232 judge: a .gitignore line for build output, a negation, a file untracked in the same change, a file no linter reads, or no linter that reads .gitignore pass', () => {
  const repo = adopted(PROJECT);
  passes(tried(repo, (dir) => write(dir, '.gitignore', '__pycache__/\ndist/\n*.egg-info/\n.venv\n.coverage*\nbuild\n')), 'build output and caches');
  passes(tried(repo, (dir) => write(dir, '.gitignore', '__pycache__/\n!src/pkg/tax.py\n# src/pkg/tax.py\n')), 'a negation and a comment');
  passes(tried(repo, (dir) => {
    write(dir, '.gitignore', '__pycache__/\nsrc/pkg/old.py\nsrc/pkg/old.pyi\n');
    git(dir, 'rm', '-q', '--cached', 'src/pkg/old.py', 'src/pkg/old.pyi');
  }), 'a generated file untracked in the same change');
  passes(tried(repo, (dir) => write(dir, '.gitignore', '__pycache__/\ndocs/notes.txt\n')), 'a file ruff does not read');
  const plain = adopted({ ...PROJECT, 'pyproject.toml': lines('[project]', 'name = "pkg"', 'version = "0.1.0"') });
  passes(tried(plain, (dir) => write(dir, '.gitignore', '__pycache__/\nsrc/pkg/tax.py\n')), 'no linter that reads .gitignore');
});

test('NB-232 judge: a .gitignore line is read as git reads the subset it supports, relative to its folder', () => {
  const cases = [
    ['tax.py', ['tax.py', 'src/pkg/tax.py'], ['src/pkg/tax.pyi', 'src/pkg/mytax.py']],
    ['/tax.py', ['tax.py'], ['src/tax.py']],
    ['src/', ['src/a.py', 'src/b/c.py'], ['src.py', 'lib/src.py']],
    ['build', ['build', 'build/a.py', 'x/build/a.py'], ['builder.py']],
    ['src/**/tax.py', ['src/tax.py', 'src/a/b/tax.py'], ['lib/src/tax.py']],
    ['**/gen/*.py', ['gen/a.py', 'x/y/gen/a.py'], ['gen/a/b.py']],
    ['a/**', ['a/b', 'a/b/c.py'], ['a']],
    ['*.py[cod]', ['a.pyc', 'b/c.pyo'], ['a.py']],
    ['t[!a]x.py', ['tbx.py'], ['tax.py']],
    ['\\#x.py', ['#x.py'], ['x.py']],
  ];
  for (const [line, hits, misses] of cases) {
    const pattern = ignoreLine(line);
    for (const path of hits) assert.ok(pattern.test(path), `${line} names ${path}`);
    for (const path of misses) assert.ok(!pattern.test(path), `${line} does not name ${path}`);
  }
  for (const line of ['', '   ', '# src/', '!src/tax.py']) assert.equal(ignoreLine(line), null, line);
});
