import test from 'node:test';
import assert from 'node:assert/strict';
import { validateConfig } from '../src/config.mjs';

const base = () => ({
  version: 1,
  ratchets: { w: { type: 'number', better: 'lower', run: 'echo 1', why: 'because' } },
});
const withRatchet = (patch) => {
  const cfg = base();
  return { ...cfg, ratchets: { w: { ...cfg.ratchets.w, ...patch } } };
};

test('NB-08 a ratchet has exactly one of run or match: both is an error', () => {
  const both = withRatchet({ match: { pattern: 'x', in: ['src/**'] } });
  assert.throws(() => validateConfig(both), /exactly one of run or match/);
});

test('NB-08 a ratchet has exactly one of run or match: neither is an error', () => {
  const cfg = base();
  delete cfg.ratchets.w.run;
  assert.throws(() => validateConfig(cfg), /exactly one of run or match/);
});

test('NB-08 a ratchet has exactly one of run or match: either alone is valid', () => {
  assert.ok(validateConfig(base()));
  const viaMatch = withRatchet({ run: undefined, match: { pattern: 'x', in: ['src/**'] } });
  assert.ok(validateConfig(JSON.parse(JSON.stringify(viaMatch))));
});

test('NB-10 strict: an unknown field at any level is an error', () => {
  assert.throws(() => validateConfig({ ...base(), extra: 1 }), /unknown field "extra"/);
  assert.throws(() => validateConfig(withRatchet({ betterr: 'lower' })), /unknown field "betterr"/);
  const badMatch = withRatchet({ run: undefined, match: { pattern: 'x', in: ['a'], flags: 'i' } });
  assert.throws(() => validateConfig(JSON.parse(JSON.stringify(badMatch))), /unknown field "flags"/);
  assert.throws(
    () => validateConfig({ ...base(), approval: { mode: 'record', key: 'x' } }),
    /unknown field "key"/,
  );
});

test('NB-10 strict: a missing why is an error', () => {
  const cfg = base();
  delete cfg.ratchets.w.why;
  assert.throws(() => validateConfig(cfg), /why/);
  assert.throws(() => validateConfig(withRatchet({ why: '   ' })), /why/);
});

test('NB-10 strict: an unknown type, better or mode is an error', () => {
  assert.throws(() => validateConfig(withRatchet({ type: 'numbr' })), /type/);
  assert.throws(() => validateConfig(withRatchet({ better: 'lowerr' })), /better/);
  assert.throws(() => validateConfig({ ...base(), approval: { mode: 'recrd' } }), /mode/);
});

test('NB-10 strict: signed mode needs signers and record mode forbids them', () => {
  assert.throws(() => validateConfig({ ...base(), approval: { mode: 'signed' } }), /signers/);
  assert.throws(() => validateConfig({ ...base(), approval: { mode: 'record', signers: 'x' } }), /signers/);
  assert.ok(validateConfig({ ...base(), approval: { mode: 'signed', signers: 'allowed_signers' } }));
});
