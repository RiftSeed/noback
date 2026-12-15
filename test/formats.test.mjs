import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseFormat } from '../src/formats.mjs';
import { ROOT, cli, commitAll, config, git, lockOf, makeRepo, ratchet, write } from './helpers.mjs';

// Captured from the real runners on 15 Dec 2026 (vitest 3.2.7, jest 29.7.0, pytest 9.2.0, go 1.24.7,
// cargo 1.97.0), with the absolute path of the project written as /repo.
const fixture = (name) => readFileSync(join(ROOT, 'test', 'fixtures', 'formats', name), 'utf8');

test('NB-48 formats: the output of each runner is read as the names of its tests, by file, without repeats', () => {
  assert.deepEqual(parseFormat('vitest-list', fixture('vitest-list.json'), '/repo'), [
    'src/nested/b.test.js > in nested', 'src/sum.test.js > sum > adds', 'src/sum.test.js > sum > edge > zero',
    'src/sum.test.js > sum > n 1', 'src/sum.test.js > sum > n 2', 'src/sum.test.js > top level',
  ]);
  assert.deepEqual(parseFormat('jest-json', fixture('jest-json.json'), '/repo'), [
    'src/nested/b.test.js > in nested', 'src/sum.test.js > sum > adds', 'src/sum.test.js > sum > edge > zero',
    'src/sum.test.js > sum > later', 'src/sum.test.js > sum > n 1', 'src/sum.test.js > sum > n 2',
    'src/sum.test.js > sum > skipped', 'src/sum.test.js > top level',
  ]);
  assert.deepEqual(parseFormat('pytest-collect', fixture('pytest-collect.txt'), '/repo'), [
    'tests/sub/test_b.py::test_b', 'tests/test_calc.py::TestCalc::test_x', 'tests/test_calc.py::test_add',
    'tests/test_calc.py::test_obj[o0]', 'tests/test_calc.py::test_param[1]', 'tests/test_calc.py::test_param[2]',
    'tests/test_calc.py::test_skipped',
  ]);
  assert.deepEqual(parseFormat('go-list', fixture('go-list.txt'), '/repo'), [
    'example.com/proj/calc > BenchmarkAdd', 'example.com/proj/calc > ExampleAdd', 'example.com/proj/calc > FuzzAdd',
    'example.com/proj/calc > TestAdd', 'example.com/proj/calc > TestZero', 'example.com/proj/util > TestAdd',
  ]);
  assert.deepEqual(parseFormat('cargo-list', fixture('cargo-list.txt'), '/repo'), ['integration', 'tests::adds', 'tests::deeper::zero', 'tests::ignored']);
});

test('NB-48 formats: paths come out relative to the repository and with forward slashes', () => {
  const windows = JSON.stringify([{ name: 'a', file: 'C:\\repo\\src\\a.test.ts' }, { name: 'b', file: 'c:/repo/src/b.test.ts' }, { name: 'c', file: './src/c.test.ts' }]);
  assert.deepEqual(parseFormat('vitest-list', windows, 'C:\\repo'), ['src/a.test.ts > a', 'src/b.test.ts > b', 'src/c.test.ts > c']);
  assert.deepEqual(parseFormat('vitest-list', fixture('vitest-list.json'), '/elsewhere', ['/repo']).length, 6, 'the real path of the root is accepted too');
  assert.throws(() => parseFormat('vitest-list', JSON.stringify([{ name: 'a', file: '/other/a.test.ts' }]), '/repo'), /format vitest-list: \/other\/a\.test\.ts is outside the repository/);
  assert.deepEqual(parseFormat('pytest-collect', 'tests\\test_a.py::test_x\n\n1 test collected\n', '/repo'), ['tests/test_a.py::test_x']);
});

test('NB-48 formats: a name that changes from run to run is an error', () => {
  assert.throws(() => parseFormat('pytest-collect', fixture('pytest-collect-address.txt'), '/repo'), /format pytest-collect: the test "tests\/test_ids\.py::test_obj\[<object object at 0x[0-9a-f]+>\]" has a name that changes from run to run \(a memory address\): give it a stable id/);
  assert.throws(() => parseFormat('vitest-list', JSON.stringify([{ name: 'fn 0xdeadbeef', file: '/repo/a.test.ts' }]), '/repo'), /changes from run to run/);
});

test('NB-48 formats: an output of another shape is an error that names the format', () => {
  const cases = [
    ['vitest-list', 'Error: no config\n', /format vitest-list: the output is not the JSON of "vitest list --json"/],
    ['vitest-list', '[{"name": 1, "file": "a"}]', /format vitest-list: each entry needs a "name" and a "file"/],
    ['jest-json', '{"testResults": [{"name": "/repo/a.test.js", "testExecError": {"message": "boom"}, "assertionResults": []}]}', /format jest-json: jest could not load a\.test\.js/],
    ['jest-json', '[]', /format jest-json: the output is not the JSON of "jest --json"/],
    ['go-list', 'TestA\n', /format go-list: "TestA" comes before any "ok" line of its package/],
    ['go-list', 'TestA\nFAIL\texample.com/x [build failed]\n', /format go-list: a package did not build: FAIL/],
    ['go-list', 'hello there\nok  \texample.com/x\t0.1s\n', /format go-list: "hello there" is not the name of a test/],
    ['cargo-list', 'src/lib.rs - doc (line 4): test\n', /format cargo-list: "src\/lib\.rs - doc \(line 4\)" is a doctest, named by its line: list with --tests/],
    ['pytest-collect', 'ERROR tests/test_a.py\n', /format pytest-collect: "ERROR tests\/test_a\.py" is not a test id/],
  ];
  for (const [format, text, message] of cases) assert.throws(() => parseFormat(format, text, '/repo'), message, `${format}: ${text}`);
});

const list = (repo, names) => JSON.stringify(names.map(([file, name]) => ({ name, file: join(repo, file) })));
const byName = (fields = {}) => ratchet({ type: 'set', better: 'higher', run: 'cat tests.json', format: 'vitest-list', ...fields });

test('NB-48 check: a set read with a format holds the tests by name, and a test removed exits 1 with its name', () => {
  const repo = makeRepo();
  write(repo, 'tests.json', list(repo, [['src/a.test.ts', 'adds'], ['src/a.test.ts', 'zero']]));
  write(repo, 'noback.json', config({ t: byName() }));
  write(repo, 'noback.lock.json', lockOf({ t: ['src/a.test.ts > adds', 'src/a.test.ts > zero'] }));
  commitAll(repo, 'start');
  git(repo, 'checkout', '-q', '-b', 'feature');
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 0);
  write(repo, 'tests.json', list(repo, [['src/a.test.ts', 'adds']]));
  commitAll(repo, 'a test gone');
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 1, stdout);
  assert.match(stdout, /✖ t\n {4}- src\/a\.test\.ts > zero/);
  write(repo, 'tests.json', '[{"name": "x 0x7f00aa11", "file": "a"}]');
  const odd = cli(repo, ['check', '--base', 'main']);
  assert.equal(odd.status, 2);
  assert.match(odd.stderr, /ratchet "t": format vitest-list: the test "a > x 0x7f00aa11" has a name that changes from run to run/);
});

test('NB-48 config: format is one of the five, on a set measured with run only', () => {
  const cases = [
    [byName({ format: 'mocha' }), /ratchet "t": "format" must be one of vitest-list, jest-json, pytest-collect, go-list, cargo-list/],
    [byName({ type: 'number' }), /ratchet "t": "format" is only valid on a set/],
    [ratchet({ type: 'set', better: 'higher', match: { pattern: 'x', in: ['**'] }, format: 'go-list' }), /ratchet "t": "format" is only valid with run|"match" yields counts or a number/],
  ];
  for (const [def, message] of cases) {
    const repo = makeRepo({ 'tests.json': '[]\n', 'noback.json': config({ t: def }), 'noback.lock.json': lockOf({ t: [] }) });
    const { status, stderr } = cli(repo, ['check']);
    assert.equal(status, 2, JSON.stringify(def));
    assert.match(stderr, message);
  }
});

test('NB-48 judge: a format added or changed is a loosening, and a record on the judge binds it', () => {
  const repo = makeRepo({ 'tests.txt': 'a\n', 'noback.json': config({ t: ratchet({ type: 'set', better: 'higher', run: 'cat tests.txt' }) }), 'noback.lock.json': lockOf({ t: ['a'] }) });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'tests.txt', '[{"name": "a", "file": "a"}]\n');
  write(repo, 'noback.json', config({ t: ratchet({ type: 'set', better: 'higher', run: 'cat tests.txt', format: 'vitest-list' }) }));
  commitAll(repo, 'by name');
  const loose = cli(repo, ['check', '--base', 'main']);
  assert.equal(loose.status, 1, loose.stdout);
  assert.match(loose.stdout, /ratchet "t" changed: format/);
  assert.equal(cli(repo, ['deviate', 't', '--why', 'the lock now holds names, not lines']).status, 0);
  assert.equal(cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'the tests are held by name from now on']).status, 0);
  commitAll(repo, 'on record');
  const covered = cli(repo, ['check', '--base', 'main']);
  assert.equal(covered.status, 0, covered.stdout);
  // The same names read with another format: only the digest of the record tells the two apart.
  write(repo, 'tests.txt', '{"testResults": [{"name": "a", "assertionResults": [{"ancestorTitles": [], "title": "a"}]}]}\n');
  write(repo, 'noback.json', config({ t: ratchet({ type: 'set', better: 'higher', run: 'cat tests.txt', format: 'jest-json' }) }));
  commitAll(repo, 'another format after the record');
  const after = cli(repo, ['check', '--base', 'main']);
  assert.equal(after.status, 1, 'the record bound the format it accepted');
  assert.match(after.stdout, /loosening not covered: ratchet-changed:t\n {2}ratchet "t" changed: format/);
});

test('NB-48 formats: a path printed through a link to the repository, as macOS prints /var for /private/var, is read as inside it', () => {
  const real = realpathSync(mkdtempSync(join(tmpdir(), 'nb-real-')));
  const link = join(realpathSync(mkdtempSync(join(tmpdir(), 'nb-link-'))), 'repo');
  symlinkSync(real, link);
  const out = JSON.stringify([{ name: 'adds', file: join(link, 'src', 'a.test.ts') }]);
  assert.deepEqual(parseFormat('vitest-list', out, real, [real]), ['src/a.test.ts > adds']);
  assert.throws(() => parseFormat('vitest-list', JSON.stringify([{ name: 'x', file: join(tmpdir(), 'elsewhere', 'b.test.ts') }]), real, [real]), /outside the repository/);
});
