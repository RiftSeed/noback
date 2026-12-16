// Round 8, track E. 16 Dec 2026, replay after track D (docs/replay): a comment beside the test
// environments of tox.ini, reworded, stopped a change each time, and so did a comment in a judged
// section of pyproject.toml. The lead asked that "a comment-only edit passes" and that "a comment that
// hides a changed value still fails". The decision reads the text without its comments; the record
// stays bound to the digest of the raw file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { symlinkSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { onlyCommentsChanged, withoutComments } from '../src/comments.mjs';
import { cli, commitAll, config, git, lockOf, makeRepo, posixOnly, ratchet, write } from './helpers.mjs';

const same = (path, before, after) => assert.equal(onlyCommentsChanged(path, before, after), true, `${path}: ${JSON.stringify(after)}`);
const differs = (path, before, after) => assert.equal(onlyCommentsChanged(path, before, after), false, `${path}: ${JSON.stringify(after)}`);

test('NB-80 comments: TOML, INI and cfg read without # and ; comments outside strings', () => {
  const toml = '[tool.pytest.ini_options]\naddopts = "--strict-markers"  # strict\ntestpaths = ["tests"]\n';
  same('pyproject.toml', toml, '# the runner\n[tool.pytest.ini_options]\naddopts   =   "--strict-markers"\n\ntestpaths = ["tests"]  # where\n');
  differs('pyproject.toml', toml, toml.replace('"--strict-markers"', '"--strict-markers # x"'));
  differs('pyproject.toml', toml, toml.replace('addopts', '# addopts'));
  differs('pyproject.toml', toml, toml.replace('testpaths = ["tests"]', 'testpaths = ["tests", "more"]'));
  // A multi-line string is kept as it is, a # in it included.
  const multi = 'a = """\n  one # two\n"""\n';
  differs('ruff.toml', multi, multi.replace('# two', '# three'));
  same('ruff.toml', multi, `${multi}# end\n`);
  assert.equal(withoutComments('ruff.toml', 'a = "open\n'), null);
  assert.equal(withoutComments('ruff.toml', 'a = """open\n'), null);
  const ini = '[testenv]\n# the base\ndeps = pytest\ncommands =\n    pytest tests\n';
  same('tox.ini', ini, '[testenv]\n; the base, reworded\ndeps = pytest  # pinned later\ncommands =\n        pytest tests\n\n');
  same('setup.cfg', '[flake8]\nselect = E,F\n', '[flake8]\nselect = E,F ; later W\n');
  differs('tox.ini', ini, ini.replace('pytest tests', 'pytest tests || true'));
  differs('tox.ini', ini, ini.replace('deps = pytest', '# deps = pytest'));
  differs('tox.ini', ini, ini.replace('    pytest tests', 'pytest tests'));
  // A # with no space before it is part of the value.
  differs('tox.ini', ini, ini.replace('pytest tests', 'pytest tests#-x'));
});

test('NB-80 comments: JSON with comments, and YAML outside quotes and block scalars', () => {
  const ts = '{\n  "compilerOptions": {\n    "strict": true\n  }\n}\n';
  same('tsconfig.json', ts, '{\n  // the compiler\n  "compilerOptions": { /* all of it */ "strict": true }\n}\n');
  differs('tsconfig.json', ts, ts.replace('"strict": true', '// "strict": true'));
  differs('tsconfig.json', ts, ts.replace('"strict": true', '"strict": true, "x": "a // b"'));
  differs('tsconfig.json', '{ "a": "x // y" }', '{ "a": "x" }');
  assert.equal(withoutComments('tsconfig.json', '{ /* open '), null);
  const yml = 'on: [push]\njobs:\n  t:\n    steps:\n      - run: |\n          npm test # all\n      - name: "a # b"\n';
  same('.github/workflows/ci.yml', yml, `# the gate\n${yml.replace('on: [push]', 'on: [push]   # when')}\n`);
  differs('.github/workflows/ci.yml', yml, yml.replace('npm test # all', 'npm test # none'));
  differs('.github/workflows/ci.yml', yml, yml.replace('"a # b"', '"a # c"'));
  differs('.github/workflows/ci.yml', yml, yml.replace('      - run: |', '      # - run: |'));
  // A quote inside a plain value leaves the rest of its line as it is.
  differs('ci.yml', 'a: it\'s # x\n', 'a: it\'s # y\n');
  same('ci.yml', "a: 'it''s' # x\n", "a: 'it''s' # y\n");
  assert.equal(withoutComments('ci.yml', 'a: "open\n'), null);
});

test('NB-80 comments: JavaScript and TypeScript configurations without comments, strings, templates and regular expressions kept', () => {
  const js = "export default {\n  test: { include: ['test/**/*.test.ts'], exclude: [/fixtures\\//] },\n};\n";
  same('vitest.config.ts', js, "// the runner\nexport default {\n  /* tests */ test: { include: ['test/**/*.test.ts'],   exclude: [/fixtures\\//] }, // all\n};\n");
  differs('vitest.config.ts', js, js.replace("include: ['test/**/*.test.ts'], ", "// include: ['test/**/*.test.ts'], "));
  differs('vitest.config.ts', js, js.replace("'test/**/*.test.ts'", "'test/**/*.test.ts // x'"));
  differs('vitest.config.ts', js, js.replace("'test/**/*.test.ts'", "'test/**/*.test.ts  '"));
  differs('eslint.config.js', 'export default [`a ${b} // c`];\n', 'export default [`a ${b}`];\n');
  same('eslint.config.js', 'export default [`a ${ { b: 1 }.b }`];\n', 'export default [`a ${ /* x */ { b: 1 }.b }`];\n');
  same('vitest.config.ts', "export default { test: { include: ['a'] } };\n", "export default {\n  test: {\n    include: [\n      'a'\n    ]\n  }\n};\n");
  differs('vitest.config.ts', "export default { test: { include: ['a'] } };\n", "export default { test: { include: ['a'], } };\n");
  // A line break can end a statement: it is kept apart from a space.
  differs('eslint.config.js', 'const a = b\n(c)\n', 'const a = b (c)\n');
  same('eslint.config.js', 'const a = b\n(c)\n', 'const a = b /* one\ntwo */ (c)\n');
  // Unsure: an open literal, or a slash after a parenthesis.
  for (const text of ["const a = 'open\n", 'const a = `open', 'const a = /open\n', 'const a = (b) / 2 // c\n']) assert.equal(withoutComments('eslint.config.js', text), null, text);
  differs('eslint.config.js', 'const a = (b) / 2 // c\n', 'const a = (b) / 2 // d\n');
  differs('README.md', 'a', 'a <!-- b -->');
});

const n = ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' });

function judged(files, judge) {
  return makeRepo({ 'value.txt': '1\n', ...files, 'noback.json': config({ n }, { judge }), 'noback.lock.json': lockOf({ n: 1 }) });
}

function after(repo, path, text) {
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  write(repo, path, text);
  commitAll(repo, `edit ${path}`);
  return cli(repo, ['check', '--base', 'main']);
}

const TOX = '[tox]\nenv_list = py312\n\n[testenv]\n# the tests\ndeps = pytest\ncommands = pytest tests\n';

test('NB-80 judge: a judged file or section changed only in comments and whitespace passes with a note; a comment that hides a value still fails', () => {
  const repo = judged({
    'tox.ini': TOX, 'vitest.config.ts': "export default { test: { include: ['test/**'] } };\n", 'tsconfig.json': '{ "compilerOptions": { "strict": true } }\n',
  }, [{ glob: 'tox.ini', sections: ['[testenv]'] }, 'vitest.config.ts', 'tsconfig.json']);
  const reworded = after(repo, 'tox.ini', TOX.replace('# the tests', '# the tests, on every Python we ship'));
  assert.equal(reworded.status, 0, reworded.stdout);
  assert.match(reworded.stdout, /^note  judge change: only comments or whitespace changed, no record needed: tox\.ini$/m);
  const json = JSON.parse(cli(repo, ['check', '--base', 'main', '--json']).stdout);
  assert.deepEqual(json.loosenings, []);
  assert.ok(json.judge_changes.some((item) => item.message === 'only comments or whitespace changed, no record needed: tox.ini'), JSON.stringify(json.judge_changes));
  assert.equal(after(repo, 'vitest.config.ts', "// the runner\nexport default {\n  test: { include: ['test/**'] }\n};\n").status, 0);
  assert.equal(after(repo, 'tsconfig.json', '{\n  // checks\n  "compilerOptions": { "strict": true }\n}\n').status, 0);
  for (const [path, text] of [
    ['tox.ini', TOX.replace('commands = pytest tests', '# commands = pytest tests')],
    ['tox.ini', TOX.replace('commands = pytest tests', 'commands = pytest tests || true')],
    ['vitest.config.ts', "export default { test: { /* include: ['test/**'] */ } };\n"],
    ['tsconfig.json', '{ "compilerOptions": { // "strict": true\n } }\n'],
  ]) {
    const run = after(repo, path, text);
    assert.equal(run.status, 1, `${path}: ${text}\n${run.stdout}`);
    assert.match(run.stdout, new RegExp(`loosening not covered: judge:${path.replace('.', '\\.')}`));
  }
});

test('NB-80 judge: the list of signers is read raw, a comment in it included', () => {
  const signers = '.noback/signers.cfg';
  const repo = makeRepo({
    'value.txt': '1\n', [signers]: 'dev@example.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIA\n',
    'noback.json': config({ n }, { approval: { mode: 'signed', signers } }), 'noback.lock.json': lockOf({ n: 1 }),
  });
  const run = after(repo, signers, '# the people who sign\ndev@example.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIA\n');
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stdout, /loosening not covered: judge:\.noback\/signers\.cfg/);
});

test('NB-80 judge: a link is read raw, a space in the path it points to included', posixOnly, () => {
  const repo = judged({ 'a.json': '{}\n', 'b.json': '{}\n' }, ['conf.json']);
  symlinkSync('a.json', join(repo, 'conf.json'));
  commitAll(repo, 'a link');
  git(repo, 'checkout', '-q', '-B', 'change', 'main');
  write(repo, ' a.json', '{ "x": 1 }\n');
  unlinkSync(join(repo, 'conf.json'));
  symlinkSync(' a.json', join(repo, 'conf.json'));
  commitAll(repo, 'the link moved');
  const run = cli(repo, ['check', '--base', 'main']);
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stdout, /loosening not covered: judge:conf\.json/);
});
