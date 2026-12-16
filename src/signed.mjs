// NB-93, NB-94: mode signed for one person. 16 Dec 2026, third round of the evaluators: "Signed mode
// is set up by hand: edit noback.json, generate the key, write allowed_signers, all before the first
// commit", and "I loaded the key into ssh-agent [...] A non-interactive process with no passphrase
// then signed records with --sign --key, and the check passed them as (signed)" (the veteran).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { CONFIG_FILE, validateConfig } from './config.mjs';
import { emailOf } from './deviations.mjs';
import { escapeText as esc } from './escape.mjs';
import { fail } from './errors.mjs';
import { gitOrNull, identity } from './git.mjs';
import { writeAll } from './setup.mjs';

export const SIGNERS_FILE = '.noback/allowed_signers';
export const SIGNED_APPROVAL = { mode: 'signed', signers: SIGNERS_FILE };
const KEY_TYPE = /^(?:ssh-(?:ed25519|rsa|dss)|ecdsa-sha2-nistp(?:256|384|521)|sk-ssh-ed25519@openssh\.com|sk-ecdsa-sha2-nistp256@openssh\.com)$/;
const KEY_BLOB = /^[A-Za-z0-9+/]+={0,3}$/;

// The public key in the file `path`: its type and its blob. A private key is refused by name.
export function readPublicKey(cwd, path) {
  if (path === undefined || path === '') fail('--signed needs --key <your SSH public key>, the .pub file');
  const file = resolve(cwd, path);
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    return fail(`--key ${esc(path)} cannot be read (${error.code ?? error.message})`);
  }
  if (/PRIVATE KEY/.test(text)) fail(`--key ${esc(path)} is a private key: give the public half (the .pub file); the private key stays where only you can read it`);
  const [type, blob] = text.trim().split(/\s+/);
  if (!KEY_TYPE.test(type ?? '') || !KEY_BLOB.test(blob ?? '')) fail(`--key ${esc(path)} is not an OpenSSH public key (a line such as "ssh-ed25519 AAAA... you@host")`);
  return { type, blob, file, given: path };
}

export const signersText = (email, key) => `${email} namespaces="noback" ${key.type} ${key.blob}\n`;
export const signerEmail = (root) => emailOf(identity(root));

// The private key next to a .pub file, as a person would type it, or a placeholder.
const privateOf = (path) => (path.endsWith('.pub') ? path.slice(0, -4) : '<your private key>');

// What init prints in mode signed: who signs, the two ways to sign, and where the key must live.
export function signedLines(email, keyPath) {
  const key = esc(privateOf(keyPath));
  return [
    `mode signed: a step back needs a record signed by a key listed in ${SIGNERS_FILE}; it lists ${esc(email)}, your git e-mail`,
    `sign a record: noback deviate <ratchet> --why "..." --sign --key ${key}`,
    `  or one already written: ssh-keygen -Y sign -f ${key} -n noback .noback/deviations/<record>.json`,
    'keep the private key where an agent cannot use it: not loaded in ssh-agent, or added with ssh-add -c so that each use asks you,',
    '  or on a hardware key that asks for a touch (ssh-keygen -t ed25519-sk -O verify-required); a passphrase alone does not help once the key is in an agent',
  ];
}

// The approval mode of noback.json at HEAD, or null when HEAD holds none (or there is no commit).
function modeAtHead(root) {
  const text = gitOrNull(root, ['show', `HEAD:${CONFIG_FILE}`]);
  if (text === null) return null;
  try {
    return JSON.parse(text)?.approval?.mode ?? null;
  } catch {
    return null;
  }
}

// NB-93: noback.json is there already. Before it is committed, or from mode record, the move to mode
// signed narrows who can accept a step back, and init makes it. From mode review or signed at HEAD it
// is a loosening of the judge: init refuses it and says what to do instead.
export function switchToSigned(root, key) {
  const head = modeAtHead(root);
  const line = signersText(signerEmail(root), key);
  if (head === 'review') {
    fail(`${CONFIG_FILE} is committed in mode review: the move to mode signed is a step back of the judge, so init does not make it. To make it, in a pull request: set "approval" to ${JSON.stringify(SIGNED_APPROVAL)}, write this line to ${SIGNERS_FILE}: ${line.trim()}, and add a record on the judge (noback deviate --judge --base <your main branch> --why "..."), which an approver who did not write the change approves`);
  }
  if (head === 'signed') {
    fail(`${CONFIG_FILE} is committed in mode signed: a key added to ${SIGNERS_FILE} is a step back of the judge, which only a key already listed accepts. To add it, in a pull request: write this line to ${SIGNERS_FILE}: ${line.trim()}, and sign a record on the judge with a listed key (noback deviate --judge --base <your main branch> --why "..." --sign --key <a listed key>)`);
  }
  if (existsSync(join(root, SIGNERS_FILE))) fail(`${SIGNERS_FILE} already exists, init will not overwrite it`);
  const config = JSON.parse(readFileSync(join(root, CONFIG_FILE), 'utf8'));
  const next = { ...config, approval: SIGNED_APPROVAL };
  validateConfig(next);
  writeAll(root, [[SIGNERS_FILE, line]]);
  writeFileSync(join(root, CONFIG_FILE), `${JSON.stringify(next, null, 2)}\n`);
  const from = head === 'record' ? 'from mode record, committed' : 'not committed yet';
  return [`moved ${CONFIG_FILE} to mode signed (${from}) and wrote ${SIGNERS_FILE}`, ...signedLines(signerEmail(root), key.given), `next: commit ${CONFIG_FILE} and ${SIGNERS_FILE}`];
}

// NB-94: whether the listing of `ssh-add -L` holds the key of a public key file: the same type and blob
// on one of its lines, whatever comment follows.
export function listsKey(listing, publicText) {
  const [type, blob] = String(publicText).trim().split(/\s+/);
  if (!type || !blob) return false;
  return String(listing).split(/\r?\n/).some((row) => {
    const [rowType, rowBlob] = row.trim().split(/\s+/);
    return rowType === type && rowBlob === blob;
  });
}

// NB-94: a key whose public half ssh-agent lists can sign for any process of this user. Whether the
// agent asks before each use (ssh-add -c) or the key asks for a touch cannot be read from outside, so
// the warning states the rule. Null when no agent is set or the key is not listed in it.
export function agentWarning(env, keyFile) {
  if (!env.SSH_AUTH_SOCK) return null;
  const pub = keyFile.endsWith('.pub') ? keyFile : `${keyFile}.pub`;
  let text;
  try {
    text = readFileSync(pub, 'utf8');
  } catch {
    return null;
  }
  const listed = spawnSync('ssh-add', ['-L'], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 });
  if (listed.status !== 0 || typeof listed.stdout !== 'string') return null;
  if (!listsKey(listed.stdout, text)) return null;
  return 'warning: this key is loaded in ssh-agent (SSH_AUTH_SOCK), so any process of this user, an agent included, can sign with it without its passphrase. That is safe only if it was added with ssh-add -c, which asks before each use, or is a hardware key that asks for a touch; otherwise remove it from the agent (ssh-add -d) and sign with the passphrase';
}
