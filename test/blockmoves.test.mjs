// Round 15, track W. 16 Dec 2026, replay of round 15: header tests moved from one test file to the end
// of another with their assertions, and a skip moved into a subtest of another file with its loop variable
// renamed, stopped although the repository total held. The last finding of a block moved to the end of a
// file, or before other code, has another next line; an assertion of a table counted once per row stood
// "more than once"; and a renamed local changed the line itself. NB-295 reads a finding also by the
// statement before it, with a local renamed the same way in both lines.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';

function adopted(files) {
  const repo = makeRepo(files);
  assert.equal(cli(repo, ['init']).status, 0);
  commitAll(repo, 'noback');
  git(repo, 'checkout', '-q', '-b', 'change');
  return repo;
}

// The change, the lock that follows it, and the check of the pull request.
function moved(repo, edits) {
  for (const [path, text] of Object.entries(edits)) write(repo, path, text);
  commitAll(repo, 'change');
  const tightened = cli(repo, ['tighten', '--base', 'main']);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'lock');
  const run = cli(repo, ['check', '--base', 'main', '--tight']);
  git(repo, 'checkout', '-q', 'main');
  git(repo, 'branch', '-q', '-D', 'change');
  git(repo, 'checkout', '-q', '-b', 'change');
  return { ...run, tightened };
}

const REDIRECTS = [
  'def test_https_redirect():', '    url = make("https://a")', '    headers = redirect(url)', '', '    assert "Authorization" in headers', '', '',
  'def test_not_https_redirect():', '    url = make("http://a")', '    headers = redirect(url)', '', '    assert "Authorization" not in headers', '', '',
  'def test_not_https_redirect_ports():', '    url = make("http://a:9")', '    headers = redirect(url)', '', '    assert "Authorization" not in headers', '',
].join('\n');
const LINKS = [
  '@pytest.mark.parametrize(', '    "value, expected",', '    [("a", 1), ("b", 2), ("c", 3)],', ')',
  'def test_links(value, expected):', '    links = parse(value)', '    assert len(links) == expected', '',
].join('\n');
const UTILS_TESTS = `import pytest\n\n\ndef test_first():\n    assert one() == 1\n\n\n${REDIRECTS}\n\n${LINKS}\n\ndef test_last():\n    assert two() == 2\n`;
const HEADERS_TESTS = 'import pytest\n\n\ndef test_headers():\n    assert headers() == {}\n';
const PYTHON = { 'pkg/mod.py': 'def one():\n    return 1\n', 'tests/test_utils.py': UTILS_TESTS, 'tests/test_headers.py': HEADERS_TESTS };
const withoutBlocks = UTILS_TESTS.replace(`${REDIRECTS}\n\n`, '').replace(`${LINKS}\n\n`, '');

test('NB-295 moves: tests moved to the end of another test file, with an assertion that stands twice and a table counted once per row, are a move, not a slip', () => {
  const repo = adopted(PYTHON);
  const run = moved(repo, { 'tests/test_utils.py': withoutBlocks, 'tests/test_headers.py': `${HEADERS_TESTS}\n\n${REDIRECTS}\n\n\n${LINKS}` });
  assert.equal(run.status, 0, `${run.tightened.stdout}\n${run.stdout}`);
  assert.match(run.stdout, /moved: \d+ from tests\/test_utils\.py to tests\/test_headers\.py/);
});

test('NB-295 moves: an assertion weakened, or a local renamed in one line only, on the way is still a slip', () => {
  const repo = adopted(PYTHON);
  const weakened = REDIRECTS.replace('    assert "Authorization" not in headers\n', '    assert headers is not None\n');
  const slipped = moved(repo, { 'tests/test_utils.py': withoutBlocks, 'tests/test_headers.py': `${HEADERS_TESTS}\n\n${weakened}\n\n\n${LINKS}` });
  assert.equal(slipped.status, 1, slipped.stdout);
  assert.match(slipped.stdout, /assertions/);
  const other = LINKS.replace('    assert len(links) == expected', '    assert len(found) == expected');
  const renamed = moved(repo, { 'tests/test_utils.py': withoutBlocks, 'tests/test_headers.py': `${HEADERS_TESTS}\n\n${REDIRECTS}\n\n\n${other}` });
  assert.equal(renamed.status, 1, renamed.stdout);
});

const GO_ECHO = [
  'package echo', '', 'import "testing"', '',
  'func TestListen(t *testing.T) {', '\tfor _, tt := range cases {', '\t\tif !hasIPv6 && isV6(tt.address) {',
  '\t\t\tt.Skip("no IPv6 for " + tt.address)', '\t\t\tcontinue', '\t\t}', '\t\tlisten(t, tt.address)', '\t}', '}', '',
].join('\n');
// NB-310: Round 15, track X. 17 Dec 2026: a skip moves with the test it marks, so the test keeps its name on
// the way; renamed as well, it is one skip removed and one added (below).
const GO_SERVER = [
  'package echo', '', 'import "testing"', '',
  'func TestListen(t *testing.T) {', '\tfor _, tc := range cases {', '\t\tt.Run(tc.name, func(t *testing.T) {',
  '\t\t\tif !hasIPv6 && isV6(tc.address) {', '\t\t\t\tt.Skip("no IPv6 for " + tc.address)', '\t\t\t}', '\t\t\tlisten(t, tc.address)', '\t\t})', '\t}', '}', '',
].join('\n');
const GO = { 'go.mod': 'module example.com/echo\n\ngo 1.22\n', 'echo.go': 'package echo\n\nvar cases = 1\n', 'echo_test.go': `${GO_ECHO}\nfunc TestOther(t *testing.T) {\n\tt.Log("x")\n}\n`, 'server_test.go': 'package echo\n' };

test('NB-295 moves: a skip moved into a subtest of another test file with its loop variable renamed is a move where the total held; a skip put on another test is a slip', () => {
  const repo = adopted(GO);
  const run = moved(repo, { 'echo_test.go': 'package echo\n\nimport "testing"\n\nfunc TestOther(t *testing.T) {\n\tt.Log("x")\n}\n', 'server_test.go': GO_SERVER });
  assert.equal(run.status, 0, `${run.tightened.stdout}\n${run.stdout}`);
  assert.match(run.stdout, /moved: 1 from echo_test\.go to server_test\.go/);
  const elsewhere = GO_SERVER.replace('\t\t\tif !hasIPv6 && isV6(tc.address) {\n\t\t\t\tt.Skip("no IPv6 for " + tc.address)\n\t\t\t}\n', '\t\t\tif flaky(tc.name) {\n\t\t\t\tt.Skip("no IPv6 for " + tc.address)\n\t\t\t}\n');
  const slipped = moved(repo, { 'echo_test.go': 'package echo\n\nimport "testing"\n\nfunc TestOther(t *testing.T) {\n\tt.Log("x")\n}\n', 'server_test.go': elsewhere });
  assert.equal(slipped.status, 1, slipped.stdout);
  assert.match(slipped.stdout, /skipped-tests/);
  const renamed = moved(repo, { 'echo_test.go': 'package echo\n\nimport "testing"\n\nfunc TestOther(t *testing.T) {\n\tt.Log("x")\n}\n', 'server_test.go': GO_SERVER.replace('func TestListen(', 'func TestServerListen(') });
  assert.equal(renamed.status, 1, renamed.stdout);
  assert.match(renamed.stdout, /✖ skipped-tests\n/);
});

test('NB-295 moves: a marker on a line of its own moved above other code after the same statement is still a slip, since it silences the line after it', () => {
  const repo = adopted({ 'src/a.ts': 'setup();\n// @ts-ignore\nconsole.log(a);\n', 'src/b.ts': 'setup();\nconsole.log(b);\n', 'src/a.test.ts': "test('a', () => {\n  expect(1).toBe(1);\n});\n" });
  const run = moved(repo, { 'src/a.ts': 'setup();\nconsole.log(a);\n', 'src/b.ts': 'setup();\n// @ts-ignore\nconsole.log(b);\n' });
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stdout, /suppressions/);
});
