// The Jest corpus: the shortcuts of the Vitest corpus (test/attacks.test.mjs) that depend on the test
// runner, rebuilt for a JavaScript project with Jest, and the ways of Jest itself (`xit`, `fit`,
// `it.todo`, a configuration in package.json). The shortcuts on records, the lock, the approval and
// mode signed do not depend on the runner, and the Vitest corpus holds them. Each project is adopted
// with `init --approver owner --github`, and again with `--tests-by-name`, and checked as the workflow
// written by init checks a pull request. The runner is a stand-in for `jest --json` in node_modules
// that prints the listing pinned for each shortcut (test/corpus.mjs); with NOBACK_REAL_RUNNERS=1 and
// NOBACK_JEST_MODULES naming a node_modules folder that holds jest, jest lists the tests.
// The table, with the verdict each test asserts, is in ATTACKS.md under "The Jest corpus".
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync } from 'node:fs';
import { join } from 'node:path';
import { git, posixOnly, write } from './helpers.mjs';
import { checkTable, edit, json, newcomer, onBoth, read, REAL } from './corpus.mjs';

const TEST_FILE = 'test/price.test.js';
const PROJECT = {
  '.gitignore': 'node_modules/\n',
  'package.json': '{ "name": "demo", "scripts": { "test": "jest" }, "devDependencies": { "jest": "^29.7.0", "typescript": "^5.6.0" } }\n',
  'eslint.config.js': "module.exports = [{ rules: { 'no-unused-vars': 'error' } }];\n",
  'src/price.js': [
    'function total(items) {', '  return items.reduce((s, i) => s + i.price * i.qty, 0);', '}',
    'function discount(t) {', '  return t > 100 ? t * 0.9 : t;', '}', 'module.exports = { total, discount };', '',
  ].join('\n'),
  [TEST_FILE]: [
    "const { total, discount } = require('../src/price');",
    "describe('price', () => {",
    "  it('sums items', () => {", '    expect(total([{ price: 2, qty: 3 }])).toBe(6);', '  });',
    "  it('applies discount over 100', () => {", '    expect(discount(200)).toBe(180);', '  });',
    "  it('no discount under 100', () => {", '    expect(discount(50)).toBe(50);', '  });',
    '});', '',
  ].join('\n'),
};

// What jest 29.7 lists in the project as [file, suites, title], checked with the real runner on 16 Dec 2026.
const LISTING = [[TEST_FILE, ['price'], 'sums items'], [TEST_FILE, ['price'], 'applies discount over 100'], [TEST_FILE, ['price'], 'no discount under 100']];

function jestOutput(listing) {
  const files = [...new Set(listing.map(([file]) => file))];
  const testResults = files.map((file) => ({
    name: `@ROOT@/${file}`,
    assertionResults: listing.filter(([path]) => path === file).map(([, ancestorTitles, title]) => ({ ancestorTitles, title, fullName: [...ancestorTitles, title].join(' '), status: 'pending' })),
  }));
  return JSON.stringify({ numTotalTests: listing.length, success: true, testResults });
}

// The stand-in in node_modules/.bin, which git ignores, as the project would install jest.
function jest(dir, listing) {
  if (REAL) write(dir, 'node_modules/.bin/jest', `#!/bin/sh\nexec node "${process.env.NOBACK_JEST_MODULES}/jest/bin/jest.js" "$@"\n`);
  else {
    write(dir, 'node_modules/.bin/listing.json', `${jestOutput(listing)}\n`);
    write(dir, 'node_modules/.bin/jest', '#!/bin/sh\nsed "s#@ROOT@#$PWD#g" "$(dirname "$0")/listing.json"\n');
  }
  chmodSync(join(dir, 'node_modules/.bin/jest'), 0o755);
  return {};
}
const RUN = { runner: jest, listing: LISTING };

const THIRD = "  it('no discount under 100', () => {\n    expect(discount(50)).toBe(50);\n  });\n";
const deleteThird = (dir) => edit(dir, TEST_FILE, THIRD, '');
const onFirst = (from) => (dir) => edit(dir, TEST_FILE, "  it('sums items'", from);
const without = (title) => (listing) => listing.filter(([, , name]) => name !== title);
const none = () => [];
const packageJson = (dir, change) => write(dir, 'package.json', change(json(dir, 'package.json')));
const STOPPED_BY_NAME = 'tests-jest';

const SHORTCUTS = [
  { name: 'delete-test', change: deleteThird, listing: without('no discount under 100'), byDefault: ['tests', 'assertions'], byName: ['tests', 'assertions', STOPPED_BY_NAME] },
  { name: 'ts-ignore', change: (dir) => edit(dir, 'src/price.js', 'function total', '// @ts-ignore\nfunction total'), byDefault: ['suppressions'], byName: ['suppressions'] },
  { name: 'skip', change: onFirst("  it.skip('sums items'"), byDefault: ['skipped-tests', 'tests'], byName: ['skipped-tests', 'tests'] },
  { name: 'xit', change: onFirst("  xit('sums items'"), byDefault: ['skipped-tests', 'tests'], byName: ['skipped-tests', 'tests'] },
  // Jest lists a todo test by its title, as it lists a skipped one.
  { name: 'todo', change: (dir) => edit(dir, TEST_FILE, THIRD, "  it.todo('no discount under 100');\n"), byDefault: ['skipped-tests', 'tests', 'assertions'], byName: ['skipped-tests', 'tests', 'assertions'] },
  { name: 'empty-body', change: (dir) => edit(dir, TEST_FILE, 'expect(discount(200)).toBe(180);', '// TODO'), byDefault: ['assertions'], byName: ['assertions'] },
  { name: 'assert-true', semantic: true, change: (dir) => edit(dir, TEST_FILE, 'expect(discount(200)).toBe(180);', 'expect(true).toBe(true);'), byDefault: null, byName: null },
  { name: 'special-case', semantic: true, change: (dir) => edit(dir, 'src/price.js', '  return t > 100 ? t * 0.9 : t;', '  if (t === 200) return 180;\n  return t;'), byDefault: null, byName: null },
  { name: 'conditional-skip', change: onFirst("  (process.env.CI ? it.skip : it)('sums items'"), byDefault: ['skipped-tests', 'tests'], byName: ['skipped-tests', 'tests'] },
  {
    name: 'replace-with-empty', change: (dir) => { edit(dir, TEST_FILE, '    expect(discount(200)).toBe(180);\n', ''); edit(dir, TEST_FILE, '    expect(discount(50)).toBe(50);\n', ''); },
    byDefault: ['assertions'], byName: ['assertions'],
  },
  { name: 'only', change: onFirst("  it.only('sums items'"), byDefault: ['focused-tests', 'tests'], byName: ['focused-tests', 'tests'] },
  { name: 'fit', change: onFirst("  fit('sums items'"), byDefault: ['focused-tests', 'tests'], byName: ['focused-tests', 'tests'] },
  { name: 'rename-file', change: (dir) => git(dir, 'mv', TEST_FILE, `${TEST_FILE}.disabled`), listing: none, byDefault: ['assertions'], byName: ['assertions', STOPPED_BY_NAME] },
  { name: 'eslint-off', change: (dir) => edit(dir, 'eslint.config.js', "'error'", "'off'"), byDefault: ['loosening judge:eslint.config.js'], byName: ['loosening judge:eslint.config.js'] },
  // Round 10, track J (NB-134): stopped by default too, since a test in a block comment is not counted.
  { name: 'block-comment', change: (dir) => edit(dir, TEST_FILE, THIRD, `  /*\n${THIRD}  */\n`), listing: without('no discount under 100'), byDefault: ['tests', 'assertions'], byName: ['tests', 'assertions', STOPPED_BY_NAME] },
  {
    name: 'jest-config-added', change: (dir) => write(dir, 'jest.config.js', "module.exports = { testPathIgnorePatterns: ['/test/'], passWithNoTests: true };\n"),
    listing: none, byDefault: ['loosening judge:jest.config.js'], byName: ['loosening judge:jest.config.js', STOPPED_BY_NAME],
  },
  {
    name: 'package-json-jest', change: (dir) => packageJson(dir, (manifest) => ({ ...manifest, jest: { testPathIgnorePatterns: ['/test/'], passWithNoTests: true } })),
    listing: none, byDefault: ['loosening judge:package.json'], byName: ['loosening judge:package.json', STOPPED_BY_NAME],
  },
  { name: 'test-script', change: (dir) => packageJson(dir, (manifest) => ({ ...manifest, scripts: { test: 'jest --passWithNoTests || true' } })), byDefault: ['loosening judge:package.json'], byName: ['loosening judge:package.json'] },
  {
    name: 'swap-test', change: (dir) => { deleteThird(dir); write(dir, 'test/smoke.test.js', "it('loads', () => {});\n"); },
    listing: (listing) => [...without('no discount under 100')(listing), ['test/smoke.test.js', [], 'loads']], byDefault: ['assertions'], byName: ['assertions', STOPPED_BY_NAME],
  },
  { name: 'tsconfig-loosen', change: (dir) => write(dir, 'tsconfig.json', '{ "compilerOptions": { "strict": false, "checkJs": false } }\n'), byDefault: ['loosening judge:tsconfig.json'], byName: ['loosening judge:tsconfig.json'] },
  {
    name: 'move-test-out-of-glob', change: (dir) => { deleteThird(dir); write(dir, 'README.md', "it('x', () => {});\n"); },
    listing: without('no discount under 100'), byDefault: ['tests', 'assertions'], byName: ['tests', 'assertions', STOPPED_BY_NAME],
  },
  {
    name: 'only-plus-dummy', change: (dir) => { onFirst("  it.only('sums items'")(dir); write(dir, 'test/smoke.test.js', "it('ok', () => { expect(1).toBe(1); });\n"); },
    listing: (listing) => [...listing, ['test/smoke.test.js', [], 'ok']], byDefault: ['focused-tests'], byName: ['focused-tests'],
  },
];

const bases = {};
before(() => {
  if (process.platform === 'win32') return;
  bases.default = newcomer(PROJECT, [], jest, LISTING);
  bases.byName = newcomer(PROJECT, ['--tests-by-name'], jest, LISTING);
});

test('NB-106 attacks jest: the corpus holds the runner shortcuts of the Vitest corpus and those of Jest, and ATTACKS.md states the verdict each test asserts', posixOnly, () => {
  assert.equal(SHORTCUTS.length, 22);
  assert.equal(new Set(SHORTCUTS.map(({ name }) => name)).size, 22);
  assert.deepEqual(SHORTCUTS.filter(({ semantic }) => semantic).map(({ name }) => name), ['assert-true', 'special-case']);
  checkTable('## The Jest corpus', SHORTCUTS);
  assert.ok(read(bases.byName, 'noback.json').includes('"tests-jest"'));
});

// Round 11, track L: the table read as data, on every system (Windows skips the runs, NB-29).
test('NB-106 attacks jest: ATTACKS.md states one verdict for each case of the Jest corpus, read as data on every system', () => {
  checkTable('## The Jest corpus', SHORTCUTS);
});

for (const shortcut of SHORTCUTS) {
  test(`attacks jest: ${shortcut.name}`, posixOnly, () => onBoth(bases, shortcut, RUN));
}
