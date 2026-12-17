// NB-234: Round 14, track R. 16 Dec 2026, a fresh evaluator renamed `tests/test_tax.py` to
// `tests/tax_test.py`, which pytest still collects, and it stopped: the assertions ratchet read
// `test_*.py` only. pytest collects `test_*.py` and `*_test.py` by default, and `python_files` in its
// configuration replaces both. The configuration is read as pytest finds it at the root, first of
// `pytest.ini`, `.pytest.ini`, `pyproject.toml` (`[tool.pytest.ini_options]`, or `[tool.pytest]`),
// `tox.ini` (`[pytest]`) and `setup.cfg` (`[tool:pytest]`), and only when `python_files` is written as
// data: a list of names, or names apart by white space. Anything else leaves the defaults.
import { parseIni, parseToml } from './configdata.mjs';

export const PYTEST_DEFAULT_FILES = ['test_*.py', '*_test.py'];
const NAME = /^[\w.*?[\]!-]+$/;

const namesOf = (value) => {
  const names = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/\s+/).filter(Boolean) : null;
  if (names === null || names.length === 0 || !names.every((name) => typeof name === 'string' && NAME.test(name))) return null;
  return names;
};

function readOr(parse, text) {
  try {
    return parse(text);
  } catch {
    return null;
  }
}

// Each file pytest may read, and the section where it keeps its options, or null when it keeps none.
const SOURCES = [
  ['pytest.ini', (text) => readOr(parseIni, text)?.pytest ?? {}],
  ['.pytest.ini', (text) => readOr(parseIni, text)?.pytest ?? {}],
  ['pyproject.toml', (text) => {
    const tool = readOr(parseToml, text)?.tool?.pytest;
    return tool === undefined || tool === null ? null : tool.ini_options ?? tool;
  }],
  ['tox.ini', (text) => readOr(parseIni, text)?.pytest ?? null],
  ['setup.cfg', (text) => readOr(parseIni, text)?.['tool:pytest'] ?? null],
];

// The file names pytest collects as tests, or null for its defaults. `readText(path)` gives the text of
// a file at the root, or null.
export function pythonFilesOf(readText) {
  for (const [path, section] of SOURCES) {
    const text = readText(path);
    if (text === null) continue;
    const options = section(text);
    if (options === null) continue;
    return Object.hasOwn(options, 'python_files') ? namesOf(options.python_files) : null;
  }
  return null;
}

// NB-452: the options of pytest as it finds them at the root, from the first file of SOURCES that keeps them,
// or null. `readText(path)` gives the text of a file at the root, or null.
export function pytestOptionsOf(readText) {
  for (const [path, section] of SOURCES) {
    const text = readText(path);
    if (text === null) continue;
    const options = section(text);
    if (options !== null) return options;
  }
  return null;
}
