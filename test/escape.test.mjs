import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, commitAll, git, matchRepo, matchRatchet, ratchet, config, lockOf, makeRepo, tmp, write } from './helpers.mjs';

const ESC = String.fromCharCode(0x1b);
const LS = String.fromCharCode(0x2028);

const counted = (name) => matchRepo({ [name]: 'TODO\n', 'ok.ts': 'x\n' }, 'TODO', ['**'], {}, { type: 'counts' });
const withSummary = (repo, args = ['check']) => {
  const summary = join(tmp(), 'summary.md');
  const result = cli(repo, args, { env: { GITHUB_STEP_SUMMARY: summary } });
  return { ...result, summary: readFileSync(summary, 'utf8') };
};
const linesOf = (text) => text.split(/\r\n|\n|\r|\u2028|\u2029/);

test('NB-36 output: a file named with a newline and a workflow command cannot start an output line with ::', () => {
  const repo = counted('a\n::warning::x.ts');
  const { status, stdout } = withSummary(repo);
  assert.equal(status, 1, stdout);
  const commands = linesOf(stdout).filter((line) => line.startsWith('::'));
  assert.equal(commands.length, 1, stdout);
  assert.ok(commands[0].startsWith('::error title=noback::'), commands[0]);
  assert.ok(stdout.includes('a\\n::warning::x.ts'), stdout);
  assert.ok(!cli(repo, ['check']).stdout.split('\n').some((line) => line.startsWith('::')));
});

test('NB-36 output: a control character in a path is printed escaped, never raw', () => {
  const repo = counted(`a${ESC}[31mred${LS}b\r.ts`);
  const { stdout } = withSummary(repo);
  assert.ok(stdout.includes('a\\x1b[31mred\\u2028b\\r.ts'), JSON.stringify(stdout));
  // eslint-disable-next-line no-control-regex
  assert.doesNotMatch(stdout, /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029]/);
});

test('NB-36 output: a set item with a control character is printed escaped', () => {
  const repo = makeRepo({
    'noback.json': config({ s: ratchet({ type: 'set', better: 'lower', run: "printf 'ok\\n\\033[2Jclear\\n'" }) }),
    'noback.lock.json': lockOf({ s: ['ok'] }),
  });
  const { stdout } = cli(repo, ['check']);
  assert.ok(stdout.includes('+ \\x1b[2Jclear'), JSON.stringify(stdout));
  assert.ok(!stdout.includes(ESC));
});

test('NB-36 output: percent signs in an annotation are escaped the way GitHub reads them', () => {
  const repo = counted('100%.ts');
  const { stdout } = withSummary(repo);
  const [command] = linesOf(stdout).filter((line) => line.startsWith('::error'));
  assert.ok(command.includes('100%25.ts'), command);
});

test('NB-36 summary: a key that looks like a table row cannot add a row', () => {
  const repo = counted('x | y | pass |.ts');
  const { summary } = withSummary(repo);
  const rows = linesOf(summary).filter((line) => line.startsWith('|'));
  assert.equal(rows.length, 3, summary);
  assert.ok(!summary.includes('x | y | pass |'), summary);
  assert.ok(summary.includes('x \\| y \\| pass \\|.ts'), summary);
});

test('NB-36 summary: Markdown syntax and control characters in a cell are escaped', () => {
  const repo = counted(`<b>[a](b)*_\`${ESC}.ts`);
  const { summary } = withSummary(repo);
  assert.ok(summary.includes('\\<b\\>\\[a\\]'), summary);
  assert.ok(summary.includes('\\*\\_\\`\\\\x1b.ts'), summary);
  assert.ok(!summary.includes(ESC));
});

test('NB-36 errors: an error message that carries repository text is escaped', () => {
  const repo = makeRepo({
    'noback.json': `{"version":1,"ratchets":{"a${LS}b":{"type":"number","better":"lower","run":"echo 1","why":"w"}}}`,
  });
  const { status, stderr } = cli(repo, ['check']);
  assert.equal(status, 2);
  assert.ok(stderr.includes('a\\u2028b'), JSON.stringify(stderr));
  assert.ok(!stderr.includes(LS));
});

test('NB-36 output: a judge file whose path has a control character is escaped in the loosening lines', () => {
  const repo = matchRepo({ 'src/a.ts': 'x\n', 'judge/base.mjs': 'x\n' }, 'TODO', ['src/**'], 0);
  git(repo, 'checkout', '-q', 'main');
  write(repo, 'noback.json', config({ t: matchRatchet('TODO', ['src/**']) }, { judge: ['judge/**'] }));
  commitAll(repo, 'judge globs');
  git(repo, 'checkout', '-q', '-b', 'attack');
  write(repo, 'judge/x\n::notice::y.mjs', 'x\n');
  commitAll(repo, 'sneak');
  const { stdout } = cli(repo, ['check', '--base', 'main']);
  assert.ok(stdout.includes('judge:judge/x\\n::notice::y.mjs'), stdout);
  assert.ok(!stdout.split('\n').some((line) => line.startsWith('::')), stdout);
});
