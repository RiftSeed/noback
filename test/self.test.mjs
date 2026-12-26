import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { validateConfig } from '../src/config.mjs';
import { ROOT, cli, commitAll, makeRepo, write } from './helpers.mjs';

// NB-28 as the specification states it, written here independently of noback.json.
const DYNAMIC = /\bimport\b(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*)*\(|\b(?:eval|Function|globalThis|require|getBuiltinModule|binding|Reflect)\b|['"`](?:node:)?vm['"`]/;

const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const readJson = (rel) => JSON.parse(read(rel));
const sourceFiles = () => ['src', 'bin'].flatMap((dir) => readdirSync(join(ROOT, dir)).map((name) => `${dir}/${name}`));
const ownConfig = () => validateConfig(readJson('noback.json'));
const FORBIDDEN_NETWORK = /['"`](?:node:)?(?:http|https|http2|net|dgram|tls|dns)(?:\/[^'"`]*)?['"`]|\bfetch\b/;

test('NB-27 dependencies: package.json declares none at runtime', () => {
  const manifest = readJson('package.json');
  assert.deepEqual(Object.keys(manifest.dependencies ?? {}), []);
});

test('NB-27 dependencies: the sources import only node built-ins and the tool itself', () => {
  for (const file of sourceFiles()) {
    const specifiers = [...read(file).matchAll(/from\s+'([^']+)'/g)].map((found) => found[1]);
    for (const specifier of specifiers) {
      assert.ok(specifier.startsWith('node:') || specifier.startsWith('.'), `${file} imports ${specifier}`);
    }
  }
});

const countDeps = (manifest) => {
  const repo = makeRepo({ 'package.json': JSON.stringify(manifest) });
  const script = join(ROOT, 'scripts/measure/runtime-dependencies.mjs');
  return Number(execFileSync(process.execPath, [script], { cwd: repo, encoding: 'utf8' }).trim());
};

test('NB-27 dependencies: the measure counts every runtime dependency field', () => {
  assert.equal(countDeps({}), 0);
  assert.equal(countDeps({ dependencies: { a: '1' } }), 1);
  assert.equal(countDeps({
    dependencies: { a: '1' },
    optionalDependencies: { b: '1', c: '1' },
    peerDependencies: { d: '1' },
    bundledDependencies: ['a', 'e'],
  }), 6);
  assert.equal(countDeps({ bundleDependencies: ['x'], devDependencies: { y: '1' } }), 1);
});

test('package: licence MIT, copyright 2026 RiftSeed', () => {
  assert.match(read('LICENSE'), /^MIT License\n\nCopyright \(c\) 2026 RiftSeed\n/);
  assert.equal(readJson('package.json').license, 'MIT');
});

test('NB-28 network: no source names a network module in any quote style or mentions fetch', () => {
  for (const file of sourceFiles()) {
    assert.doesNotMatch(read(file), FORBIDDEN_NETWORK, file);
  }
});

test('NB-28 network: the detector of the network-imports ratchet catches what it must', () => {
  const pattern = new RegExp(ownConfig().ratchets['network-imports'].match.pattern);
  for (const bad of [
    "import http from 'node:http';", "import { get } from 'https';", "const net = require('net');",
    'await import("node:dns/promises");', "import dgram from 'dgram'", "import tls from 'node:tls'", 'await fetch(url)',
    'await import(`node:https`)', 'import h2 from "http2"', "import { request } from 'node:http/foo'", 'const f = fetch',
  ]) {
    assert.match(bad, pattern, bad);
  }
  for (const good of ["import fs from 'node:fs';", "import { join } from 'node:path';", 'const prefetched = 1;', "import n from 'node:net-not'"]) {
    assert.doesNotMatch(good, pattern, good);
  }
});

test('NB-28 network: no source builds code at run time or reaches the global object', () => {
  for (const file of sourceFiles()) {
    assert.doesNotMatch(read(file), DYNAMIC, file);
  }
});

test('NB-28 network: the dynamic-code ratchet is locked at zero and catches what it must', () => {
  const def = ownConfig().ratchets['dynamic-code'];
  assert.equal(def.type, 'counts');
  assert.equal(def.better, 'lower');
  assert.deepEqual(def.match.in, ['src/**', 'bin/**']);
  assert.deepEqual(readJson('noback.lock.json').ratchets['dynamic-code'], {});
  const pattern = new RegExp(def.match.pattern);
  for (const bad of [
    'await import(x)', 'eval(code)', 'new Function("a")', 'import("y")', 'import (n)', 'await import\t(n)', 'Function(s)()',
    "globalThis['ev' + 'al']", 'const g = globalThis', "const r = require('x')", 'const e = eval',
    'process.getBuiltinModule("node:ht"+"tp")', 'process.binding("tcp_wrap")', 'Reflect.construct(F, [])',
    "import/**/('node:ht' + 'tp')", "import /* c */ ('x')", "import // c\n('x')",
    "import vm from 'node:vm'", 'import vm from "vm"', 'import(`node:vm`)', "const { Script } = await import('vm')",
  ]) {
    assert.match(bad, pattern, bad);
  }
  for (const good of [
    "import fs from 'node:fs';", 'const evaluate = 1;', 'medieval(1)', 'const requirements = 1', 'const Functions = 2',
    'const bindings = 1', 'const reflection = 1', "import { x } from './vm-like.mjs'", 'const vmx = 1',
  ]) {
    assert.doesNotMatch(good, pattern, good);
  }
});

test('NB-29 traceability: every NB identifier of SPEC.md appears in a test title', async () => {
  const { specIds, testTitles } = await import('../scripts/measure/titles.mjs');
  const ids = specIds(ROOT);
  assert.equal(ids.length, 449);
  const titles = testTitles(ROOT);
  for (const id of ids) {
    assert.ok(titles.some((title) => title.startsWith(`${id} `)), `no test title starts with ${id}`);
  }
});

// Round 11, track L. 16 Dec 2026: the CI job on Windows failed NB-29 and NB-30, since five identifiers
// were named only by tests marked posixOnly, which Windows skips and the measure does not count. The
// titles are listed again as Windows registers them (process.platform read as win32 before the test
// files load), so an identifier named only by a test that Windows skips fails here on every system.
const AS_WINDOWS = 'data:text/javascript,Object.defineProperty(process,"platform",{value:"win32"})';
test('NB-29 traceability: every NB identifier of SPEC.md is named by a test that runs on Windows too, not only by tests marked posixOnly', async () => {
  const { specIds } = await import('../scripts/measure/titles.mjs');
  const child = join(ROOT, 'scripts', 'measure', 'titles-child.mjs');
  const out = execFileSync(process.execPath, ['--import', AS_WINDOWS, child, ROOT], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const titles = JSON.parse(out);
  const untraced = specIds(ROOT).filter((id) => !titles.some((title) => title.startsWith(`${id} `)));
  assert.deepEqual(untraced, [], `named only by tests that Windows skips: ${untraced.join(', ')}`);
});

test('NB-29 traceability: the measure lists an identifier that no title names', () => {
  const repo = makeRepo({
    'SPEC.md': '- **NB-01** one\n- **NB-02** two\n- **NB-03** three\n',
    'test/a.test.mjs': "import test from 'node:test';\ntest('NB-01 first', () => {});\ntest(\"NB-03 third, with 'quotes'\", () => {});\n",
  });
  const script = join(ROOT, 'scripts/measure/untraced-requirements.mjs');
  const ratchets = { n: { type: 'set', better: 'lower', run: `node ${script}`, why: 'untraced ids' } };
  write(repo, 'noback.json', { version: 1, approval: { mode: 'record' }, ratchets });
  write(repo, 'noback.lock.json', { version: 1, ratchets: { n: [] } });
  const { status, stdout } = cli(repo, ['check']);
  assert.equal(status, 1);
  assert.match(stdout, /\+ NB-02/);
  assert.doesNotMatch(stdout, /\+ NB-0[13]/);
});

test('NB-30 self: noback.json holds the repository to NB-27, NB-28 and NB-29', () => {
  const { ratchets, judge } = ownConfig();
  // The entry file of the tests decides which tests run, so it is judged like the measures (NB-30).
  assert.deepEqual(judge, ['scripts/measure/**', 'test/index.js']);
  assert.deepEqual(
    Object.keys(ratchets),
    ['dynamic-code', 'network-imports', 'requirements', 'runtime-dependencies', 'tests', 'untraced-requirements'],
  );
  assert.equal(ratchets['runtime-dependencies'].type, 'number');
  assert.equal(ratchets['network-imports'].type, 'counts');
  assert.deepEqual(ratchets['network-imports'].match.in, ['src/**', 'bin/**']);
  assert.equal(ratchets['untraced-requirements'].type, 'set');
  for (const name of ['runtime-dependencies', 'network-imports', 'untraced-requirements']) {
    assert.equal(ratchets[name].better, 'lower', name);
  }
});

test('NB-30 self: the requirements ratchet is a set that may only grow, and lists every identifier of SPEC.md', async () => {
  const def = ownConfig().ratchets.requirements;
  assert.equal(def.type, 'set');
  assert.equal(def.better, 'higher');
  const { specIds } = await import('../scripts/measure/titles.mjs');
  assert.deepEqual(readJson('noback.lock.json').ratchets.requirements, specIds(ROOT));
  const out = execFileSync(process.execPath, [join(ROOT, 'scripts/measure/requirements.mjs')], { cwd: ROOT, encoding: 'utf8' });
  assert.deepEqual(out.trim().split('\n'), specIds(ROOT));
});

test('NB-30 self: deleting a requirement line from the specification breaks the requirements ratchet', () => {
  const script = join(ROOT, 'scripts/measure/requirements.mjs');
  const repo = makeRepo({ 'SPEC.md': '- **NB-01** one\n- **NB-02** two\n' });
  const def = { type: 'set', better: 'higher', run: `node ${script}`, why: 'requirements may only grow' };
  write(repo, 'noback.json', { version: 1, approval: { mode: 'record' }, ratchets: { requirements: def } });
  write(repo, 'noback.lock.json', { version: 1, ratchets: { requirements: ['NB-01', 'NB-02'] } });
  assert.equal(cli(repo, ['check']).status, 0);
  write(repo, 'SPEC.md', '- **NB-01** one\n');
  assert.equal(cli(repo, ['check']).status, 1);
});

test('NB-30 self: the workflow runs the copy of the tool from the base commit', () => {
  const workflow = read('.github/workflows/ci.yml');
  assert.match(workflow, /^on:\n(?:.*\n)*?\s+pull_request:/m);
  assert.match(workflow, /^\s+push:/m);
  assert.match(workflow, /fetch-depth: 0/);
  assert.match(workflow, /node-version: 22/);
  assert.match(workflow, /npm test/);
  assert.match(workflow, /BASE: \$\{\{ github\.event\.pull_request\.base\.sha \|\| github\.event\.before \}\}/);
  assert.match(workflow, /git worktree add \.\.\/judge "\$BASE"/);
  assert.match(workflow, /node \.\.\/judge\/bin\/noback\.mjs check --base "\$BASE" --report noback-report\.json/);
  // The copy under review runs only on the first push of the branch, when no base exists.
  const own = workflow.split('\n').filter((line) => /node bin\/noback\.mjs/.test(line));
  assert.deepEqual(own.map((line) => line.trim()), ['node bin/noback.mjs check --no-base --report noback-report.json']);
  assert.match(workflow, /if \[ "\$BASE" = "0{40}" \]; then\n.*\n\s+node bin\/noback\.mjs/);
  assert.match(workflow, /upload-artifact/);
});

test('NB-30 self: the workflow runs Noback before any step that executes code of the change', () => {
  const steps = read('.github/workflows/ci.yml').split(/\n {6}- /).slice(1);
  const at = (needle) => steps.findIndex((step) => step.includes(needle));
  assert.ok(at('noback.mjs check') >= 0 && at('npm test') >= 0);
  assert.ok(at('noback.mjs check') < at('npm test'), 'the check comes before npm test');
  // Only the checkout and the node setup may come first: neither runs code of the change.
  const before = steps.slice(0, at('noback.mjs check')).map((step) => step.split('\n')[0]);
  assert.deepEqual(before, ['uses: actions/checkout@v7', 'uses: actions/setup-node@v7']);
});

test('NB-30 self: the lock holds zero dependencies, no network import and no untraced requirement', () => {
  const lock = readJson('noback.lock.json').ratchets;
  assert.equal(lock['runtime-dependencies'], 0);
  assert.deepEqual(lock['network-imports'], {});
  assert.deepEqual(lock['untraced-requirements'], []);
  assert.ok(lock.tests.length >= 100);
});

test('NB-30 self: the test list may only grow', () => {
  const { ratchets } = ownConfig();
  assert.equal(ratchets.tests.type, 'set');
  assert.equal(ratchets.tests.better, 'higher');
  const script = join(ROOT, 'scripts/measure/list-tests.mjs');
  const head = "import test from 'node:test';\n";
  const repo = makeRepo({ 'test/a.test.mjs': `${head}test('NB-01 kept', () => {});\ntest('NB-02 added', () => {});\n` });
  const def = { ...ratchets.tests, run: `node ${script}` };
  write(repo, 'noback.json', { version: 1, approval: { mode: 'record' }, ratchets: { tests: def } });
  write(repo, 'noback.lock.json', { version: 1, ratchets: { tests: ['NB-01 kept', 'NB-02 added'] } });
  commitAll(repo, 'baseline');
  assert.equal(cli(repo, ['check']).status, 0);
  write(repo, 'test/a.test.mjs', `${head}test('NB-01 kept', () => {});\ntest('NB-03 new', () => {});\n`);
  const { status, stdout } = cli(repo, ['check']);
  assert.equal(status, 1);
  assert.match(stdout, /- NB-02 added {3}in the lock, missing now/);
});

// The lock lists every test and is made on Linux, where every one of them runs. On another system
// the tests marked for a platform are skipped, and to Noback a skipped test is a missing test:
// there the check must name exactly those tests, and nothing else.
function skippedOnThisPlatform() {
  const marks = [...(process.platform === 'linux' ? [] : ['anyByteNames', 'linuxOnly']), ...(process.platform === 'win32' ? ['posixOnly'] : [])];
  if (marks.length === 0) return [];
  // 16 Dec 2026, CI on Windows: a title written as a template (`NB-125 attacks python: ${shortcut.name}`)
  // or with an escaped quote was missed by a reader of plain single-quoted titles. Each marked title
  // becomes a pattern: an escape is undone, and a `${...}` stands for any text.
  const marked = new RegExp(`^\\s*test\\((['\`])((?:\\\\.|(?!\\1).)*)\\1, (?:${marks.join('|')}), `, 'gm');
  const files = readdirSync(join(ROOT, 'test')).filter((name) => name.endsWith('.test.mjs'));
  return files.flatMap((name) => [...read(`test/${name}`).matchAll(marked)].map((found) => found[2]));
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function titlePattern(source) {
  const parts = source.replace(/\\(.)/g, '$1').split(/\$\{[^}]*\}/);
  return new RegExp(`^${parts.map(escapeRegExp).join('.+')}$`);
}

test('NB-30 self: check passes on this repository', () => {
  const { stdout } = cli(ROOT, ['check', '--json']);
  const report = JSON.parse(stdout);
  const patterns = skippedOnThisPlatform().map(titlePattern);
  const others = Object.entries(report.ratchets).filter(([name]) => name !== 'tests');
  assert.deepEqual(others.filter(([, ratchet]) => ratchet.verdict === 'slipped').map(([name]) => name), []);
  const removed = report.ratchets.tests.difference?.removed ?? [];
  // Every test the check names is one marked for another platform, and every marked title is named.
  assert.deepEqual(removed.filter((title) => !patterns.some((pattern) => pattern.test(title))), []);
  assert.deepEqual(patterns.filter((pattern) => !removed.some((title) => pattern.test(title))).map(String), []);
  assert.equal(report.exit, patterns.length === 0 ? 0 : 1);
});

test('NB-37 action: a composite action that runs check from its own copy with the base and an optional report', () => {
  const action = read('action.yml');
  assert.match(action, /using: composite/);
  // The tool is the action's own copy, never the checkout under review.
  // The path is quoted: on a Windows runner it holds backslashes that an unquoted word would lose.
  assert.match(action, /node "\$GITHUB_ACTION_PATH\/bin\/noback\.mjs" check/);
  // The base: the pull request's base commit, or the commit before the push.
  assert.match(action, /^inputs:\n  base:/m);
  assert.ok(action.includes('default: ${{ github.event.pull_request.base.sha || github.event.merge_group.base_sha || github.event.before }}'));
  assert.match(action, /args\+=\(--base "\$NB_BASE"\)/);
  // A push that creates a branch has no commit before it: judged by its own tree, and said aloud.
  assert.match(action, /if \[ "\$NB_BASE" = "0{40}" \]; then\n.*\n\s+echo "::notice title=Noback::.*\n\s+args\+=\(--no-base\)/);
  // The report: optional, and only passed when a path is given.
  assert.match(action, /^  report:\n(?:    .*\n)*?    default: ''/m);
  assert.match(action, /if \[ -n "\$NB_REPORT" \]; then args\+=\(--report "\$NB_REPORT"\)/);
  // A promotion between two long-lived branches is checked without a base, and only when the workflow says so.
  assert.match(action, /^  no-base:\n(?:    .*\n)*?    default: 'false'/m);
  assert.match(action, /if \[ "\$NB_NO_BASE" = "true" \]; then\n\s+echo "::notice title=Noback::.*\n\s+args\+=\(--no-base\)\n\s+elif \[ "\$NB_NO_BASE" != "false" \]; then\n.*\n\s+exit 2/);
  assert.doesNotMatch(action.slice(action.indexOf('run: |')), /inputs\./, 'inputs reach the shell through env, not by interpolation');
});

const listUnder = (text, heading) => {
  const section = text.slice(text.indexOf(`## ${heading}`)).split('\n## ')[0];
  return section.split('\n').filter((line) => line.startsWith('- '));
};

test('docs: the README lists what Noback cannot guarantee as SPEC.md does, in the same order and words', () => {
  const heading = 'What Noback cannot guarantee';
  const spec = listUnder(read('SPEC.md'), heading);
  assert.ok(spec.length >= 10);
  assert.deepEqual(listUnder(read('README.md'), heading), spec);
});

test('docs: the README states the line to remember, what a record binds, and the lint of NB-28', () => {
  const readme = read('README.md');
  assert.match(readme, /The line to remember: a `match` ratchet runs no code of the change, so the change cannot lie to it\. A `run` ratchet is as honest as the command it runs\./);
  assert.match(readme, /A record states what it replaced and what it accepted, both by digest, and the repository it was written for\./);
  assert.match(readme, /a lint against network modules and code built at run time/);
  assert.match(readme, /# before any step that runs code of the change\n\s*- name: Get Noback from npm, outside the checkout\n\s*env:\n\s*NOBACK_VERSION: 0\.2\.3\n/);
  assert.match(read('action.yml'), /meant for pull requests and protected branches/);
});

test('style: no em-dash in sources, tests, scripts or output', () => {
  const dash = String.fromCharCode(0x2014);
  const files = ['src', 'bin', 'test', 'scripts/measure'].flatMap((dir) =>
    readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => relative(ROOT, join(entry.parentPath, entry.name)).split(sep).join('/')));
  for (const file of [...files, 'action.yml', 'noback.json', 'README.md']) {
    assert.ok(!read(file).includes(dash), `${file} contains an em-dash`);
  }
  const repo = makeRepo({ 'v.txt': '9\n' });
  write(repo, 'noback.json', { version: 1, approval: { mode: 'record' }, ratchets: { n: { type: 'number', better: 'lower', run: 'cat v.txt', why: 'w' } } });
  write(repo, 'noback.lock.json', { version: 1, ratchets: { n: 1 } });
  assert.ok(!cli(repo, ['check']).stdout.includes(dash));
});
