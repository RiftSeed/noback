import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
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

// `deviate` refuses to write an unsigned record in mode signed. One still reaches a check when it
// is written by hand or under an older configuration: this writes it under mode record.
function deviateUnsigned(repo, name) {
  const path = join(repo, 'noback.json');
  const text = readFileSync(path, 'utf8');
  write(repo, 'noback.json', { ...JSON.parse(text), approval: { mode: 'record' } });
  const made = cli(repo, ['deviate', name, '--why', REASON]);
  write(repo, 'noback.json', JSON.parse(text));
  return made;
}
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
  const refused = cli(repo, ['deviate', 'n', '--why', REASON]);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /accepts only signed records .*: add --sign --key <your SSH private key>, listed in allowed_signers/);
  assert.equal(existsSync(join(repo, '.noback/deviations')), false, 'a refused deviate writes nothing');
  assert.equal(deviateUnsigned(repo, 'n').status, 0);
  const { status, stdout } = verdict(repo);
  assert.equal(status, 1);
  assert.match(stdout, /loosening not covered: lock:n/);
  assert.match(stdout, /✖ deviation record \S+ is invalid and covers nothing: it has no valid signature by a key listed in allowed_signers at the base \(sign it: ssh-keygen -Y sign -f <key> -n noback \S+\)/);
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
  const renamed = verdict(repo);
  assert.equal(renamed.status, 2, 'a list the change names and does not bring would stop every later check');
  assert.match(renamed.stderr, /approval\.signers "no-such-file", set by this change, is not a tracked file/);
  const orphan = makeRepo({
    'value.txt': '3\n',
    'noback.json': config(
      { n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) },
      { approval: { mode: 'signed', signers: 'no-such-file' } },
    ),
    'noback.lock.json': lockOf({ n: 3 }),
  });
  write(orphan, 'value.txt', '5\n');
  deviateUnsigned(orphan, 'n');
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
    deviateUnsigned(repo, 'n');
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

// A base in mode signed with nothing slipping: only the list of signers changes.
function addsASigner(dir) {
  const trusted = makeKey(dir, 'trusted');
  const added = makeKey(dir, 'added');
  const repo = signedRepo(trusted);
  write(repo, 'value.txt', '3\n');
  write(repo, 'allowed_signers', signerLine('dev@example.com', trusted) + signerLine('dev@example.com', added));
  return { repo, trusted, added };
}

test('NB-23 signers: a change that adds a key to the list of signers is a loosening', () => {
  const { repo } = addsASigner(tmp());
  const { status, stdout } = verdict(repo);
  assert.equal(status, 1);
  assert.match(stdout, /loosening not covered: judge:allowed_signers/);
  assert.match(stdout, /judge file changed: allowed_signers/);
});

test('NB-23 signers: the new key cannot accept its own arrival, a key of the base can', () => {
  const { repo, trusted, added } = addsASigner(tmp());
  const why = 'a second maintainer may sign from now on';
  const byNewKey = cli(repo, ['deviate', '--judge', '--base', 'main', '--why', why, '--sign', '--key', added.path]);
  assert.equal(byNewKey.status, 0, byNewKey.stderr);
  assert.equal(verdict(repo).status, 1);
  for (const name of records(repo)) rmSync(join(repo, '.noback/deviations', name));
  const byTrusted = cli(repo, ['deviate', '--judge', '--base', 'main', '--why', why, '--sign', '--key', trusted.path]);
  assert.equal(byTrusted.status, 0, byTrusted.stderr);
  const { status, stdout } = verdict(repo);
  assert.equal(status, 0, stdout);
  assert.match(stdout, /loosening judge:allowed_signers covered by/);
});

test('NB-23 signers: deviate asks for a signature when the judge accepts only signed records', () => {
  const { repo } = addsASigner(tmp());
  const { status, stderr } = cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'a second maintainer may sign']);
  assert.equal(status, 2);
  assert.match(stderr, /add --sign --key <your SSH private key>/);
  assert.equal(existsSync(join(repo, '.noback/deviations')), false);
});

test('NB-20 deviate --judge: leaving mode signed is a loosening that a signed record covers', () => {
  const key = makeKey(tmp(), 'key');
  const repo = signedRepo(key);
  write(repo, 'value.txt', '3\n');
  write(repo, 'noback.json', config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' }) }, { approval: { mode: 'record' } }));
  assert.match(verdict(repo).stdout, /loosening not covered: approval/);
  const made = cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'signatures are dropped here', '--sign', '--key', key.path]);
  assert.equal(made.status, 0, made.stderr);
  const record = JSON.parse(readFileSync(join(repo, '.noback/deviations', records(repo).find((name) => name.endsWith('.json'))), 'utf8'));
  assert.deepEqual(record.covers.map((entry) => entry.item), ['approval']);
  assert.equal(verdict(repo).status, 0);
});

test('NB-18 signed: the signature of a record of the base cannot be deleted', () => {
  const key = makeKey(tmp(), 'key');
  const repo = signedRepo(key);
  assert.equal(cli(repo, ['deviate', 'n', '--why', REASON, '--sign', '--key', key.path]).status, 0);
  commitAll(repo, 'accepted, and signed');
  const [signature] = records(repo).filter((name) => name.endsWith('.json.sig'));
  git(repo, 'checkout', '-q', '-b', 'change');
  git(repo, 'rm', '-q', `.noback/deviations/${signature}`);
  git(repo, 'commit', '-q', '-m', 'the signature goes');
  const { status, stdout } = verdict(repo);
  assert.equal(status, 1, stdout);
  assert.ok(stdout.includes(`.noback/deviations/${signature} is in the base and was deleted; deviation records are append-only`), stdout);
});
