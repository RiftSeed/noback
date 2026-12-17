// Round 12, track M. 16 Dec 2026, replay of round 11: in the typing examples of a Python project and the
// type fixtures of a TypeScript one, `# pyright: ignore[...]` and `// @ts-expect-error` state that the
// checker rejects a line: they are the assertions of a type test, and were counted as suppressions. In
// type-test files they count as assertions; the other suppressions there have a ratchet of their own (NB-172).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { approvedBy, cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const read = (repo, path) => readFileSync(join(repo, path), 'utf8');
const EXAMPLES = 'import attrs\n\n\na: list[int] = attrs.field(factory=list)  # pyright: ignore[reportUnknownVariableType]\nb: int = "x"  # type: ignore[assignment]\nc = attrs.make_class("C", [])  # type: ignore\nd = 1  # noqa: E501\n';
const TYPES = "import { expectTypeOf } from 'vitest'\nimport { total } from './total'\n\n// @ts-expect-error a string is no number\ntotal('1', 2)\n// eslint-disable-next-line no-console\nconsole.log(expectTypeOf(total(1, 2)).toEqualTypeOf<number>())\n";
// Round 16, track Z2: the project runs mypy and pyright, since a suppression of a tool it does not run is not
// counted (NB-339).
const PROJECT = {
  'requirements-dev.txt': 'mypy\npyright\n',
  'package.json': JSON.stringify({ name: 'shop', scripts: { test: 'vitest run' }, devDependencies: { vitest: '3.0.0', typescript: '5.0.0' } }, null, 2),
  'src/total.ts': 'export const total = (a: number, b: number) => a + b\n',
  'src/total.test.ts': "import { expect, test } from 'vitest'\nimport { total } from './total'\n\ntest('total', () => {\n  expect(total(1, 2)).toBe(3)\n})\n",
  'src/total.test-d.ts': TYPES,
  'typing-examples/baseline.py': EXAMPLES,
  'shop/__init__.py': '',
  'shop/typing/aliases.py': 'Alias = int  # type: ignore[misc]\n',
  'tests/test_shop.py': 'def test_one():\n    assert 1 == 1\n',
};

test('NB-172 init: in type-test files coded type ignores and @ts-expect-error are assertions, the other suppressions there have a ratchet of their own, and neither is a suppression', () => {
  const repo = makeRepo(PROJECT);
  const made = cli(repo, ['init', '--record']);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  const lock = JSON.parse(read(repo, 'noback.lock.json')).ratchets;
  assert.deepEqual(lock['type-asserts'], { 'src/total.test-d.ts': 1, 'typing-examples/baseline.py': 2 });
  assert.deepEqual(lock['type-silences'], { 'src/total.test-d.ts': 1, 'typing-examples/baseline.py': 2 });
  assert.deepEqual(lock.suppressions, { 'shop/typing/aliases.py': 1 }, 'a module named typing inside a package is product code');
  assert.equal(lock['expect-error']['src/total.test-d.ts'], undefined);
});

test('NB-172 check: a coded ignore added to a type test passes, one removed stops; a bare one there, or one in product code, stops', () => {
  const repo = makeRepo(PROJECT);
  assert.equal(cli(repo, ['init', '--approver', 'owner']).status, 0);
  commitAll(repo, 'noback');
  const changed = (edits, approver) => {
    git(repo, 'checkout', '-q', '-B', 'change', 'main');
    for (const [path, text] of Object.entries(edits)) write(repo, path, text);
    commitAll(repo, 'change');
    cli(repo, ['tighten', '--base', 'main']);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'lock');
    const approvals = approver === undefined ? [] : ['--approvals', approvedBy(repo, approver)];
    const run = cli(repo, ['check', '--base', 'main', '--tight', ...approvals], { env: { CI: 'true', GITHUB_EVENT_NAME: 'push' } });
    git(repo, 'checkout', '-q', 'main');
    return run;
  };
  assert.equal(changed({ 'typing-examples/baseline.py': `${EXAMPLES}e: str = 1  # pyright: ignore[reportAssignmentType]\n` }).status, 0);
  assert.equal(changed({ 'src/total.test-d.ts': `${TYPES}// @ts-expect-error two strings\ntotal('1', '2')\n` }).status, 0);
  const removed = changed({ 'typing-examples/baseline.py': EXAMPLES.replace('  # pyright: ignore[reportUnknownVariableType]', '') });
  assert.equal(removed.status, 1, removed.stdout);
  assert.match(removed.stdout, /type-asserts/);
  const bare = changed({ 'typing-examples/baseline.py': `${EXAMPLES}e = 1  # type: ignore\n` });
  assert.equal(bare.status, 1, bare.stdout);
  assert.match(bare.stdout, /type-silences/);
  assert.equal(changed({ 'shop/typing/aliases.py': 'Alias = int  # type: ignore[misc]\nOther = str  # type: ignore[misc]\n' }).status, 1);
});

// Round 13, track N. 16 Dec 2026, a blind second reader of round 12: a project added a folder of typing
// tests under its tests, and a mypy run with --warn-unused-ignores over it, so each coded ignore there
// fails the run when the line type-checks; the folder was new, no glob of init reached it, and the
// ignores were counted as suppressions.
const PYTHON = {
  'pyproject.toml': '[project]\nname = "shop"\nrequires-python = ">=3.9"\n',
  'shop/__init__.py': 'def total(a: int, b: int) -> int:\n    return a + b\n',
  'shop/tests/__init__.py': '',
  'shop/tests/test_shop.py': 'from shop import total\n\n\ndef test_total():\n    assert total(1, 2) == 3\n',
  'noxfile.py': 'import nox\n\n\n@nox.session\ndef typing(session):\n    session.install("mypy")\n    session.run("mypy", "shop")\n',
};
const TYPING_TEST = 'from shop import total\n\nnone_var: None = total  # type: ignore[assignment]\nother: str = total(1, 2)  # type: ignore[assignment]\n';
const CHECKED = PYTHON['noxfile.py'].replace('session.run("mypy", "shop")', 'session.run("mypy", "shop")\n    session.run("mypy", "--warn-unused-ignores", "shop/tests/typing")');
// Round 14, track O (NB-190): the folder is new in the change, so the approval of the pull request settles it.
test('NB-185 check: coded type ignores in a new type-test folder under the tests pass with a note when mypy runs there with --warn-unused-ignores or --strict; without it, in product code, or bare, they stop', () => {
  const repo = makeRepo(PYTHON);
  assert.equal(cli(repo, ['init', '--approver', 'owner']).status, 0);
  commitAll(repo, 'noback');
  const changed = (edits, approver) => {
    git(repo, 'checkout', '-q', '-B', 'change', 'main');
    for (const [path, text] of Object.entries(edits)) write(repo, path, text);
    commitAll(repo, 'change');
    cli(repo, ['tighten', '--base', 'main']);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'lock');
    const approvals = approver === undefined ? [] : ['--approvals', approvedBy(repo, approver)];
    const run = cli(repo, ['check', '--base', 'main', '--tight', ...approvals], { env: { CI: 'true', GITHUB_EVENT_NAME: 'push' } });
    git(repo, 'checkout', '-q', 'main');
    return run;
  };
  const waiting = changed({ 'shop/tests/typing/test_protocol.py': TYPING_TEST, 'noxfile.py': CHECKED });
  assert.equal(waiting.status, 1, waiting.stdout);
  assert.match(waiting.stdout, /the approver confirms: the change says these files are type tests that mypy checks for unused ignores: shop\/tests\/typing\/test_protocol\.py \(2 suppressions\)/);
  const checked = changed({ 'shop/tests/typing/test_protocol.py': TYPING_TEST, 'noxfile.py': CHECKED }, 'owner');
  assert.equal(checked.status, 0, checked.stdout);
  assert.match(checked.stdout, /approved by @owner/);
  const strict = changed({ 'shop/tests/typing/test_protocol.py': TYPING_TEST, 'pyproject.toml': `${PYTHON['pyproject.toml']}\n[tool.mypy]\nstrict = true\n` }, 'owner');
  assert.equal(strict.status, 0, strict.stdout);
  for (const [what, edits] of [
    ['no flag', { 'shop/tests/typing/test_protocol.py': TYPING_TEST }],
    ['product code', { 'shop/typing/protocol.py': TYPING_TEST, 'noxfile.py': CHECKED.replace('shop/tests/typing', 'shop/typing') }],
    ['bare', { 'shop/tests/typing/test_protocol.py': TYPING_TEST.replaceAll('[assignment]', ''), 'noxfile.py': CHECKED }],
    ['flag turned off', { 'shop/tests/typing/test_protocol.py': TYPING_TEST, 'pyproject.toml': `${PYTHON['pyproject.toml']}\n[tool.mypy]\nstrict = false\n` }],
  ]) {
    const run = changed(edits);
    assert.equal(run.status, 1, `${what}: ${run.stdout}`);
  }
});
