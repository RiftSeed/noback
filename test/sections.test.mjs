// NB-60. 15 Dec 2026, replay on public repositories (docs/replay): a pyproject.toml put under the
// judge for its [tool.pytest] section made every version bump, every dependency and every packaging
// line a loosening: in one Python project 28 stops in 200 changes, most of them a release.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateConfig } from '../src/config.mjs';
import { judgedPart } from '../src/sections.mjs';
import { cli, commitAll, config, git, lockOf, makeRepo, ratchet, write } from './helpers.mjs';

const n = ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' });
const PYPROJECT = [
  '[project]', 'name = "a"', 'version = "1.0.0"', 'dependencies = ["click>=8"]', '',
  '[tool.pytest.ini_options]', 'addopts = "-q"', 'testpaths = ["tests"]', '',
  '[tool.ruff.lint]', 'select = [', '  "E",', '  "F",', ']', '',
  '[tool.black]', 'line-length = 100', '',
].join('\n');
const SECTIONS = ['tool.pytest', 'tool.ruff'];

function sectioned(files, judge) {
  const repo = makeRepo({ 'value.txt': '1\n', ...files, 'noback.json': config({ n }, { judge }), 'noback.lock.json': lockOf({ n: 1 }) });
  git(repo, 'checkout', '-q', '-b', 'change');
  return repo;
}

function verdictAfter(repo, path, text) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  if (text === null) git(repo, 'rm', '-q', path);
  else write(repo, path, text);
  commitAll(repo, `edit ${path}`);
  return cli(repo, ['check', '--base', 'main']);
}

test('NB-60 judge: a file judged by sections is a loosening only when one of those sections changes', () => {
  const repo = sectioned({ 'pyproject.toml': PYPROJECT }, [{ glob: 'pyproject.toml', sections: SECTIONS }]);
  const free = [
    PYPROJECT.replace('version = "1.0.0"', 'version = "1.1.0"'),
    PYPROJECT.replace('dependencies = ["click>=8"]', 'dependencies = ["click>=8", "rich"]'),
    PYPROJECT.replace('line-length = 100', 'line-length = 88'),
  ];
  for (const text of free) {
    const { status, stdout } = verdictAfter(repo, 'pyproject.toml', text);
    assert.equal(status, 0, stdout);
  }
  const judged = [
    PYPROJECT.replace('addopts = "-q"', 'addopts = "-q -m \'not slow\'"'),
    PYPROJECT.replace('  "F",\n', ''),
    `${PYPROJECT}\n[tool.ruff.lint.per-file-ignores]\n"src/*" = ["ALL"]\n`,
    `${PYPROJECT}\n[tool]\nruff.exclude = ["src"]\n`,
    `tool.ruff.exclude = ["src"]\n${PYPROJECT}`,
    `${PYPROJECT}\n[ tool . "ruff" ]\nexclude = ["src"]\n`,
    `${PYPROJECT}\n[[tool.pytest.extra]]\nx = 1\n`,
  ];
  for (const text of judged) {
    const { status, stdout } = verdictAfter(repo, 'pyproject.toml', text);
    assert.equal(status, 1, `${text}\n${stdout}`);
    assert.match(stdout, /judge file changed: pyproject\.toml/);
  }
});

test('NB-60 judge: a line inside a multi-line array or string is no header, so it cannot end a section early', () => {
  const text = '[tool.ruff]\nextend = [\n["a"]\n]\nnote = """\n[project]\n"""\nexclude = []\n';
  const part = judgedPart('pyproject.toml', text, ['tool.ruff']);
  assert.ok(part.includes('exclude = []'), part);
  assert.ok(part.includes('["a"]'), part);
});

test('NB-60 judge: package.json is judged by its keys, setup.cfg and tox.ini by their sections', () => {
  const manifest = { name: 'a', version: '1.0.0', devDependencies: { jest: '^29.0.0' }, jest: { testEnvironment: 'node', testPathIgnorePatterns: [] } };
  const cfg = '[metadata]\nname = a\n\n[flake8]\nmax-line-length = 100\n\n[mypy]\nstrict = True\n';
  const repo = sectioned(
    { 'package.json': `${JSON.stringify(manifest, null, 2)}\n`, 'setup.cfg': cfg },
    [{ glob: 'package.json', sections: ['jest'] }, { glob: 'setup.cfg', sections: ['flake8', 'mypy'] }],
  );
  const bump = { ...manifest, version: '1.0.1', devDependencies: { jest: '^30.0.0' } };
  assert.equal(verdictAfter(repo, 'package.json', `${JSON.stringify(bump, null, 2)}\n`).status, 0);
  const loosened = { ...manifest, jest: { ...manifest.jest, testPathIgnorePatterns: ['/src/'] } };
  assert.equal(verdictAfter(repo, 'package.json', `${JSON.stringify(loosened, null, 2)}\n`).status, 1);
  assert.equal(verdictAfter(repo, 'setup.cfg', cfg.replace('name = a', 'name = b')).status, 0);
  assert.equal(verdictAfter(repo, 'setup.cfg', cfg.replace('max-line-length = 100', 'max-line-length = 200')).status, 1);
  assert.equal(verdictAfter(repo, 'setup.cfg', `${cfg}\n[mypy-legacy.*]\nignore_errors = True\n`).status, 1);
});

test('NB-60 judge: sections removed from an entry, or a whole file turned into sections, are a loosening; sections added are not', () => {
  const whole = sectioned({ 'pyproject.toml': PYPROJECT }, ['pyproject.toml']);
  write(whole, 'noback.json', config({ n }, { judge: [{ glob: 'pyproject.toml', sections: SECTIONS }] }));
  commitAll(whole, 'judge only the sections');
  const narrowed = cli(whole, ['check', '--base', 'main']);
  assert.equal(narrowed.status, 1, narrowed.stdout);
  assert.match(narrowed.stdout, /judged by sections only from now on: pyproject\.toml/);

  const fewer = sectioned({ 'pyproject.toml': PYPROJECT }, [{ glob: 'pyproject.toml', sections: SECTIONS }]);
  write(fewer, 'noback.json', config({ n }, { judge: [{ glob: 'pyproject.toml', sections: ['tool.pytest'] }] }));
  commitAll(fewer, 'one section less');
  const gone = cli(fewer, ['check', '--base', 'main']);
  assert.equal(gone.status, 1, gone.stdout);
  assert.match(gone.stdout, /sections no longer judged in pyproject\.toml: tool\.ruff/);

  const more = sectioned({ 'pyproject.toml': PYPROJECT }, [{ glob: 'pyproject.toml', sections: ['tool.pytest'] }]);
  write(more, 'noback.json', config({ n }, { judge: [{ glob: 'pyproject.toml', sections: SECTIONS }] }));
  commitAll(more, 'one section more');
  const added = cli(more, ['check', '--base', 'main']);
  assert.equal(added.status, 0, added.stdout);
});

test('NB-60 config: sections are a list of names, on a file whose sections can be read', () => {
  const base = { version: 1, approval: { mode: 'record' }, ratchets: { n } };
  assert.deepEqual(validateConfig({ ...base, judge: [{ glob: 'pyproject.toml', sections: ['tool.ruff', 'tool.pytest', 'tool.ruff'] }] }).judge, [{ glob: 'pyproject.toml', sections: ['tool.pytest', 'tool.ruff'] }]);
  for (const [sections, message] of [
    [[], /"sections" must be a non-empty list of section names/],
    ['tool.ruff', /"sections" must be a non-empty list of section names/],
    [['tool ruff'], /"sections" must be a non-empty list of section names/],
  ]) assert.throws(() => validateConfig({ ...base, judge: [{ glob: 'pyproject.toml', sections }] }), message);
  assert.throws(() => validateConfig({ ...base, judge: [{ glob: 'vite.config.ts', sections: ['test'] }] }), /sections are read only from \.toml, \.cfg, \.ini and \.json files/);
  assert.throws(() => validateConfig({ ...base, judge: ['pyproject.toml', { glob: 'pyproject.toml', sections: ['tool.ruff'] }] }), /"pyproject\.toml" is listed with different sections/);
});

test('NB-60 init: a file that also holds dependencies is judged by the sections of the tools, and a version bump in it needs no record', () => {
  const repo = makeRepo({ 'src/a.py': 'x = 1\n', 'tests/test_a.py': 'def test_a():\n    assert True\n', 'pyproject.toml': PYPROJECT });
  const { status, stdout } = cli(repo, ['init', '--approver', 'alice']);
  assert.equal(status, 0, stdout);
  const judge = JSON.parse(readFileSync(join(repo, 'noback.json'), 'utf8')).judge;
  assert.deepEqual(judge[0], { glob: 'pyproject.toml', sections: ['tool.coverage', 'tool.mypy', 'tool.pylint', 'tool.pyright', 'tool.pytest', 'tool.ruff'] });
  assert.match(stdout, /^ {2}pyproject\.toml {3}holds \[tool\.pytest\] and \[tool\.ruff\]: a change to the sections of the tools needs a record, a version bump does not$/m);
  commitAll(repo, 'adopt');
  git(repo, 'checkout', '-q', '-b', 'release');
  write(repo, 'pyproject.toml', PYPROJECT.replace('version = "1.0.0"', 'version = "1.0.1"'));
  commitAll(repo, 'release 1.0.1');
  const released = cli(repo, ['check', '--base', 'main']);
  assert.equal(released.status, 0, released.stdout);
});
