import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathBytes, pathText } from '../src/paths.mjs';
import { anyByteNames, cli, commitAll, config, git, lockOf, makeRepo, ratchet } from './helpers.mjs';

// A path with a byte that is not UTF-8: the name is bytes, not text.
const name = (head, byte, tail) => Buffer.concat([Buffer.from(head), Buffer.from([byte]), Buffer.from(tail)]);
const put = (repo, path, text) => {
  const full = Buffer.concat([Buffer.from(`${repo}/`), path]);
  mkdirSync(Buffer.from(join(repo, path.subarray(0, path.lastIndexOf(0x2f)).toString('latin1'))), { recursive: true });
  writeFileSync(full, text);
};
const counted = (extra = {}) => ratchet({ type: 'counts', better: 'lower', match: { pattern: '@ts-ignore', in: ['src/**'] }, ...extra });

test('NB-07 bytes: a tracked file whose name is not valid UTF-8 is read and counted under an escaped name', anyByteNames, () => {
  const repo = makeRepo({ 'src/ok.ts': 'fine\n', 'noback.json': config({ s: counted() }), 'noback.lock.json': lockOf({ s: {} }) });
  put(repo, name('src/b', 0xff, '.ts'), '// @ts-ignore\n');
  commitAll(repo, 'a name made of bytes');
  const { status, stdout, stderr } = cli(repo, ['check']);
  assert.equal(status, 1, stderr + stdout);
  assert.ok(stdout.includes('src/b\\xff.ts   0 → 1'), stdout);
  assert.ok(!stdout.includes('�'), 'no replacement character');
});

test('NB-07 bytes: a name that is valid UTF-8 keeps its characters', () => {
  const repo = makeRepo({ 'src/é😀.ts': '// @ts-ignore\n', 'noback.json': config({ s: counted() }), 'noback.lock.json': lockOf({ s: {} }) });
  assert.match(cli(repo, ['check']).stdout, /src\/é😀\.ts {3}0 → 1/);
});

test('NB-07 bytes: a tracked file that is gone from the working tree is skipped, a present one is not', anyByteNames, () => {
  const repo = makeRepo({ 'src/ok.ts': '// @ts-ignore\n', 'noback.json': config({ s: counted() }), 'noback.lock.json': lockOf({ s: { 'src/ok.ts': 1 } }) });
  put(repo, name('src/gone', 0xfe, '.ts'), '// @ts-ignore\n');
  commitAll(repo, 'two files');
  rmSync(Buffer.concat([Buffer.from(`${repo}/`), name('src/gone', 0xfe, '.ts')]));
  assert.equal(cli(repo, ['check']).status, 0);
});

function judgeRepo() {
  const repo = makeRepo({
    'v.txt': '1\n',
    'noback.json': config({ n: ratchet({ type: 'number', better: 'lower', run: 'cat v.txt' }) }, { judge: ['scripts/**'] }),
    'noback.lock.json': lockOf({ n: 1 }),
  });
  put(repo, name('scripts/m', 0xff, '.sh'), 'one\n');
  commitAll(repo, 'judge file with a byte name');
  git(repo, 'checkout', '-q', '-b', 'feature');
  return repo;
}

test('NB-07 bytes: a judge file with a non-UTF-8 name is a loosening under its escaped name, and a record covers it', anyByteNames, () => {
  const repo = judgeRepo();
  put(repo, name('scripts/m', 0xff, '.sh'), 'two\n');
  const first = cli(repo, ['check', '--base', 'main']);
  assert.equal(first.status, 1, first.stdout);
  assert.ok(first.stdout.includes('judge file changed: scripts/m\\xff.sh'), first.stdout);
  assert.equal(cli(repo, ['deviate', '--judge', '--base', 'main', '--why', 'the measure was reworked']).status, 0);
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 0);
  put(repo, name('scripts/m', 0xff, '.sh'), 'three\n');
  assert.equal(cli(repo, ['check', '--base', 'main']).status, 1, 'a later edit is not covered');
});

test('NB-07 bytes: a judge file with a non-UTF-8 name that is deleted or added is named', anyByteNames, () => {
  const repo = judgeRepo();
  rmSync(Buffer.concat([Buffer.from(`${repo}/`), name('scripts/m', 0xff, '.sh')]));
  put(repo, name('scripts/n', 0xfe, '.sh'), 'new\n');
  const { status, stdout } = cli(repo, ['check', '--base', 'main']);
  assert.equal(status, 1);
  assert.ok(stdout.includes('judge file deleted: scripts/m\\xff.sh'), stdout);
  assert.ok(stdout.includes('judge file added: scripts/n\\xfe.sh'), stdout);
});

test('NB-07 bytes: the text of a path keeps valid UTF-8, escapes each invalid byte, and maps back to the same bytes', () => {
  const cases = [
    [Buffer.from('src/é😀.ts'), 'src/é😀.ts'],
    [Buffer.from([0x61, 0xff, 0x62]), 'a\\xffb'],
    [Buffer.from([0xc3]), '\\xc3'],
    [Buffer.from([0xe2, 0x82]), '\\xe2\\x82'],
    [Buffer.from([0xc0, 0xaf]), '\\xc0\\xaf'],
    [Buffer.from([0xed, 0xa0, 0x80]), '\\xed\\xa0\\x80'],
    [Buffer.from([0xc3, 0xa9, 0xff]), '\u00e9\\xff'],
    // A valid name that spells an escape keeps its backslash apart, so no two names share a text.
    [Buffer.from('a\\xff'), 'a\\x5cxff'],
    [Buffer.from('a\\xzz\\'), 'a\\xzz\\'],
  ];
  for (const [bytes, text] of cases) {
    assert.equal(pathText(bytes), text);
    assert.ok(pathBytes(text).equals(bytes), text);
  }
});
