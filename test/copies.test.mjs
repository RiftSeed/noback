// Round 12, track M. 16 Dec 2026, replay of round 11: new adapter packages copied source files whose
// originals stay, with the same suppressions and a skipped test, and each copy stopped. What a file the
// change adds repeats from the file git finds it was copied from is not counted (NB-170).
import test from 'node:test';
import assert from 'node:assert/strict';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const BODY = Array.from({ length: 30 }, (_, index) => `export const step${index} = (value: number) => value * ${index + 2} + ${index}\n`).join('');
const ADAPTER = `// eslint-disable-next-line\nimport { readFileSync } from 'node:fs'\n${BODY}// @ts-ignore\nexport const read = (path) => readFileSync(path, 'utf8')\n`;
const SPEC = `import { expect, it } from 'vitest'\nimport { step1 } from './adapter'\n\n${Array.from({ length: 12 }, (_, index) => `it('step ${index}', () => {\n  expect(step1(${index})).toBe(${index} * 3 + 1)\n})\n`).join('\n')}\nit.skip('reads a file', () => {\n  expect(1).toBe(1)\n})\n`;
const PROJECT = {
  'package.json': JSON.stringify({ name: 'shop', scripts: { test: 'vitest run' }, devDependencies: { vitest: '3.0.0' } }, null, 2),
  'src/adapter/node/adapter.ts': ADAPTER,
  'src/adapter/node/adapter.test.ts': SPEC,
};

function adopted() {
  const repo = makeRepo(PROJECT);
  assert.equal(cli(repo, ['init', '--approver', 'owner']).status, 0);
  commitAll(repo, 'noback');
  return repo;
}
function changed(repo, edits) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  for (const [path, text] of Object.entries(edits)) write(repo, path, text);
  commitAll(repo, 'change');
  cli(repo, ['tighten', '--base', 'main']);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'lock');
  const run = cli(repo, ['check', '--base', 'main', '--tight'], { env: { CI: 'true', GITHUB_EVENT_NAME: 'pull_request' } });
  git(repo, 'checkout', '-q', 'main');
  return run;
}

test('NB-170 check: a file added as a copy of a file that stays brings the suppressions and skips of its source with a note', () => {
  const repo = adopted();
  const copied = changed(repo, { 'adapters/bun/src/adapter.ts': ADAPTER.replace('step0', 'first'), 'adapters/bun/src/adapter.test.ts': SPEC });
  assert.equal(copied.status, 0, copied.stdout);
  assert.match(copied.stdout, /suppressions: adapters\/bun\/src\/adapter\.ts: copied from src\/adapter\/node\/adapter\.ts, 2 found there too, not counted/);
  assert.match(copied.stdout, /skipped-tests: adapters\/bun\/src\/adapter\.test\.ts: copied from src\/adapter\/node\/adapter\.test\.ts/);
});

test('NB-170 attack: a line a copy adds beyond its source counts, and a new file that is no copy counts whole', () => {
  const repo = adopted();
  const more = changed(repo, { 'adapters/bun/src/adapter.ts': `${ADAPTER}// eslint-disable-next-line\nexport const extra = 1\n` });
  assert.equal(more.status, 1, more.stdout);
  assert.match(more.stdout, /suppressions/);
  const fresh = changed(repo, { 'adapters/bun/src/other.ts': '// eslint-disable-next-line\nimport { readFileSync } from \'node:fs\'\n// @ts-ignore\nexport const read = (path) => readFileSync(path, \'utf8\')\n' });
  assert.equal(fresh.status, 1, fresh.stdout);
  const skipped = changed(repo, { 'adapters/bun/src/adapter.test.ts': SPEC.replace("it('step 0'", "it.skip('step 0'") });
  assert.equal(skipped.status, 1, skipped.stdout);
});

test('NB-170 attack: a short file copied with its suppression counts, and so does a copy of lines its source gave up', () => {
  const repo = makeRepo({ ...PROJECT, 'src/flag.ts': '// @ts-ignore\nexport const flag = load();\n' });
  assert.equal(cli(repo, ['init', '--approver', 'owner']).status, 0);
  commitAll(repo, 'noback');
  const short = changed(repo, { 'src/flag2.ts': '// @ts-ignore\nexport const flag = load();\n' });
  assert.equal(short.status, 1, short.stdout);
  assert.doesNotMatch(short.stdout, /copied from/);
  const moved = changed(repo, {
    'src/adapter/node/adapter.ts': ADAPTER.replace('// @ts-ignore\n', ''),
    'adapters/bun/src/adapter.ts': `${ADAPTER}// @ts-ignore\nexport const extra = 1\n`,
  });
  assert.equal(moved.status, 1, moved.stdout);
});
