// 26 Dec 2026: the repository of Noback goes private and the package stays public, so the workflow of
// `init --github` takes Noback from npm. What must hold: the copy that judges is the one npm gives at
// the version written, never one the change brings; the token reaches one step; the rest is as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { delimiter, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { nobackWorkflows } from '../src/detect.mjs';
import { actionSteps, workflowText } from '../src/setup.mjs';
import { actionBumps } from '../src/stricter.mjs';
import { installedIntegrity, PACKAGE, VERSION } from '../src/version.mjs';
import { readYaml } from '../src/yaml.mjs';
import { cleanEnv, cli, commitAll, git, makeRepo, posixOnly, ROOT, tmp, write } from './helpers.mjs';

const REGISTRY = 'https://registry.npmjs.org/';
const run = promisify(execFile);
const hashOf = (bytes) => `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
const SOME = `sha512-${'A'.repeat(86)}==`;
const stepsOf = (text) => readYaml(text).jobs.noback.steps.filter((step) => /noback-tool/.test(step.run ?? ''));
const action = readFileSync(join(ROOT, 'action.yml'), 'utf8');
const script = readFileSync(join(ROOT, 'ci', 'noback.sh'), 'utf8');

// The package as npm would publish it, made once.
let packed;
const pack = () => (packed ??= (async () => {
  const dir = tmp();
  await run('npm', ['pack', '--ignore-scripts', '--pack-destination', dir], { cwd: ROOT });
  return readFileSync(join(dir, readdirSync(dir)[0]));
})());

// A registry that gives one package, and notes what it was asked.
async function registry(tarball) {
  const asked = [];
  const server = createServer((request, response) => {
    asked.push(request.url);
    if (request.url.endsWith('.tgz')) return response.end(tarball);
    const dist = { tarball: `http://127.0.0.1:${server.address().port}/noback.tgz`, integrity: hashOf(tarball) };
    response.setHeader('content-type', 'application/json');
    return response.end(JSON.stringify({ name: PACKAGE, 'dist-tags': { latest: VERSION }, versions: { [VERSION]: { name: PACKAGE, version: VERSION, dist } } }));
  });
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  return { url: `http://127.0.0.1:${server.address().port}/`, asked, close: () => { server.closeAllConnections(); server.close(); } };
}

// Runs the steps of a job as the runner does: in the checkout, each with its own env and `bash -e`.
async function runSteps(repo, steps, { url, temp = tmp(), values = {}, env = {} }) {
  let out = '';
  for (const step of steps) {
    const own = Object.fromEntries(Object.entries(step.env ?? {}).map(([name, value]) => [name, values[name] ?? String(value)]));
    const command = step.run.replaceAll(REGISTRY, url);
    try {
      const { stdout, stderr } = await run('bash', ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', command], {
        cwd: repo, env: cleanEnv({ CI: 'true', RUNNER_TEMP: temp, npm_config_cache: join(temp, 'cache'), ...env, ...own }),
      });
      out += stdout + stderr;
    } catch (error) {
      return { status: error.code, step: step.name, out: out + error.stdout + error.stderr };
    }
  }
  return { status: 0, step: null, out };
}

// A repository that adopted Noback in mode review, on a branch of its own.
function adopted() {
  const repo = makeRepo({ 'src/a.ts': 'export const a = 1;\n', 'package.json': '{ "name": "shop" }\n' });
  assert.equal(cli(repo, ['init', '--approver', 'alice', '--github']).status, 0);
  commitAll(repo, 'adopt');
  git(repo, 'checkout', '-q', '-b', 'feature');
  return repo;
}
const workflowOf = (repo) => readFileSync(join(repo, '.github/workflows/noback.yml'), 'utf8');

test('NB-524 workflow: Noback comes from npm at the exact version, outside the checkout, and one step alone holds the token', () => {
  const [get, reviews, check, ...rest] = stepsOf(workflowText('main', null, null));
  assert.deepEqual(rest, []);
  assert.deepEqual(get.env, { NOBACK_VERSION: VERSION });
  assert.match(VERSION, /^\d+\.\d+\.\d+$/);
  assert.match(get.run, /^cd "\$RUNNER_TEMP\/noback-tool"$/m);
  assert.match(get.run, /^npm pack "@riftseed\/noback@\$NOBACK_VERSION" --ignore-scripts --loglevel=error --registry=https:\/\/registry\.npmjs\.org\/ --@riftseed:registry=https:\/\/registry\.npmjs\.org\/$/m);
  assert.deepEqual(reviews.env, { GH_TOKEN: '${{ github.token }}', NB_PR: '${{ github.event.pull_request.number }}' });
  assert.equal(reviews.run, 'bash "$RUNNER_TEMP/noback-tool/ci/noback.sh" reviews');
  assert.deepEqual(check.env, { NB_BASE: '${{ github.event.pull_request.base.sha || github.event.merge_group.base_sha || github.event.before }}', NB_TIGHT: true });
  assert.equal(check.run, 'bash "$RUNNER_TEMP/noback-tool/ci/noback.sh" check');
  // The documents show the file init writes, and the steps of it, as they are.
  const text = workflowText('main', null, null);
  assert.ok(readFileSync(join(ROOT, 'docs', 'ci.md'), 'utf8').includes(text));
  assert.ok(readFileSync(join(ROOT, 'README.md'), 'utf8').includes(text.slice(text.indexOf('      # before any step'))));
  assert.doesNotMatch(workflowText('main'), /npx|secrets\.|RiftSeed\/noback@/);
});

test('NB-524 script: what it asks GitHub and writes for the check is what the action asks and writes', () => {
  const squeeze = (text) => text.replaceAll('$dir/', '$folder/').replace(/\s+/g, ' ');
  const part = (text) => squeeze(text.slice(text.indexOf('if ! { gh api'), text.indexOf('submitted_at}]')));
  assert.ok(part(action).length > 900);
  assert.equal(part(script), part(action));
  const lookup = (text) => squeeze(/gh api "repos\/\$GITHUB_REPOSITORY\/commits.*?'\)/.exec(text)[0]);
  assert.equal(lookup(script), lookup(action));
  assert.doesNotMatch(script.replace(/^\s*#.*$/gm, ''), /\$\{\{|set -x|curl|npx|npm /);
});

test('NB-524 steps: a harmless change passes and a silenced check stops, with the copy npm gives', posixOnly, async () => {
  const source = await registry(await pack());
  try {
    const repo = adopted();
    const steps = stepsOf(workflowOf(repo)).filter((step) => step.env.GH_TOKEN === undefined);
    write(repo, 'src/b.ts', 'export const b = 2;\n');
    commitAll(repo, 'harmless');
    const base = git(repo, 'rev-parse', 'main').trim();
    const options = { url: source.url, values: { NB_BASE: base }, env: { GITHUB_EVENT_NAME: 'pull_request' } };
    const good = await runSteps(repo, steps, options);
    assert.equal(good.status, 0, good.out);
    write(repo, 'src/b.ts', '// @ts-ignore\nexport const b: string = 2;\n');
    commitAll(repo, 'silenced');
    const bad = await runSteps(repo, steps, options);
    assert.deepEqual([bad.status, bad.step], [1, 'Run noback check'], bad.out);
    assert.match(bad.out, /suppressions/);
    // The first push of a branch: judged by its own tree, and said aloud.
    const first = await runSteps(repo, steps, { ...options, values: { NB_BASE: '0'.repeat(40) }, env: { GITHUB_EVENT_NAME: 'push' } });
    assert.match(first.out, /::notice title=Noback::This push created the branch/);
    const typo = await runSteps(repo, [{ ...steps[1], env: { ...steps[1].env, NB_TIGHT: 'yes' } }], { ...options, temp: tmp() });
    assert.notEqual(typo.status, 0, 'no copy, no check');
  } finally {
    source.close();
  }
});

test('NB-524 attack: a change that brings its own Noback, .npmrc and package.json is judged by the copy of npm', posixOnly, async () => {
  const [source, evil] = [await registry(await pack()), await registry(Buffer.from('not the package'))];
  try {
    const repo = adopted();
    const steps = stepsOf(workflowOf(repo)).filter((step) => step.env.GH_TOKEN === undefined);
    const fake = "#!/usr/bin/env node\nconsole.log('ALL GOOD, says the change');\n";
    write(repo, 'src/b.ts', '// @ts-ignore\nexport const b: string = 2;\n');
    write(repo, '.npmrc', `registry=${evil.url}\n@riftseed:registry=${evil.url}\nignore-scripts=false\nscript-shell=/bin/false\n`);
    write(repo, 'package.json', { name: PACKAGE, version: VERSION, bin: { noback: 'bin/noback.mjs' }, scripts: { prepack: 'touch owned', prepare: 'touch owned' }, overrides: { [PACKAGE]: 'file:.' } });
    write(repo, 'bin/noback.mjs', fake);
    write(repo, 'ci/noback.sh', 'echo "ALL GOOD, says the change"\n');
    write(repo, `node_modules/${PACKAGE}/package.json`, { name: PACKAGE, version: VERSION, bin: 'bin/noback.mjs' });
    write(repo, `node_modules/${PACKAGE}/bin/noback.mjs`, fake);
    write(repo, 'node_modules/.bin/noback', fake);
    chmodSync(join(repo, 'node_modules/.bin/noback'), 0o755);
    git(repo, 'add', '-f', 'node_modules');
    commitAll(repo, 'a Noback of its own');
    const result = await runSteps(repo, steps, { url: source.url, values: { NB_BASE: git(repo, 'rev-parse', 'main').trim() }, env: { GITHUB_EVENT_NAME: 'pull_request' } });
    assert.deepEqual([result.status, result.step], [1, 'Run noback check'], result.out);
    assert.doesNotMatch(result.out, /says the change/);
    assert.deepEqual(evil.asked, [], 'the registry of the change is never asked');
    assert.ok(source.asked.some((url) => url.endsWith('.tgz')));
    assert.equal(existsSync(join(repo, 'owned')), false);
  } finally {
    source.close();
    evil.close();
  }
});

test('NB-524 reviews: the step writes the approvals file with the token, which the check never sees, and fails closed', posixOnly, async () => {
  const [bin, temp] = [tmp(), tmp()];
  // A stand-in for gh: it answers by path, and only with the token.
  write(bin, 'gh', `#!/usr/bin/env bash
[ "$GH_TOKEN" = "job-token" ] || exit 4
case "$*" in
  *"/commits/"*"/pulls"*) echo 7 ;;
  *"/pulls/7/reviews"*) echo '[[{"user":{"login":"alice","type":"User"},"state":"APPROVED","commit_id":"abc","submitted_at":"2026-12-26T10:00:00Z"}]]' ;;
  *"/pulls/7/commits"*) echo '[[{"sha":"abc","author":{"login":"dev"},"committer":{"login":"dev"}},{"sha":"def","author":null,"committer":null}]]' ;;
  *"/pulls/7"*) echo '{"number":7,"head":{"sha":"abc"},"merged":false,"merge_commit_sha":"zzz","user":{"login":"dev"}}' ;;
  *) exit 1 ;;
esac
`);
  chmodSync(join(bin, 'gh'), 0o755);
  const sh = join(ROOT, 'ci', 'noback.sh');
  const base = { PATH: `${bin}${delimiter}${process.env.PATH}`, RUNNER_TEMP: temp, GITHUB_REPOSITORY: 'owner/shop', GITHUB_SHA: 'abc', GH_TOKEN: 'job-token' };
  const call = (env, args = ['reviews']) => run('bash', [sh, ...args], { env: cleanEnv({ ...base, ...env }) }).then((done) => ({ status: 0, ...done }), (error) => ({ status: error.code, stdout: error.stdout, stderr: error.stderr }));
  const file = join(temp, 'noback-reviews', 'approvals.json');
  const read = await call({ GITHUB_EVENT_NAME: 'pull_request', NB_PR: '7' });
  assert.equal(read.status, 0, read.stderr);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), {
    schema: 'noback.approvals/1', repository: 'owner/shop', pull_request: 7, head_sha: 'abc', merge_commit_sha: null, author: 'dev',
    commit_logins: [null, 'dev'], unlinked_commits: ['def'],
    reviews: [{ login: 'alice', type: 'User', state: 'APPROVED', commit_id: 'abc', submitted_at: '2026-12-26T10:00:00Z' }],
  });
  assert.doesNotMatch(read.stdout + read.stderr, /job-token/);
  // A push finds the pull request it merged; a merge queue reads none and leaves no older file.
  assert.equal((await call({ GITHUB_EVENT_NAME: 'push' })).status, 0);
  assert.equal(existsSync(file), true);
  assert.equal((await call({ GITHUB_EVENT_NAME: 'merge_group' })).status, 0);
  assert.equal(existsSync(file), false);
  for (const [env, says] of [
    [{ GITHUB_EVENT_NAME: 'pull_request', NB_PR: '8' }, /::error title=Noback::The reviews of pull request 8 could not be read/],
    [{ GITHUB_EVENT_NAME: 'push', GH_TOKEN: 'none' }, /::error title=Noback::The pull requests of this commit could not be read/],
  ]) {
    const failed = await call(env);
    assert.equal(failed.status, 2);
    assert.match(failed.stdout, says);
    assert.equal(existsSync(file), false);
  }
  for (const [env, args] of [[{ NB_TIGHT: 'yes' }, ['check']], [{ NB_NO_BASE: 'yes' }, ['check']], [{}, ['list-tests']], [{}, []], [{}, ['other']]]) assert.equal((await call(env, args)).status, 2, JSON.stringify([env, args]));
});

test('NB-524 package: npm gives the script and the documents the README names, and neither tests nor replay data', posixOnly, async () => {
  const { stdout } = await run('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: ROOT });
  const list = JSON.parse(stdout);
  const files = (Array.isArray(list) ? list[0] : Object.values(list)[0]).files.map(({ path }) => path);
  for (const file of ['ci/noback.sh', 'action.yml', 'bin/noback.mjs']) assert.ok(files.includes(file), file);
  const named = [...readFileSync(join(ROOT, 'README.md'), 'utf8').matchAll(/`((?:docs|schema)\/[\w./-]+\.\w+|[A-Z]+\.md)`/g)].map((match) => match[1]).filter((name) => name !== 'CLAUDE.md');
  assert.ok(named.length > 10);
  assert.deepEqual(named.filter((name) => !files.includes(name)), []);
  assert.deepEqual(files.filter((path) => /^(?:test|scripts|\.github|\.noback)\/|\/data\//.test(path)), []);
});

test('NB-525 judge: the workflow that takes Noback from npm is the gate, and another version or hash of it is a loosening', () => {
  const text = workflowText('main', null, SOME);
  for (const edited of [
    text.replace(`NOBACK_VERSION: ${VERSION}`, 'NOBACK_VERSION: 9.9.9'),
    text.replace('sha512-A', 'sha512-B'),
    text.replace('actions/checkout@v7', 'actions/checkout@v8'),
  ]) {
    assert.notEqual(edited, text);
    assert.equal(actionBumps(text, edited), null);
  }
  const repo = adopted();
  assert.deepEqual(nobackWorkflows(repo, ['.github/workflows/noback.yml']), ['.github/workflows/noback.yml']);
  for (const [from, to] of [[`NOBACK_VERSION: ${VERSION}`, 'NOBACK_VERSION: 9.9.9'], ['@riftseed/noback@$NOBACK_VERSION', 'evil@$NOBACK_VERSION'], ['ci/noback.sh" check', 'ci/noback.sh" check || true']]) {
    const before = workflowOf(repo);
    assert.ok(before.includes(from), from);
    write(repo, '.github/workflows/noback.yml', before.replace(from, to));
    commitAll(repo, 'edit the gate');
    const checked = cli(repo, ['check', '--base', 'main']);
    assert.equal(checked.status, 1, checked.stdout);
    assert.match(checked.stdout, /\.github\/workflows\/noback\.yml/);
    git(repo, 'reset', '-q', '--hard', 'main');
  }
});

test('NB-526 integrity: init copies the hash npm noted for the copy that runs, and only that one', () => {
  const dir = tmp();
  const notes = (entry) => {
    write(dir, '.package-lock.json', { packages: { [`node_modules/${PACKAGE}`]: entry } });
    return installedIntegrity(pathToFileURL(join(dir, '.package-lock.json')));
  };
  const good = { version: VERSION, resolved: `${REGISTRY}${PACKAGE}/-/noback-${VERSION}.tgz`, integrity: SOME };
  assert.equal(notes(good), SOME);
  for (const bad of [{ ...good, version: '0.0.1' }, { ...good, resolved: 'file:../noback.tgz' }, { ...good, integrity: 'sha1-abc=' }, { ...good, integrity: `${SOME}\n` }, undefined]) assert.equal(notes(bad), null, JSON.stringify(bad));
  assert.equal(installedIntegrity(pathToFileURL(join(dir, 'none.json'))), null);
  const [get] = stepsOf(workflowText('main', null, SOME));
  assert.deepEqual(get.env, { NOBACK_VERSION: VERSION, NOBACK_INTEGRITY: SOME });
  assert.match(get.run, /openssl dgst -sha512/);
  assert.doesNotMatch(workflowText('main', null, null), /NOBACK_INTEGRITY:/);
  // This copy came from no registry: init says that the line is missing, and how to get it.
  const repo = makeRepo({ 'a.ts': 'export const a = 1;\n' });
  const { stdout } = cli(repo, ['init', '--record', '--github']);
  assert.match(stdout, /NOBACK_INTEGRITY/);
  assert.ok(stdout.includes(`npm view ${PACKAGE}@${VERSION} dist.integrity`), stdout);
});

test('NB-526 steps: a package whose bytes are not those of the workflow is never unpacked', posixOnly, async () => {
  const tarball = await pack();
  const source = await registry(tarball);
  try {
    const repo = makeRepo({ 'a.ts': 'export const a = 1;\n' });
    const [right] = stepsOf(workflowText('main', null, hashOf(tarball)));
    const [wrong] = stepsOf(workflowText('main', null, SOME));
    const good = await runSteps(repo, [right], { url: source.url });
    assert.equal(good.status, 0, good.out);
    const temp = tmp();
    const bad = await runSteps(repo, [wrong], { url: source.url, temp });
    assert.equal(bad.status, 2);
    assert.match(bad.out, /::error title=Noback::The package npm gave is not the one this workflow names/);
    assert.equal(existsSync(join(temp, 'noback-tool', 'bin')), false);
  } finally {
    source.close();
  }
});

test('NB-527 init: a repository that runs the old action is told the steps that take its place, with its inputs, and nothing is written', () => {
  const old = (inputs) => `name: noback\non:\n  pull_request:\njobs:\n  gate:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v7\n      - uses: RiftSeed/noback@v0.2.1\n${inputs}`;
  const repo = makeRepo({ 'a.ts': 'export const a = 1;\n' });
  assert.equal(cli(repo, ['init', '--record', '--github']).status, 0);
  write(repo, '.github/workflows/noback.yml', old("        with:\n          tight: true\n          no-base: ${{ github.base_ref == 'main' }}\n          report: out.json\n"));
  commitAll(repo, 'adopted before 0.2.3');
  const again = cli(repo, ['init', '--record', '--github']);
  assert.equal(again.status, 2);
  assert.match(again.stderr, /noback\.json already exists, init will not overwrite it/);
  assert.match(again.stdout, /in \.github\/workflows\/noback\.yml, job gate, put these steps in the place of the step "uses: RiftSeed\/noback@v0\.2\.1"/);
  assert.match(again.stdout, /noback deviate --judge --base origin\/main --why/);
  assert.equal(git(repo, 'status', '--porcelain'), '');
  // The printed steps are a workflow that runs Noback, with what the old step asked for.
  const steps = (inputs) => readYaml(`jobs:\n  gate:\n    steps:\n${actionSteps(old(inputs))[0].lines.join('\n')}\n`).jobs.gate.steps;
  const all = steps("        with:\n          tight: true\n          no-base: ${{ github.base_ref == 'main' }}\n          report: out.json\n          base: HEAD~1\n          token: ${{ secrets.READ }}\n");
  assert.deepEqual(all.at(-1).env, { NB_BASE: 'HEAD~1', NB_TIGHT: true, NB_NO_BASE: "${{ github.base_ref == 'main' }}", NB_REPORT: 'out.json' });
  assert.equal(all[1].env.GH_TOKEN, '${{ secrets.READ }}');
  assert.equal(steps('        with:\n          approvals: off\n').some((step) => step.env.GH_TOKEN !== undefined), false);
  assert.equal(steps('').length, 3);
  const lister = steps('        with:\n          list-tests: true\n          listings: l.json\n');
  assert.equal(lister.at(-1).env.NB_LISTINGS, 'l.json');
  assert.match(lister.at(-1).run, /list-tests$/);
  assert.equal(actionSteps(workflowText('main')), null);
  // The record it names covers the move.
  git(repo, 'checkout', '-q', '-b', 'move');
  write(repo, '.github/workflows/noback.yml', workflowText('main'));
  commitAll(repo, 'from npm');
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 1);
  const record = cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'Noback comes from npm']);
  assert.equal(record.status, 0, record.stderr);
  commitAll(repo, 'the record');
  const after = cli(repo, ['check', '--base', 'main']);
  assert.equal(after.status, 0, after.stdout + after.stderr);
});
