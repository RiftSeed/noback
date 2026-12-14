import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, makeRepo } from './helpers.mjs';

const script = (name) => join(ROOT, 'scripts/measure', name);
const run = (repo, name) => execFileSync(process.execPath, [script(name)], { cwd: repo, encoding: 'utf8' }).trim().split('\n').filter(Boolean);

const SPEC = Array.from({ length: 9 }, (_, i) => `- **NB-0${i + 1}** requirement\n`).join('');

// Only the runner decides what is a test: these files try to look like tests without being one.
const TRICKS = `import test, { describe, it } from 'node:test';
test('NB-01 real', () => {});
/* test('NB-02 commented out', () => {}); */
// test('NB-03 line comment', () => {});
if (false) { test('NB-04 behind a guard', () => {}); }
test.skip('NB-05 skipped', () => {});
test('NB-06 skipped by option', { skip: true }, () => {});
test('NB-07 todo by option', { todo: 'later' }, () => {});
test.todo('NB-08 todo');
describe('group', () => { it('NB-09 nested', () => {}); });
`;

test('NB-29 titles: a commented out, guarded, skipped or todo test does not trace its requirement', () => {
  const repo = makeRepo({ 'SPEC.md': SPEC, 'test/a.test.mjs': TRICKS });
  assert.deepEqual(run(repo, 'untraced-requirements.mjs'), ['NB-02', 'NB-03', 'NB-04', 'NB-05', 'NB-06', 'NB-07', 'NB-08']);
});

test('NB-29 titles: the test list holds what the runner registers, nested tests included', () => {
  const repo = makeRepo({ 'SPEC.md': SPEC, 'test/a.test.mjs': TRICKS });
  assert.deepEqual(run(repo, 'list-tests.mjs'), ['NB-01 real', 'NB-09 nested']);
});

test('NB-29 titles: an id is traced only by a title that starts with it', () => {
  const repo = makeRepo({
    'SPEC.md': '- **NB-01** one\n- **NB-02** two\n',
    'test/a.test.mjs': "import test from 'node:test';\ntest('see NB-01 for why', () => {});\ntest('NB-02: starts with it', () => {});\ntest('NB-02 starts with it', () => {});\n",
  });
  assert.deepEqual(run(repo, 'untraced-requirements.mjs'), ['NB-01']);
});

test('NB-29 titles: importing the test files runs no test body', () => {
  const repo = makeRepo({
    'SPEC.md': '- **NB-01** one\n',
    'test/a.test.mjs': "import test from 'node:test';\nimport { writeFileSync } from 'node:fs';\ntest('NB-01 body', () => { writeFileSync('ran.txt', 'x'); });\n",
  });
  assert.deepEqual(run(repo, 'untraced-requirements.mjs'), []);
  assert.equal(existsSync(join(repo, 'ran.txt')), false);
});

test('NB-29 titles: a test file that cannot be loaded makes the measure fail', () => {
  const repo = makeRepo({ 'SPEC.md': SPEC, 'test/a.test.mjs': "import test from 'node:test';\nthrow new Error('broken');\n" });
  assert.throws(() => execFileSync(process.execPath, [script('list-tests.mjs')], { cwd: repo, stdio: 'pipe' }));
});

test('NB-29 titles: the titles of this repository come from the runner and include this one', () => {
  const titles = run(ROOT, 'list-tests.mjs');
  assert.ok(titles.includes('NB-29 titles: importing the test files runs no test body'));
  assert.ok(titles.length >= 150);
});

test('NB-29 titles: one title is one line, a line break or a control character inside it is escaped', () => {
  const repo = makeRepo({
    'SPEC.md': '- **NB-01** one\n- **NB-02** two\n',
    'test/a.test.mjs': [
      "import test from 'node:test';",
      "test('NB-01 first\\nNB-02 forged\\u001b[2K\\u202e', () => {});",
      "test('::warning::title', () => {});",
      '',
    ].join('\n'),
  });
  const out = execFileSync(process.execPath, [script('list-tests.mjs')], { cwd: repo, encoding: 'utf8' });
  assert.equal(out, 'NB-01 first\\nNB-02 forged\\x1b[2K\\u202e\n\\x3a:warning::title\n');
  assert.deepEqual(run(repo, 'untraced-requirements.mjs'), ['NB-02']);
});
