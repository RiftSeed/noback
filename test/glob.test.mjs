import test from 'node:test';
import assert from 'node:assert/strict';
import { cli, commitAll, config, git, matchRepo, matchWire, write } from './helpers.mjs';

const LS = String.fromCharCode(0x2028);

const againstMain = (repo, args = []) => cli(repo, ['check', '--base', 'main', ...args]);
const measured = (repo) => JSON.parse(againstMain(repo, ['--json']).stdout).wires.t.measured;

test('SW-07 glob: a path with U+2028 or a newline still matches src/**', () => {
  const repo = matchRepo({ 'src/ok.ts': 'x\n' }, 'TODO', ['src/**'], 0);
  write(repo, `src/d${LS}x/b.ts`, 'TODO\n');
  write(repo, 'src/line\nbreak.ts', 'TODO\nTODO\n');
  commitAll(repo, 'odd names');
  assert.equal(againstMain(repo).status, 1);
  assert.equal(measured(repo), 3);
});

test('SW-07 glob: a judge file with a line separator in its path is reported as a loosening', () => {
  const repo = matchRepo({ 'src/ok.ts': 'x\n' }, 'TODO', ['src/**'], 0);
  write(repo, 'safetywire.json', config({ t: matchWire('TODO', ['src/**']) }, { judge: ['scripts/measure/**'] }));
  commitAll(repo, 'judge globs');
  git(repo, 'checkout', '-q', '-B', 'main');
  git(repo, 'checkout', '-q', '-b', 'attack');
  write(repo, `scripts/measure/q ${LS}/e.mjs`, 'process.stdout.write("0")\n');
  write(repo, 'scripts/measure/new\nline.mjs', 'x\n');
  commitAll(repo, 'sneak');
  const { status, stdout } = againstMain(repo);
  assert.equal(status, 1, stdout);
  assert.ok(stdout.includes(`judge:scripts/measure/q ${LS}/e.mjs`), stdout);
  assert.ok(stdout.includes('judge:scripts/measure/new\nline.mjs'), stdout);
});

