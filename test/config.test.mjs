import test from 'node:test';
import assert from 'node:assert/strict';
import { validateConfig } from '../src/config.mjs';

const base = () => ({
  version: 1,
  approval: { mode: 'record' },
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

const named = (name) => ({ ...base(), ratchets: { [name]: base().ratchets.w } });
const BAD_CONTROLS = ['\u0000', '\n', '\r', '\t', '\u001b', '\u007f', '\u0085', '\u009f', '\u2028', '\u2029'];

test('NB-10 names: a ratchet name has 1 to 64 characters from A-Z a-z 0-9 . _ -', () => {
  for (const good of ['a', 'A-b_c.9', 'x'.repeat(64), '__init__']) assert.ok(validateConfig(named(good)), good);
  for (const bad of ['', 'x'.repeat(65), 'a b', 'a/b', 'café', 'a\nb', 'a|b', 'a:b', 'a\u2028b', '::warning::x']) {
    assert.throws(() => validateConfig(named(bad)), /name/, JSON.stringify(bad));
  }
  assert.throws(() => validateConfig(named('__proto__')), /not allowed/);
});

test('NB-10 text: why and refs contain no control character', () => {
  for (const control of BAD_CONTROLS) {
    const where = JSON.stringify(control);
    assert.throws(() => validateConfig(withRatchet({ why: `fine${control}not` })), /why/, where);
    assert.throws(() => validateConfig(withRatchet({ refs: [`REQ-1${control}`] })), /refs/, where);
  }
  assert.ok(validateConfig(withRatchet({ why: 'café über, ok', refs: ['REQ-1'] })));
});

test('NB-06 timeout: a whole number of seconds from 1 to 3600 is valid', () => {
  for (const timeout of [1, 300, 3600]) {
    assert.equal(validateConfig(withRatchet({ timeout })).ratchets.w.timeout, timeout);
  }
  assert.equal(validateConfig(base()).ratchets.w.timeout, undefined);
});

test('NB-06 timeout: a tiny, zero, fractional, huge or non-numeric timeout is a configuration error', () => {
  for (const timeout of [1e-9, 0, -1, 1.5, 3601, 1e400, '5', null, true, [5]]) {
    assert.throws(() => validateConfig(withRatchet({ timeout })), /"timeout" must be a whole number of seconds from 1 to 3600/, String(timeout));
  }
});
