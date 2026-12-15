// NB-25. 15 Dec 2026, simulated field trial (docs/field-trial.md): a pull request that switched off
// "strict" in tsconfig.json failed the check, and the reviewer saw no annotation on it: a ratchet that
// slipped had one, a loosening of the judge or of the lock had none.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, ratchet, tmp, write } from './helpers.mjs';

const n = ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' });

test('NB-25 annotations: a loosening that no record covers is an error annotation, on the judge file it names', () => {
  const repo = makeRepo({
    'value.txt': '1\n',
    'tsconfig.json': '{ "compilerOptions": { "strict": true } }\n',
    'noback.json': config({ n }, { judge: ['tsconfig.json'] }),
    'noback.lock.json': lockOf({ n: 1 }),
  });
  git(repo, 'checkout', '-q', '-b', 'change');
  write(repo, 'tsconfig.json', '{ "compilerOptions": { "strict": false } }\n');
  write(repo, 'noback.lock.json', lockOf({ n: 3 }));
  commitAll(repo, 'loosen');
  const { status, stdout } = cli(repo, ['check', '--base', 'main'], { env: { GITHUB_STEP_SUMMARY: join(tmp(), 'summary.md') } });
  assert.equal(status, 1, stdout);
  const errors = stdout.split('\n').filter((line) => line.startsWith('::error'));
  assert.ok(errors.includes('::error file=tsconfig.json,line=1,title=noback::loosening not covered: judge file changed: tsconfig.json'), errors.join('\n'));
  assert.ok(errors.some((line) => /^::error file=noback\.lock\.json,line=1,title=noback::loosening not covered: .*"n"/.test(line)), errors.join('\n'));
});

test('NB-25 annotations: a loosening covered by a record has no error annotation, only the warning of the decision', () => {
  const repo = makeRepo({
    'value.txt': '1\n',
    'tsconfig.json': '{ "compilerOptions": { "strict": true } }\n',
    'noback.json': config({ n }, { judge: ['tsconfig.json'] }),
    'noback.lock.json': lockOf({ n: 1 }),
  });
  git(repo, 'checkout', '-q', '-b', 'change');
  write(repo, 'tsconfig.json', '{ "compilerOptions": { "strict": false } }\n');
  commitAll(repo, 'loosen');
  assert.equal(cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'The old code is typed in the next change']).status, 0);
  commitAll(repo, 'record');
  const { status, stdout } = cli(repo, ['check', '--base', 'main'], { env: { GITHUB_STEP_SUMMARY: join(tmp(), 'summary.md') } });
  assert.equal(status, 0, stdout);
  assert.deepEqual(stdout.split('\n').filter((line) => line.startsWith('::error')), []);
  assert.equal(stdout.split('\n').filter((line) => line.startsWith('::warning')).length, 1);
});
