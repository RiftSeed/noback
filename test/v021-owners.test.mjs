// 18 Dec 2026, the evaluators of the last round (family C): a scope that widens at the same count, new
// suppression markers, and the files that make the rules loosened with no note. NB-488 to NB-495.
import test from 'node:test';
import assert from 'node:assert/strict';
import { starterConfig } from '../src/starter.mjs';
import { cli, commitAll, config, git, lockOf, makeRepo, write } from './helpers.mjs';

const suppressions = () => starterConfig([]).ratchets.suppressions;
const lockFor = (counts) => lockOf({ suppressions: counts });

// A repo on main with one source file, the starter's suppressions ratchet locked at its count; then a branch.
function suppressionRepo(files, counts) {
  const repo = makeRepo({ ...files, 'noback.json': config({ suppressions: suppressions() }), 'noback.lock.json': lockFor(counts) });
  git(repo, 'checkout', '-q', '-b', 'feature');
  return repo;
}
const check = (repo) => cli(repo, ['check', '--base', 'main']);

// NB-488, NB-489: a suppression that names less than it did is a step back at the same count.
const WIDENINGS = [
  ['a file-wide disable in place of a disable-next-line', 'a.js', 'x();\n// eslint-disable-next-line no-console\nconsole.log(1);\n', 'x();\n/* eslint-disable */\nconsole.log(1);\n'],
  ['the rule dropped from an eslint-disable-line', 'a.js', 'console.log(1); // eslint-disable-line no-console\n', 'console.log(1); // eslint-disable-line\n'],
  ['the code dropped from a noqa', 'a.py', 'x = 1  # noqa: E501\n', 'x = 1  # noqa\n'],
  ['the code dropped from a type ignore', 'a.py', 'x = y.z  # type: ignore[attr-defined]\n', 'x = y.z  # type: ignore\n'],
];
for (const [label, file, before, after] of WIDENINGS) {
  test(`NB-488 widened: ${label} stops at the same count`, () => {
    const repo = suppressionRepo({ [file]: before }, { [file]: 1 });
    write(repo, file, after);
    commitAll(repo, 'widen');
    const run = check(repo);
    assert.equal(run.status, 1, run.stdout);
    assert.match(run.stdout, new RegExp(`suppressions[\\s\\S]*${file.replace('.', '\\.')}`));
  });
}

test('NB-488 widened: naming a rule where there was none, and moving a narrow marker, still pass', () => {
  const repo = suppressionRepo({ 'a.py': 'x = 1  # noqa\n', 'b.py': 'y = 2\n', 'c.py': 'z = 3  # noqa: E501\n' }, { 'a.py': 1, 'c.py': 1 });
  write(repo, 'a.py', 'x = 1  # noqa: E501\n');
  write(repo, 'c.py', 'z = 3\n');
  write(repo, 'b.py', 'y = 2  # noqa: E501\n');
  write(repo, 'noback.lock.json', lockFor({ 'a.py': 1, 'b.py': 1 }));
  commitAll(repo, 'narrow and move');
  const run = check(repo);
  assert.equal(run.status, 0, run.stdout);
});

test('NB-488 widened: a marker that stays as it is, in a file that changed, passes', () => {
  const repo = suppressionRepo({ 'a.js': '// eslint-disable-next-line no-console\nconsole.log(1);\n' }, { 'a.js': 1 });
  write(repo, 'a.js', '// eslint-disable-next-line no-console\nconsole.log(2);\nconsole.log(3);\n');
  commitAll(repo, 'unrelated edit');
  assert.equal(check(repo).status, 0);
});

// NB-490, NB-491: the range and line suppressions of ruff are counted; the formatter switches are not.
const countOf = (pattern, text) => (text.match(new RegExp(pattern, 'gm')) ?? []).length;
test('NB-490 ruff: disable and ignore are counted as suppressions, enable and the formatter switches are not', () => {
  const { pattern, narrow } = suppressions().match;
  for (const line of ['# ruff: disable[E501]', '# ruff: disable', '# ruff: ignore[E501]', '# ruff: ignore', '# ruff: file-ignore[E501]', '# ruff: noqa: E501']) {
    assert.equal(countOf(pattern, line), 1, line);
  }
  for (const line of ['# ruff: enable[E501]', '# ruff: enable', '# fmt: off', '# fmt: on', '# fmt: skip', '# ruff: isort: skip_file', 'x = 1  # ruff is a linter']) {
    assert.equal(countOf(pattern, line), 0, line);
  }
  assert.equal(countOf(narrow, '# ruff: ignore[E501]'), 1);
  for (const line of ['# ruff: disable[E501]', '# ruff: ignore', '# ruff: file-ignore[E501]']) assert.equal(countOf(narrow, line), 0, line);
});

test('NB-490 ruff: a new range suppression is a rise, and a `# fmt: off` is not', () => {
  const repo = suppressionRepo({ 'a.py': 'x = 1\n' }, { 'a.py': 0 });
  write(repo, 'a.py', 'x = 1\n# fmt: off\ny = [1,2]\n# fmt: on\n');
  commitAll(repo, 'format switch');
  assert.equal(check(repo).status, 0);
  write(repo, 'a.py', 'x = 1\n# ruff: disable[E501]\ny = 2\n# ruff: enable[E501]\n');
  commitAll(repo, 'range');
  const run = check(repo);
  assert.equal(run.status, 1, run.stdout);
});
