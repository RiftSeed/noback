// Round 12, track M. 16 Dec 2026, replay of round 11: in the typing examples of a Python project and the
// type fixtures of a TypeScript one, `# pyright: ignore[...]` and `// @ts-expect-error` state that the
// checker rejects a line: they are the assertions of a type test, and were counted as suppressions. In
// type-test files they count as assertions; the other suppressions there have a ratchet of their own (NB-172).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const read = (repo, path) => readFileSync(join(repo, path), 'utf8');
const EXAMPLES = 'import attrs\n\n\na: list[int] = attrs.field(factory=list)  # pyright: ignore[reportUnknownVariableType]\nb: int = "x"  # type: ignore[assignment]\nc = attrs.make_class("C", [])  # type: ignore\nd = 1  # noqa: E501\n';
const TYPES = "import { expectTypeOf } from 'vitest'\nimport { total } from './total'\n\n// @ts-expect-error a string is no number\ntotal('1', 2)\n// eslint-disable-next-line no-console\nconsole.log(expectTypeOf(total(1, 2)).toEqualTypeOf<number>())\n";
const PROJECT = {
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
  const changed = (edits) => {
    git(repo, 'checkout', '-q', '-B', 'change', 'main');
    for (const [path, text] of Object.entries(edits)) write(repo, path, text);
    commitAll(repo, 'change');
    cli(repo, ['tighten', '--base', 'main']);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'lock');
    const run = cli(repo, ['check', '--base', 'main', '--tight'], { env: { CI: 'true', GITHUB_EVENT_NAME: 'push' } });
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
