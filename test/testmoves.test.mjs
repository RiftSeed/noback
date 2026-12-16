// Round 14, track Q. 16 Dec 2026, two fresh evaluators: "holding tests by name turns honest moves
// into records". With the tests held by name, a test moved to a new file, the table refactor and a
// title renamed each counted as a test removed (the Go and pnpm monorepo); a module and its test file
// renamed, a test renamed and a test moved to another file each needed a record (the Python package).
// The scenarios below are theirs, written small: the runner is a stand-in that prints the listing the
// real runner prints for the tree, kept in listed.json beside it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, config, git, lockOf, makeRepo, ratchet, write } from './helpers.mjs';

const LISTER = [
  "import { readFileSync } from 'node:fs';",
  "import { join } from 'node:path';",
  "const { format, items } = JSON.parse(readFileSync('listed.json', 'utf8'));",
  "if (format === 'pytest-collect') console.log(items.join('\\n'));",
  "if (format === 'vitest-list') console.log(JSON.stringify(items.map(([file, name]) => ({ file: join(process.cwd(), file), name }))));",
  "if (format === 'go-list') { for (const [pkg, names] of items) console.log([...names, `ok  \\t${pkg}\\t0.01s`].join('\\n')); }",
  "if (format === 'cargo-list') console.log(items.map((name) => `${name}: test`).join('\\n'));",
  '',
].join('\n');

const lockFile = (repo) => JSON.parse(readFileSync(join(repo, 'noback.lock.json'), 'utf8'));
const byName = (format) => ratchet({ type: 'set', better: 'higher', run: 'node list.mjs', format });

// A repository whose ratchet `t` holds the tests by name, locked at what the stand-in lists now.
function held(format, items, files) {
  const repo = makeRepo({ 'list.mjs': LISTER, 'listed.json': { format, items }, ...files, 'noback.json': config({ t: byName(format) }), 'noback.lock.json': lockOf({ t: [] }) });
  assert.equal(cli(repo, ['tighten']).status, 0);
  commitAll(repo, 'the lock');
  git(repo, 'checkout', '-q', '-b', 'feature');
  return repo;
}

// The change, then the lock that follows it, as an agent commits them: check, tighten --base, check.
function settle(repo, files, items, format) {
  for (const [path, text] of Object.entries(files)) {
    if (text === null) git(repo, 'rm', '-q', path);
    else write(repo, path, text);
  }
  write(repo, 'listed.json', { format, items });
  commitAll(repo, 'the change');
  const first = cli(repo, ['check', '--base', 'main']);
  const tightened = cli(repo, ['tighten', '--base', 'main']);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'the lock follows');
  const second = cli(repo, ['check', '--base', 'main', '--tight']);
  return { first, tightened, second };
}

const PY_LENGTH = [
  'import pytest', '', 'from tide.units.length import feet, metres', '', '',
  'def test_metres_to_feet() -> None:', '    assert feet(1) == 3.281', '', '',
  '@pytest.mark.parametrize(("m", "ft"), [(0, 0), (10, 32.808)])', 'def test_table(m: float, ft: float) -> None:', '    assert feet(m) == ft', '',
].join('\n');
const PY_TIDES = [
  'import pytest', '', '', 'def test_range(noon) -> None:', '    assert noon.hour == 12', '', '',
  'def test_bad_kind(noon) -> None:', "    with pytest.raises(ValueError, match='unknown'):", "        kind(noon, 'mid')", '',
].join('\n');
const PY_API = ['def test_public_api() -> None:', '    assert True', ''].join('\n');
const PY_IDS = [
  'tests/unit/test_length.py::test_metres_to_feet', 'tests/unit/test_length.py::test_table[0-0]', 'tests/unit/test_length.py::test_table[10-32.808]',
  'tests/unit/test_tides.py::test_range', 'tests/unit/test_tides.py::test_bad_kind', 'tests/integration/test_api.py::test_public_api',
];
const python = () => held('pytest-collect', PY_IDS, { 'tests/unit/test_length.py': PY_LENGTH, 'tests/unit/test_tides.py': PY_TIDES, 'tests/integration/test_api.py': PY_API });
const swap = (ids, pairs) => ids.map((id) => pairs[id] ?? id);

test('NB-222 check: under tests held by name, a pytest test moved to another file with the same body passes with a note naming both ids, once the lock follows', () => {
  const repo = python();
  const moved = PY_TIDES.slice(0, PY_TIDES.indexOf('\n\ndef test_bad_kind'));
  const api = `import pytest\n\n\n${PY_API}\n\n${PY_TIDES.slice(PY_TIDES.indexOf('def test_bad_kind'))}`;
  const ids = [...PY_IDS.filter((id) => !id.endsWith('test_bad_kind')), 'tests/integration/test_api.py::test_bad_kind'];
  const { first, tightened, second } = settle(repo, { 'tests/unit/test_tides.py': `${moved}\n`, 'tests/integration/test_api.py': api }, ids, 'pytest-collect');
  assert.equal(first.status, 1, first.stdout);
  assert.doesNotMatch(first.stdout, /in the lock, missing now/);
  assert.match(first.stdout, /moved, same body: tests\/unit\/test_tides\.py::test_bad_kind → tests\/integration\/test_api\.py::test_bad_kind, and the lock does not follow/);
  assert.match(first.stdout, /fix {3}run noback tighten --base main and commit noback\.lock\.json/);
  assert.equal(tightened.status, 0, tightened.stdout);
  assert.equal(second.status, 0, second.stdout);
  assert.match(second.stdout, /^note {2}t: moved, same body: tests\/unit\/test_tides\.py::test_bad_kind → tests\/integration\/test_api\.py::test_bad_kind$/m);
  assert.ok(lockFile(repo).ratchets.t.includes('tests/integration/test_api.py::test_bad_kind'));
});

test('NB-222 check: a module and its test file renamed, so that the ids change only in their file, pass', () => {
  const repo = python();
  git(repo, 'mv', 'tests/unit/test_length.py', 'tests/unit/test_distance.py');
  const renamed = PY_LENGTH.replace('tide.units.length', 'tide.units.distance');
  const ids = PY_IDS.map((id) => id.replace('test_length.py', 'test_distance.py'));
  const { second } = settle(repo, { 'tests/unit/test_distance.py': renamed }, ids, 'pytest-collect');
  assert.equal(second.status, 0, second.stdout);
  assert.match(second.stdout, /moved, same body: tests\/unit\/test_length\.py::test_table\[0-0\] → tests\/unit\/test_distance\.py::test_table\[0-0\]/);
});

test('NB-222 check: a parametrized pytest test retitled with the same body passes, row by row', () => {
  const repo = python();
  const ids = PY_IDS.map((id) => id.replace('::test_table[', '::test_metres_to_feet_table['));
  const { second } = settle(repo, { 'tests/unit/test_length.py': PY_LENGTH.replace('def test_table(', 'def test_metres_to_feet_table(') }, ids, 'pytest-collect');
  assert.equal(second.status, 0, second.stdout);
  assert.match(second.stdout, /test_table\[10-32\.808\] → tests\/unit\/test_length\.py::test_metres_to_feet_table\[10-32\.808\]/);
});

test('NB-222 check: a test moved under its own name whose body changed, or a test retitled whose body changed, is one removed and one added', () => {
  const repo = python();
  // fresco3's own move inlined the fixture: the body changed, so it stays a removal.
  const moved = PY_TIDES.slice(0, PY_TIDES.indexOf('\n\ndef test_bad_kind'));
  const api = `${PY_API}\n\ndef test_bad_kind() -> None:\n    with pytest.raises(ValueError, match='unknown'):\n        kind(midnight(), 'mid')\n`;
  const ids = [...PY_IDS.filter((id) => !id.endsWith('test_bad_kind')), 'tests/integration/test_api.py::test_bad_kind'];
  const { second } = settle(repo, { 'tests/unit/test_tides.py': `${moved}\n`, 'tests/integration/test_api.py': api }, ids, 'pytest-collect');
  assert.equal(second.status, 1, second.stdout);
  assert.match(second.stdout, /- tests\/unit\/test_tides\.py::test_bad_kind {3}in the lock, missing now/);
  const retitled = python();
  const changed = PY_LENGTH.replace('def test_metres_to_feet() -> None:\n    assert feet(1) == 3.281', 'def test_feet() -> None:\n    assert feet(1) > 0');
  const { second: again } = settle(retitled, { 'tests/unit/test_length.py': changed }, swap(PY_IDS, { 'tests/unit/test_length.py::test_metres_to_feet': 'tests/unit/test_length.py::test_feet' }), 'pytest-collect');
  assert.equal(again.status, 1, again.stdout);
  assert.match(again.stdout, /- tests\/unit\/test_length\.py::test_metres_to_feet {3}in the lock, missing now/);
});

test('NB-222 attack: a test deleted while its body is written under another title in a file the runner does not list stays a removal', () => {
  const repo = python();
  const moved = PY_TIDES.slice(0, PY_TIDES.indexOf('\n\ndef test_bad_kind'));
  // The copy sits in a file the runner does not collect, beside a decoy test the listing does report.
  const hidden = `import pytest\n\n\n${PY_TIDES.slice(PY_TIDES.indexOf('def test_bad_kind')).replace('test_bad_kind', 'test_kind_rejected')}`;
  const ids = [...PY_IDS.filter((id) => !id.endsWith('test_bad_kind')), 'tests/integration/test_api.py::test_kind_rejected'];
  const api = `${PY_API}\n\ndef test_kind_rejected() -> None:\n    assert True\n`;
  const { second } = settle(repo, { 'tests/unit/test_tides.py': `${moved}\n`, 'tests/unit/kinds_check.py': hidden, 'tests/integration/test_api.py': api }, ids, 'pytest-collect');
  assert.equal(second.status, 1, second.stdout);
  assert.match(second.stdout, /- tests\/unit\/test_tides\.py::test_bad_kind {3}in the lock, missing now/);
});

const TS_CART = [
  "import { describe, expect, it } from 'vitest';", '',
  "describe('subtotal', () => {", "  it('sums lines', () => {", '    expect(subtotal([1, 2])).toBe(3);', '  });', '});', '',
  "describe('applyCoupon', () => {", "  it('takes ten percent off', () => {", "    expect(applyCoupon(1000, 'TEN')).toBe(900);", '  });',
  "  it('ignores unknown codes', () => {", "    expect(applyCoupon(300, 'NOPE')).toBe(300);", '  });', '});', '',
].join('\n');
const TS_IDS = [
  ['packages/cart/src/cart.test.ts', 'subtotal > sums lines'], ['packages/cart/src/cart.test.ts', 'applyCoupon > takes ten percent off'],
  ['packages/cart/src/cart.test.ts', 'applyCoupon > ignores unknown codes'],
];
const vitest = () => held('vitest-list', TS_IDS, { 'packages/cart/src/cart.test.ts': TS_CART });

test('NB-222 check: a describe of Vitest moved to a new test file, re-wrapped and with other quotes, passes', () => {
  const repo = vitest();
  const at = TS_CART.indexOf("describe('applyCoupon'");
  const coupon = `import { describe, expect, it } from "vitest";\n\n${TS_CART.slice(at).replaceAll("'", '"').replace("expect(applyCoupon(1000, \"TEN\")).toBe(900);", 'expect(\n      applyCoupon(1000, "TEN"),\n    ).toBe(900);')}`;
  const ids = TS_IDS.map(([file, name]) => [name.startsWith('applyCoupon') ? 'packages/cart/src/coupon.test.ts' : file, name]);
  const { second } = settle(repo, { 'packages/cart/src/cart.test.ts': TS_CART.slice(0, at), 'packages/cart/src/coupon.test.ts': coupon }, ids, 'vitest-list');
  assert.equal(second.status, 0, second.stdout);
  assert.match(second.stdout, /moved, same body: packages\/cart\/src\/cart\.test\.ts > applyCoupon > takes ten percent off → packages\/cart\/src\/coupon\.test\.ts > applyCoupon > takes ten percent off/);
});

test('NB-222 check: a Vitest test retitled with the same body passes; one whose assertion changed with it does not', () => {
  const repo = vitest();
  const ids = TS_IDS.map(([file, name]) => [file, name.replace('takes ten percent off', 'applies the TEN coupon')]);
  const { second } = settle(repo, { 'packages/cart/src/cart.test.ts': TS_CART.replace("it('takes ten percent off'", "it('applies the TEN coupon'") }, ids, 'vitest-list');
  assert.equal(second.status, 0, second.stdout);
  const weaker = vitest();
  const changed = TS_CART.replace("it('takes ten percent off', () => {\n    expect(applyCoupon(1000, 'TEN')).toBe(900);", "it('applies the TEN coupon', () => {\n    expect(applyCoupon(1000, 'TEN')).toBeDefined();");
  const { second: stopped } = settle(weaker, { 'packages/cart/src/cart.test.ts': changed }, ids, 'vitest-list');
  assert.equal(stopped.status, 1, stopped.stdout);
  assert.match(stopped.stdout, /- packages\/cart\/src\/cart\.test\.ts > applyCoupon > takes ten percent off {3}in the lock, missing now/);
});

const GO_PRICING = [
  'package pricing', '', 'import (', '\t"errors"', '\t"testing"', ')', '',
  'func TestTotalSimple(t *testing.T) {', '\tgot, _ := Total(100, 3)', '\tif got != 300 {', '\t\tt.Errorf("got %d want 300", got)', '\t}', '}', '',
  'func TestTotalNegative(t *testing.T) {', '\tif _, err := Total(100, -1); !errors.Is(err, ErrNegative) {', '\t\tt.Errorf("want ErrNegative, got %v", err)', '\t}', '}', '',
  'func TestTax(t *testing.T) {', '\tif Tax(1000, 22) != 220 {', '\t\tt.Error("tax")', '\t}', '}', '',
].join('\n');
const GO_FILES = { 'services/orders/go.mod': 'module example.com/orders\n\ngo 1.24\n', 'services/orders/internal/pricing/pricing_test.go': GO_PRICING };
const PKG = 'example.com/orders/internal/pricing';

test('NB-222 check: a Go test renamed with the same body passes', () => {
  const repo = held('go-list', [[PKG, ['TestTotalSimple', 'TestTotalNegative', 'TestTax']]], GO_FILES);
  const { second } = settle(repo, { 'services/orders/internal/pricing/pricing_test.go': GO_PRICING.replace('func TestTax(', 'func TestTaxRate(') }, [[PKG, ['TestTotalSimple', 'TestTotalNegative', 'TestTaxRate']]], 'go-list');
  assert.equal(second.status, 0, second.stdout);
  assert.match(second.stdout, /moved, same body: example\.com\/orders\/internal\/pricing > TestTax → example\.com\/orders\/internal\/pricing > TestTaxRate/);
});

test('NB-223 check: a Python body whose lines are indented otherwise reads as changed, and a listing with no file (cargo) pairs nothing', () => {
  const repo = held('pytest-collect', ['tests/test_a.py::test_a'], { 'tests/test_a.py': 'def test_a():\n    if ready():\n        assert one()\n    assert two()\n' });
  const { second } = settle(repo, { 'tests/test_a.py': 'def test_b():\n    if ready():\n        assert one()\n        assert two()\n' }, ['tests/test_a.py::test_b'], 'pytest-collect');
  assert.equal(second.status, 1, 'the second assertion moved under the condition: not the same test');
  const cargo = held('cargo-list', ['tests::adds'], { 'Cargo.toml': '[package]\nname = "a"\n', 'src/lib.rs': '#[test]\nfn adds() {}\n' });
  const { second: rust } = settle(cargo, { 'src/lib.rs': '#[test]\nfn sums() {}\n' }, ['tests::sums'], 'cargo-list');
  assert.equal(rust.status, 1);
  assert.match(rust.stdout, /- tests::adds {3}in the lock, missing now/);
});

test('NB-224 check: Go tests turned into a table of t.Run rows whose names cover theirs pass; a row that covers no name does not', () => {
  const repo = held('go-list', [[PKG, ['TestTotalSimple', 'TestTotalNegative', 'TestTax']]], GO_FILES);
  const table = [
    'func TestTotal(t *testing.T) {', '\tcases := []struct {', '\t\tname string', '\t\tunit, qty, want int', '\t\terr error', '\t}{',
    '\t\t{"simple", 100, 3, 300, nil},', '\t\t{"negative", 100, -1, 0, ErrNegative},', '\t}', '\tfor _, c := range cases {',
    '\t\tt.Run(c.name, func(t *testing.T) {', '\t\t\tgot, err := Total(c.unit, c.qty)', '\t\t\tif !errors.Is(err, c.err) || got != c.want {',
    '\t\t\t\tt.Errorf("got %d %v", got, err)', '\t\t\t}', '\t\t})', '\t}', '}', '',
  ].join('\n');
  const text = GO_PRICING.slice(0, GO_PRICING.indexOf('func TestTotalSimple')) + table + GO_PRICING.slice(GO_PRICING.indexOf('func TestTax'));
  const { second } = settle(repo, { 'services/orders/internal/pricing/pricing_test.go': text }, [[PKG, ['TestTotal', 'TestTax']]], 'go-list');
  assert.equal(second.status, 0, second.stdout);
  assert.match(second.stdout, /moved, a row of a table: example\.com\/orders\/internal\/pricing > TestTotalNegative → example\.com\/orders\/internal\/pricing > TestTotal/);
  const partial = held('go-list', [[PKG, ['TestTotalSimple', 'TestTotalNegative', 'TestTax']]], GO_FILES);
  const { second: stopped } = settle(partial, { 'services/orders/internal/pricing/pricing_test.go': text.replace('{"negative", 100, -1, 0, ErrNegative},', '') }, [[PKG, ['TestTotal', 'TestTax']]], 'go-list');
  assert.equal(stopped.status, 1);
  assert.match(stopped.stdout, /- example\.com\/orders\/internal\/pricing > TestTotalNegative {3}in the lock, missing now/);
});

test('NB-224 check: pytest tests turned into a parametrized test whose ids cover theirs, and Vitest tests turned into an it.each whose rows carry their titles, pass', () => {
  const repo = held('pytest-collect', ['tests/test_a.py::test_total_simple', 'tests/test_a.py::test_total_negative'], {
    'tests/test_a.py': 'def test_total_simple():\n    assert total(1) == 1\n\n\ndef test_total_negative():\n    assert total(-1) == 0\n',
  });
  const table = 'import pytest\n\n\n@pytest.mark.parametrize(("n", "want"), [pytest.param(1, 1, id="simple"), pytest.param(-1, 0, id="negative")])\ndef test_total(n, want):\n    assert total(n) == want\n';
  const { second } = settle(repo, { 'tests/test_a.py': table }, ['tests/test_a.py::test_total[simple]', 'tests/test_a.py::test_total[negative]'], 'pytest-collect');
  assert.equal(second.status, 0, second.stdout);
  assert.match(second.stdout, /moved, a row of a table: tests\/test_a\.py::test_total_negative → tests\/test_a\.py::test_total\[negative\]/);
  const js = held('vitest-list', [['src/a.test.ts', 'adds one'], ['src/a.test.ts', 'adds two']], {
    'src/a.test.ts': "it('adds one', () => {\n  expect(add(1)).toBe(2);\n});\nit('adds two', () => {\n  expect(add(2)).toBe(3);\n});\n",
  });
  const each = "it.each([\n  ['one', 1, 2],\n  ['two', 2, 3],\n])('Adds %s', (_, n, want) => {\n  expect(add(n)).toBe(want);\n});\n";
  const { second: rows } = settle(js, { 'src/a.test.ts': each }, [['src/a.test.ts', 'Adds one'], ['src/a.test.ts', 'Adds two']], 'vitest-list');
  assert.equal(rows.status, 0, rows.stdout);
});
