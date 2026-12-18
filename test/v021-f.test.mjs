// 18 Dec 2026, found by the 0.2.1 fresh-eyes attack: ways around the starter patterns of tests and
// suppressions, and a test tool pointed elsewhere by the yarn patch protocol. NB-512 to NB-521.
import test from 'node:test';
import assert from 'node:assert/strict';
import { starterConfig } from '../src/starter.mjs';
import { overridesChange, toolOverrides } from '../src/overrides.mjs';

const CONFIG = starterConfig(['**/*.test.ts', '**/*_test.go'], { typescript: true, python: true });
const matches = (source, text) => (text.match(new RegExp(source, 'gm')) ?? []).length;
const skipped = (text) => matches(CONFIG.ratchets['skipped-tests'].match.pattern, text);
const skippedNarrow = (text) => matches(CONFIG.ratchets['skipped-tests'].match.narrow, text);
const suppressed = (text) => matches(CONFIG.ratchets.suppressions.match.pattern, text);
const suppressedNarrow = (text) => matches(CONFIG.ratchets.suppressions.match.narrow, text);
const lines = (...rows) => `${rows.join('\n')}\n`;

test('NB-512 starter: t.todo() in a node:test test counts as a skip, as t.skip() does', () => {
  assert.equal(skipped(lines("test('x', (t) => {", '  t.todo()', '})')), 1);
  assert.equal(skipped(lines("test('x', (t) => {", "  t.todo('later')", '})')), 1);
  assert.equal(skipped(lines("it('x', (ctx) => {", '  ctx.todo();', '})')), 1);
  assert.equal(skipped(lines('const t = tasks.todo(3)')), 0);
});

test('NB-513 starter: the context of a test under another name, skipped or marked todo, counts', () => {
  assert.equal(skipped(lines("test('x', (testContext) => {", '  testContext.skip()', '})')), 1);
  assert.equal(skipped(lines("test('x', async (runner) => {", '  await go()', "  runner.todo('later')", '})')), 1);
  assert.equal(skipped(lines("it('x', function (tc, done) {", '  tc.skip("no")', '})')), 1);
  assert.equal(skipped(lines("test('x', (testContext) => {", '  testContext.diagnostic("fine")', '})')), 0);
  assert.equal(skipped(lines('const pager = open()', 'pager.skip()')), 0);
  assert.equal(skipped(lines("test('x', (t) => {", '  t.skip()', '})')), 1);
});

test('NB-514 starter: a retry set over several lines or in an options object kept in a variable counts', () => {
  assert.equal(skipped(lines('vi.setConfig({', '  retry: 10,', '})')), 1);
  assert.equal(skipped(lines('test.describe.configure({', "  mode: 'parallel',", '  retries: 4,', '})')), 1);
  assert.equal(skipped(lines('const opts = { retry: 10 }', "test('x', opts, () => {})")), 1);
  assert.equal(skipped(lines('const opts = { retries: 5 };', '', "it('x', opts, async () => {})")), 1);
  assert.equal(skipped(lines('vi.setConfig({', '  retry: 0,', '})')), 0);
  assert.equal(skipped(lines('const opts = { retry: 0 }', "test('x', opts, () => {})")), 0);
  assert.equal(skipped(lines('const client = { retry: 5 }', 'send(client)')), 0);
});

// The 0.2.1 replay on ky, 18 Dec 2026: `test(\`... ${retry}\`, async t => {` stopped a change that retries no test.
test('NB-521 starter: a template interpolation in the name of a test is not its options; an options object still is', () => {
  assert.equal(skipped(lines('test(`custom fetch with retry ${retry}`, async t => {', '  await ky.post(url, { retry })', '})')), 0);
  assert.equal(skipped(lines("test('x', { retry }, async () => {})")), 1);
  assert.equal(skipped(lines('test(`x ${n}`, { retry: 2 }, async () => {})')), 1);
});

test('NB-515 starter: a Go skip through a handle of another name, SkipNow or Skipf counts, a platform guard still does not', () => {
  assert.equal(skipped(lines('func need(tb testing.TB) {', '\ttb.Skip("no")', '}')), 1);
  assert.equal(skipped(lines('func BenchmarkX(b *testing.B) {', '\tb.Skip()', '}')), 1);
  assert.equal(skipped(lines('func helper(h testing.TB) {', '\th.SkipNow()', '}')), 1);
  assert.equal(skipped(lines('func helper(h testing.TB) {', '\th.Skipf("%s", x)', '}')), 1);
  assert.equal(skipped(lines('func TestX(t *testing.T) {', '\tf := t.SkipNow', '\tf()', '}')), 1);
  assert.equal(skipped(lines('func TestX(t *testing.T) {', '\tif runtime.GOOS == "windows" {', '\t\tt.Skipf("no %s", x)', '\t}', '}')), 0);
  assert.equal(skipped(lines('rows := list.Skip(5)', 'more := query.Skip(n)')), 0);
});

// The 0.2.1 replay on zap and logrus, 18 Dec 2026: `f != zap.Skip()` (a field of the logger) and `// no t.Skip on tinygo`
// stopped changes that skip nothing.
test('NB-519 starter: `zap.Skip()` and a Go skip named in a comment are not skips; a handle after a string with // still is', () => {
  assert.equal(skipped(lines('if f != zap.Skip() {', '}')), 0);
  assert.equal(skipped(lines('	t.Log("SKIP: no runtime.Caller") // no t.Skip on tinygo')), 0);
  assert.equal(skipped(lines('	// see h.SkipNow for why')), 0);
  assert.equal(skipped(lines('	u := "a//b"; f := t.SkipNow', '	f()')), 1);
  assert.equal(skipped(lines('func helper(h testing.TB) {', '	h.Skip("no")', '}')), 1);
});

test('NB-516 starter: `# noqa : E501` is a bare noqa, as flake8 reads it, and `# noqa: E501` stays narrow', () => {
  assert.equal(suppressed('x = 1  # noqa : E501\n'), 1);
  assert.equal(suppressedNarrow('x = 1  # noqa : E501\n'), 0);
  assert.equal(suppressedNarrow('x = 1  # noqa: E501\n'), 1);
  assert.equal(suppressedNarrow('x = 1  # noqa:E501\n'), 1);
  assert.equal(suppressedNarrow('x = 1  # noqa:  E501\n'), 0);
});

test('NB-517 starter: a trailing `# pylint: disable=rule` has the scope of a disable-next, so it is narrow; an own-line one is not', () => {
  assert.equal(suppressedNarrow('x = y.z  # pylint: disable=no-member\n'), 1);
  assert.equal(suppressedNarrow('# pylint: disable=no-member\nx = y.z\n'), 0);
  assert.equal(suppressedNarrow('x = y.z  # pylint: disable=all\n'), 0);
  assert.equal(suppressed('x = y.z  # pylint: disable=no-member\n'), 1);
});

test('NB-518 overrides: a test tool pointed at the yarn patch protocol is code of the change', () => {
  const data = (spec) => ({ devDependencies: { vitest: spec } });
  const was = toolOverrides(data('^3.2.0'));
  assert.equal(was, null);
  const now = toolOverrides(data('patch:vitest@3.2.0#./p.patch'));
  const verdict = overridesChange(was, now);
  assert.equal(verdict.loosened.length, 1, JSON.stringify(verdict));
  assert.equal(overridesChange(null, toolOverrides(data('^3.3.0'))).loosened.length, 0);
});
