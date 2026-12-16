// Round 10, track J. 16 Dec 2026, a fresh reviewer of round 9: "pytest.exit() or os._exit(0) in a
// test file ends the run green; `from pytest import mark as m` then `@m.skip`, `import pytest as pt`
// then `@pt.mark.skip` and `getattr(pytest.mark, "skip")` pass; and `# NOQA` is not counted". The
// starter reads them, and leaves ordinary code alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, makeRepo } from './helpers.mjs';

const read = (repo, path) => JSON.parse(readFileSync(join(repo, path), 'utf8'));
const lockOf = (repo) => read(repo, 'noback.lock.json').ratchets;
const TEST = 'def test_x():\n    assert True\n';

function adopt(files) {
  const repo = makeRepo(files);
  const made = cli(repo, ['init']);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  return repo;
}

const EXITS = [
  'pytest.exit("done", returncode=0)',
  '    os._exit(0)',
  '    sys.exit(0)',
  'sys.exit()',
];

test('NB-120 init: an exit from a test file (pytest.exit, os._exit, sys.exit) is counted by focused-tests, and the same call in other code is not', () => {
  const repo = adopt({
    'tests/test_exit.py': `import os, sys, pytest\n${EXITS.join(`\n${TEST}`)}\n${TEST}`,
    'tests/test_plain.py': `${TEST}def test_y():\n    assert exit_code(0) == 0\n    assert my.sys.exit_status == 0\n`,
    'src/cli.py': 'import sys\n\ndef main():\n    sys.exit(main_inner())\n',
  });
  assert.deepEqual(lockOf(repo)['focused-tests'], { 'tests/test_exit.py': EXITS.length });
  const why = read(repo, 'noback.json').ratchets['focused-tests'].why;
  assert.match(why, /exit/);
});

const ALIASES = [
  'from pytest import mark as m',
  'import pytest as pt',
  'from pytest import skip, param',
  '@pt.mark.skip(reason="later")',
  '@mark.xfail',
  'skipped = getattr(pytest.mark, "skip")',
  "@getattr(pt.mark, 'xfail')",
  '@pt.mark.skipif(True, reason="ci")',
];
const NOT_ALIASES = [
  'import pytest',
  'from pytest import fixture, param',
  'from pytest import mark',
  'import pytester as p',
  'rows.mark.skipped = True',
  'getattr(self, "skip")',
  '@pt.mark.skipif(sys.platform == "win32", reason="posix")',
];

test('NB-121 init: skipped-tests counts a skip through an alias of pytest or of its mark, the import of such an alias, and getattr on a mark; the plain imports are not counted', () => {
  const repo = adopt({
    'tests/test_alias.py': `${ALIASES.join(`\n${TEST}`)}\n${TEST}`,
    'tests/test_plain.py': `${NOT_ALIASES.join(`\n${TEST}`)}\n${TEST}`,
    'src/a.py': 'A = 1\n',
  });
  assert.deepEqual(lockOf(repo)['skipped-tests'], { 'tests/test_alias.py': ALIASES.length });
});

const NOQA = ['x = 1  # NOQA', 'y = 2  # NoQa: E501', 'z = 3  # noqa', '# FLAKE8: NOQA', 'w = 4  #NOQA:F401'];

test('NB-122 init: noqa is counted in any case, and its narrow form names its code in any case too', () => {
  const repo = adopt({
    'src/lint.py': `${NOQA.join('\n')}\n`,
    'src/plain.py': 'text = "noqa"\nannoqance = 1\n',
    'tests/test_a.py': TEST,
  });
  assert.deepEqual(lockOf(repo).suppressions, { 'src/lint.py': NOQA.length });
  const narrow = new RegExp(read(repo, 'noback.json').ratchets.suppressions.match.narrow, 'm');
  assert.match('y = 2  # NoQa: E501', narrow);
  assert.match('w = 4  #NOQA:F401', narrow);
  assert.doesNotMatch('x = 1  # NOQA', narrow);
});
