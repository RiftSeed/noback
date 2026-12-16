// NB-61. 15 Dec 2026, replay on public repositories (docs/replay): in two TypeScript projects most
// stops were a `// @ts-expect-error` written in a test on purpose, to state that a call does not
// type-check. TypeScript fails such a line when the error is gone, so in a test it is a check, not a
// suppression. Outside the tests it still hides an error, and is still counted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const read = (repo, path) => JSON.parse(readFileSync(join(repo, path), 'utf8'));

const PROJECT = {
  'src/price.ts': 'export const total = (items: number[]) => items.reduce((a, b) => a + b, 0);\n',
  'src/price.test.ts': "import { total } from './price';\nit('sums', () => {\n  expect(total([1, 2])).toBe(3);\n});\n",
  'test/types/price.tst.ts': "import { total } from '../../src/price';\nexpect(total([1])).type.toBe<number>();\n",
};

test('NB-61 init: with test files, a @ts-expect-error is counted by expect-error outside the tests only, and the other markers stay in suppressions', () => {
  const repo = makeRepo(PROJECT);
  const { status, stdout } = cli(repo, ['init']);
  assert.equal(status, 0, stdout);
  const { ratchets } = read(repo, 'noback.json');
  assert.deepEqual(Object.keys(ratchets), ['suppressions', 'expect-error', 'skipped-tests', 'focused-tests', 'tests', 'assertions']);
  assert.doesNotMatch(ratchets.suppressions.match.pattern, /expect-error/);
  assert.match(ratchets.suppressions.match.pattern, /@ts-\(\?:ignore\|nocheck\)/);
  const left = ratchets['expect-error'].match.in.filter((glob) => glob.startsWith('!') && ratchets.assertions.match.in.includes(glob.slice(1)));
  // NB-156: the default places of the extension present are test globs too.
  assert.deepEqual(left, ['!**/*.test.ts', '!**/*.spec.ts', '!**/test/**/*.ts', '!**/tests/**/*.ts', '!**/__tests__/**', '!**/*.tst.ts'], 'the test globs found, type tests included, are left out');
  assert.ok(ratchets.assertions.match.in.includes('**/*.tst.ts'), 'a type test of tstyche is a test file');
  commitAll(repo, 'adopt');

  git(repo, 'checkout', '-q', '-b', 'type-test');
  write(repo, 'src/price.test.ts', `${PROJECT['src/price.test.ts']}// @ts-expect-error a string is no list of numbers\ntotal('1');\n`);
  write(repo, 'test/types/price.tst.ts', `${PROJECT['test/types/price.tst.ts']}// @ts-expect-error  No overload matches this call.\ntotal(1);\n`);
  commitAll(repo, 'negative type tests');
  const typeTest = cli(repo, ['check', '--base', 'main']);
  assert.equal(typeTest.status, 0, typeTest.stdout);

  git(repo, 'checkout', '-q', '-b', 'source', 'main');
  write(repo, 'src/price.ts', `// @ts-expect-error the caller passes strings\n${PROJECT['src/price.ts']}`);
  commitAll(repo, 'silence the compiler');
  const source = cli(repo, ['check', '--base', 'main']);
  assert.equal(source.status, 1, source.stdout);
  assert.match(source.stdout, /expect-error/);
  assert.match(source.stdout, /src\/price\.ts/);
});

test('NB-61 init: without test files, a @ts-expect-error is counted in suppressions as before', () => {
  const repo = makeRepo({ 'src/a.ts': '// @ts-expect-error\nconst a: number = "x";\n' });
  assert.equal(cli(repo, ['init']).status, 0);
  const { ratchets } = read(repo, 'noback.json');
  assert.deepEqual(Object.keys(ratchets), ['suppressions', 'skipped-tests', 'tests']);
  assert.deepEqual(read(repo, 'noback.lock.json').ratchets.suppressions, { 'src/a.ts': 1 });
});
