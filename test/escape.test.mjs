import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { escapeSummary, escapeText } from '../src/escape.mjs';
import { cli, commitAll, config, git, lockOf, makeRepo, matchRatchet, matchRepo, posixOnly, ratchet, tmp, write } from './helpers.mjs';

const ESC = String.fromCharCode(0x1b);
const LS = String.fromCharCode(0x2028);

const counted = (name) => matchRepo({ [name]: 'TODO\n', 'ok.ts': 'x\n' }, 'TODO', ['**'], {}, { type: 'counts' });
const withSummary = (repo, args = ['check']) => {
  const summary = join(tmp(), 'summary.md');
  const result = cli(repo, args, { env: { GITHUB_STEP_SUMMARY: summary } });
  return { ...result, summary: readFileSync(summary, 'utf8') };
};
const linesOf = (text) => text.split(/\r\n|\n|\r|\u2028|\u2029/);

test('NB-36 output: a file named with a newline and a workflow command cannot start an output line with ::', posixOnly, () => {
  const repo = counted('a\n::warning::x.ts');
  const { status, stdout } = withSummary(repo);
  assert.equal(status, 1, stdout);
  const commands = linesOf(stdout).filter((line) => line.startsWith('::'));
  assert.equal(commands.length, 1, stdout);
  assert.ok(commands[0].startsWith('::error title=noback::'), commands[0]);
  assert.ok(stdout.includes('a\\n::warning::x.ts'), stdout);
  assert.ok(!cli(repo, ['check']).stdout.split('\n').some((line) => line.startsWith('::')));
});

test('NB-36 output: a control character in a path is printed escaped, never raw', posixOnly, () => {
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

test('NB-36 summary: a key that looks like a table row cannot add a row', posixOnly, () => {
  const repo = counted('x | y | pass |.ts');
  const { summary } = withSummary(repo);
  const rows = linesOf(summary).filter((line) => line.startsWith('|'));
  assert.equal(rows.length, 3, summary);
  assert.ok(!summary.includes('x | y | pass |'), summary);
  assert.ok(summary.includes('x &#124; y &#124; pass &#124;.ts'), summary);
});

test('NB-36 summary: Markdown syntax and control characters in a cell are escaped', posixOnly, () => {
  const repo = counted(`<b>[a](b)*_\`${ESC}.ts`);
  const { summary } = withSummary(repo);
  assert.ok(summary.includes('&#60;b&#62;&#91;a&#93;&#40;b&#41;&#42;_&#96;&#27;.ts'), summary);
  assert.ok(!summary.includes(ESC));
  assert.doesNotMatch(summary, /<b>|\[a\]/);
});

test('NB-36 summary: a key that is a URL leaves no literal :// in the summary, so no link can come out of it', posixOnly, () => {
  // A file name cannot hold two slashes in a row, but a key from a measure can.
  const repo = makeRepo({
    'noback.json': config({ c: ratchet({ type: 'counts', better: 'lower', run: 'echo \'{"http://example.com/x": 1}\'' }) }),
    'noback.lock.json': lockOf({ c: {} }),
  });
  const { summary } = withSummary(repo);
  assert.ok(!summary.includes('://'), summary);
  assert.ok(summary.includes('http&#58;//example.com/x'), summary);
});

test('NB-36 summary: a character outside the basic plane is one reference of its code point', () => {
  const repo = counted('a😀.ts');
  assert.ok(withSummary(repo).summary.includes('a&#128512;.ts'));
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

test('NB-36 output: a judge file whose path has a control character is escaped in the loosening lines', posixOnly, () => {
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

test('NB-36 output: a root file named ::warning::forged cannot start a workflow command', posixOnly, () => {
  const repo = counted('::warning::forged');
  const { status, stdout } = withSummary(repo);
  assert.equal(status, 1, stdout);
  const commandLike = linesOf(stdout).filter((line) => /^\s*::/.test(line));
  assert.equal(commandLike.length, 1, stdout);
  assert.ok(commandLike[0].startsWith('::error title=noback::'), commandLike[0]);
  assert.ok(stdout.includes('\\x3a:warning::forged'), stdout);
  const plain = cli(repo, ['check']).stdout;
  assert.ok(!linesOf(plain).some((line) => /^\s*::/.test(line)), plain);
  assert.ok(!linesOf(plain).some((line) => /^\s*:/.test(line) && !line.includes('\\x3a')), plain);
});

test('NB-36 output: a name with a right-to-left override is printed as \\u202e', () => {
  const repo = counted(`src/${String.fromCharCode(0x202e)}gnp.ts`);
  const { stdout } = withSummary(repo);
  assert.ok(stdout.includes('src/\\u202egnp.ts'), stdout);
  assert.ok(!stdout.includes(String.fromCharCode(0x202e)));
});

test('NB-36 escape: every character of category C and the line separators is escaped, nothing else is', () => {
  const cases = [
    [String.fromCharCode(0x200b), '\\u200b'],
    [String.fromCharCode(0xfeff), '\\ufeff'],
    [String.fromCharCode(0xad), '\\xad'],
    [String.fromCharCode(0xe000), '\\ue000'],
    [String.fromCharCode(0x378), '\\u0378'],
    [String.fromCharCode(0xd800), '\\ud800'],
    [String.fromCodePoint(0xf0000), '\\u{f0000}'],
    [String.fromCodePoint(0xe0001), '\\u{e0001}'],
    [LS, '\\u2028'],
    [String.fromCharCode(0x2029), '\\u2029'],
    [ESC, '\\x1b'],
    ['\n', '\\n'],
  ];
  for (const [raw, shown] of cases) assert.equal(escapeText(`a${raw}b`), `a${shown}b`);
  assert.equal(escapeText('é😀 ok-_./'), 'é😀 ok-_./');
});

test('NB-36 escape: a leading colon is written as \\x3a, and only the first one', () => {
  assert.equal(escapeText('::warning::x'), '\\x3a:warning::x');
  assert.equal(escapeText(':a'), '\\x3aa');
  assert.equal(escapeText('  ::x'), '  \\x3a:x');
  assert.equal(escapeText('a::x'), 'a::x');
});

test('NB-36 summary: every character outside letters, digits, space and . _ / - is a decimal reference', () => {
  assert.equal(escapeSummary('a-b_c.d/e f9'), 'a-b_c.d/e f9');
  assert.equal(escapeSummary(':|<>[]()*`\\"&#'), '&#58;&#124;&#60;&#62;&#91;&#93;&#40;&#41;&#42;&#96;&#92;&#34;&#38;&#35;');
  assert.equal(escapeSummary('é'), '&#233;');
});

test('NB-36 output: no kind of leading space lets a name start a line with ::', () => {
  for (const lead of ['', ' ', '\t', ' ', '　', '   ']) {
    const shown = escapeText(`${lead}::error::forged`);
    assert.doesNotMatch(shown, /^\s*::/u, JSON.stringify(lead));
  }
});
