// 18 Dec 2026, the evaluators of the last round (family C): a scope that widens at the same count, new
// suppression markers, and the files that make the rules loosened with no note. NB-488 to NB-495.
import test from 'node:test';
import assert from 'node:assert/strict';
import { starterConfig } from '../src/starter.mjs';
import { cli, commitAll, config, git, lockOf, makeRepo, write } from './helpers.mjs';

const suppressions = () => starterConfig([]).ratchets.suppressions;
const lockFor = (counts) => lockOf({ suppressions: counts });

// A repo on main with one source file, the starter's suppressions ratchet locked at its count; then a branch.
function suppressionRepo(files, counts) {
  const repo = makeRepo({ ...files, 'noback.json': config({ suppressions: suppressions() }), 'noback.lock.json': lockFor(counts) });
  git(repo, 'checkout', '-q', '-b', 'feature');
  return repo;
}
const check = (repo) => cli(repo, ['check', '--base', 'main']);

// NB-488, NB-489: a suppression that names less than it did is a step back at the same count.
const WIDENINGS = [
  ['a file-wide disable in place of a disable-next-line', 'a.js', 'x();\n// eslint-disable-next-line no-console\nconsole.log(1);\n', 'x();\n/* eslint-disable */\nconsole.log(1);\n'],
  ['the rule dropped from an eslint-disable-line', 'a.js', 'console.log(1); // eslint-disable-line no-console\n', 'console.log(1); // eslint-disable-line\n'],
  ['the code dropped from a noqa', 'a.py', 'x = 1  # noqa: E501\n', 'x = 1  # noqa\n'],
  ['the code dropped from a type ignore', 'a.py', 'x = y.z  # type: ignore[attr-defined]\n', 'x = y.z  # type: ignore\n'],
];
for (const [label, file, before, after] of WIDENINGS) {
  test(`NB-488 widened: ${label} stops at the same count`, () => {
    const repo = suppressionRepo({ [file]: before }, { [file]: 1 });
    write(repo, file, after);
    commitAll(repo, 'widen');
    const run = check(repo);
    assert.equal(run.status, 1, run.stdout);
    assert.match(run.stdout, new RegExp(`suppressions[\\s\\S]*${file.replace('.', '\\.')}`));
  });
}

test('NB-488 widened: naming a rule where there was none, and moving a narrow marker, still pass', () => {
  const repo = suppressionRepo({ 'a.py': 'x = 1  # noqa\n', 'b.py': 'y = 2\n', 'c.py': 'z = 3  # noqa: E501\n' }, { 'a.py': 1, 'c.py': 1 });
  write(repo, 'a.py', 'x = 1  # noqa: E501\n');
  write(repo, 'c.py', 'z = 3\n');
  write(repo, 'b.py', 'y = 2  # noqa: E501\n');
  write(repo, 'noback.lock.json', lockFor({ 'a.py': 1, 'b.py': 1 }));
  commitAll(repo, 'narrow and move');
  const run = check(repo);
  assert.equal(run.status, 0, run.stdout);
});

test('NB-488 widened: a marker that stays as it is, in a file that changed, passes', () => {
  const repo = suppressionRepo({ 'a.js': '// eslint-disable-next-line no-console\nconsole.log(1);\n' }, { 'a.js': 1 });
  write(repo, 'a.js', '// eslint-disable-next-line no-console\nconsole.log(2);\nconsole.log(3);\n');
  commitAll(repo, 'unrelated edit');
  assert.equal(check(repo).status, 0);
});

// The 0.2.1 replay on click, 18 Dec 2026: the lock tighten wrote with the swap of NB-488 could not be settled.
test('NB-520 widened: a narrow skip removed beside new skips the change explains is settled by the approval, as tighten wrote it', () => {
  const skips = starterConfig(['**/test_*.py'], { python: true }).ratchets['skipped-tests'];
  const body = (name) => `def ${name}():\n    assert run()\n\n\n`;
  const windows = '@pytest.mark.skipif(WIN, reason="w")\n';
  const flaky = '@pytest.mark.skipif(\n    MAC and sys.version_info >= (3, 13) and not sys._is_gil_enabled(),\n    reason="flaky",\n)\n';
  const repo = makeRepo({
    'tests/test_u.py': `import pytest\n\n\n${windows}${body('test_a')}${flaky}${body('test_b')}`,
    '.noback/approvers': 'alice\n',
    'noback.json': config({ 'skipped-tests': skips }, { approval: { mode: 'review', approvers: '.noback/approvers' } }),
    'noback.lock.json': lockOf({ 'skipped-tests': { 'tests/test_u.py': 2 } }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'tests/test_u.py', `import pytest\n\n\n${windows}${body('test_a')}${body('test_b')}${windows}${body('test_c')}${windows}${body('test_d')}`);
  commitAll(repo, 'change');
  assert.equal(cli(repo, ['tighten', '--base', 'main']).status, 0);
  commitAll(repo, 'tighten');
  const report = JSON.parse(cli(repo, ['check', '--base', 'main', '--json']).stdout);
  const lock = report.loosenings.find((item) => item.key === 'lock:skipped-tests');
  assert.equal(lock?.covered, true, JSON.stringify(report.loosenings));
  assert.equal(lock?.settled, true);
});

// NB-490, NB-491: the range and line suppressions of ruff are counted; the formatter switches are not.
const countOf = (pattern, text) => (text.match(new RegExp(pattern, 'gm')) ?? []).length;
test('NB-490 ruff: disable and ignore are counted as suppressions, enable and the formatter switches are not', () => {
  const { pattern, narrow } = suppressions().match;
  for (const line of ['# ruff: disable[E501]', '# ruff: disable', '# ruff: ignore[E501]', '# ruff: ignore', '# ruff: file-ignore[E501]', '# ruff: noqa: E501']) {
    assert.equal(countOf(pattern, line), 1, line);
  }
  for (const line of ['# ruff: enable[E501]', '# ruff: enable', '# fmt: off', '# fmt: on', '# fmt: skip', '# ruff: isort: skip_file', 'x = 1  # ruff is a linter']) {
    assert.equal(countOf(pattern, line), 0, line);
  }
  assert.equal(countOf(narrow, '# ruff: ignore[E501]'), 1);
  for (const line of ['# ruff: disable[E501]', '# ruff: ignore', '# ruff: file-ignore[E501]']) assert.equal(countOf(narrow, line), 0, line);
});

test('NB-491 ruff: a `# fmt: off` is no rise, and a new range suppression is one (NB-490)', () => {
  const repo = suppressionRepo({ 'a.py': 'x = 1\n' }, { 'a.py': 0 });
  write(repo, 'a.py', 'x = 1\n# fmt: off\ny = [1,2]\n# fmt: on\n');
  commitAll(repo, 'format switch');
  assert.equal(check(repo).status, 0);
  write(repo, 'a.py', 'x = 1\n# ruff: disable[E501]\ny = 2\n# ruff: enable[E501]\n');
  commitAll(repo, 'range');
  const run = check(repo);
  assert.equal(run.status, 1, run.stdout);
});

// NB-492 to NB-495: the files that give the rules their owners, and the line that makes the lock merge by hand.
const n = { why: 'because it matters', type: 'number', better: 'lower', run: 'cat value.txt' };
const OWNERS = '# Written by noback init\n/.noback/ @alice\n/noback.json @alice\n/.github/ @alice\n';
const ATTRIBUTES = '# Written by noback init: two branches that both moved the lock meet in a conflict.\nnoback.lock.json merge=binary\n';
function ownedRepo(files = {}) {
  const repo = makeRepo({ 'value.txt': '3\n', 'src/app.js': 'x\n', 'noback.json': config({ n }), 'noback.lock.json': lockOf({ n: 3 }), ...files });
  git(repo, 'checkout', '-q', '-b', 'feature');
  return repo;
}
const owned = (files = {}) => ownedRepo({ '.github/CODEOWNERS': OWNERS, '.gitattributes': ATTRIBUTES, ...files });

const LOSSES = [
  ['an emptied CODEOWNERS', '# nobody\n'],
  ['lines that name no owner', '/.noback/\n/noback.json\n/.github/\n'],
  ['a later line that gives the rules to nobody', `${OWNERS}/noback.json\n/.noback/\n`],
  ['owners moved to other paths only', '/src/ @alice\n'],
];
for (const [label, text] of LOSSES) {
  test(`NB-492 codeowners: ${label} stops, as the owners of the rules are gone`, () => {
    const repo = owned();
    write(repo, '.github/CODEOWNERS', text);
    commitAll(repo, 'owners');
    const run = check(repo);
    assert.equal(run.status, 1, run.stdout);
    assert.match(run.stdout, /loosening not covered: owners/);
  });
}

test('NB-492 codeowners: the deleted CODEOWNERS file stops', () => {
  const repo = owned();
  git(repo, 'rm', '-q', '.github/CODEOWNERS');
  commitAll(repo, 'drop owners');
  const run = check(repo);
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stdout, /loosening not covered: owners/);
});

test('NB-493 codeowners: another owner, an owner added, an unrelated line and a file moved to another place pass', () => {
  for (const text of [OWNERS.replaceAll('@alice', '@bob'), `${OWNERS}/docs/ @carol\n`, `${OWNERS}/noback.json @alice @bob\n`, `/src/ @dave\n${OWNERS}`]) {
    const repo = owned();
    write(repo, '.github/CODEOWNERS', text);
    commitAll(repo, 'owners');
    const run = check(repo);
    assert.equal(run.status, 0, run.stdout);
  }
  const moved = owned();
  git(moved, 'mv', '.github/CODEOWNERS', 'CODEOWNERS');
  commitAll(moved, 'move');
  assert.equal(check(moved).status, 0);
  const none = ownedRepo({ '.github/CODEOWNERS': '/src/ @alice\n' });
  write(none, '.github/CODEOWNERS', '/src/ @bob\n');
  commitAll(none, 'a base that never owned the rules');
  assert.equal(check(none).status, 0);
});

test('NB-494 attributes: an emptied .gitattributes, or the lock line made to name no merge rule, stops', () => {
  for (const text of ['', '*.png binary\n', 'noback.lock.json text\n']) {
    const repo = owned();
    write(repo, '.gitattributes', text);
    commitAll(repo, 'attributes');
    const run = check(repo);
    assert.equal(run.status, 1, run.stdout);
    assert.match(run.stdout, /loosening not covered: attributes/);
  }
  const gone = owned();
  git(gone, 'rm', '-q', '.gitattributes');
  commitAll(gone, 'drop attributes');
  assert.equal(check(gone).status, 1);
});

test('NB-495 attributes: an unrelated line, and a base with none pass', () => {
  for (const text of [`${ATTRIBUTES}*.png binary\n`, `*.png binary\n${ATTRIBUTES}`]) {
    const repo = owned();
    write(repo, '.gitattributes', text);
    commitAll(repo, 'attributes');
    assert.equal(check(repo).status, 0, text);
  }
  const bare = ownedRepo();
  write(bare, '.gitattributes', '*.png binary\n');
  commitAll(bare, 'first attributes');
  assert.equal(check(bare).status, 0);
});

// NB-489: a widening is settled as a new bare finding is: not by the approval alone.
test('NB-489 widened: in mode review the approval of the pull request does not settle a widening, a record does', () => {
  const repo = makeRepo({
    'a.py': 'x = 1  # noqa: E501\n', '.noback/approvers': 'alice\n',
    'noback.json': config({ suppressions: suppressions() }, { approval: { mode: 'review', approvers: '.noback/approvers' } }),
    'noback.lock.json': lockFor({ 'a.py': 1 }),
  });
  git(repo, 'checkout', '-q', '-b', 'feature');
  write(repo, 'a.py', 'x = 1  # noqa\n');
  commitAll(repo, 'widen');
  const run = check(repo);
  assert.equal(run.status, 1, run.stdout);
  assert.doesNotMatch(run.stdout, /settled/);
});

// NB-496 to NB-499 (18 Dec 2026, found by the 0.2.1 fresh-eyes attack): the effective merge attribute of the lock.
const ATTRIBUTE_LOOSENINGS = [
  ['merge=text', 'noback.lock.json merge=text\n'],
  ['a later *.json merge=text', `${ATTRIBUTES}*.json merge=text\n`],
  ['a later line for the lock with merge=text', `${ATTRIBUTES}noback.lock.json merge=text\n`],
  ['a later * !merge', `${ATTRIBUTES}* !merge\n`],
  ['a made-up driver', 'noback.lock.json merge=noconflict\n'],
  ['merge=union', '/noback.lock.json merge=union\n'],
  ['a macro that sets merge', '[attr]soft merge\nnoback.lock.json soft\n'],
  ['a later line that leaves binary for text', `${ATTRIBUTES}noback.lock.json -binary merge\n`],
];
for (const [label, text] of ATTRIBUTE_LOOSENINGS) {
  test(`${label.startsWith('a later') ? 'NB-499' : 'NB-496'} attributes: ${label} stops, as git then merges the lock as text`, () => {
    const repo = owned();
    write(repo, '.gitattributes', text);
    commitAll(repo, 'attributes');
    const run = check(repo);
    assert.equal(run.status, 1, run.stdout);
    assert.match(run.stdout, /loosening not covered: attributes/);
  });
}

const SAFE_ATTRIBUTES = [
  ['the binary macro', 'noback.lock.json binary\n'],
  ['an unset merge', 'noback.lock.json -merge\n'],
  ['a pattern at any depth', '**/noback.lock.json merge=binary\n'],
  ['an anchored pattern', '/noback.lock.json merge=binary\n'],
  ['a glob', '*.lock.json merge=binary\n'],
  ['a macro defined by the file', '[attr]hand -merge\nnoback.lock.json hand\n'],
  ['a later line that restores it', `${ATTRIBUTES}*.json merge=text\nnoback.lock.json merge=binary\n`],
];
for (const [label, text] of SAFE_ATTRIBUTES) {
  test(`NB-497 attributes: ${label} keeps the lock merged by hand and passes`, () => {
    const repo = owned();
    write(repo, '.gitattributes', text);
    commitAll(repo, 'attributes');
    const run = check(repo);
    assert.equal(run.status, 0, run.stdout);
  });
}

test('NB-498 attributes: a line for another path or a later *.png merge=text does not touch the lock', () => {
  const repo = owned();
  write(repo, '.gitattributes', `${ATTRIBUTES}*.png merge=text\nsub/noback.lock.json merge=text\n/other/* merge=text\n`);
  commitAll(repo, 'attributes');
  assert.equal(check(repo).status, 0);
});

// NB-500: the records are named <date>-<ratchet>-<hash>.json; the probe must look like one.
for (const line of ['/.noback/deviations/2*', '*-*.json']) {
  test(`NB-500 codeowners: a later ${line} with no owner stops, as the real records have nobody`, () => {
    const repo = owned();
    write(repo, '.github/CODEOWNERS', `${OWNERS}${line}\n`);
    commitAll(repo, 'owners');
    const run = check(repo);
    assert.equal(run.status, 1, run.stdout);
    assert.match(run.stdout, /loosening not covered: owners/);
  });
}

// NB-501: GitHub ignores a CODEOWNERS over 3 MB.
test('NB-501 codeowners: a file over 3 MB stops, one just under it passes', () => {
  const pad = (bytes) => `# ${'x'.repeat(bytes)}\n`;
  const big = owned();
  write(big, '.github/CODEOWNERS', `${OWNERS}${pad(3 * 1024 * 1024)}`);
  commitAll(big, 'huge');
  const run = check(big);
  assert.equal(run.status, 1, run.stdout);
  assert.match(run.stdout, /loosening not covered: owners/);
  const fine = owned();
  write(fine, '.github/CODEOWNERS', `${OWNERS}${pad(3 * 1024 * 1024 - 1024)}`);
  commitAll(fine, 'large');
  assert.equal(check(fine).status, 0);
});

test('NB-501 codeowners: a base over 3 MB was no owner, so the change is no loss', () => {
  const repo = ownedRepo({ '.github/CODEOWNERS': `${OWNERS}# ${'x'.repeat(3 * 1024 * 1024)}\n`, '.gitattributes': ATTRIBUTES });
  write(repo, '.github/CODEOWNERS', '# nobody\n');
  commitAll(repo, 'owners');
  assert.equal(check(repo).status, 0);
});

// NB-516: 18 Dec 2026, found by the 0.2.1 fresh-eyes attack: `# noqa: E501` made `# noqa : E501` (bare for flake8) passed.
test('NB-516 widened: a noqa whose colon moved away from the word is a bare noqa and stops at the same count', () => {
  const repo = suppressionRepo({ 'a.py': 'x = 1  # noqa: E501\n' }, { 'a.py': 1 });
  write(repo, 'a.py', 'x = 1  # noqa : E501\n');
  commitAll(repo, 'widen');
  const run = check(repo);
  assert.equal(run.status, 1, run.stdout);
});
