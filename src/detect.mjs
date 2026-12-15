// NB-53: the configurations that decide how strict a linter, a type checker, a test runner or a
// coverage tool is, found by name among the tracked paths. `init` puts each one under the judge by
// its path, and an optional glob per tool so that one added later is a loosening too (NB-46).
// A file that also holds dependencies is taken only when it holds the tool's own section, found by a
// plain text test: judged, every version bump in it would need a record.
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { compileGlob, matchesAny } from './glob.mjs';
import { sortedUnique } from './util.mjs';

const VENDORED = ['**/node_modules/**', '**/vendor/**', '**/third_party/**'].map(compileGlob);

// `own` is the file of its own the tool reads, named in the advice for a file that holds dependencies.
const TOOLS = {
  eslint: { names: ['eslint.config.*', '.eslintrc*'], own: 'eslint.config.js' },
  biome: { names: ['biome.json*'] },
  typescript: { names: ['tsconfig*.json', 'jsconfig.json'] },
  vitest: { names: ['vitest.config.*', 'vitest.workspace.*'], own: 'vitest.config' },
  jest: { names: ['jest.config.*'], own: 'jest.config.js' },
  pytest: { names: ['pytest.ini'], own: 'pytest.ini' },
  ruff: { names: ['ruff.toml', '.ruff.toml'], own: 'ruff.toml' },
  mypy: { names: ['mypy.ini', '.mypy.ini'], own: 'mypy.ini' },
  pylint: { names: ['.pylintrc', 'pylintrc'], own: '.pylintrc' },
  flake8: { names: ['.flake8'], own: '.flake8' },
  pyright: { names: ['pyrightconfig.json'], own: 'pyrightconfig.json' },
  'coverage.py': { names: ['.coveragerc'], own: '.coveragerc' },
  'golangci-lint': { names: ['.golangci.*'] },
  clippy: { names: ['clippy.toml', '.clippy.toml'] },
  nyc: { names: ['.nycrc*'], own: '.nycrc.json' },
  c8: { names: ['.c8rc*'], own: '.c8rc.json' },
  codecov: { names: ['codecov.yml', '.codecov.yml'] },
};

// The files that hold dependencies too, and the section of each tool in them, as it is shown.
const PYTHON_INI = [
  ['pytest', /^\[(?:tool:)?pytest\]/m, '[pytest]'], ['flake8', /^\[flake8\]/m, '[flake8]'],
  ['mypy', /^\[mypy\b/m, '[mypy]'], ['coverage.py', /^\[coverage:/m, '[coverage:*]'],
];
const MIXED = [
  {
    names: ['pyproject.toml'],
    sections: ['pytest', 'ruff', 'mypy', 'pylint', 'pyright', 'coverage'].map((name) => [
      name === 'coverage' ? 'coverage.py' : name, new RegExp(`^\\[\\[?tool\\.${name}\\b`, 'm'), `[tool.${name}]`,
    ]),
  },
  { names: ['setup.cfg', 'tox.ini'], sections: PYTHON_INI },
  {
    names: ['package.json'],
    // An object, not a version: `"jest": "^29.0.0"` among the dependencies is no configuration.
    sections: [['eslintConfig', 'eslint'], ['jest', 'jest'], ['nyc', 'nyc'], ['c8', 'c8']].map(([key, tool]) => [tool, new RegExp(`^\\s*"${key}"\\s*:\\s*\\{`, 'm'), `"${key}"`]),
  },
  { names: ['vite.config.*'], sections: [['vitest', /^\s*test\s*:\s*\{/m, 'test']] },
  { names: ['Cargo.toml'], sections: [['clippy', /^\[(?:workspace\.)?lints\b/m, '[lints]']] },
];

const byName = (names) => names.map((name) => compileGlob(`**/${name}`));
const listOf = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

function readText(root, path) {
  try {
    return readFileSync(join(root, path), 'utf8');
  } catch {
    return null;
  }
}

function mixedNote(path, found) {
  const shown = listOf(found.map(([, , section]) => section));
  const own = found.map(([tool]) => TOOLS[tool].own).filter((file) => file !== undefined)
    .map((file) => (file === 'vitest.config' ? `${file}${extname(path)}` : file));
  const head = `holds ${shown}: every change to it, a version bump included, needs a record`;
  if (own.length === 0) return head;
  return `${head}; moving ${found.length > 1 ? 'them' : 'it'} to ${listOf(own)} avoids that`;
}

// The paths put under the judge (each with a note, or null), the optional globs, and the optional
// globs left out because they would reach vendored code.
export function detectJudge(root, tracked) {
  const own = tracked.filter((path) => !matchesAny(path, VENDORED) && !path.startsWith('!'));
  const tools = new Set();
  const paths = [];
  for (const [tool, { names }] of Object.entries(TOOLS)) {
    const matchers = byName(names);
    const found = own.filter((path) => matchesAny(path, matchers));
    if (found.length > 0) tools.add(tool);
    paths.push(...found.map((path) => ({ path, note: null })));
  }
  for (const { names, sections } of MIXED) {
    const matchers = byName(names);
    for (const path of own.filter((candidate) => matchesAny(candidate, matchers))) {
      const text = readText(root, path);
      const found = text === null ? [] : sections.filter(([, test]) => test.test(text));
      if (found.length === 0) continue;
      for (const [tool] of found) tools.add(tool);
      paths.push({ path, note: mixedNote(path, found) });
    }
  }
  const vendored = tracked.filter((path) => matchesAny(path, VENDORED));
  const optional = [];
  const skipped = [];
  for (const glob of [...tools].flatMap((tool) => TOOLS[tool].names.map((name) => `**/${name}`))) {
    const matcher = compileGlob(glob);
    const reaches = vendored.find((path) => matcher.test(path));
    if (reaches === undefined) optional.push(glob);
    else skipped.push({ glob, reaches });
  }
  const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  return { paths: paths.sort(byPath), optional: sortedUnique(optional), skipped };
}
