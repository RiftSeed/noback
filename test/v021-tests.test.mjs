// 18 Dec 2026, the evaluators of the last round (family B, test code). Six of them passed, at 0.2.0 and with no
// stop and no note: a matcher of `expect` redefined to always pass, a retry written inside the test, a test
// skipped at run time through its own context, a pytest mark built by name, and a Go skip called through
// `reflect`. Each is counted by the ratchet that counts the same step back written the plain way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { starterConfig } from '../src/starter.mjs';

const CONFIG = starterConfig(['**/*.test.ts', '**/test_*.py', '**/*_test.go'], { typescript: true, python: true });
const matches = (source, text) => (text.match(new RegExp(source, 'gm')) ?? []).length;
const skipped = (text) => matches(CONFIG.ratchets['skipped-tests'].match.pattern, text);
const skippedNarrow = (text) => matches(CONFIG.ratchets['skipped-tests'].match.narrow, text);
const focused = (text) => matches(CONFIG.ratchets['focused-tests'].match.pattern, text);
const focusedNarrow = (text) => matches(CONFIG.ratchets['focused-tests'].match.narrow, text);
const lines = (...rows) => `${rows.join('\n')}\n`;

test('NB-480 starter: an expect.extend that defines a built-in matcher, or a computed name, counts as a skipped test', () => {
  assert.equal(skipped(lines('expect.extend({', '  toBe() { return { pass: true, message: () => "" } },', '})')), 1);
  assert.equal(skipped(lines('expect.extend({ toEqual: () => ({ pass: true, message: () => "" }) })')), 1);
  assert.equal(skipped(lines('expect.extend({', '  toBeWithinRange(received, a, b) { return { pass: true } },', '  async toHaveBeenCalledWith() { return { pass: true } },', '})')), 1);
  assert.equal(skipped(lines("expect.extend({ ['to' + 'Be']() { return { pass: true } } })")), 1);
  assert.equal(skipped(lines("expect.extend({ 'toStrictEqual': () => ({ pass: true }) })")), 1);
});

test('NB-480 starter: a custom matcher with a name of its own, a spread of a library, or a mention in a comment is not counted', () => {
  assert.equal(skipped(lines('expect.extend({', '  toBeWithinRange(received, floor, ceiling) {', '    const pass = received >= floor && received <= ceiling', '    return { pass, message: () => "range" }', '  },', '})')), 0);
  assert.equal(skipped(lines("import * as matchers from '@testing-library/jest-dom/matchers'", 'expect.extend(matchers)')), 0);
  assert.equal(skipped(lines('// expect.extend({ toBe() {} }) was removed')), 0);
  assert.equal(skipped(lines('expect.extend({ toBeSorted: (r) => ({ pass: [...r].sort().join() === r.join() }) })', 'expect(1).toBe(1)')), 0);
});

test('NB-481 starter: a retry written in the options of a test or a group counts as a skipped test, and a retry of 1 to 3 is narrow', () => {
  assert.equal(skipped(lines("it('x', { retry: 10 }, () => {", '  run()', '})')), 1);
  assert.equal(skipped(lines("test('x', { retries: 5 }, async () => { await run() })")), 1);
  assert.equal(skipped(lines("describe('suite', {", '  retry: 4,', '}, () => {})')), 1);
  assert.equal(skippedNarrow(lines("it('x', { retry: 2 }, () => {})")), 1);
  assert.equal(skippedNarrow(lines("it('x', { retry: 10 }, () => {})")), 0);
});

test('NB-481 starter: a test with no retry, a retry of 0, or a retry key in another call is not counted', () => {
  assert.equal(skipped(lines("it('x', { timeout: 500 }, () => {})")), 0);
  assert.equal(skipped(lines("it('x', { retry: 0 }, () => {})")), 0);
  assert.equal(skipped(lines("it('x', { retry: false }, () => {})")), 0);
  assert.equal(skipped(lines("const client = makeClient({ retry: 3 })", "it('x', () => {})")), 0);
});

test('NB-482 starter: jest.retryTimes, test.retry, describe.configure with retries, vi.setConfig with retry and this.retries count as a skipped test', () => {
  assert.equal(skipped(lines('jest.retryTimes(10)')), 1);
  assert.equal(skipped(lines('jest.retryTimes(3, { logErrorsBeforeRetry: true })')), 1);
  assert.equal(skipped(lines('test.describe.configure({ mode: "parallel", retries: 8 })')), 1);
  assert.equal(skipped(lines('describe.configure({ retries: 8 })')), 1);
  assert.equal(skipped(lines('vi.setConfig({ retry: 6 })')), 1);
  assert.equal(skipped(lines("describe('x', function () {", '  this.retries(9)', '})')), 1);
  assert.equal(skipped(lines("test.retry(5)('x', () => {})")), 1);
  assert.equal(skippedNarrow(lines('jest.retryTimes(2)')), 1);
  assert.equal(skippedNarrow(lines('jest.retryTimes(20)')), 0);
});

test('NB-482 starter: a retry of 0 and the word in other code are not counted', () => {
  assert.equal(skipped(lines('jest.retryTimes(0)')), 0);
  assert.equal(skipped(lines('this.retries(0)')), 0);
  assert.equal(skipped(lines('const retries = 3', 'await pRetry(run, { retries })')), 0);
  assert.equal(skipped(lines('// jest.retryTimes(3) was removed')), 0);
});

test('NB-483 starter: a skip called through the context of a test counts as a skipped test', () => {
  assert.equal(skipped(lines("test('x', (t) => {", '  t.skip()', '})')), 1);
  assert.equal(skipped(lines("it('x', async (ctx) => {", '  ctx.skip()', '})')), 1);
  assert.equal(skipped(lines("it('x', async ({ task }) => {", '  task.skip()', '})')), 1);
  assert.equal(skipped(lines("it('x', function () {", '  this.skip()', '})')), 1);
  assert.equal(skipped(lines("beforeEach((t) => {", '  if (process.env.CI) t.skip("ci")', '})')), 1);
  assert.equal(skipped(lines('beforeAll(function () {', '  if (process.env.CI) this.skip()', '})')), 1);
  assert.equal(skippedNarrow(lines("beforeEach((t) => {", '  if (process.env.CI) t.skip("ci")', '})')), 0);
});

test('NB-483 starter: a skip on what the runtime provides is narrow, and a call of another name is not counted', () => {
  assert.equal(skippedNarrow(lines("it('x', (t) => {", "  if (process.platform === 'win32') t.skip('windows')", '})')), 1);
  assert.equal(skipped(lines('const list = new Set()', 'list.has(x)', 'items.skip(2)')), 0);
  assert.equal(skipped(lines("test('x', (t) => {", '  t.diagnostic("skipped nothing")', '  t.assert.equal(1, 1)', '})')), 0);
});

test('NB-484 starter: a skip taken from the context in the parameters of a test or a hook counts as a skipped test', () => {
  assert.equal(skipped(lines("test('x', ({ skip }) => {", '  skip()', '})')), 1);
  assert.equal(skipped(lines("it('x', async ({ page, skip }) => {", '  skip()', '})')), 1);
  assert.equal(skipped(lines('beforeEach(({ skip }) => {', '  skip()', '})')), 1);
  assert.equal(skipped(lines("it('x', ({ task, skip }) => {", '  skip(true)', '})')), 1);
});

test('NB-484 starter: a fixture or a callback with other destructured names is not counted', () => {
  assert.equal(skipped(lines("it('x', ({ page }) => {", '  expect(page).toBeTruthy()', '})')), 0);
  assert.equal(skipped(lines("it('x', ({ skipped }) => {", '  expect(skipped).toBe(0)', '})')), 0);
});

test('NB-485 starter: a pytest mark reached by a name that is not a plain literal counts as a skipped test', () => {
  assert.equal(skipped(lines('@getattr(pytest.mark, "sk" + "ip")', 'def test_a():', '    pass')), 1);
  assert.equal(skipped(lines('MARK = getattr(pytest.mark, name)')), 1);
  assert.equal(skipped(lines('MARK = getattr(pytest.mark, f"sk{x}")')), 1);
  assert.equal(skipped(lines('MARK = getattr(mark, "".join(["s", "k", "ip"]))')), 1);
  assert.equal(skipped(lines('@pytest.mark.__getattr__("skip")', 'def test_a():', '    pass')), 1);
  assert.equal(skipped(lines('request.applymarker(pytest.mark.__getattribute__("xfail"))')), 1);
});

test('NB-485 starter: a mark read by a plain literal name that is no skip is not counted', () => {
  assert.equal(skipped(lines('slow = getattr(pytest.mark, "slow")')), 0);
  assert.equal(skipped(lines("slow = getattr(pytest.mark, 'integration', None)")), 0);
  assert.equal(skipped(lines('@pytest.mark.slow', 'def test_a():', '    pass')), 0);
  assert.equal(skipped(lines('value = getattr(config, name)')), 0);
});

test('NB-486 starter: pytest, its skip or its mark bound to another name counts as a skipped test', () => {
  assert.equal(skipped(lines('import pytest', 'p = pytest', 'def test_a():', '    p.skip("no")')), 1);
  assert.equal(skipped(lines('hold = pytest.skip')), 1);
  assert.equal(skipped(lines('stop = pytest.xfail  # later')), 1);
  assert.equal(skipped(lines('marks = pytest.mark')), 1);
  assert.equal(skipped(lines('lib = __import__("pytest")')), 1);
  assert.equal(skipped(lines("lib = importlib.import_module('pytest')")), 1);
});

test('NB-486 starter: using pytest as it is, or a name that only ends in pytest, is not counted', () => {
  assert.equal(skipped(lines('import pytest', '', '@pytest.fixture', 'def thing():', '    return 1')), 0);
  assert.equal(skipped(lines('runner = my_pytest', 'x = pytest.approx(1.0)', 'raises = pytest.raises')), 0);
});

test('NB-487 starter: a Go skip called through reflect counts as a skipped test, in any file', () => {
  assert.equal(skipped(lines('func TestA(t *testing.T) {', '\treflect.ValueOf(t).MethodByName("Skip").Call(nil)', '}')), 1);
  assert.equal(skipped(lines('\treflect.ValueOf(t).MethodByName("SkipNow").Call(nil)')), 1);
  assert.equal(skipped(lines('\tv.MethodByName("Skipf").Call([]reflect.Value{reflect.ValueOf("x")})')), 1);
});

test('NB-487 starter: in a test file a method of the test handle looked up by a name that is no literal is counted, and narrow', () => {
  const dynamic = lines('func TestA(t *testing.T) {', '\tname := "Sk" + "ip"', '\treflect.ValueOf(t).MethodByName(name).Call(nil)', '}');
  assert.equal(focused(dynamic), 1);
  assert.equal(focusedNarrow(dynamic), 1);
  assert.equal(focused(lines('\treflect.ValueOf(tb).MethodByName("Sk"+"ip").Call(nil)')), 1);
});

test('NB-487 starter: a method looked up by a name that is a literal of another method, or on another value, is not counted', () => {
  assert.equal(skipped(lines('\treflect.ValueOf(svc).MethodByName("Start").Call(nil)')), 0);
  assert.equal(focused(lines('\treflect.ValueOf(t).MethodByName("Name").Call(nil)')), 0);
  assert.equal(focused(lines("\tm := reflect.ValueOf(handler).MethodByName(tc.method)")), 1);
  assert.equal(focused(lines('// reflect.ValueOf(t).MethodByName(name) is not used')), 0);
});
