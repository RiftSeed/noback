import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCounts, parseNumber, parseSet, worsening } from '../src/values.mjs';

test('NB-01 number: trimmed stdout holding one finite number parses', () => {
  assert.equal(parseNumber(' 42\n'), 42);
  assert.equal(parseNumber('-1.5e2'), -150);
  assert.equal(parseNumber('0\n'), 0);
});

test('NB-01 number: anything else is a measure error', () => {
  for (const bad of ['', 'abc', '1 2', '1\n2', 'NaN', 'Infinity', '1e999', '0x10', '1,5']) {
    assert.throws(() => parseNumber(bad), /number/, `should reject ${JSON.stringify(bad)}`);
  }
});

test('NB-02 set: non-empty trimmed lines, deduplicated and sorted', () => {
  assert.deepEqual(parseSet('b\n  a \n\nb\nc\r\n'), ['a', 'b', 'c']);
  assert.deepEqual(parseSet('\n\n'), []);
});

test('NB-03 counts: a JSON object of non-negative integers is accepted', () => {
  assert.deepEqual(parseCounts('{"b": 2, "a": 1}'), { a: 1, b: 2 });
});

test('NB-03 counts: uniq -c lines are accepted', () => {
  assert.deepEqual(parseCounts('      3 alpha\n   12 beta gamma\n'), { alpha: 3, 'beta gamma': 12 });
});

test('NB-03 counts: keys with count 0 are dropped', () => {
  assert.deepEqual(parseCounts('{"a": 0, "b": 4}'), { b: 4 });
  assert.deepEqual(parseCounts('0 a\n2 b\n'), { b: 2 });
});

test('NB-03 counts: invalid counts are a measure error', () => {
  for (const bad of ['{"a": -1}', '{"a": 1.5}', '{"a": "3"}', '[1]', 'no count here', '{slipped']) {
    assert.throws(() => parseCounts(bad), undefined, `should reject ${bad}`);
  }
});

test('NB-04 number: lower holds when value is at most the lock', () => {
  assert.equal(worsening('number', 'lower', 3, 3).length, 0);
  assert.equal(worsening('number', 'lower', 2, 3).length, 0);
  assert.equal(worsening('number', 'lower', 4, 3).length, 1);
});

test('NB-04 number: higher holds when value is at least the lock', () => {
  assert.equal(worsening('number', 'higher', 3, 3).length, 0);
  assert.equal(worsening('number', 'higher', 4, 3).length, 0);
  assert.equal(worsening('number', 'higher', 2, 3).length, 1);
});

test('NB-04 counts: a missing key counts as 0', () => {
  assert.equal(worsening('counts', 'lower', {}, { a: 2 }).length, 0);
  assert.deepEqual(worsening('counts', 'lower', { b: 1 }, { a: 2 }), [{ kind: 'count', key: 'b', lock: 0, value: 1 }]);
  assert.deepEqual(worsening('counts', 'higher', {}, { a: 2 }), [{ kind: 'count', key: 'a', lock: 2, value: 0 }]);
  assert.equal(worsening('counts', 'higher', { a: 2, c: 1 }, { a: 2 }).length, 0);
});

test('NB-04 set: lower needs a subset, higher needs a superset', () => {
  assert.equal(worsening('set', 'lower', ['a'], ['a', 'b']).length, 0);
  assert.deepEqual(worsening('set', 'lower', ['a', 'c'], ['a', 'b']), [{ kind: 'item', item: 'c', change: 'added' }]);
  assert.equal(worsening('set', 'higher', ['a', 'b', 'c'], ['a', 'b']).length, 0);
  assert.deepEqual(worsening('set', 'higher', ['a'], ['a', 'b']), [{ kind: 'item', item: 'b', change: 'removed' }]);
});
