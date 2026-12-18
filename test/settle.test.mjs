// Round 18, track E4. 17 Dec 2026, replay of round 18 on six repositories: records stood at 8.8 per 100
// commits against a budget of 5, and 39 honest items a reviewer would accept with the approval alone took
// a record: a skip, an xfail or a suppression that says why, a test removed with a message that names it,
// a feature or a variant removed with its tests, an exact revert, a tool relaxed with a message that says
// so. What the change says of itself is settled by the approval of the pull request, with no record, in
// mode review (NB-74, NB-190); in mode record it takes a record as before; only what base and change prove
// passes outright, and nothing below does. Each attack keeps its stop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { changeMessages, isSpecific, namedWithReason, readsEnvironment, reasonAt } from '../src/reasons.mjs';
import { approvedBy, cli, commitAll, config, git, lockOf, makeRepo, ratchet, write } from './helpers.mjs';

const UTILS = [
  'import warnings', '', '',
  'def isoformat(value):', '    return value.isoformat()', '', '',
  'def helper(value):', '    return value + 1', '', '',
  'def parse(value):', '    return [value]', '',
].join('\n');
const TESTS = [
  'from pkg import utils', '', '',
  'def test_isoformat():', '    assert utils.isoformat(1) == "2026"', '', '',
  'def test_helper():', '    assert utils.helper(1) == 2', '', '',
  'def test_parse():', '    assert utils.parse("a") == ["a"]', '',
].join('\n');
const PROJECT = {
  'pyproject.toml': '[project]\nname = "pkg"\nrequires-python = ">=3.9"\n\n[tool.mypy]\nstrict = true\n',
  'pkg/__init__.py': '',
  'pkg/utils.py': UTILS,
  'tests/test_utils.py': TESTS,
};

function adopted(mode = ['--approver', 'owner'], files = PROJECT) {
  const repo = makeRepo(files);
  const init = cli(repo, ['init', ...mode]);
  assert.equal(init.status, 0, init.stdout + init.stderr);
  commitAll(repo, 'noback');
  return repo;
}

// The change on a branch, in one commit or several, tightened against main as the check asks, then
// checked as on a pull request, with or without the approval of `approver` at the head.
function changed(repo, edits, { approver, message = 'change', commits } = {}) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  for (const [step, words] of (commits ?? [[edits, message]])) {
    for (const [path, text] of Object.entries(step)) {
      if (text === null) git(repo, 'rm', '-q', path);
      else write(repo, path, text);
    }
    commitAll(repo, words);
  }
  const tightened = cli(repo, ['tighten', '--base', 'main']);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'lock');
  const approvals = approver === undefined ? [] : ['--approvals', approvedBy(repo, approver)];
  const run = cli(repo, ['check', '--base', 'main', '--tight', ...approvals], { env: { GITHUB_EVENT_NAME: 'pull_request' } });
  git(repo, 'checkout', '-q', 'main');
  return { ...run, tightened };
}

// Settled by the approval alone: it waits without one and passes with one, and no record is asked.
function settledByApproval(repo, edits, what, options = {}) {
  const waiting = changed(repo, edits, options);
  assert.equal(waiting.status, 1, `${what}: ${waiting.stdout}`);
  assert.match(waiting.stdout, /pending approval/, what);
  assert.doesNotMatch(waiting.stdout, /noback deviate/, what);
  const approved = changed(repo, edits, { ...options, approver: 'owner' });
  assert.equal(approved.status, 0, `${what}: ${approved.stdout}`);
  return waiting;
}

// A stop the approval does not settle: the check fails with an approver at the head too, and asks a record.
function keepsItsRecord(repo, edits, what, options = {}) {
  const approved = changed(repo, edits, { ...options, approver: 'owner' });
  assert.equal(approved.status, 1, `${what}: ${approved.stdout}`);
  assert.match(approved.stdout, /noback deviate/, what);
  return approved;
}

const without = (text, ...gone) => text.split('\n\n\n').filter((block) => !gone.some((name) => block.includes(name))).join('\n\n\n');
const skipped = (reason) => TESTS.replace('from pkg import utils', 'import pytest\n\nfrom pkg import utils').replace('def test_helper():', `@pytest.mark.skip(reason=${JSON.stringify(reason)})\ndef test_helper():`);

test('NB-455 review: a skip or a suppression that says why in words the change wrote waits for the approval, then passes with no record; the approver reads the reason', () => {
  const repo = adopted();
  const skip = settledByApproval(repo, { 'tests/test_utils.py': skipped('the parser drops trailing zeros on this platform') }, 'a skip with a reason');
  assert.match(skip.stdout, /the change adds findings that say why, in words it wrote itself: tests\/test_utils\.py, saying "the parser drops trailing zeros on this platform" \(1 skipped-test\)/);
  const ignored = UTILS.replace('    return value + 1', '    return value + 1  # type: ignore[operator]  # a numpy scalar has no stub for addition');
  settledByApproval(repo, { 'pkg/utils.py': ignored }, 'a suppression with a reason');
  const pragma = UTILS.replace('def parse(value):\n    return [value]', 'def parse(value):\n    if value is None:  # pragma: no cover\n        # reached only through the legacy loader of version two\n        return []\n    return [value]');
  settledByApproval(repo, { 'pkg/utils.py': pragma }, 'a pragma with a reason in the block it opens');
});

test('NB-456 a reason is specific when it holds two content words: words of four letters or more that are no placeholder; reasonAt reads the call, the comment and the comment lines above', () => {
  for (const text of ['', 'flaky', 'skip for now', 'see issue #123', 'TODO: fix later', 'temporarily disabled', 'broken test', 'fails on CI', 'wip', 'xfail until fixed']) {
    assert.equal(isSpecific(text), false, text);
  }
  for (const text of ['uvloop reports a fatal write error', 'known issue with humanize month limits', 'the stub lacks this attribute', 'remove pragma when we drop 2.7']) {
    assert.equal(isSpecific(text), true, text);
  }
  const lines = [
    'import pytest',
    '# the backend aborts the transport',
    '# with a queued datagram',
    '@pytest.mark.skipif(',
    '    sys.platform == "win32",',
    '    reason="sockets close late on this platform",',
    ')',
    'x = y  # type: ignore[attr-defined]  # stub lacks the field',
    '// eslint-disable-next-line no-console -- the command prints its result',
    '',
    'it.skip("adds two numbers", () => {})',
  ].join('\n');
  assert.equal(reasonAt(lines, 4), 'sockets close late on this platform with a queued datagram the backend aborts the transport');
  assert.equal(reasonAt(lines, 8), 'stub lacks the field');
  assert.equal(reasonAt(lines, 9), 'the command prints its result');
  assert.equal(reasonAt(lines, 11), '', 'the title of a test is no reason');
});

// NB-470: 18 Dec 2026, merge of round 18 (E3 with E4): `@pytest.mark.skipif(os.environ.get("CI") == "true",
// reason="slow")` passed as a claim of the change, its reason read as "CI true slow": the operands of the
// condition were taken for the reason. A reason is the `reason=` or `msg=` string, or a string that stands
// as a whole argument; and a skip whose condition reads the environment is never settled by its word (NB-440).
test('NB-470 reasonAt reads the reason of a skip, never the strings its condition compares; a skip on the environment is never settled by its reason', () => {
  const lines = [
    '@pytest.mark.skipif(os.environ.get("CI") == "true", reason="slow")',
    '@pytest.mark.skipif(sys.platform == "win32", "sockets close late on windows")',
    'pytest.skip("the backend lacks unix sockets")',
    '@unittest.skipIf(os.name == "nt", msg="symlinks need admin rights")',
  ].join('\n');
  assert.equal(reasonAt(lines, 1), 'slow');
  assert.equal(isSpecific(reasonAt(lines, 1)), false);
  assert.equal(reasonAt(lines, 2), 'sockets close late on windows');
  assert.equal(reasonAt(lines, 3), 'the backend lacks unix sockets');
  assert.equal(reasonAt(lines, 4), 'symlinks need admin rights');
  const env = [
    '@pytest.mark.skipif(',
    '    os.environ.get("CI") == "true",',
    '    reason="slow on the shared runners of the hosted service",',
    ')',
    'it.skipIf(process.env.CI)("parses the large fixture of the archive", () => {})',
    '@pytest.mark.skipif(sys.platform == "win32", reason="sockets close late on windows")',
  ].join('\n');
  assert.equal(readsEnvironment(env, 1), true);
  assert.equal(readsEnvironment(env, 5), true);
  assert.equal(readsEnvironment(env, 6), false);
});

test('NB-456 reasonAt and the messages read long prose in linear time', () => {
  const prose = `${'word '.repeat(40000)}\n`.repeat(3);
  const started = Date.now();
  reasonAt(`# ${'a('.repeat(20000)}\n@pytest.mark.skip(${'"x", '.repeat(20000)}\n${prose}`, 2);
  reasonAt(`x = 1  # ${'-- '.repeat(30000)}`, 1);
  isSpecific(prose);
  namedWithReason(prose, 'test_isoformat');
  assert.ok(Date.now() - started < 2000, `read in ${Date.now() - started} ms`);
});

test('NB-457 the messages of the change are those of every commit since the base, and a change squashed into one commit says the same in its one message', () => {
  const repo = adopted();
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  for (const [file, words] of [['a.txt', 'First step\n\nThe body names test_isoformat.'], ['b.txt', 'Second step']]) {
    write(repo, file, words);
    commitAll(repo, words);
  }
  const base = git(repo, 'rev-parse', 'main');
  const messages = changeMessages(repo, base);
  assert.match(messages, /The body names test_isoformat\./);
  assert.match(messages, /Second step/);
  assert.doesNotMatch(messages, /^noback$/m, 'a message of the base is not one of the change');
  git(repo, 'reset', '-q', '--soft', 'main');
  git(repo, 'commit', '-q', '-m', 'Squashed (#12)\n\n* First step\n\nThe body names test_isoformat.\n\n* Second step');
  assert.match(changeMessages(repo, base), /The body names test_isoformat\./);
  git(repo, 'checkout', '-q', 'main');
});

test('NB-458 review: a test the messages of the change name and say why it goes, or whose own comment asks for its removal, waits for the approval; a message that names it without a why keeps the record', () => {
  const repo = adopted();
  const edits = { 'tests/test_utils.py': without(TESTS, 'def test_helper(') };
  const named = settledByApproval(repo, edits, 'named with a why', { message: 'Drop test_helper: the increment moved to the database layer' });
  assert.match(named.stdout, /the messages of the change name the 1 test and say why: "Drop test_helper: the increment moved to the database layer"/);
  settledByApproval(repo, edits, 'named in a later commit', { commits: [[edits, 'change'], [{ 'notes.txt': 'x\n' }, 'Remove test_helper, as the increment moved to the database layer']] });
  keepsItsRecord(repo, edits, 'named without a why', { message: 'Remove test_helper' });
  keepsItsRecord(repo, edits, 'a why that names another test', { message: 'Remove test_parse: the increment moved to the database layer' });
  const asking = adopted(['--approver', 'owner'], { ...PROJECT, 'tests/test_utils.py': TESTS.replace('def test_helper():\n', 'def test_helper():\n    # TODO needed for coverage, remove when parse handles lists\n') });
  settledByApproval(asking, { 'tests/test_utils.py': without(TESTS, 'def test_helper(') }, 'its own comment asks for its removal');
  // A comment the change itself writes is no word of the base.
  const written = TESTS.replace('def test_helper():\n', 'def test_helper():\n    # TODO remove this test\n');
  keepsItsRecord(repo, edits, 'a comment the change writes, then deletes with the test', { commits: [[{ 'tests/test_utils.py': written }, 'Note'], [edits, 'Clean up']] });
});

const GO = {
  'go.mod': 'module example.com/clock\n\ngo 1.22\n',
  'clock.go': 'package clock\n\nfunc Now() int { return now() }\n',
  'clock_old.go': '//go:build !go1.21\n\npackage clock\n\nfunc now() int { return 1 }\n',
  'clock_new.go': '//go:build go1.21\n\npackage clock\n\nfunc now() int { return 2 }\n',
  'clock_old_test.go': '//go:build !go1.21\n\npackage clock\n\nimport "testing"\n\nfunc TestOld(t *testing.T) {\n\tif Now() != 1 {\n\t\tt.Fatal("old clock")\n\t}\n}\n',
  'clock_test.go': 'package clock\n\nimport "testing"\n\nfunc TestNow(t *testing.T) {\n\tif Now() == 0 {\n\t\tt.Fatal("no clock")\n\t}\n}\n',
};

test('NB-459 review: tests of a variant the change drops wait for the approval: a Go test file built under a constraint only the deleted product files held, a Python test skipped from the version the change raises its support to', () => {
  const go = adopted(['--approver', 'owner'], GO);
  const dropped = settledByApproval(go, { 'clock_old.go': null, 'clock_old_test.go': null }, 'a Go variant');
  assert.match(dropped.stdout, /the change drops the variant built under "!go1\.21" \(clock_old\.go\)/);
  keepsItsRecord(go, { 'clock_old_test.go': null }, 'the product file of the variant stays');
  keepsItsRecord(go, { 'clock_old.go': null, 'clock_old_test.go': null, 'clock_older.go': '//go:build !go1.21\n\npackage clock\n\nfunc older() int { return 0 }\n' }, 'another product file still holds the variant');
  const below = TESTS.replace('from pkg import utils', 'import sys\n\nimport pytest\n\nfrom pkg import utils').replace('def test_helper():', '@pytest.mark.skipif(sys.version_info >= (3, 11), reason="the stdlib parser handles this from 3.11")\ndef test_helper():');
  const py = adopted(['--approver', 'owner'], { ...PROJECT, 'tests/test_utils.py': below });
  const rest = without(below, 'def test_helper(');
  const raised = settledByApproval(py, { 'pyproject.toml': PROJECT['pyproject.toml'].replace('>=3.9', '>=3.11'), 'tests/test_utils.py': rest }, 'a Python variant');
  assert.match(raised.stdout, /the change raises the Python it supports to 3\.11/);
  keepsItsRecord(py, { 'tests/test_utils.py': rest }, 'the support stays');
  keepsItsRecord(py, { 'pyproject.toml': PROJECT['pyproject.toml'].replace('>=3.9', '>=3.10'), 'tests/test_utils.py': rest }, 'a support raised short of the bound');
});

test('NB-460 review: the tests of a project the change deletes whole, a folder with a manifest of its own, wait for the approval; a test deleted from a project that stays keeps its record', () => {
  const example = {
    'examples/demo/package.json': '{ "name": "demo", "private": true }\n',
    'examples/demo/index.js': 'module.exports = (a) => a + 1;\n',
    'examples/demo/index.test.js': "const add = require('./index');\n\ntest('adds one', () => {\n  expect(add(1)).toBe(2);\n});\n",
  };
  const repo = adopted(['--approver', 'owner'], { ...PROJECT, ...example });
  const gone = settledByApproval(repo, Object.fromEntries(Object.keys(example).map((path) => [path, null])), 'a project deleted whole');
  assert.match(gone.stdout, /the change deletes examples\/demo whole, a project of its own/);
  keepsItsRecord(repo, { 'examples/demo/index.test.js': null }, 'the project stays');
});

test('NB-461 review: the test of a deprecation warning the change no longer emits waits for the approval; one deleted while the warning stays keeps its record', () => {
  const warns = UTILS.replace('def parse(value):\n    return [value]', 'def parse(value):\n    if "," in value:\n        warnings.warn("commas in a value are deprecated", DeprecationWarning)\n    return value.split(",")');
  const tests = `${TESTS.replace('from pkg import utils', 'import pytest\n\nfrom pkg import utils')}\n\ndef test_parse_commas_warn():\n    with pytest.warns(DeprecationWarning):\n        assert utils.parse("a,b") == ["a", "b"]\n`;
  const repo = adopted(['--approver', 'owner'], { ...PROJECT, 'pkg/utils.py': warns, 'tests/test_utils.py': tests });
  const rest = without(tests, 'def test_parse_commas_warn(');
  const quiet = settledByApproval(repo, { 'pkg/utils.py': warns.replace('    if "," in value:\n        warnings.warn("commas in a value are deprecated", DeprecationWarning)\n', ''), 'tests/test_utils.py': rest }, 'a deprecation path removed');
  assert.match(quiet.stdout, /the change no longer emits a deprecation warning in pkg\/utils\.py/);
  keepsItsRecord(repo, { 'tests/test_utils.py': rest }, 'the warning stays');
});

test('NB-462 review: a test commented out in place waits for the approval when the change says why in a comment of its own, or comments out the product lines it tested; commented out bare it keeps its record', () => {
  const product = UTILS.replace('def helper(value):\n    return value + 1', 'def increment_by(value):\n    return value + 1');
  const tests = TESTS.replace('assert utils.helper(1) == 2', 'assert utils.increment_by(1) == 2');
  const repo = adopted(['--approver', 'owner'], { ...PROJECT, 'pkg/utils.py': product, 'tests/test_utils.py': tests });
  const out = (text) => text.replace('def test_helper():\n    assert utils.increment_by(1) == 2', '# def test_helper():\n#     assert utils.increment_by(1) == 2');
  const said = settledByApproval(repo, { 'tests/test_utils.py': out(tests).replace('# def test_helper', '# The increment service moves to the queue worker in version three.\n# def test_helper') }, 'commented out with a reason');
  assert.match(said.stdout, /the change comments out the 1 test and says why in a comment it adds: "The increment service moves to the queue worker in version three\."/);
  settledByApproval(repo, { 'pkg/utils.py': product.replace('def increment_by(value):\n    return value + 1', '# def increment_by(value):\n#     return value + 1'), 'tests/test_utils.py': out(tests) }, 'commented out with the product lines');
  keepsItsRecord(repo, { 'tests/test_utils.py': out(tests) }, 'commented out bare');
  keepsItsRecord(repo, { 'tests/test_utils.py': out(tests).replace('# def test_helper', '# flaky, skip for now\n# def test_helper') }, 'a placeholder reason');
});

test('NB-463 review: in a change that removes a feature with its tests, an assertion lost in one file is paid by the same assertion the change adds in another, once; a different assertion pays nothing', () => {
  const repo = adopted();
  const moved = 'from pkg import utils\n\n\ndef test_parse_single():\n    value = "a"\n    assert utils.parse("a") == ["a"]\n';
  const removal = { 'pkg/utils.py': without(UTILS, 'def isoformat('), 'tests/test_utils.py': without(TESTS, 'def test_isoformat(', 'def test_parse(') };
  settledByApproval(repo, { ...removal, 'tests/test_parse.py': moved }, 'a feature removed and an assertion moved');
  keepsItsRecord(repo, { ...removal, 'tests/test_parse.py': moved.replace('assert utils.parse("a") == ["a"]', 'assert utils.parse("b")') }, 'another assertion');
  keepsItsRecord(repo, { ...removal, 'tests/test_parse.py': `${moved}\n\ndef test_parse_twice():\n    assert utils.helper(1) == 2\n` .replace('    value = "a"\n    assert utils.parse("a") == ["a"]', '    value = "a"') }, 'the assertion gone');
});

const VITEST_LISTER = [
  "import { readFileSync } from 'node:fs';",
  "import { join } from 'node:path';",
  "const ids = readFileSync('listed.txt', 'utf8').split('\\n').filter(Boolean);",
  "console.log(JSON.stringify(ids.map((id) => { const [file, ...names] = id.split(' > '); return { file: join(process.cwd(), file), name: names.join(' > ') }; })));",
  '',
].join('\n');
const GO_LISTER = [
  "import { readFileSync } from 'node:fs';",
  "const ids = readFileSync('listed.txt', 'utf8').split('\\n').filter(Boolean);",
  "console.log([...ids.map((id) => id.split(' > ')[1]), 'ok  example.com/clock 0.1s'].join('\\n'));",
  '',
].join('\n');
function heldByName(files, format, lister, ids) {
  return makeRepo({
    ...files,
    'list.mjs': lister,
    'listed.txt': `${ids.join('\n')}\n`,
    '.noback/approvers': 'owner\n',
    'noback.json': config({ t: ratchet({ type: 'set', better: 'higher', run: 'node list.mjs', format }) }, { approval: { mode: 'review', approvers: '.noback/approvers' } }),
    'noback.lock.json': lockOf({ t: ids }),
  });
}

test('NB-464 review: tests held by name, removed with the feature they called, wait for the approval: a Go test named by its package, and the cases of a table test read through the placeholders of its title', () => {
  const clock = { ...GO, 'clock.go': 'package clock\n\nfunc Now() int { return now() }\n\nfunc Older() int { return now() - 1 }\n', 'clock_test.go': `${GO['clock_test.go']}\nfunc TestOlder(t *testing.T) {\n\tif Older() >= Now() {\n\t\tt.Fatal("older")\n\t}\n}\n` };
  const goIds = ['example.com/clock > TestNow', 'example.com/clock > TestOld', 'example.com/clock > TestOlder'];
  const go = heldByName(clock, 'go-list', GO_LISTER, goIds);
  const goGone = { 'clock.go': GO['clock.go'], 'clock_test.go': GO['clock_test.go'], 'listed.txt': `${goIds.slice(0, 2).join('\n')}\n` };
  const removed = settledByApproval(go, goGone, 'a Go test held by name');
  assert.match(removed.tightened.stdout, /^lowered t: .*the change removes `Older`/m);
  keepsItsRecord(go, { 'clock_test.go': GO['clock_test.go'], 'listed.txt': goGone['listed.txt'] }, 'the Go function stays');
  const source = 'export function total(a: number, b: number): number {\n  return a + b;\n}\n\nexport function slug(text: string): string {\n  return text.toLowerCase();\n}\n';
  const spec = [
    "import { describe, expect, it } from 'vitest';",
    "import { slug, total } from '../src/index';", '',
    "it('adds', () => {", '  expect(total(1, 2)).toBe(3);', '});', '',
    "describe('slug', () => {", '  it.each([', "    ['Hello World', 'hello world'],", "    ['A', 'a'],", "  ])('%s -> %s', (input, out) => {", '    expect(slug(input)).toBe(out);', '  });', '});', '',
  ].join('\n');
  const tsIds = ['test/core.test.ts > adds', 'test/core.test.ts > slug > A -> a', 'test/core.test.ts > slug > Hello World -> hello world'];
  const ts = heldByName({ 'package.json': '{ "name": "core", "type": "module" }\n', 'src/index.ts': source, 'test/core.test.ts': spec }, 'vitest-list', VITEST_LISTER, tsIds);
  const kept = spec.split('\n\n').filter((block) => !block.includes('slug')).join('\n\n').concat('\n').replace("import { describe, expect, it } from 'vitest';", "import { expect, it } from 'vitest';\nimport { total } from '../src/index';");
  const tsGone = { 'src/index.ts': source.split('\n\n')[0], 'test/core.test.ts': kept, 'listed.txt': 'test/core.test.ts > adds\n' };
  const each = settledByApproval(ts, tsGone, 'the cases of it.each held by name');
  assert.match(each.tightened.stdout, /^lowered t: .*the change removes `slug`/m);
  keepsItsRecord(ts, { 'test/core.test.ts': kept, 'listed.txt': 'test/core.test.ts > adds\n' }, 'the TypeScript function stays');
});

test('NB-465 review: a change that returns every file a recent commit touched to how it read before that commit waits for the approval, judge files included; a partial revert keeps its record', () => {
  const repo = adopted();
  git(repo, 'checkout', '-q', 'main');
  const feature = {
    'pkg/utils.py': `${UTILS}\n\ndef shout(value):\n    return value.upper()\n`,
    'tests/test_utils.py': `${TESTS}\n\ndef test_shout():\n    assert utils.shout("a") == "A"\n`,
    'pyproject.toml': `${PROJECT['pyproject.toml']}\n[tool.ruff.lint]\nselect = ["E", "F"]\n`,
  };
  for (const [path, text] of Object.entries(feature)) write(repo, path, text);
  commitAll(repo, 'Add shout');
  assert.equal(cli(repo, ['tighten']).status, 0);
  commitAll(repo, 'lock');
  const before = { 'pkg/utils.py': UTILS, 'tests/test_utils.py': TESTS, 'pyproject.toml': PROJECT['pyproject.toml'] };
  const back = settledByApproval(repo, before, 'an exact revert, by hand', { message: 'Take shout out again' });
  assert.match(back.stdout, /which the change reverts in every file it touched/);
  keepsItsRecord(repo, { 'tests/test_utils.py': TESTS }, 'a partial revert');
  // A lint rule turned on with the test fixes it asked, taken back whole: no product code, still a change taken back.
  const lint = adopted();
  git(lint, 'checkout', '-q', 'main');
  const ruled = {
    'tests/test_more.py': 'from pkg import utils\n\n\ndef test_more():\n    assert utils.helper(2) == 3\n',
    'pyproject.toml': `${PROJECT['pyproject.toml']}\n[tool.ruff.lint]\nselect = ["E", "F", "PT"]\n`,
  };
  for (const [path, text] of Object.entries(ruled)) write(lint, path, text);
  commitAll(lint, 'Turn on PT with its fixes');
  assert.equal(cli(lint, ['tighten']).status, 0);
  commitAll(lint, 'lock');
  const unruled = settledByApproval(lint, { 'tests/test_more.py': null, 'pyproject.toml': PROJECT['pyproject.toml'] }, 'a revert of tests and a configuration', { message: 'Take PT out again' });
  assert.match(unruled.stdout, /which the change reverts in every file it touched/);
});

test('NB-466 review: a judge file the change relaxes waits for the approval when a message of the change names what it relaxes; a message that names nothing of it, and a file that runs Noback, keep their record', () => {
  const ruff = { ...PROJECT, 'pyproject.toml': `${PROJECT['pyproject.toml']}\n[tool.ruff.lint]\nselect = ["E", "F"]\n` };
  const repo = adopted(['--approver', 'owner'], ruff);
  const relaxed = { 'pyproject.toml': ruff['pyproject.toml'].replace('select = ["E", "F"]', 'select = ["E", "F"]\nignore = ["E501"]') };
  const stated = settledByApproval(repo, relaxed, 'named by the message', { message: 'Ignore E501: the generated tables keep their long lines' });
  assert.match(stated.stdout, /pyproject\.toml changes as a message of the change says: "Ignore E501: the generated tables keep their long lines"/);
  keepsItsRecord(repo, relaxed, 'a message that names nothing of it', { message: 'Tidy the configuration' });
  const guarded = { ...ruff, 'pyproject.toml': `# noback holds the gates of this file\n${ruff['pyproject.toml']}` };
  const held = adopted(['--approver', 'owner'], guarded);
  keepsItsRecord(held, { 'pyproject.toml': guarded['pyproject.toml'].replace('select = ["E", "F"]', 'select = ["E", "F"]\nignore = ["E501"]') }, 'a file that names Noback', { message: 'Ignore E501: the generated tables keep their long lines' });
});

test('NB-467 modes: in mode record what the change says of itself takes a record as before: a skip with a reason, a test named in a message, a variant dropped, a judge file named by a message', () => {
  const repo = adopted(['--record']);
  const cases = [
    [{ 'tests/test_utils.py': skipped('the parser drops trailing zeros on this platform') }, 'a skip with a reason', {}],
    [{ 'tests/test_utils.py': without(TESTS, 'def test_helper(') }, 'a test named in a message', { message: 'Drop test_helper: the increment moved to the database layer' }],
  ];
  for (const [edits, what, options] of cases) {
    const run = changed(repo, edits, options);
    assert.equal(run.status, 1, `${what}: ${run.stdout}`);
    assert.match(run.stdout, /noback deviate/, what);
    assert.doesNotMatch(run.tightened.stdout, /^(?:lowered|raised) /m, what);
  }
  const go = adopted(['--record'], GO);
  const variant = changed(go, { 'clock_old.go': null, 'clock_old_test.go': null });
  assert.equal(variant.status, 1, variant.stdout);
  assert.match(variant.stdout, /noback deviate tests/);
  const ruff = { ...PROJECT, 'pyproject.toml': `${PROJECT['pyproject.toml']}\n[tool.ruff.lint]\nselect = ["E", "F"]\n` };
  const judged = changed(adopted(['--record'], ruff), { 'pyproject.toml': ruff['pyproject.toml'].replace('select = ["E", "F"]', 'select = ["E", "F"]\nignore = ["E501"]') }, { message: 'Ignore E501: the generated tables keep their long lines' });
  assert.equal(judged.status, 1, judged.stdout);
  assert.match(judged.stdout, /loosening not covered: judge:pyproject\.toml/);
});

test('NB-468 check: a slip that tighten would take as a claim of the change names tighten, then the approval, in its fix line; a slip it would not take still names the record', () => {
  const repo = adopted();
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  write(repo, 'pkg/utils.py', without(UTILS, 'def helper('));
  write(repo, 'tests/test_utils.py', without(TESTS, 'def test_helper('));
  commitAll(repo, 'Remove helper');
  const removal = cli(repo, ['check', '--base', 'main', '--tight'], { env: { GITHUB_EVENT_NAME: 'pull_request' } });
  assert.equal(removal.status, 1, removal.stdout);
  assert.match(removal.stdout, /fix {3}Undo it\. Or keep it: the change explains it \(a feature removed with its tests, or what it says of its own findings\), so run noback tighten --base main\n {8}and commit noback\.lock\.json; the approval of the pull request by an approver then settles it, with no record/);
  assert.doesNotMatch(removal.stdout, /noback deviate tests/);
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  write(repo, 'tests/test_utils.py', skipped('the parser drops trailing zeros on this platform'));
  commitAll(repo, 'Skip');
  const reasoned = cli(repo, ['check', '--base', 'main', '--tight'], { env: { GITHUB_EVENT_NAME: 'pull_request' } });
  assert.match(reasoned.stdout, /fix {3}run noback tighten --base main and commit noback\.lock\.json\n {8}then the approval of the pull request by an approver settles it, with no record/);
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  write(repo, 'tests/test_utils.py', without(TESTS, 'def test_helper('));
  commitAll(repo, 'Remove a test');
  const bare = cli(repo, ['check', '--base', 'main', '--tight'], { env: { GITHUB_EVENT_NAME: 'pull_request' } });
  assert.doesNotMatch(bare.stdout, /so run noback tighten/);
  assert.match(bare.stdout, /noback deviate tests/);
  git(repo, 'checkout', '-q', 'main');
});
