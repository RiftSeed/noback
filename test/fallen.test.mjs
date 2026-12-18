// Round 16, track Z3. 17 Dec 2026, replay of round 16 on six repositories Noback had never seen: a fall of
// tests or assertions that the base proves honest still took a record. A commit reverted with the tests it
// added, a warning removed with the test of its message, a test deleted while the same test stands in
// another file: each is settled by the approval of the pull request (NB-350 to NB-357). An assertion lost
// from a helper nothing calls passes with a note (NB-358, NB-359). Deleting tests stays the core shortcut:
// each attack below keeps its record.
import test from 'node:test';
import assert from 'node:assert/strict';
import { approvedBy, cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const UTILS = [
  'import warnings', '', '',
  'def helper(value):', '    return value + 1', '', '',
  'def parse(value, legacy=False):',
  '    if legacy:',
  '        warnings.warn("legacy parsing is deprecated and will go away", DeprecationWarning)',
  '    return value.split(",")', '',
].join('\n');
const TESTS = [
  'import pytest', '', 'from pkg import utils', '', '',
  'def test_helper():', '    assert utils.helper(1) == 2', '', '',
  'def test_parse():', '    assert utils.parse("a,b") == ["a", "b"]', '', '',
  'def test_parse_legacy_warns():',
  '    with pytest.warns(DeprecationWarning, match="legacy parsing is deprecated and will go away"):',
  '        utils.parse("a", legacy=True)', '',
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

// A commit landed on main with its lock tightened, as the team does; its sha.
function landed(repo, edits, message) {
  git(repo, 'checkout', '-q', 'main');
  for (const [path, text] of Object.entries(edits)) write(repo, path, text);
  const sha = commitAll(repo, message);
  assert.equal(cli(repo, ['tighten']).status, 0);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'lock');
  return sha;
}

// The change on a branch, tightened against main as the check asks, then checked as on a pull request.
function changed(repo, edits, { approver, message = 'change', from = 'main' } = {}) {
  git(repo, 'checkout', '-q', '-B', 'change', from);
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
  git(repo, 'checkout', '-q', 'main');
  return { ...run, tightened };
}

function stopsForARecord(repo, edits, what, options = {}) {
  const approved = changed(repo, edits, { approver: 'owner', ...options });
  assert.equal(approved.status, 1, `${what}: ${approved.stdout}`);
  assert.doesNotMatch(approved.tightened.stdout, /^lowered (?:tests|assertions)/m, what);
  assert.match(approved.stdout, /noback deviate (?:tests|assertions)/, what);
}

function settled(repo, edits, what, options = {}) {
  const waiting = changed(repo, edits, options);
  assert.equal(waiting.status, 1, `${what}: ${waiting.stdout}`);
  assert.match(waiting.stdout, /pending approval/, what);
  assert.doesNotMatch(waiting.stdout, /noback deviate/, what);
  const approved = changed(repo, edits, { ...options, approver: 'owner' });
  assert.equal(approved.status, 0, `${what}: ${approved.stdout}`);
  return waiting;
}

const without = (text, ...gone) => text.split('\n\n\n').filter((block) => !gone.some((name) => block.includes(name))).join('\n\n\n');

// ---------------------------------------------------------------- NB-350 to NB-353: reverts
// A commit that makes `helper` accept None, with its test: the function stays, so no symbol is removed.
const NONE = UTILS.replace('def helper(value):\n', 'def helper(value):\n    if value is None:\n        return 0\n');
const NONE_TEST = 'def test_helper_none():\n    assert utils.helper(None) == 0\n    assert utils.helper(None) + 1 == 1\n';
const withNone = (repo) => landed(repo, { 'pkg/utils.py': NONE, 'tests/test_utils.py': `${TESTS}\n\n${NONE_TEST}` }, 'Accept None');

test('NB-350 a change whose message says `This reverts commit <sha>`, an ancestor, and that loses exactly the tests and assertions that commit added waits for the approval, then passes with no record', () => {
  const repo = adopted();
  const sha = withNone(repo);
  // A later commit edits a line of it, so the revert takes that edit back too: only the message names the commit.
  landed(repo, { 'pkg/utils.py': NONE.replace('return 0\n', 'return 0  # nothing to add\n') }, 'Say why');
  const edits = { 'pkg/utils.py': UTILS, 'tests/test_utils.py': TESTS };
  const waiting = settled(repo, edits, 'a revert', { message: `Revert "Accept None"\n\nThis reverts commit ${sha}.` });
  assert.match(waiting.tightened.stdout, new RegExp(`^lowered tests: 4 → 3, the change reverts ${sha.slice(0, 10)} with the tests it added: the approval of the pull request settles it, with no record$`, 'm'));
  assert.match(waiting.tightened.stdout, /^lowered assertions: .*the change reverts/m);
  assert.match(waiting.stdout, new RegExp(`the approver confirms: the change reverts ${sha.slice(0, 10)} \\(Accept None\\), as its message says, and the 1 test that commit added: tests/test_utils\\.py: def test_helper_none\\(\\):`));
  stopsForARecord(repo, edits, 'the same change with no header', { message: 'Drop None' });
});

test('NB-351 attacks: a revert header naming a commit that added other tests, a revert that also deletes an unrelated test, and a header naming a commit that is no ancestor keep their records', () => {
  const repo = adopted();
  const sha = withNone(repo);
  const other = landed(repo, { 'tests/test_more.py': 'from pkg import utils\n\n\ndef test_more():\n    assert utils.helper(2) == 3\n' }, 'More tests');
  stopsForARecord(repo, { 'tests/test_utils.py': TESTS }, 'header names another commit', { message: `Revert "More tests"\n\nThis reverts commit ${other}.` });
  stopsForARecord(repo, { 'pkg/utils.py': UTILS, 'tests/test_utils.py': without(TESTS, 'def test_parse(') }, 'an unrelated test deleted too', { message: `Revert "Accept None"\n\nThis reverts commit ${sha}.` });
  // A commit on another branch that wrote the same test: its text matches, but it is not an ancestor.
  git(repo, 'checkout', '-q', '-b', 'side', 'main~4');
  write(repo, 'tests/test_utils.py', `${TESTS}\n\n${NONE_TEST}`);
  const stranger = commitAll(repo, 'Same test elsewhere');
  git(repo, 'checkout', '-q', 'main');
  stopsForARecord(repo, { 'tests/test_utils.py': TESTS }, 'header names a non-ancestor', { message: `Revert\n\nThis reverts commit ${stranger}.` });
});

test('NB-352 with no header, a change that is the exact inverse of one commit in product code and loses the tests that commit added waits for the approval, then passes with no record', () => {
  const repo = adopted();
  const sha = withNone(repo);
  const waiting = settled(repo, { 'pkg/utils.py': UTILS, 'tests/test_utils.py': TESTS }, 'taken back by hand', { message: 'Drop None for now' });
  assert.match(waiting.stdout, new RegExp(`the change reverts ${sha.slice(0, 10)} \\(Accept None\\), every line it wrote in product code, and the 1 test that commit added`));
});

test('NB-353 attacks: a change that takes back a commit and edits more in the same file, keeps a line of it, or deletes tests of a commit that wrote no product code keeps its record', () => {
  const repo = adopted();
  withNone(repo);
  stopsForARecord(repo, { 'pkg/utils.py': UTILS.replace('return value + 1', 'return value + 2'), 'tests/test_utils.py': TESTS }, 'more edited in the same file');
  stopsForARecord(repo, { 'pkg/utils.py': NONE.replace('return 0\n', 'return -1\n'), 'tests/test_utils.py': TESTS }, 'a line of it kept');
  landed(repo, { 'tests/test_more.py': 'from pkg import utils\n\n\ndef test_more():\n    assert utils.helper(2) == 3\n' }, 'Tests only');
  stopsForARecord(repo, { 'tests/test_more.py': null }, 'tests of a commit with no product code');
});

// ---------------------------------------------------------------- NB-354, NB-355: a message removed
const NO_WARN = UTILS.replace('    if legacy:\n        warnings.warn("legacy parsing is deprecated and will go away", DeprecationWarning)\n', '');

test('NB-354 a warning the product no longer emits, removed with the test that checked its message, waits for the approval, then passes with no record', () => {
  const repo = adopted();
  const waiting = settled(repo, { 'pkg/utils.py': NO_WARN, 'tests/test_utils.py': without(TESTS, 'def test_parse_legacy_warns(') }, 'a warning removed');
  assert.match(waiting.tightened.stdout, /^lowered tests: 3 → 2, the change removes the message "legacy parsing is deprecated and will go away" with the tests that called it/m);
});

test('NB-355 attacks: a message reworded in place, a message still emitted elsewhere, or a literal of two words keeps its record', () => {
  const repo = adopted();
  const dropped = without(TESTS, 'def test_parse_legacy_warns(');
  stopsForARecord(repo, { 'pkg/utils.py': UTILS.replace('legacy parsing is deprecated and will go away', 'legacy parsing goes away in 3.0'), 'tests/test_utils.py': dropped }, 'reworded');
  stopsForARecord(repo, { 'pkg/utils.py': NO_WARN, 'pkg/compat.py': 'MESSAGE = "legacy parsing is deprecated and will go away"\n', 'tests/test_utils.py': dropped }, 'still emitted elsewhere');
  // Round 18, track E4: a deprecation warning dropped with its test is now its own claim (NB-461), so the
  // literal of two words is a warning of another kind here, where only the message could be the symbol.
  const plain = (text) => text.replace('legacy parsing is deprecated and will go away', 'legacy dropped').replaceAll('DeprecationWarning', 'UserWarning');
  const short = { ...PROJECT, 'pkg/utils.py': plain(UTILS), 'tests/test_utils.py': plain(TESTS) };
  const repo2 = adopted(['--approver', 'owner'], short);
  stopsForARecord(repo2, { 'pkg/utils.py': plain(UTILS).replace('    if legacy:\n        warnings.warn("legacy dropped", UserWarning)\n', ''), 'tests/test_utils.py': plain(dropped) }, 'two words');
});

// ---------------------------------------------------------------- NB-356, NB-357: duplicate tests
const TWIN = 'from pkg import utils\n\n\ndef test_helper():\n    assert utils.helper(1) == 2\n';

test('NB-356 a test deleted while a test of the same name and the same text stands at the base and in the change in another file waits for the approval, then passes with no record', () => {
  const repo = adopted(['--approver', 'owner'], { ...PROJECT, 'tests/test_copy.py': TWIN });
  const waiting = settled(repo, { 'tests/test_utils.py': without(TESTS, 'def test_helper(') }, 'a duplicate');
  assert.match(waiting.tightened.stdout, /^lowered tests: 4 → 3, the tests deleted stand the same in tests\/test_copy\.py: the approval/m);
  assert.match(waiting.stdout, /the approver confirms: the 1 test deleted stands with the same name and text in tests\/test_copy\.py: tests\/test_utils\.py: def test_helper\(\):/);
  const go = {
    'go.mod': 'module example.com/shop\n\ngo 1.22\n',
    'shop.go': 'package shop\n\nfunc Add(a, b int) int { return a + b }\n',
    'shop_test.go': 'package shop\n\nimport "testing"\n\nfunc TestAdd(t *testing.T) {\n\tif Add(1, 2) != 3 {\n\t\tt.Error("bad sum")\n\t}\n}\n',
    'v2/shop.go': 'package shop\n\nfunc Add(a, b int) int { return a + b }\n',
    'v2/shop_test.go': 'package shop\n\nimport "testing"\n\nfunc TestAdd(t *testing.T) {\n\tif Add(1, 2) != 3 {\n\t\tt.Error("bad sum")\n\t}\n}\n',
  };
  const repo2 = adopted(['--approver', 'owner'], go);
  settled(repo2, { 'v2/shop_test.go': 'package shop\n' }, 'a Go duplicate');
});

test('NB-357 attacks: a duplicate whose twin is weaker, a twin deleted or weakened in the same change, and a twin in a file no test glob reaches keep their records', () => {
  const weaker = TWIN.replace('== 2', '>= 0');
  const repo = adopted(['--approver', 'owner'], { ...PROJECT, 'tests/test_copy.py': weaker });
  stopsForARecord(repo, { 'tests/test_utils.py': without(TESTS, 'def test_helper(') }, 'a weaker twin');
  const repo2 = adopted(['--approver', 'owner'], { ...PROJECT, 'tests/test_copy.py': TWIN });
  stopsForARecord(repo2, { 'tests/test_utils.py': without(TESTS, 'def test_helper('), 'tests/test_copy.py': null }, 'twin deleted too');
  stopsForARecord(repo2, { 'tests/test_utils.py': without(TESTS, 'def test_helper('), 'tests/test_copy.py': weaker }, 'twin weakened too');
  const repo3 = adopted(['--approver', 'owner'], { ...PROJECT, 'scripts/check_helper.py': TWIN });
  stopsForARecord(repo3, { 'tests/test_utils.py': without(TESTS, 'def test_helper(') }, 'twin outside the tests');
});

// ---------------------------------------------------------------- NB-358, NB-359: dead helpers
const DEAD = 'def check_parse(text):\n    assert utils.parse(text) == text.split(",")\n';

test('NB-358 an assertion lost from a helper that nothing calls at the base passes with a note, with no approval and in every mode, and the lock follows', () => {
  for (const mode of [['--approver', 'owner'], ['--record']]) {
    const repo = adopted(mode, { ...PROJECT, 'tests/test_utils.py': `${TESTS}\n\n${DEAD}` });
    const run = changed(repo, { 'tests/test_utils.py': TESTS });
    assert.equal(run.status, 0, `${mode}: ${run.stdout}`);
    assert.match(run.tightened.stdout, /^lowered assertions: .*tests\/test_utils\.py: 1 finding lost from `check_parse`, a helper nothing calls at the base$/m);
    assert.match(run.stdout, /tests\/test_utils\.py: 1 finding lost from `check_parse`, a helper nothing calls at the base/);
  }
});

test('NB-359 attacks: an assertion lost from a helper that a test calls, that a parametrize id or a fixture names, that is a fixture, a method, or sits in a file that reaches names in code keeps its record', () => {
  const cases = [
    ['called', `${TESTS}\n\n${DEAD}\n\ndef test_uses():\n    check_parse("a,b")\n`],
    ['a parametrize id', `${TESTS}\n\n${DEAD}\n\n@pytest.mark.parametrize("name", ["check_parse"])\ndef test_by_name(name):\n    assert name\n`],
    ['a fixture by name', `${TESTS}\n\n${DEAD}\n\ndef test_fixture(check_parse):\n    assert check_parse\n`],
    ['a fixture', `${TESTS}\n\n@pytest.fixture(autouse=True)\n${DEAD}`],
    ['a method', `${TESTS}\n\nclass Helpers:\n    def check_parse(self, text):\n        assert utils.parse(text) == text.split(",")\n`],
    ['names in code', `${TESTS}\n\n${DEAD}\n\ndef test_dispatch():\n    globals()["check_" + "parse"]("a")\n`],
  ];
  for (const [what, text] of cases) {
    const repo = adopted(['--approver', 'owner'], { ...PROJECT, 'tests/test_utils.py': text });
    const kept = text.replace(`@pytest.fixture(autouse=True)\n${DEAD}`, '').replace(DEAD, '').replace('    def check_parse(self, text):\n        assert utils.parse(text) == text.split(",")\n', '    pass\n');
    const run = changed(repo, { 'tests/test_utils.py': kept }, { approver: 'owner' });
    assert.equal(run.status, 1, `${what}: ${run.stdout}`);
    assert.match(run.stdout, /noback deviate assertions/, what);
  }
});
