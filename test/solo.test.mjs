// Round 9 of the plan to ten (16 Dec 2026), third round of the evaluators. The veteran set up mode signed
// by hand ("edit noback.json, generate the key, write allowed_signers, all before the first commit"),
// then loaded the key into ssh-agent, and a process with no passphrase signed records that passed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, git, makeRepo, posixOnly, tmp, write } from './helpers.mjs';
import { agentWarning, listsKey } from '../src/signed.mjs';

const read = (dir, rel) => readFileSync(join(dir, rel), 'utf8');

function keyPair(name = 'id_ed25519') {
  const dir = tmp();
  const path = join(dir, name);
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', name, '-f', path]);
  return { path, pub: `${path}.pub`, blob: read(dir, `${name}.pub`).trim().split(/\s+/).slice(0, 2).join(' ') };
}

const project = () => makeRepo({ 'src/price.ts': 'export const price = 1;\n', 'test/price.test.ts': "it('p', () => {\n  expect(1).toBe(1);\n});\n" });

test('NB-93 init --signed: writes mode signed, the signers file with the key and the git e-mail, and how to sign', posixOnly, () => {
  const repo = project();
  const key = keyPair();
  const made = cli(repo, ['init', '--signed', '--key', key.pub]);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  assert.deepEqual(JSON.parse(read(repo, 'noback.json')).approval, { mode: 'signed', signers: '.noback/allowed_signers' });
  assert.equal(read(repo, '.noback/allowed_signers'), `dev@example.com namespaces="noback" ${key.blob}\n`);
  assert.ok(!existsSync(join(repo, '.noback/approvers')));
  assert.match(made.stdout, /^wrote noback\.json, noback\.lock\.json and \.noback\/allowed_signers$/m);
  assert.ok(made.stdout.includes(`ssh-keygen -Y sign -f ${key.path} -n noback .noback/deviations/<record>.json`), made.stdout);
  assert.match(made.stdout, /ssh-add -c/);
  assert.match(made.stdout, /verify-required/);
  commitAll(repo, 'noback, signed');
  // The honest path: a step back with a record signed by that key passes; unsigned, deviate refuses.
  git(repo, 'checkout', '-q', '-b', 'change');
  write(repo, 'src/price.ts', '// @ts-ignore\nexport const price = 1;\n');
  const unsigned = cli(repo, ['deviate', 'suppressions', '--why', 'The type of the price list comes next']);
  assert.equal(unsigned.status, 2, unsigned.stdout);
  const signed = cli(repo, ['deviate', 'suppressions', '--why', 'The type of the price list comes next', '--sign', '--key', key.path]);
  assert.equal(signed.status, 0, signed.stdout + signed.stderr);
  commitAll(repo, 'a signed step back');
  const { status, stdout } = cli(repo, ['check', '--base', 'main', '--tight']);
  assert.equal(status, 0, stdout);
  assert.match(stdout, /\(signed\)|signed/);
});

test('NB-93 init --signed: refuses a private key, a missing key, and --approver or --record beside it, and writes nothing', posixOnly, () => {
  const key = keyPair();
  for (const [args, message] of [
    [['--signed', '--key', key.path], /is a private key: give the public half/],
    [['--signed'], /--signed needs --key/],
    [['--signed', '--key', join(tmp(), 'missing.pub')], /cannot be read/],
    [['--signed', '--key', key.pub, '--approver', 'alice'], /--signed excludes --record and --approver/],
    [['--signed', '--key', key.pub, '--record'], /--signed excludes --record and --approver/],
    [['--key', key.pub], /--key goes with --signed/],
  ]) {
    const repo = project();
    const { status, stderr } = cli(repo, ['init', ...args]);
    assert.equal(status, 2, args.join(' '));
    assert.match(stderr, message);
    assert.ok(!existsSync(join(repo, 'noback.json')), args.join(' '));
  }
});

test('NB-93 init --signed: before the first commit, or from mode record, it moves noback.json to mode signed', posixOnly, () => {
  const key = keyPair();
  const fresh = project();
  assert.equal(cli(fresh, ['init', '--approver', 'alice']).status, 0);
  const moved = cli(fresh, ['init', '--signed', '--key', key.pub]);
  assert.equal(moved.status, 0, moved.stdout + moved.stderr);
  assert.match(moved.stdout, /^moved noback\.json to mode signed \(not committed yet\) and wrote \.noback\/allowed_signers$/m);
  assert.equal(JSON.parse(read(fresh, 'noback.json')).approval.mode, 'signed');
  const recorded = project();
  assert.equal(cli(recorded, ['init', '--record']).status, 0);
  commitAll(recorded, 'noback, mode record');
  git(recorded, 'checkout', '-q', '-b', 'signed');
  const fromRecord = cli(recorded, ['init', '--signed', '--key', key.pub]);
  assert.equal(fromRecord.status, 0, fromRecord.stdout + fromRecord.stderr);
  assert.match(fromRecord.stdout, /from mode record, committed/);
  commitAll(recorded, 'mode signed');
  const { status, stdout } = cli(recorded, ['check', '--base', 'main']);
  assert.equal(status, 0, stdout);
  assert.match(stdout, /records must be signed from now on/);
});

test('NB-93 init --signed: after the first commit in mode review it refuses, says it is a step back, and prints what to do', posixOnly, () => {
  const key = keyPair();
  const repo = project();
  assert.equal(cli(repo, ['init', '--approver', 'alice']).status, 0);
  commitAll(repo, 'noback, mode review');
  const before = read(repo, 'noback.json');
  const { status, stderr } = cli(repo, ['init', '--signed', '--key', key.pub]);
  assert.equal(status, 2, stderr);
  assert.match(stderr, /noback\.json is committed in mode review: the move to mode signed is a step back of the judge, so init does not make it/);
  assert.match(stderr, /noback deviate --judge --base <your main branch>/);
  assert.ok(stderr.includes(`dev@example.com namespaces="noback" ${key.blob}`), stderr);
  assert.equal(read(repo, 'noback.json'), before);
  assert.ok(!existsSync(join(repo, '.noback/allowed_signers')));
  // Mode signed committed: a second key is a step back too, accepted only by a listed key.
  const solo = project();
  assert.equal(cli(solo, ['init', '--signed', '--key', key.pub]).status, 0);
  commitAll(solo, 'noback, signed');
  const again = cli(solo, ['init', '--signed', '--key', keyPair('second').pub]);
  assert.equal(again.status, 2, again.stderr);
  assert.match(again.stderr, /a key added to \.noback\/allowed_signers is a step back of the judge, which only a key already listed accepts/);
});

// A real ssh-agent, on a socket of its own, killed at the end.
function withAgent(run) {
  const started = spawnSync('ssh-agent', ['-s'], { encoding: 'utf8' });
  if (started.status !== 0) return false;
  const sock = /SSH_AUTH_SOCK=([^;]+);/.exec(started.stdout)?.[1];
  const pid = /SSH_AGENT_PID=(\d+);/.exec(started.stdout)?.[1];
  try {
    run({ SSH_AUTH_SOCK: sock });
  } finally {
    if (pid) process.kill(Number(pid));
  }
  return true;
}

test('NB-94 deviate --sign: a warning when the key is loaded in ssh-agent, and none when it is not', posixOnly, (t) => {
  const key = keyPair();
  const repo = project();
  assert.equal(cli(repo, ['init', '--signed', '--key', key.pub]).status, 0);
  commitAll(repo, 'noback, signed');
  const ran = withAgent((env) => {
    write(repo, 'src/price.ts', '// @ts-ignore\nexport const price = 1;\n');
    const absent = cli(repo, ['deviate', 'suppressions', '--why', 'The type of the price list comes next', '--sign', '--key', key.path], { env });
    assert.equal(absent.status, 0, absent.stdout + absent.stderr);
    assert.doesNotMatch(absent.stdout, /ssh-agent/);
    execFileSync('ssh-add', ['-q', key.path], { env: { ...process.env, ...env }, stdio: 'ignore' });
    write(repo, 'src/price.ts', '// @ts-ignore\n// @ts-ignore\nexport const price = 1;\n');
    const loaded = cli(repo, ['deviate', 'suppressions', '--why', 'The type of the price list comes next again', '--sign', '--key', key.path], { env });
    assert.equal(loaded.status, 0, loaded.stdout + loaded.stderr);
    assert.match(loaded.stdout, /^warning: this key is loaded in ssh-agent \(SSH_AUTH_SOCK\), so any process of this user, an agent included, can sign with it/m);
    assert.match(loaded.stdout, /ssh-add -c, which asks before each use, or is a hardware key that asks for a touch/);
    // Named by its public half too.
    const byPub = cli(repo, ['deviate', 'suppressions', '--why', 'Yet another reason here', '--sign', '--key', key.pub], { env });
    assert.match(byPub.stdout + byPub.stderr, /loaded in ssh-agent/);
  });
  if (!ran) t.skip('no ssh-agent here');
});

// Round 11, track L. 16 Dec 2026: Windows skips the tests above, which make keys with ssh-keygen and run
// ssh-agent, and NB-29 counts no skipped test. A public key written as text needs neither.
const TEXT_KEY = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOv3s0m1xQbqL9cYy8n1d0V2bK3h9z8xg5u0fJr2wqZt dev@laptop';
function textKeys() {
  const dir = tmp();
  write(dir, 'id.pub', `${TEXT_KEY}\n`);
  write(dir, 'id', '-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAA\n-----END OPENSSH PRIVATE KEY-----\n');
  write(dir, 'note.pub', 'not a key at all\n');
  return { pub: join(dir, 'id.pub'), private: join(dir, 'id'), bad: join(dir, 'note.pub') };
}

test('NB-93 init --signed: a public key read as text sets mode signed and writes its line to the signers file, on every system', () => {
  const keys = textKeys();
  const repo = project();
  const made = cli(repo, ['init', '--signed', '--key', keys.pub]);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  assert.deepEqual(JSON.parse(read(repo, 'noback.json')).approval, { mode: 'signed', signers: '.noback/allowed_signers' });
  assert.equal(read(repo, '.noback/allowed_signers'), `dev@example.com namespaces="noback" ${TEXT_KEY.split(' ').slice(0, 2).join(' ')}\n`);
  assert.match(made.stdout, /ssh-add -c/);
});

test('NB-93 init --signed: a private key, a text that is no key, and --approver beside it are refused before anything is written, on every system', () => {
  const keys = textKeys();
  for (const [args, message] of [
    [['--signed', '--key', keys.private], /is a private key: give the public half/],
    [['--signed', '--key', keys.bad], /is not an OpenSSH public key/],
    [['--signed', '--key', keys.pub, '--approver', 'alice'], /--signed excludes --record and --approver/],
  ]) {
    const repo = project();
    const { status, stderr } = cli(repo, ['init', ...args]);
    assert.equal(status, 2, args.join(' '));
    assert.match(stderr, message);
    assert.ok(!existsSync(join(repo, 'noback.json')), args.join(' '));
  }
});

test('NB-94 deviate --sign: the listing of ssh-agent is read for the type and blob of the public key, on every system', () => {
  const [type, blob] = TEXT_KEY.split(' ');
  assert.equal(listsKey(`ssh-rsa AAAAB3Nza other\n${type} ${blob} someone@else\n`, TEXT_KEY), true);
  assert.equal(listsKey(`${type} ${blob}`, `${TEXT_KEY}\n`), true);
  assert.equal(listsKey(`${type} ${blob.slice(0, -1)}X dev@laptop\n`, TEXT_KEY), false);
  assert.equal(listsKey(`ssh-rsa ${blob}\n`, TEXT_KEY), false);
  assert.equal(listsKey('The agent has no identities.\n', TEXT_KEY), false);
  assert.equal(listsKey('', ''), false);
  // No agent set, or no public half beside the key: nothing to warn of.
  const keys = textKeys();
  assert.equal(agentWarning({}, keys.pub), null);
  assert.equal(agentWarning({ SSH_AUTH_SOCK: join(tmp(), 'no-agent.sock') }, join(tmp(), 'missing')), null);
});
