import test from 'node:test';
import assert from 'node:assert/strict';
import { compileGlob as compile } from '../src/glob.mjs';
import { cli, commitAll, config, git, matchRatchet, matchRepo, posixOnly, write } from './helpers.mjs';

const LS = String.fromCharCode(0x2028);

const againstMain = (repo, args = []) => cli(repo, ['check', '--base', 'main', ...args]);
const measured = (repo) => JSON.parse(againstMain(repo, ['--json']).stdout).ratchets.t.measured;

test('NB-07 glob: a path with U+2028 or a newline still matches src/**', posixOnly, () => {
  const repo = matchRepo({ 'src/ok.ts': 'x\n' }, 'TODO', ['src/**'], 0);
  write(repo, `src/d${LS}x/b.ts`, 'TODO\n');
  write(repo, 'src/line\nbreak.ts', 'TODO\nTODO\n');
  commitAll(repo, 'odd names');
  assert.equal(againstMain(repo).status, 1);
  assert.equal(measured(repo), 3);
});

test('NB-07 glob: a judge file with a line separator in its path is reported as a loosening', posixOnly, () => {
  const repo = matchRepo({ 'src/ok.ts': 'x\n', 'scripts/measure/base.mjs': 'x\n' }, 'TODO', ['src/**'], 0);
  write(repo, 'noback.json', config({ t: matchRatchet('TODO', ['src/**']) }, { judge: ['scripts/measure/**'] }));
  commitAll(repo, 'judge globs');
  git(repo, 'checkout', '-q', '-B', 'main');
  git(repo, 'checkout', '-q', '-b', 'attack');
  write(repo, `scripts/measure/q ${LS}/e.mjs`, 'process.stdout.write("0")\n');
  write(repo, 'scripts/measure/new\nline.mjs', 'x\n');
  commitAll(repo, 'sneak');
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1, stdout);
  // Printed escaped (NB-36): the raw separator would let a path start a new output line.
  assert.ok(stdout.includes('judge:scripts/measure/q \\u2028/e.mjs'), stdout);
  assert.ok(stdout.includes('judge:scripts/measure/new\\nline.mjs'), stdout);
});



const secondsTaken = (work) => {
  const started = process.hrtime.bigint();
  work();
  return Number(process.hrtime.bigint() - started) / 1e9;
};

test('NB-07 glob time: fourteen ** segments against a deep path finish in under a second', () => {
  const matcher = compile(`${'**/'.repeat(14)}z.js`);
  const path = `${'dir/'.repeat(17)}b.js`;
  let result;
  assert.ok(secondsTaken(() => { result = matcher.test(path); }) < 1);
  assert.equal(result, false);
});

test('NB-07 glob time: a segment of stars and letters against a long path finishes in under a second', () => {
  const matcher = compile('*a*a*a*a*a*a*a*a*b');
  const path = 'a'.repeat(50000);
  let result;
  assert.ok(secondsTaken(() => { result = matcher.test(path); }) < 1);
  assert.equal(result, false);
});

test('NB-07 glob: ** spans segments, * and ? stay inside one', () => {
  const yes = (g, p) => assert.ok(compile(g).test(p), `${g} should match ${p}`);
  const no = (g, p) => assert.ok(!compile(g).test(p), `${g} should not match ${p}`);
  yes('a/**/b', 'a/b');
  yes('a/**/b', 'a/x/y/b');
  no('a/**/b', 'a/xb');
  yes('**/x', 'x');
  yes('**/x', 'p/q/x');
  no('src/**', 'src');
  yes('src/**', 'src/a');
  yes('**', 'any/path.js');
  yes('a*b/c', 'axxb/c');
  no('a*b/c', 'a/b/c');
  yes('*a*a*b', 'xaxxab');
  no('*a*a*b', 'xaxxb');
  yes('a?c', 'abc');
  no('a?c', 'ac');
  yes('src/**.ts', 'src/a.ts');
  no('src/**.ts', 'src/a/b.ts');
});

test('NB-07 glob: ? matches one code point, not one UTF-16 code unit', () => {
  assert.ok(compile('gate/?.sh').test('gate/😀.sh'));
  assert.ok(!compile('gate/??.sh').test('gate/😀.sh'));
  assert.ok(compile('gate/??.sh').test('gate/😀a.sh'));
  assert.ok(compile('gate/*.sh').test('gate/😀.sh'));
  assert.ok(compile('a?c').test('aéc'));
  assert.ok(!compile('a?c').test('a😀😀c'));
});
