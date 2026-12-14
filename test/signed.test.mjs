import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, tmp, write, ratchet } from './helpers.mjs';

const REASON = 'accepted for the migration';

function makeKey(dir, name) {
  const path = join(dir, name);
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', '', '-f', path]);
  const [type, blob] = readFileSync(`${path}.pub`, 'utf8').trim().split(/\s+/);
  return { path, publicKey: `${type} ${blob}` };
}

const signerLine = (principal, key) => `${principal} namespaces="noback" ${key.publicKey}\n`;

// Base: signed mode, the allowed_signers file lists `key` for dev@example.com.
function signedRepo(key, principal = 'dev@example.com', files = {}) {
  const repo = makeRepo({
    ...files,
    'value.txt': '3\n',
    allowed_signers: signerLine(principal, key),
    'noback.json': config(
      { n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) },
      { approval: { mode: 'signed', signers: 'allowed_signers' } },
    ),
    'noback.lock.json': lockOf({ n: 3 }),
  });
  write(repo, 'value.txt', '5\n');
  return repo;
}

const records = (repo) => readdirSync(join(repo, '.noback/deviations'));
const verdict = (repo) => cli(repo, ['check', '--base', 'main']);

test('NB-23 signed: a record with a valid signature covers the loosening', () => {
  const key = makeKey(tmp(), 'key');
  const repo = signedRepo(key);
  const made = cli(repo, ['deviate', 'n', '--why', REASON, '--sign', '--key', key.path]);
  assert.equal(made.status, 0, made.stderr);
  assert.equal(records(repo).filter((name) => name.endsWith('.json.sig')).length, 1);
  const { status, stdout } = verdict(repo);
  assert.equal(status, 0, stdout);
  assert.match(stdout, /covered by/);
});

test('NB-23 signed: a record without a signature does not cover the loosening', () => {
  const key = makeKey(tmp(), 'key');
  const repo = signedRepo(key);
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON]).status, 0);
  const { status, stdout } = verdict(repo);
  assert.equal(status, 1);
  assert.match(stdout, /loosening not covered: lock:n/);
});

test('NB-23 signed: a signature from a key that is not a signer is refused', () => {
  const dir = tmp();
  const repo = signedRepo(makeKey(dir, 'trusted'));
  const stranger = makeKey(dir, 'stranger');
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON, '--sign', '--key', stranger.path]).status, 0);
  assert.equal(verdict(repo).status, 1);
});

test('NB-23 signed: a record changed after signing is refused', () => {
  const key = makeKey(tmp(), 'key');
  const repo = signedRepo(key);
  cli(repo, ['deviate', 'n', '--why', REASON, '--sign', '--key', key.path]);
  const name = records(repo).find((entry) => entry.endsWith('.json'));
  const record = JSON.parse(readFileSync(join(repo, '.noback/deviations', name), 'utf8'));
  write(repo, `.noback/deviations/${name}`, { ...record, why: 'a different and unsigned reason' });
  assert.equal(verdict(repo).status, 1);
});

test('NB-23 signed: the signers file is read from the base, not the working tree', () => {
  const dir = tmp();
  const repo = signedRepo(makeKey(dir, 'trusted'));
  const attacker = makeKey(dir, 'attacker');
  write(repo, 'allowed_signers', signerLine('dev@example.com', attacker));
  cli(repo, ['deviate', 'n', '--why', REASON, '--sign', '--key', attacker.path]);
  assert.equal(verdict(repo).status, 1);
});

test('NB-23 signed: the principal is the email in the by field of the record', () => {
  const key = makeKey(tmp(), 'key');
  const repo = signedRepo(key, 'someone-else@example.com');
  cli(repo, ['deviate', 'n', '--why', REASON, '--sign', '--key', key.path]);
  assert.equal(verdict(repo).status, 1);
});

test('NB-23 signed: a signers file missing from the base is an error', () => {
  const key = makeKey(tmp(), 'key');
  const repo = signedRepo(key);
  cli(repo, ['deviate', 'n', '--why', REASON, '--sign', '--key', key.path]);
  write(repo, 'noback.json', config(
    { n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) },
    { approval: { mode: 'signed', signers: 'no-such-file' } },
  ));
  assert.equal(verdict(repo).status, 1, 'the base approval still decides, and the change is a loosening');
  const orphan = makeRepo({
    'value.txt': '3\n',
    'noback.json': config(
      { n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) },
      { approval: { mode: 'signed', signers: 'no-such-file' } },
    ),
    'noback.lock.json': lockOf({ n: 3 }),
  });
  write(orphan, 'value.txt', '5\n');
  cli(orphan, ['deviate', 'n', '--why', REASON]);
  assert.equal(verdict(orphan).status, 2);
});

test('NB-23 record mode: needs no signature', () => {
  const repo = makeRepo({
    'value.txt': '3\n',
    'noback.json': config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) }, { approval: { mode: 'record' } }),
    'noback.lock.json': lockOf({ n: 3 }),
  });
  write(repo, 'value.txt', '5\n');
  cli(repo, ['deviate', 'n', '--why', REASON]);
  assert.equal(existsSync(join(repo, '.noback/deviations')), true);
  assert.equal(verdict(repo).status, 0);
});

test('NB-23 deviate --sign: needs a usable --key and leaves nothing behind on failure', () => {
  const repo = signedRepo(makeKey(tmp(), 'key'));
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON, '--sign']).status, 2);
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON, '--key', 'k']).status, 2);
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON, '--sign', '--key', join(tmp(), 'missing')]).status, 2);
  assert.equal(existsSync(join(repo, '.noback/deviations')) ? records(repo).length : 0, 0);
});

function signedAt(key, signers) {
  const repo = makeRepo({
    'value.txt': '3\n',
    [signers]: signerLine('dev@example.com', key),
    'noback.json': config(
      { n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) },
      { approval: { mode: 'signed', signers } },
    ),
    'noback.lock.json': lockOf({ n: 3 }),
  });
  write(repo, 'value.txt', '5\n');
  return repo;
}

test('NB-23 signers path: a file name that merely starts with two dots is accepted', () => {
  const key = makeKey(tmp(), 'key');
  const repo = signedAt(key, '..allowed_signers');
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON, '--sign', '--key', key.path]).status, 0);
  const { status, stdout } = verdict(repo);
  assert.equal(status, 0, stdout);
});

test('NB-23 signers path: a path with a .. segment or an absolute path is refused', () => {
  for (const signers of ['../allowed_signers', 'keys/../../allowed_signers', '/etc/allowed_signers']) {
    const repo = makeRepo({
      'value.txt': '3\n',
      'noback.json': config(
        { n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) },
        { approval: { mode: 'signed', signers } },
      ),
      'noback.lock.json': lockOf({ n: 3 }),
    });
    write(repo, 'value.txt', '5\n');
    cli(repo, ['deviate', 'n', '--why', REASON]);
    const { status, stderr } = verdict(repo);
    assert.equal(status, 2, signers);
    assert.match(stderr, /inside the repository/);
  }
});

test('NB-34 signed: a signed record merged earlier, copied with its signature, covers nothing', () => {
  const key = makeKey(tmp(), 'key');
  const repo = signedRepo(key);
  const dir = join(repo, '.noback/deviations');
  cli(repo, ['deviate', 'n', '--why', REASON, '--sign', '--key', key.path]);
  commitAll(repo, 'accept 5, signed');
  write(repo, 'value.txt', '3\n');
  write(repo, 'noback.lock.json', lockOf({ n: 3 }));
  commitAll(repo, 'tighten back to 3');
  git(repo, 'checkout', '-q', '-b', 'attack');
  write(repo, 'value.txt', '5\n');
  write(repo, 'noback.lock.json', lockOf({ n: 5 }));
  const name = records(repo).find((entry) => entry.endsWith('.json'));
  copyFileSync(join(dir, name), join(dir, 'y.json'));
  copyFileSync(join(dir, `${name}.sig`), join(dir, 'y.json.sig'));
  const { status, stdout } = verdict(repo);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /y\.json[^\n]*its id differs from its file name/);
});

test('NB-35 signed: a record and its signature copied to another repository cover nothing there', () => {
  const key = makeKey(tmp(), 'key');
  const a = signedRepo(key, 'dev@example.com', { 'who.txt': 'a\n' });
  const b = signedRepo(key, 'dev@example.com', { 'who.txt': 'b\n' });
  assert.notEqual(git(a, 'rev-list', '--max-parents=0', 'HEAD'), git(b, 'rev-list', '--max-parents=0', 'HEAD'));
  assert.equal(cli(a, ['deviate', 'n', '--why', REASON, '--sign', '--key', key.path]).status, 0);
  assert.equal(verdict(a).status, 0);
  // The same loosening in B: its lock moved to 5 too, so the record's digest matches.
  write(b, 'noback.lock.json', lockOf({ n: 5 }));
  mkdirSync(join(b, '.noback/deviations'), { recursive: true });
  for (const name of records(a)) copyFileSync(join(a, '.noback/deviations', name), join(b, '.noback/deviations', name));
  const { status, stdout } = verdict(b);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /loosening not covered: lock:n/);
  assert.match(stdout, /is invalid and covers nothing: .*repository/);
});
