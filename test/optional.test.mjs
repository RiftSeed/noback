import test from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, ratchet, write } from './helpers.mjs';

const num = () => ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' });
const OPTIONAL = { glob: '**/eslint.config.*', optional: true };

// A repository on main with the judge given, then a feature branch checked out.
function judged(judge, files = {}) {
  const repo = makeRepo({ 'value.txt': '3\n', ...files, 'noback.json': config({ n: num() }, { judge }), 'noback.lock.json': lockOf({ n: 3 }) });
  git(repo, 'checkout', '-q', '-b', 'feature');
  return repo;
}

test('NB-46 judge: an optional glob may reach no file, a plain glob that reaches nothing stays an error', () => {
  const repo = judged([OPTIONAL, 'value.txt']);
  const based = cli(repo, ['check', '--base', 'main']);
  assert.equal(based.status, 0, based.stdout + based.stderr);
  assert.equal(cli(repo, ['check']).status, 0, 'the working tree judges itself the same way');
  const plain = judged(['**/eslint.config.*', 'value.txt']);
  const refused = cli(plain, ['check', '--base', 'main']);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /judge glob "\*\*\/eslint\.config\.\*" reaches no tracked file: a typo cannot switch the judge off/);
});

test('NB-46 judge: a file added under an optional glob is a loosening, and a record on the judge covers it', () => {
  const repo = judged([OPTIONAL]);
  write(repo, 'packages/web/eslint.config.js', 'export default [];\n');
  commitAll(repo, 'a new lint configuration');
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /loosening not covered: judge:packages\/web\/eslint\.config\.js\n {2}judge file added: packages\/web\/eslint\.config\.js/);
  assert.equal(cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'the web package gets its own lint rules']).status, 0);
  commitAll(repo, 'on record');
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 0);
});

test('NB-46 judge: the last file under an optional glob deleted is a loosening, and no error', () => {
  const repo = judged([OPTIONAL], { 'eslint.config.js': 'export default [];\n' });
  rmSync(join(repo, 'eslint.config.js'));
  commitAll(repo, 'no lint configuration');
  const { status, stdout, stderr } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 1, stderr);
  assert.match(stdout, /judge file deleted: eslint\.config\.js/);
});

test('NB-46 judge: turning optional on, or removing an optional glob, is a loosening; turning it off is told', () => {
  const on = judged(['value.txt']);
  write(on, 'noback.json', config({ n: num() }, { judge: [{ glob: 'value.txt', optional: true }] }));
  commitAll(on, 'optional');
  const loose = cli(on, ['check', '--base', 'main']);
  assert.equal(loose.status, 1, loose.stdout);
  assert.match(loose.stdout, /loosening not covered: judge\n {2}made optional in the judge globs: value\.txt/);
  assert.equal(cli(on, ['deviate', '--judge', '--base', 'main', '--why', 'the value file may go away soon']).status, 0);
  commitAll(on, 'on record');
  assert.equal(cli(on, ['check', '--base', 'main']).status, 0);

  const removed = judged([OPTIONAL, 'value.txt']);
  write(removed, 'noback.json', config({ n: num() }, { judge: ['value.txt'] }));
  commitAll(removed, 'fewer globs');
  const gone = cli(removed, ['check', '--base', 'main']);
  assert.equal(gone.status, 1);
  assert.match(gone.stdout, /removed from the judge globs: \*\*\/eslint\.config\.\*/);

  const off = judged([{ glob: 'value.txt', optional: true }]);
  write(off, 'noback.json', config({ n: num() }, { judge: ['value.txt'] }));
  commitAll(off, 'required');
  const stricter = cli(off, ['check', '--base', 'main']);
  assert.equal(stricter.status, 0, stricter.stdout);
  assert.match(stricter.stdout, /note {2}judge change: no longer optional in the judge globs: value\.txt/);
});

test('NB-46 config: a judge entry is a glob or { glob, optional }, and a glob listed both ways is an error', () => {
  const cases = [
    [[{ glob: 'value.txt', optional: 'yes' }], /judge: "optional" must be true or false/],
    [[{ glob: 'value.txt', optional: true, why: 'x' }], /judge: unknown field "why"/],
    [[{ optional: true }], /judge: each entry is a glob, or an object with a non-empty "glob"/],
    [[3], /judge: each entry is a glob, or an object with a non-empty "glob"/],
    [['value.txt', { glob: 'value.txt', optional: true }], /judge: "value\.txt" is listed both as optional and not/],
    [[{ glob: '!value.txt', optional: true }], /judge: "!value\.txt" starts with !/],
  ];
  for (const [judge, message] of cases) {
    const repo = makeRepo({ 'value.txt': '3\n', 'noback.json': config({ n: num() }, { judge }), 'noback.lock.json': lockOf({ n: 3 }) });
    const { status, stderr } = cli(repo, ['check']);
    assert.equal(status, 2, JSON.stringify(judge));
    assert.match(stderr, message, JSON.stringify(judge));
  }
  const same = makeRepo({ 'value.txt': '3\n', 'noback.json': config({ n: num() }, { judge: ['value.txt', { glob: 'value.txt', optional: false }] }), 'noback.lock.json': lockOf({ n: 3 }) });
  assert.equal(cli(same, ['check']).status, 0, 'optional: false is the plain glob');
});
