import test from 'node:test';
import assert from 'node:assert/strict';
import { cli, config, lockOf, makeRepo, matchRatchet, ratchet, write } from './helpers.mjs';

const repoWith = (globs, files) => makeRepo({
  ...files,
  'noback.json': config({ t: ratchet({ type: 'counts', better: 'lower', match: { pattern: 'TODO', in: globs } }) }),
  'noback.lock.json': lockOf({ t: {} }),
});

const FILES = { 'src/a.js': 'TODO\n', 'vendor/lib.js': 'TODO TODO\n', 'src/vendor/x.js': 'TODO\n', 'docs/a.md': 'TODO\n' };

test('NB-07 globs: a glob that starts with ! leaves out the files it matches', () => {
  const repo = repoWith(['**', '!**/vendor/**', '!**/*.md', '!noback*'], FILES);
  const { status, stdout } = cli(repo, ['check']);
  assert.equal(status, 1);
  assert.match(stdout, /src\/a\.js {3}0 → 1/);
  assert.doesNotMatch(stdout, /vendor|docs/);
});

test('NB-07 globs: the order of the globs does not matter, and an exclusion always wins', () => {
  const first = repoWith(['!**/vendor/**', '**'], FILES);
  const last = repoWith(['**', '!**/vendor/**', 'vendor/**'], FILES);
  for (const repo of [first, last]) {
    const report = JSON.parse(cli(repo, ['check', '--json']).stdout);
    assert.deepEqual(Object.keys(report.ratchets.t.measured).filter((key) => key.includes('vendor')), []);
  }
});

test('NB-07 globs: only exclusions, or a bare !, is a configuration error', () => {
  for (const globs of [['!**/vendor/**'], ['**', '!']]) {
    const { status, stderr } = cli(repoWith(globs, FILES), ['check']);
    assert.equal(status, 2, JSON.stringify(globs));
    assert.match(stderr, /"in"/);
  }
});

test('NB-07 globs: when the exclusions leave no file, it is a measure error like any empty match', () => {
  const { status, stderr } = cli(repoWith(['src/**', '!src/**'], FILES), ['check']);
  assert.equal(status, 2);
  assert.match(stderr, /no file/);
});

test('NB-07 globs: narrowing a ratchet with an exclusion is a loosening against the base', () => {
  const repo = repoWith(['**', '!noback*'], { 'src/a.js': 'x\n' });
  write(repo, 'src/a.js', 'TODO\n');
  write(repo, 'noback.json', config({ t: ratchet({ type: 'counts', better: 'lower', match: { pattern: 'TODO', in: ['**', '!noback*', '!src/**'] } }) }));
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 1);
  assert.match(stdout, /loosening not covered: ratchet-changed:t/);
  assert.match(stdout, /src\/a\.js {3}0 → 1/, 'the base still measures with its own globs');
});

test('NB-07 pattern: a match of no length inside a file is a measure error, not a count of positions', () => {
  for (const pattern of ['\\b', '(?=x)', 'y|\\b']) {
    const repo = makeRepo({ 'a.js': 'x y\n', 'noback.json': config({ t: matchRatchet(pattern, ['*.js']) }), 'noback.lock.json': lockOf({ t: 0 }) });
    const { status, stderr } = cli(repo, ['check']);
    assert.equal(status, 2, pattern);
    assert.match(stderr, /ratchet "t": the search failed: the pattern matched a text of no length, so it would count positions, not findings/, pattern);
  }
});

test('NB-07 pattern: a pattern that matches the empty text is refused', () => {
  for (const pattern of ['x*', '(?:TODO)?', '^']) {
    const repo = makeRepo({ 'a.js': 'x\n', 'noback.json': config({ t: matchRatchet(pattern, ['*.js']) }), 'noback.lock.json': lockOf({ t: 0 }) });
    const { status, stderr } = cli(repo, ['check']);
    assert.equal(status, 2, pattern);
    assert.match(stderr, /matches the empty text/, pattern);
  }
});
