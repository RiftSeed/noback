import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { validateConfig } from '../src/config.mjs';
import { ROOT, cli, commitAll, makeRepo, write } from './helpers.mjs';

const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const readJson = (rel) => JSON.parse(read(rel));
const sourceFiles = () => ['src', 'bin'].flatMap((dir) => readdirSync(join(ROOT, dir)).map((name) => `${dir}/${name}`));
const ownConfig = () => validateConfig(readJson('safetywire.json'));
const FORBIDDEN_NETWORK = /['"](?:node:)?(?:http2?|https|net|dgram|tls|dns)(?:\/\w+)?['"]|\bfetch\s*\(/;

test('SW-27 dependencies: package.json declares none at runtime', () => {
  const manifest = readJson('package.json');
  assert.deepEqual(Object.keys(manifest.dependencies ?? {}), []);
});

test('SW-27 dependencies: the sources import only node built-ins and the tool itself', () => {
  for (const file of sourceFiles()) {
    const specifiers = [...read(file).matchAll(/from\s+'([^']+)'/g)].map((found) => found[1]);
    for (const specifier of specifiers) {
      assert.ok(specifier.startsWith('node:') || specifier.startsWith('.'), `${file} imports ${specifier}`);
    }
  }
});

test('SW-27 licence: MIT, copyright 2026 RiftSeed', () => {
  assert.match(read('LICENSE'), /^MIT License\n\nCopyright \(c\) 2026 RiftSeed\n/);
  assert.equal(readJson('package.json').license, 'MIT');
});

test('SW-28 network: no source imports a network module or calls fetch', () => {
  for (const file of sourceFiles()) {
    assert.doesNotMatch(read(file), FORBIDDEN_NETWORK, file);
  }
});

test('SW-28 network: the detector of the network-imports wire catches what it must', () => {
  const pattern = new RegExp(ownConfig().wires['network-imports'].match.pattern);
  for (const bad of [
    "import http from 'node:http';", "import { get } from 'https';", "const net = require('net');",
    "await import(\"node:dns/promises\");", "import dgram from 'dgram'", "import tls from 'node:tls'", 'await fetch(url)',
  ]) {
    assert.match(bad, pattern, bad);
  }
  for (const good of ["import fs from 'node:fs';", "import { join } from 'node:path';", 'const prefetched = 1;']) {
    assert.doesNotMatch(good, pattern, good);
  }
});

test('SW-29 traceability: every SW identifier of SPEC.md appears in a test title', async () => {
  const { specIds, testTitles } = await import('../scripts/measure/titles.mjs');
  const ids = specIds(ROOT);
  assert.equal(ids.length, 30);
  const titles = testTitles(ROOT);
  for (const id of ids) {
    assert.ok(titles.some((title) => title.startsWith(`${id} `)), `no test title starts with ${id}`);
  }
});

test('SW-29 traceability: the measure lists an identifier that no title names', () => {
  const repo = makeRepo({
    'SPEC.md': '- **SW-01** one\n- **SW-02** two\n- **SW-03** three\n',
    'test/a.mjs': "test('SW-01 first', () => {});\ntest(\"SW-03 third, with 'quotes'\", () => {});\n",
  });
  const script = join(ROOT, 'scripts/measure/untraced-requirements.mjs');
  const wires = { n: { type: 'set', better: 'lower', run: `node ${script}`, why: 'untraced ids' } };
  write(repo, 'safetywire.json', { version: 1, wires });
  write(repo, 'safetywire.lock.json', { version: 1, wires: { n: [] } });
  const { status, stdout } = cli(repo, ['check']);
  assert.equal(status, 1);
  assert.match(stdout, /\+ SW-02 \(not in the lock\)/);
  assert.doesNotMatch(stdout, /\+ SW-0[13]/);
});

test('SW-30 self: safetywire.json holds the repository to SW-27, SW-28 and SW-29', () => {
  const { wires, judge } = ownConfig();
  assert.ok(judge.includes('scripts/measure/**'));
  assert.deepEqual(Object.keys(wires), ['network-imports', 'runtime-dependencies', 'tests', 'untraced-requirements']);
  assert.equal(wires['runtime-dependencies'].type, 'number');
  assert.equal(wires['network-imports'].type, 'counts');
  assert.deepEqual(wires['network-imports'].match.in, ['src/**', 'bin/**']);
  assert.equal(wires['untraced-requirements'].type, 'set');
  for (const name of ['runtime-dependencies', 'network-imports', 'untraced-requirements']) {
    assert.equal(wires[name].better, 'lower', name);
  }
});

test('SW-30 self: the lock holds zero dependencies, no network import and no untraced requirement', () => {
  const lock = readJson('safetywire.lock.json').wires;
  assert.equal(lock['runtime-dependencies'], 0);
  assert.deepEqual(lock['network-imports'], {});
  assert.deepEqual(lock['untraced-requirements'], []);
  assert.ok(lock.tests.length >= 100);
});

test('SW-30 self: the test list may only grow', () => {
  const { wires } = ownConfig();
  assert.equal(wires.tests.type, 'set');
  assert.equal(wires.tests.better, 'higher');
  const script = join(ROOT, 'scripts/measure/list-tests.mjs');
  const repo = makeRepo({ 'test/a.mjs': "test('SW-01 kept', () => {});\ntest('SW-02 added', () => {});\n" });
  const def = { ...wires.tests, run: `node ${script}` };
  write(repo, 'safetywire.json', { version: 1, wires: { tests: def } });
  write(repo, 'safetywire.lock.json', { version: 1, wires: { tests: ['SW-01 kept', 'SW-02 added'] } });
  commitAll(repo, 'baseline');
  assert.equal(cli(repo, ['check']).status, 0);
  write(repo, 'test/a.mjs', "test('SW-01 kept', () => {});\ntest('SW-03 new', () => {});\n");
  const { status, stdout } = cli(repo, ['check']);
  assert.equal(status, 1);
  assert.match(stdout, /- SW-02 added \(in the lock, missing now\)/);
});

test('SW-30 self: check passes on this repository', () => {
  const { status, stdout } = cli(ROOT, ['check']);
  assert.equal(status, 0, stdout);
});

test('SW-25 action: action.yml is a composite action with base and report inputs', () => {
  const action = read('action.yml');
  assert.match(action, /^inputs:\n  base:/m);
  assert.match(action, /^  report:/m);
  assert.match(action, /using: composite/);
  assert.match(action, /node \$\{\{ github\.action_path \}\}\/bin\/safetywire\.mjs check/);
  assert.match(action, /--base/);
  assert.match(action, /--report/);
});

test('SW-11 plain text: no em-dash in sources, tests, scripts or output', () => {
  const dash = String.fromCharCode(0x2014);
  const files = ['src', 'bin', 'test', 'scripts/measure'].flatMap((dir) =>
    readdirSync(join(ROOT, dir)).map((name) => `${dir}/${name}`));
  for (const file of [...files, 'action.yml', 'safetywire.json']) {
    assert.ok(!read(file).includes(dash), `${file} contains an em-dash`);
  }
  const repo = makeRepo({ 'v.txt': '9\n' });
  write(repo, 'safetywire.json', { version: 1, wires: { n: { type: 'number', better: 'lower', run: 'cat v.txt', why: 'w' } } });
  write(repo, 'safetywire.lock.json', { version: 1, wires: { n: 1 } });
  assert.ok(!cli(repo, ['check']).stdout.includes(dash));
});
