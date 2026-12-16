import test from 'node:test';
import assert from 'node:assert/strict';
import { cli, commitAll, config, lockOf, makeRepo, matchRatchet, numberRepo, tmp, write } from './helpers.mjs';

test('NB-40 messages: outside a git repository the error says so, and names the way out', () => {
  const { status, stderr } = cli(tmp(), ['check']);
  assert.equal(status, 2);
  assert.match(stderr, /^noback: error: this directory is not inside a git repository \(run git init, or move into one\)\n$/);
});

test('NB-40 messages: init with no tracked file says to add files first, and writes nothing', () => {
  const repo = makeRepo();
  const { status, stderr } = cli(repo, ['init']);
  assert.equal(status, 2);
  assert.match(stderr, /git tracks no file here yet: add your files \(git add\), then run noback init/);
  assert.equal(cli(repo, ['check']).status, 2);
});

test('NB-40 messages: init prints each starter ratchet with its value, and the next step', () => {
  const repo = makeRepo({ 'src/a.ts': '// @ts-ignore\nx\n' });
  const { status, stdout } = cli(repo, ['init', '--record']);
  assert.equal(status, 0);
  assert.match(stdout, /^wrote noback\.json and noback\.lock\.json\n/);
  assert.match(stdout, /suppressions\s+1 in 1 file\n/);
  assert.match(stdout, /skipped-tests\s+0 in 0 files\n/);
  assert.match(stdout, /next: commit both files, then run "noback check --base <your main branch>" on every change\n$/);
});

test('NB-40 messages: tighten says tightened only for a lock that changed', () => {
  const repo = numberRepo({ value: 2, lock: 3 });
  assert.equal(cli(repo, ['tighten']).stdout, 'tightened n: 3 → 2\n');
  assert.equal(cli(repo, ['tighten']).stdout, 'unchanged n\n');
});

test('NB-40 messages: an unknown command and an unknown ratchet list the valid ones', () => {
  const repo = numberRepo();
  const command = cli(repo, ['chekc']);
  assert.equal(command.status, 2);
  assert.match(command.stderr, /unknown command "chekc" \(commands: check, tighten, init, deviate, merge-lock, list-tests; see noback --help\)/);
  const name = cli(repo, ['deviate', 'm', '--why', 'a reason long enough']);
  assert.equal(name.status, 2);
  assert.match(name.stderr, /unknown ratchet "m" \(ratchets: n\)/);
});

test('NB-40 messages: a base that names no commit is reported by its name', () => {
  const { status, stderr } = cli(numberRepo(), ['check', '--base', 'nope']);
  assert.equal(status, 2);
  assert.match(stderr, /the base "nope" is not a commit, a branch or a tag of this repository/);
});

test('NB-40 messages: check shows every deviation that has an end date, with its ratchet and its reason', () => {
  const repo = makeRepo({
    'src/a.ts': 'x\n',
    'noback.json': config({ t: matchRatchet('TODO', ['src/**'], { type: 'counts' }) }),
    'noback.lock.json': lockOf({ t: {} }),
  });
  write(repo, 'src/a.ts', 'TODO\n');
  commitAll(repo, 'one more');
  const made = cli(repo, ['deviate', 't', '--why', 'kept until the old cart is removed', '--until', '2099-01-31']);
  assert.equal(made.status, 0, made.stderr);
  assert.match(made.stdout, /next: commit the record and noback\.lock\.json together with the change\n$/);
  const { status, stdout } = cli(repo, ['check']);
  assert.equal(status, 0);
  assert.match(stdout, /note {2}deviation \S+ on t ends on 2099-01-31: kept until the old cart is removed\n/);
});

test('NB-40 messages: --help states what each command does, the exit statuses and the two files', () => {
  const { status, stdout } = cli(tmp(), ['--help']);
  assert.equal(status, 0);
  for (const part of ['noback init', 'noback check', 'noback tighten', 'noback deviate <ratchet> --why', 'noback deviate --judge',
    'exit status', '0  every ratchet holds', '1  a ratchet slipped', 'or a new record is not valid or does nothing', '2  an error', 'noback.json', 'noback.lock.json']) {
    assert.ok(stdout.includes(part), `--help does not mention: ${part}`);
  }
  assert.ok(stdout.split('\n').every((line) => line.length <= 100), 'a help line is longer than 100 characters');
});

test('NB-40 messages: a lapsed deviation on counts names only the keys that are still worse', () => {
  const files = { 'src/a.ts': 'TODO\n', 'src/b.ts': 'TODO\n', 'src/c.ts': 'TODO\n' };
  const repo = makeRepo({
    ...files,
    'noback.json': config({ t: matchRatchet('TODO', ['src/**'], { type: 'counts' }) }),
    'noback.lock.json': lockOf({ t: { 'src/a.ts': 1, 'src/b.ts': 1, 'src/c.ts': 1 } }),
  });
  write(repo, 'src/b.ts', 'TODO\nTODO\n');
  commitAll(repo, 'one more in b');
  assert.equal(cli(repo, ['deviate', 't', '--why', 'accepted for one release only', '--until', '2030-01-01']).status, 0);
  const { status, stdout } = cli(repo, ['check'], { env: { NOBACK_TODAY: '2030-01-02' } });
  assert.equal(status, 1);
  assert.match(stdout, /deviation \S+ expired on 2030-01-01: bring these back to where they were\n\s+src\/b\.ts\s+1 → 2\n/);
  assert.doesNotMatch(stdout, /src\/a\.ts|src\/c\.ts/);
});
