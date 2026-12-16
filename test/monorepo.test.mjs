// Round 10, track J. 16 Dec 2026, a new evaluator in a Go and pnpm monorepo: "`init --tests-by-name`
// fails with 'no test runner found': the runners are in the workspace members and in nested go.mod
// directories". `init` finds them there and writes one ratchet per runner, which lists each member in
// its own folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, readFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { parseFormat } from '../src/formats.mjs';
import { cli, makeRepo, posixOnly, tmp, write } from './helpers.mjs';

const read = (repo, path) => JSON.parse(readFileSync(join(repo, path), 'utf8'));

// Stand-ins on PATH: npx prints, for the folder it runs in, the listing of `vitest list --json` or of
// `jest --json`; go prints the listing of `go test -list` for the folder given with -C.
function stubs() {
  const bin = tmp('nb-stub-');
  write(bin, 'npx', [
    '#!/bin/sh',
    'here=$(pwd)',
    'case "$*" in',
    '  *vitest*) printf \'[{"name":"adds","file":"%s/src/a.test.js"}]\\n\' "$here" ;;',
    '  *jest*) printf \'{"testResults":[{"name":"%s/src/b.test.js","assertionResults":[{"ancestorTitles":[],"title":"bees"}]}]}\\n\' "$here" ;;',
    'esac', '',
  ].join('\n'));
  write(bin, 'go', [
    '#!/bin/sh',
    'dir=.',
    'if [ "$1" = "-C" ]; then dir=$2; fi',
    'printf "TestThing\\nok  \\texample.com/%s\\t0.01s\\n" "$dir"', '',
  ].join('\n'));
  chmodSync(join(bin, 'npx'), 0o755);
  chmodSync(join(bin, 'go'), 0o755);
  return { PATH: `${bin}${delimiter}${process.env.PATH}` };
}

const JS_TEST = "import { it, expect } from 'vitest';\nit('adds', () => {\n  expect(1).toBe(1);\n});\n";
const MONOREPO = {
  'package.json': '{ "name": "root", "private": true }\n',
  'pnpm-workspace.yaml': "packages:\n  - 'packages/*'\n  - apps/web\n  - '!packages/skipped'\n",
  'packages/a/package.json': '{ "name": "a", "devDependencies": { "vitest": "^3.0.0" } }\n',
  'packages/a/src/a.test.js': JS_TEST,
  'packages/b/package.json': '{ "name": "b", "devDependencies": { "jest": "^29.0.0" } }\n',
  'packages/b/src/b.test.js': "test('bees', () => {\n  expect(2).toBe(2);\n});\n",
  'packages/skipped/package.json': '{ "name": "skipped", "devDependencies": { "vitest": "^3.0.0" } }\n',
  'apps/web/package.json': '{ "name": "web" }\n',
  'apps/web/vitest.config.ts': 'export default {};\n',
  'apps/web/src/a.test.js': JS_TEST,
  'services/api/go.mod': 'module example.com/api\n\ngo 1.22\n',
  'services/api/thing_test.go': 'package api\n\nimport "testing"\n\nfunc TestThing(t *testing.T) {\n\tt.Fail()\n}\n',
  'services/worker/go.mod': 'module example.com/worker\n\ngo 1.22\n',
  'services/worker/thing_test.go': 'package worker\n\nimport "testing"\n\nfunc TestThing(t *testing.T) {\n\tt.Fail()\n}\n',
  'tools/go.mod': 'module example.com/tools\n\ngo 1.22\n',
  'tools/main.go': 'package main\n\nfunc main() {}\n',
};

test('NB-137 init: --tests-by-name finds the runners of pnpm workspace members and of nested Go modules, and writes one ratchet per runner that lists each folder', posixOnly, () => {
  const repo = makeRepo(MONOREPO);
  const made = cli(repo, ['init', '--record', '--tests-by-name'], { env: stubs() });
  assert.equal(made.status, 0, made.stdout + made.stderr);
  const { ratchets } = read(repo, 'noback.json');
  assert.equal(ratchets['tests-vitest'].run, 'cd apps/web && npx --no-install vitest list --json && cd ../.. && cd packages/a && npx --no-install vitest list --json && cd ../..');
  assert.match(ratchets['tests-jest'].run, /^cd packages\/b && npx --no-install jest .* && cd \.\.\/\.\.$/);
  assert.equal(ratchets['tests-go'].run, 'go -C services/api test -list . ./... && go -C services/worker test -list . ./...');
  const lock = read(repo, 'noback.lock.json').ratchets;
  assert.deepEqual(lock['tests-vitest'], ['apps/web/src/a.test.js > adds', 'packages/a/src/a.test.js > adds']);
  assert.deepEqual(lock['tests-jest'], ['packages/b/src/b.test.js > bees']);
  assert.deepEqual(lock['tests-go'], ['example.com/services/api > TestThing', 'example.com/services/worker > TestThing']);
  assert.match(made.stdout, /tests-vitest runs .* in apps\/web and packages\/a/);
});

test('NB-137 init: the workspaces of package.json are members too, as a list or under "packages", and a runner at the root lists from the root alone', posixOnly, () => {
  for (const workspaces of ['["packages/*"]', '{ "packages": ["packages/*"] }']) {
    const repo = makeRepo({
      'package.json': `{ "name": "root", "workspaces": ${workspaces} }\n`,
      'packages/a/package.json': '{ "name": "a", "devDependencies": { "vitest": "^3.0.0" } }\n',
      'packages/a/src/a.test.js': JS_TEST,
    });
    const made = cli(repo, ['init', '--record', '--tests-by-name'], { env: stubs() });
    assert.equal(made.status, 0, made.stdout + made.stderr);
    assert.equal(read(repo, 'noback.json').ratchets['tests-vitest'].run, 'cd packages/a && npx --no-install vitest list --json && cd ../..');
  }
  const rooted = makeRepo({
    'package.json': '{ "name": "root", "workspaces": ["packages/*"], "devDependencies": { "vitest": "^3.0.0" } }\n',
    'packages/a/package.json': '{ "name": "a", "devDependencies": { "vitest": "^3.0.0" } }\n',
    'packages/a/src/a.test.js': JS_TEST,
  });
  const made = cli(rooted, ['init', '--record', '--tests-by-name'], { env: stubs() });
  assert.equal(made.status, 0, made.stdout + made.stderr);
  assert.equal(read(rooted, 'noback.json').ratchets['tests-vitest'].run, 'npx --no-install vitest list --json');
});

test('NB-137 formats: the listings of vitest and of jest are read as several JSON documents, one after another', () => {
  const root = tmp();
  // 16 Dec 2026, CI on Windows: a path of the temporary folder holds backslashes, written into JSON escaped.
  const at = (file) => JSON.stringify(`${root}/${file}`);
  const vitest = `[{"name":"a","file":${at('x/a.test.js')}}]\n[\n  {"name":"b","file":${at('y/b.test.js')}}\n]\n`;
  assert.deepEqual(parseFormat('vitest-list', vitest, root), ['x/a.test.js > a', 'y/b.test.js > b']);
  const jest = `{"testResults":[{"name":${at('x/a.test.js')},"assertionResults":[{"ancestorTitles":[],"title":"a"}]}]}\nsome log [not json]\n{"testResults":[{"name":${at('y/b.test.js')},"assertionResults":[{"ancestorTitles":["g"],"title":"b"}]}]}\n`;
  assert.equal(parseFormat('jest-json', jest, root).length, 2);
});
