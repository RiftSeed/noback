import test from 'node:test';
import assert from 'node:assert/strict';
import { validateConfig } from '../src/config.mjs';

const base = () => ({
  version: 1,
  wires: { w: { type: 'number', better: 'lower', run: 'echo 1', why: 'because' } },
});
const withWire = (patch) => {
  const cfg = base();
  return { ...cfg, wires: { w: { ...cfg.wires.w, ...patch } } };
};

test('SW-08 a wire has exactly one of run or match: both is an error', () => {
  const both = withWire({ match: { pattern: 'x', in: ['src/**'] } });
  assert.throws(() => validateConfig(both), /exactly one of run or match/);
});

test('SW-08 a wire has exactly one of run or match: neither is an error', () => {
  const cfg = base();
  delete cfg.wires.w.run;
  assert.throws(() => validateConfig(cfg), /exactly one of run or match/);
});

test('SW-08 a wire has exactly one of run or match: either alone is valid', () => {
  assert.ok(validateConfig(base()));
  const viaMatch = withWire({ run: undefined, match: { pattern: 'x', in: ['src/**'] } });
  assert.ok(validateConfig(JSON.parse(JSON.stringify(viaMatch))));
});

test('SW-10 strict: an unknown field at any level is an error', () => {
  assert.throws(() => validateConfig({ ...base(), extra: 1 }), /unknown field "extra"/);
  assert.throws(() => validateConfig(withWire({ betterr: 'lower' })), /unknown field "betterr"/);
  const badMatch = withWire({ run: undefined, match: { pattern: 'x', in: ['a'], flags: 'i' } });
  assert.throws(() => validateConfig(JSON.parse(JSON.stringify(badMatch))), /unknown field "flags"/);
  assert.throws(
    () => validateConfig({ ...base(), approval: { mode: 'record', key: 'x' } }),
    /unknown field "key"/,
  );
});

test('SW-10 strict: a missing why is an error', () => {
  const cfg = base();
  delete cfg.wires.w.why;
  assert.throws(() => validateConfig(cfg), /why/);
  assert.throws(() => validateConfig(withWire({ why: '   ' })), /why/);
});

test('SW-10 strict: an unknown type, better or mode is an error', () => {
  assert.throws(() => validateConfig(withWire({ type: 'numbr' })), /type/);
  assert.throws(() => validateConfig(withWire({ better: 'lowerr' })), /better/);
  assert.throws(() => validateConfig({ ...base(), approval: { mode: 'recrd' } }), /mode/);
});

test('SW-10 strict: signed mode needs signers and record mode forbids them', () => {
  assert.throws(() => validateConfig({ ...base(), approval: { mode: 'signed' } }), /signers/);
  assert.throws(() => validateConfig({ ...base(), approval: { mode: 'record', signers: 'x' } }), /signers/);
  assert.ok(validateConfig({ ...base(), approval: { mode: 'signed', signers: 'allowed_signers' } }));
});
