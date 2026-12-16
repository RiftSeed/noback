// Round 15, track U. 16 Dec 2026, the replay of round 15 on six repositories Noback had never seen:
// lint, format and type-check configurations that only made the checks stricter, moved a setting to
// its new place with the same values, changed a key that decides no check, or swapped a plugin for its
// successor, stopped as loosenings. Each rule reads what the configuration enforces on both sides, and
// each careless form of it, which would let a check go, still stops. NB-265 to NB-279.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stricterNotes } from '../src/stricter.mjs';

const SECTIONS = ['tool.coverage', 'tool.mypy', 'tool.pylint', 'tool.pyright', 'tool.pytest', 'tool.ruff'];
const py = (before, after, context = {}) => stricterNotes('pyproject.toml', before, after, SECTIONS, context);
const toml = (lines) => `[project]\nname = "a"\n\n${lines.join('\n')}\n`;

const RUFF = toml(['[tool.ruff]', 'line-length = 88', '', '[tool.ruff.lint]', 'select = ["E", "F", "B"]', 'ignore = ["E731"]', '',
  '[tool.ruff.lint.per-file-ignores]', '"tests/*" = ["B011"]']);

test('NB-265 judge: a numeric limit moved the strict way passes, by a table of the direction of each key; moved the other way it stays judged', () => {
  const pylint = toml(['[tool.pylint.design]', 'max-args = 8', '', '[tool.pylint.format]', 'max-line-length = 120']);
  for (const [before, after] of [
    [RUFF, RUFF.replace('[tool.ruff.lint]', '[tool.ruff.lint]\nmccabe.max-complexity = 8')],
    [RUFF, RUFF.replace('ignore = ["E731"]', 'ignore = ["E731"]\n\n[tool.ruff.lint.pylint]\nmax-args = 4\nmax-branches = 10')],
    [pylint, pylint.replace('max-args = 8', 'max-args = 6')],
    [pylint, pylint.replace('max-line-length = 120', 'max-line-length = 100')],
    [pylint, pylint.replace('max-line-length = 120', '')],
    [toml(['[tool.coverage.report]', 'fail_under = 80']), toml(['[tool.coverage.report]', 'fail_under = 95'])],
  ]) assert.ok(py(before, after) !== null, after);
  for (const [before, after] of [
    [RUFF, RUFF.replace('[tool.ruff.lint]', '[tool.ruff.lint]\nmccabe.max-complexity = 12')],
    [pylint, pylint.replace('max-args = 8', 'max-args = 9')],
    [pylint, pylint.replace('max-line-length = 120', 'max-line-length = 140')],
    [pylint, pylint.replace('[tool.pylint.format]', '[tool.pylint."messages control"]\ndisable = ["C0114"]\n\n[tool.pylint.format]')],
    [toml(['[tool.coverage.report]', 'fail_under = 80']), toml(['[tool.coverage.report]', 'fail_under = 79'])],
  ]) assert.equal(py(before, after), null, after);
});

test('NB-266 judge: a ruff or flake8 rule set that still enforces every code the base enforced passes, selectors read as prefixes and ALL', () => {
  const narrow = toml(['[tool.ruff.lint]', 'select = ["B", "E", "F", "I", "UP", "W"]', 'ignore = ["E203", "E501", "E731"]', '',
    '[tool.ruff.lint.per-file-ignores]', '"tests/*" = ["E721"]']);
  const all = toml(['[tool.ruff.lint]', 'select = ["ALL"]', 'ignore = ["ANN", "C901", "D", "E501", "PLR0913", "EM", "TRY003"]', '',
    '[tool.ruff.lint.per-file-ignores]', '"tests/*" = ["ARG", "S101", "PLR2004"]']);
  const notes = py(narrow, all);
  assert.ok(notes !== null && notes.some((note) => note.includes('every code the base enforced is still enforced')), String(notes));
  // An ignore of a code the base did not select, and an ignore taken out.
  assert.ok(py(RUFF, RUFF.replace('ignore = ["E731"]', 'ignore = ["E731", "UP006", "PLR0913"]')) !== null);
  assert.ok(py(RUFF, RUFF.replace('ignore = ["E731"]', 'ignore = []')) !== null);
  // The careless forms: a code the base enforced, ignored project-wide, for a pattern, or by a prefix that covers it.
  for (const after of [
    all.replace('"ANN",', '"ANN", "B904",'), all.replace('"S101",', '"S101", "E721", "F401",'), all.replace('"D",', '"D", "B",'),
    all.replace('select = ["ALL"]', 'select = ["ALL"]\nextend-ignore = ["F"]'), all.replace('"tests/*" = [', '"src/*" = ["UP"]\n"tests/*" = ['),
    narrow.replace('select = ["B", "E", "F", "I", "UP", "W"]', 'select = ["B", "E", "F", "UP", "W"]'),
  ]) assert.equal(py(narrow, after), null, after);
  // E is pycodestyle, not flake8-errmsg (EM); PL stands for PLC, PLE, PLR and PLW.
  assert.ok(py(narrow, narrow.replace('ignore = ["E203", "E501", "E731"]', 'ignore = ["E203", "E501", "E731", "EM101"]')) !== null);
  assert.equal(py(toml(['[tool.ruff.lint]', 'select = ["PL"]']), toml(['[tool.ruff.lint]', 'select = ["PL"]', 'ignore = ["PLR0913"]'])), null);
  // flake8 reads plain prefixes, and its default ignore list where `ignore` is not written.
  const cfg = (lines) => `[flake8]\n${lines.join('\n')}\n`;
  const flake8 = (before, after) => stricterNotes('.flake8', cfg(before), cfg(after));
  assert.ok(flake8(['select = E,F,W', 'ignore = E203'], ['select = E,F,W,B', 'ignore = E203,B950']) !== null);
  assert.equal(flake8(['select = E,F,W', 'ignore = E203'], ['select = E,F,W', 'ignore = E203,EM101,E5']), null);
});

test('NB-271 judge: ruff lint settings moved between the top of its table and lint, with the same values, pass; a value changed on the way stays judged', () => {
  const old = toml(['[tool.ruff]', 'select = ["E", "F", "I", "B"]', 'ignore = ["B904"]', '', '[tool.ruff.isort]', 'combine-as-imports = true', '',
    '[tool.ruff.lint.per-file-ignores]', '"tests/*" = ["B011"]']);
  const moved = old.replace('[tool.ruff]\n', '[tool.ruff.lint]\n').replace('[tool.ruff.isort]', '[tool.ruff.lint.isort]');
  const notes = py(old, moved);
  assert.ok(notes !== null && notes.some((note) => note.includes('moved between the top of the table and lint')), String(notes));
  assert.ok(py(moved, old) !== null, 'the reverse move');
  assert.equal(py(old, moved.replace('ignore = ["B904"]', 'ignore = ["B904", "E402"]')), null);
  assert.equal(py(old, `${moved}\n[tool.ruff]\nselect = ["E"]\n`), null, 'a key written in both places with different values');
});

test('NB-274 judge: keys that decide no check pass with a note: ruff output, cache, src and the order of imports, the formatter, mypy output', () => {
  const base = toml(['[tool.ruff]', 'src = ["src"]', 'show-fixes = true', 'output-format = "full"', '', '[tool.ruff.lint]', 'select = ["E", "F", "I"]', '',
    '[tool.mypy]', 'strict = true', 'pretty = false']);
  for (const after of [
    base.replace('src = ["src"]', 'src = ["src", "tests", "examples"]'), base.replace('show-fixes = true\noutput-format = "full"\n', ''),
    base.replace('src = ["src"]', 'src = ["src"]\ncache-dir = ".cache/ruff"\nrequired-version = ">=0.6"'),
    base.replace('select = ["E", "F", "I"]', 'select = ["E", "F", "I"]\n\n[tool.ruff.lint.isort]\nknown-first-party = ["a"]\ncombine-as-imports = true'),
    base.replace('[tool.mypy]', '[tool.ruff.format]\nquote-style = "single"\n\n[tool.mypy]'),
    base.replace('pretty = false', 'pretty = true\nshow_error_codes = true\ncolor_output = false\nerror_summary = false\ncache_dir = ".m"'),
  ]) assert.ok(py(base, after) !== null, after);
  // Keys that can add or take out a finding stay judged; preview adds rules, so it may only be turned on.
  for (const after of [
    base.replace('src = ["src"]', 'src = ["src"]\nfix = true'), base.replace('src = ["src"]', 'src = ["src"]\nnamespace-packages = ["src/a"]'),
    base.replace('select = ["E", "F", "I"]', 'select = ["E", "F", "I"]\n\n[tool.ruff.lint.isort]\nrequired-imports = []'),
    base.replace('src = ["src"]', 'src = ["src"]\ntarget-version = "py38"'), base.replace('pretty = false', 'pretty = false\nfollow_imports = "skip"'),
  ]) assert.equal(py(base, after), null, after);
  assert.ok(py(base, base.replace('src = ["src"]', 'src = ["src"]\npreview = true')) !== null);
  assert.equal(py(base.replace('src = ["src"]', 'src = ["src"]\npreview = true'), base), null);
});

test('NB-275 judge: the line limit of E501 is read where it is in force; line-length then sets only the formatter', () => {
  const pinned = toml(['[tool.ruff]', 'line-length = 120', '', '[tool.ruff.lint]', 'select = ["E", "F"]']);
  // The formatter moved to 88 and the lint limit kept at 120 on its own.
  const split = pinned.replace('line-length = 120', 'line-length = 88').replace('select = ["E", "F"]', 'select = ["E", "F"]\n\n[tool.ruff.lint.pycodestyle]\nmax-line-length = 120');
  assert.ok(py(pinned, split) !== null);
  // Back to the default limit of 88.
  assert.ok(py(split, toml(['[tool.ruff.lint]', 'select = ["E", "F"]'])) !== null);
  // The formatter alone moves while the lint limit is written on both sides.
  assert.ok(py(split, split.replace('line-length = 88', 'line-length = 100')) !== null);
  // No rule reads the limit: E501 is enforced on neither side.
  const off = toml(['[tool.ruff]', 'line-length = 88', '', '[tool.ruff.lint]', 'select = ["F"]']);
  assert.ok(py(off, off.replace('line-length = 88', 'line-length = 120')) !== null);
  for (const after of [
    pinned.replace('line-length = 120', 'line-length = 140'), split.replace('max-line-length = 120', 'max-line-length = 130'),
    split.replace('\n[tool.ruff.lint.pycodestyle]\nmax-line-length = 120', '').replace('line-length = 88', 'line-length = 121'),
  ]) assert.equal(py(pinned, after), null, after);
});
