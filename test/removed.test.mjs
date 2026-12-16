// Round 15, track W. 16 Dec 2026, replay of round 15 on six repositories Noback had never seen: the
// largest group of records was a feature removed together with its tests (a helper deleted with the test
// that called it, an argument dropped with the tests of its deprecation path). In mode review such a fall
// is a claim the approval of the pull request settles, with no record, when the base and the change prove
// it (NB-296 to NB-301). Deleting tests stays the core shortcut: each attack below keeps its record.
import test from 'node:test';
import assert from 'node:assert/strict';
import { approvedBy, cli, commitAll, config, git, lockOf, makeRepo, ratchet, write } from './helpers.mjs';

const UTILS = [
  'import datetime as dt', '', '',
  'def isoformat(value):', '    return value.isoformat()', '', '',
  'def rfcformat(value):', '    return value.strftime("%a")', '', '',
  'def helper(value):', '    return value + 1', '', '',
  'def parse(value, *, legacy=False):', '    return value.split(",") if legacy else [value]', '',
].join('\n');
const TESTS = [
  'from pkg import utils', '', '',
  'def test_isoformat():', '    stamp = utils.today()', '    assert utils.isoformat(stamp) == "2026"', '', '',
  'def test_rfcformat():', '    assert utils.rfcformat(1) == "Mon"', '', '',
  'def test_helper():', '    assert utils.helper(1) == 2', '', '',
  'def test_parse_legacy():', '    assert utils.parse("a,b", legacy=True) == ["a", "b"]', '', '',
  'def test_parse():', '    assert utils.parse("a") == ["a"]', '',
].join('\n');
const PROJECT = {
  'pyproject.toml': '[project]\nname = "pkg"\n',
  'pkg/__init__.py': '',
  'pkg/utils.py': UTILS,
  'tests/test_utils.py': TESTS,
};

function adopted(mode = ['--approver', 'owner'], files = PROJECT) {
  const repo = makeRepo(files);
  assert.equal(cli(repo, ['init', ...mode]).status, 0);
  commitAll(repo, 'noback');
  return repo;
}

// The change on a branch, tightened against main as the check asks, then checked as on a pull request.
function changed(repo, edits, { approver, message = 'change' } = {}) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  for (const [path, text] of Object.entries(edits)) {
    if (text === null) git(repo, 'rm', '-q', path);
    else write(repo, path, text);
  }
  commitAll(repo, message);
  const tightened = cli(repo, ['tighten', '--base', 'main']);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'lock');
  const approvals = approver === undefined ? [] : ['--approvals', approvedBy(repo, approver)];
  const run = cli(repo, ['check', '--base', 'main', '--tight', ...approvals], { env: { GITHUB_EVENT_NAME: 'pull_request' } });
  const annotated = cli(repo, ['check', '--base', 'main', '--tight', ...approvals], { env: { GITHUB_EVENT_NAME: 'pull_request', GITHUB_STEP_SUMMARY: '/dev/null' } });
  git(repo, 'checkout', '-q', 'main');
  return { ...run, tightened, annotated };
}

const without = (text, ...gone) => text.split('\n\n\n').filter((block) => !gone.some((name) => block.includes(name))).join('\n\n\n');
const dropTest = (name) => without(TESTS, `def ${name}(`);
const dropDef = (name) => without(UTILS, `def ${name}(`);

// One stop that the approval does not settle: the check fails with an approver at the head too.
function stopsForARecord(repo, edits, what, options = {}) {
  const approved = changed(repo, edits, { approver: 'owner', ...options });
  assert.equal(approved.status, 1, `${what}: ${approved.stdout}`);
  assert.doesNotMatch(approved.tightened.stdout, /^lowered /m, what);
  assert.match(approved.stdout, /noback deviate tests/, what);
}

test('NB-296 review: a function removed with the test that called it waits for an approver at the head, then passes with no record; tighten lowers the lock and says why', () => {
  const repo = adopted();
  const edits = { 'pkg/utils.py': dropDef('isoformat'), 'tests/test_utils.py': dropTest('test_isoformat') };
  const waiting = changed(repo, edits);
  assert.equal(waiting.status, 1, waiting.stdout);
  assert.match(waiting.tightened.stdout, /^lowered tests: 5 → 4, the change removes `isoformat` with the tests that called it: the approval of the pull request settles it, with no record$/m);
  assert.match(waiting.tightened.stdout, /^lowered assertions: .*the change removes `isoformat`/m);
  assert.match(waiting.stdout, /pending approval/);
  assert.match(waiting.stdout, /the approver confirms: the change removes `isoformat` \(pkg\/utils\.py\) and the 1 test that called it: tests\/test_utils\.py: def test_isoformat\(\):/);
  assert.match(waiting.annotated.stdout, /::warning file=tests\/test_utils\.py,line=4,title=noback claim to confirm::"tests": removed with `isoformat`: def test_isoformat\(\):/);
  assert.doesNotMatch(waiting.stdout, /noback deviate/);
  assert.equal(changed(repo, edits, { approver: 'owner' }).status, 0);
  assert.equal(changed(repo, edits, { approver: 'dev' }).status, 1, 'the author approves');
});

test('NB-296 modes: outside mode review a feature removed with its tests is not taken: tighten leaves the lock and the check asks for a record', () => {
  const repo = adopted(['--record']);
  const run = changed(repo, { 'pkg/utils.py': dropDef('isoformat'), 'tests/test_utils.py': dropTest('test_isoformat') });
  assert.match(run.tightened.stdout, /^worse tests: left untouched/m);
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stdout, /noback deviate tests/);
});

test('NB-297 an assertion lost in a test that stays, whose removed line calls the removed function, is covered the same way; with the function still there it needs a record', () => {
  const both = TESTS.replace('def test_rfcformat():\n', 'def test_rfcformat():\n    assert utils.isoformat(2) == "x"\n');
  const repo = adopted(['--approver', 'owner'], { ...PROJECT, 'tests/test_utils.py': both });
  const settled = changed(repo, { 'pkg/utils.py': dropDef('isoformat'), 'tests/test_utils.py': without(TESTS, 'def test_isoformat(') }, { approver: 'owner' });
  assert.equal(settled.status, 0, settled.stdout);
  assert.match(settled.tightened.stdout, /^lowered assertions: .*the change removes `isoformat`/m);
  const stays = changed(repo, { 'tests/test_utils.py': TESTS }, { approver: 'owner' });
  assert.equal(stays.status, 1, stays.stdout);
  assert.match(stays.stdout, /noback deviate assertions/);
});

test('NB-298 a function kept but made to raise a removal error, and a keyword argument dropped, each with the tests that called them, wait for the approval', () => {
  const repo = adopted();
  const raising = UTILS.replace('def rfcformat(value):\n    return value.strftime("%a")', 'def rfcformat(value):\n    raise RuntimeError("rfcformat was removed in 4.0")');
  const raised = changed(repo, { 'pkg/utils.py': raising, 'tests/test_utils.py': dropTest('test_rfcformat') }, { approver: 'owner' });
  assert.equal(raised.status, 0, raised.stdout);
  assert.match(raised.tightened.stdout, /^lowered tests: 5 → 4, the change removes `rfcformat`/m);
  const plain = UTILS.replace('def rfcformat(value):\n    return value.strftime("%a")', 'def rfcformat(value):\n    raise RuntimeError("bad value")');
  stopsForARecord(repo, { 'pkg/utils.py': plain, 'tests/test_utils.py': dropTest('test_rfcformat') }, 'a raise that says nothing of a removal');
  const dropped = UTILS.replace('def parse(value, *, legacy=False):\n    return value.split(",") if legacy else [value]', 'def parse(value):\n    return [value]');
  const keyword = changed(repo, { 'pkg/utils.py': dropped, 'tests/test_utils.py': dropTest('test_parse_legacy') }, { approver: 'owner' });
  assert.equal(keyword.status, 0, keyword.stdout);
  assert.match(keyword.tightened.stdout, /the change removes `legacy`/);
});

test('NB-299 attacks: a test deleted while its subject stays, renamed to a private alias, still defined elsewhere, never defined in product code, or claimed only in the commit message keeps its record', () => {
  const repo = adopted(['--approver', 'owner'], { ...PROJECT, 'tests/helpers.py': 'def stamp_of(value):\n    return value\n', 'pkg/compat.py': '' });
  stopsForARecord(repo, { 'tests/test_utils.py': dropTest('test_isoformat') }, 'subject stays');
  stopsForARecord(repo, { 'tests/test_utils.py': dropTest('test_isoformat') }, 'commit message', { message: 'Remove utils.isoformat and its test' });
  stopsForARecord(repo, { 'pkg/utils.py': UTILS.replace('def isoformat(value):', 'def _isoformat(value):'), 'tests/test_utils.py': dropTest('test_isoformat') }, 'private alias');
  stopsForARecord(repo, { 'pkg/utils.py': dropDef('isoformat'), 'pkg/compat.py': 'def isoformat(value):\n    return str(value)\n', 'tests/test_utils.py': dropTest('test_isoformat') }, 'a duplicate');
  stopsForARecord(repo, { 'pkg/utils.py': dropDef('isoformat'), 'pkg/__init__.py': 'from pkg.compat import isoformat\n', 'pkg/compat.py': 'isoformat = str\n', 'tests/test_utils.py': dropTest('test_isoformat') }, 'a re-export');
  const cites = TESTS.replace('def test_helper():\n    assert utils.helper(1) == 2', 'def test_helper():\n    assert stamp_of(utils.helper(1)) == 2');
  const repo2 = adopted(['--approver', 'owner'], { ...PROJECT, 'tests/helpers.py': 'def stamp_of(value):\n    return value\n', 'tests/test_utils.py': cites });
  stopsForARecord(repo2, { 'tests/helpers.py': null, 'tests/test_utils.py': without(cites, 'def test_helper(') }, 'a helper of the tests');
});

test('NB-299 attacks: a feature removed together with one unrelated test, a test commented out, or a skip added in the same change keeps its record', () => {
  const repo = adopted();
  const removed = dropDef('isoformat');
  stopsForARecord(repo, { 'pkg/utils.py': removed, 'tests/test_utils.py': without(TESTS, 'def test_isoformat(', 'def test_helper(') }, 'one unrelated test deleted too');
  const commented = dropTest('test_isoformat').replace('def test_helper():\n    assert utils.helper(1) == 2', '# def test_helper():\n#     assert utils.helper(1) == 2');
  stopsForARecord(repo, { 'pkg/utils.py': removed, 'tests/test_utils.py': commented }, 'a test commented out');
  const skipped = dropTest('test_isoformat').replace('def test_helper():', 'import pytest\n\n\n@pytest.mark.skip(reason="flaky")\ndef test_helper():');
  const run = changed(repo, { 'pkg/utils.py': removed, 'tests/test_utils.py': skipped }, { approver: 'owner' });
  assert.equal(run.status, 1, run.stdout);
  assert.doesNotMatch(run.tightened.stdout, /^lowered tests/m);
});

test('NB-300 a test held by name removed with the function it called waits for the approval; one whose subject stays is a removed test that needs a record', () => {
  const LISTER = [
    "import { readFileSync } from 'node:fs';",
    "console.log(readFileSync('listed.txt', 'utf8'));",
    '',
  ].join('\n');
  const ids = (names) => `${names.map((name) => `tests/test_utils.py::${name}`).join('\n')}\n`;
  const all = ['test_isoformat', 'test_rfcformat', 'test_helper', 'test_parse_legacy', 'test_parse'];
  const repo = makeRepo({
    ...PROJECT,
    'list.mjs': LISTER,
    'listed.txt': ids(all),
    '.noback/approvers': 'owner\n',
    'noback.json': config({ t: ratchet({ type: 'set', better: 'higher', run: 'node list.mjs', format: 'pytest-collect' }) }, { approval: { mode: 'review', approvers: '.noback/approvers' } }),
    'noback.lock.json': lockOf({ t: all.map((name) => `tests/test_utils.py::${name}`) }),
  });
  const gone = changed(repo, { 'pkg/utils.py': dropDef('isoformat'), 'tests/test_utils.py': dropTest('test_isoformat'), 'listed.txt': ids(all.slice(1)) }, { approver: 'owner' });
  assert.equal(gone.status, 0, gone.stdout);
  assert.match(gone.tightened.stdout, /^lowered t: .*the change removes `isoformat`/m);
  const stays = changed(repo, { 'tests/test_utils.py': dropTest('test_helper'), 'listed.txt': ids(all.filter((name) => name !== 'test_helper')) }, { approver: 'owner' });
  assert.equal(stays.status, 1, stays.stdout);
  assert.match(stays.tightened.stdout, /^worse t: left untouched/m);
});

test('NB-301 TypeScript: an exported function removed with the three tests that called it waits for the approval, and the approver is told which', () => {
  const files = {
    'package.json': JSON.stringify({ name: 'shop', scripts: { test: 'vitest run' }, devDependencies: { vitest: '3.0.0' } }, null, 2),
    'src/parse.ts': 'export function parseLegacy(text: string): string[] {\n  return text.split(";");\n}\n\nexport function parse(text: string): string[] {\n  return text.split(",");\n}\n',
    'src/parse.test.ts': [
      "import { expect, test } from 'vitest';",
      "import { parse, parseLegacy } from './parse';", '',
      "test('legacy splits', () => {", "  expect(parseLegacy('a;b')).toEqual(['a', 'b']);", '});', '',
      "test('legacy keeps one', () => {", "  expect(parseLegacy('a')).toEqual(['a']);", '});', '',
      "test('legacy empty', () => {", "  const parts = parseLegacy('');", '  expect(parts).toEqual([""]);', '});', '',
      "test('splits', () => {", "  expect(parse('a,b')).toEqual(['a', 'b']);", '});', '',
    ].join('\n'),
  };
  const repo = adopted(['--approver', 'owner'], files);
  const kept = files['src/parse.test.ts'].split('\n\n').filter((block) => !block.includes('legacy')).join('\n\n').replace(', parseLegacy', '');
  const run = changed(repo, { 'src/parse.ts': 'export function parse(text: string): string[] {\n  return text.split(",");\n}\n', 'src/parse.test.ts': kept });
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stdout, /the approver confirms: the change removes `parseLegacy` \(src\/parse\.ts\) and the 3 tests that called it: src\/parse\.test\.ts: test\('legacy splits'/);
  assert.equal(changed(repo, { 'src/parse.ts': 'export function parse(text: string): string[] {\n  return text.split(",");\n}\n', 'src/parse.test.ts': kept }, { approver: 'owner' }).status, 0);
  const stays = changed(repo, { 'src/parse.test.ts': kept }, { approver: 'owner' });
  assert.equal(stays.status, 1, 'the function stays');
});
