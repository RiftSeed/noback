// Round 12, track M. 16 Dec 2026, replay of round 11: a test file was moved from one project of a
// Vitest configuration to another (out of `unit` by its exclude, into `unit-gc` by its include), and
// both projects run in the same CI step; the move stopped as a loosening of the configuration (NB-168).
import test from 'node:test';
import assert from 'node:assert/strict';
import { projectMove } from '../src/projects.mjs';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const CONFIG = [
  "import { defineConfig } from 'vitest/config'", '', 'export default defineConfig({', '  test: {', '    globals: true,', '    projects: [',
  '      {', '        extends: true,', '        test: {', "          name: 'unit',", '          exclude: [', "            '**/e2e/**',", "            'src/b.spec.ts',", '          ],', '        },', '      },',
  '      {', '        extends: true,', '        test: {', "          name: 'unit-gc',", "          pool: 'forks',", '          include: [', "            'src/b.spec.ts',", '          ],', '        },', '      },',
  '      {', '        extends: true,', '        test: {', "          name: 'browser',", '          include: [', "            'src/e2e/x.spec.ts',", '          ],', '        },', '      },',
  '    ],', '  },', '})', '',
].join('\n');
const moveA = (text) => text.replace("            'src/b.spec.ts',\n          ],\n        },\n      },\n      {\n        extends: true,\n        test: {\n          name: 'unit-gc'", "            'src/b.spec.ts',\n            'src/a.spec.ts',\n          ],\n        },\n      },\n      {\n        extends: true,\n        test: {\n          name: 'unit-gc'")
  .replace("          include: [\n            'src/b.spec.ts',", "          include: [\n            'src/a.spec.ts',\n            'src/b.spec.ts',");
const intoBrowser = (text) => text.replace("            'src/b.spec.ts',\n          ],\n        },\n      },\n      {\n        extends: true,\n        test: {\n          name: 'unit-gc'", "            'src/b.spec.ts',\n            'src/a.spec.ts',\n          ],\n        },\n      },\n      {\n        extends: true,\n        test: {\n          name: 'unit-gc'")
  .replace("          include: [\n            'src/e2e/x.spec.ts',", "          include: [\n            'src/a.spec.ts',\n            'src/e2e/x.spec.ts',");

test('NB-168 projects: a file taken out of one project by its exclude and into another by its include, both run by one vitest command, is a move', () => {
  assert.match(projectMove(CONFIG, moveA(CONFIG), ['vitest run --project unit*']), /src\/a\.spec\.ts moved from the project unit to unit-gc/);
  assert.match(projectMove(CONFIG, moveA(CONFIG), ['vitest run']), /moved from the project unit to unit-gc/);
  assert.equal(projectMove(CONFIG, intoBrowser(CONFIG), ['vitest run --project unit*', 'vitest run --project browser']), null, 'the projects run in different steps');
  assert.equal(projectMove(CONFIG, moveA(CONFIG), ['vitest run --project unit']), null, 'unit-gc not run');
  assert.equal(projectMove(CONFIG, moveA(CONFIG), []), null, 'no step runs vitest');
  const excludedOnly = CONFIG.replace("            'src/b.spec.ts',\n          ],\n        },\n      },\n      {\n        extends: true,\n        test: {\n          name: 'unit-gc'", "            'src/b.spec.ts',\n            'src/a.spec.ts',\n          ],\n        },\n      },\n      {\n        extends: true,\n        test: {\n          name: 'unit-gc'");
  assert.equal(projectMove(CONFIG, excludedOnly, ['vitest run']), null, 'excluded and not included anywhere');
  assert.equal(projectMove(CONFIG, moveA(CONFIG).replace("pool: 'forks'", "pool: 'threads'"), ['vitest run']), null, 'another edit beside the move');
  const different = moveA(CONFIG).replace("          include: [\n            'src/a.spec.ts',", "          include: [\n            'src/c.spec.ts',");
  assert.equal(projectMove(CONFIG, different, ['vitest run']), null, 'a different file included');
});

test('NB-168 check: the move passes with a note when one CI step runs both projects; into a project another step runs, it stops', () => {
  const repo = makeRepo({
    'package.json': JSON.stringify({ name: 'shop', scripts: { 'test-unit': 'vitest run --project unit*', 'test-browser': 'vitest run --project browser' }, devDependencies: { vitest: '3.0.0' } }, null, 2),
    'vitest.config.ts': CONFIG,
    'src/a.spec.ts': "import { expect, test } from 'vitest'\n\ntest('a', () => {\n  expect(1).toBe(1)\n})\n",
    'src/b.spec.ts': "import { expect, test } from 'vitest'\n\ntest('b', () => {\n  expect(2).toBe(2)\n})\n",
    'src/e2e/x.spec.ts': "import { expect, test } from 'vitest'\n\ntest('x', () => {\n  expect(3).toBe(3)\n})\n",
    '.github/workflows/ci.yml': 'name: ci\non: [push, pull_request]\njobs:\n  unit:\n    runs-on: ubuntu-latest\n    steps:\n      - run: pnpm run test-unit\n  browser:\n    runs-on: ubuntu-latest\n    steps:\n      - run: pnpm run test-browser\n',
  });
  assert.equal(cli(repo, ['init', '--approver', 'owner', '--github']).status, 0);
  commitAll(repo, 'noback');
  const changed = (text) => {
    git(repo, 'checkout', '-q', '-B', 'change', 'main');
    write(repo, 'vitest.config.ts', text);
    commitAll(repo, 'change');
    const run = cli(repo, ['check', '--base', 'main', '--tight'], { env: { CI: 'true', GITHUB_EVENT_NAME: 'pull_request' } });
    git(repo, 'checkout', '-q', 'main');
    return run;
  };
  const moved = changed(moveA(CONFIG));
  assert.equal(moved.status, 0, moved.stdout);
  assert.match(moved.stdout, /src\/a\.spec\.ts moved from the project unit to unit-gc/);
  assert.equal(changed(intoBrowser(CONFIG)).status, 1);
});
