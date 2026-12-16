// NB-272: Round 15, track U. 16 Dec 2026, the brief of round 15 after the replay (cause 6): a setting
// moved to another file a tool reads, with the same values, takes nothing away, yet the file it left is
// a deletion or an edit, and stopped. Each of ruff, flake8 and mypy reads one file of a directory, in a
// documented order; the settings in force are those of the first file that holds the tool:
// - ruff: `.ruff.toml`, `ruff.toml`, then `pyproject.toml` with `[tool.ruff]`
//   (https://docs.astral.sh/ruff/configuration/#config-file-discovery);
// - flake8: `setup.cfg`, `tox.ini`, then `.flake8`, the first with a `[flake8]` section
//   (https://flake8.pycqa.org/en/latest/user/configuration.html);
// - mypy: `mypy.ini`, `.mypy.ini`, `pyproject.toml` with `[tool.mypy]`, then `setup.cfg` with `[mypy]`
//   (https://mypy.readthedocs.io/en/stable/config_file.html).
// Both sides are read into one form (ruff with its `lint` table merged, NB-271; INI values and TOML
// values as the same words; mypy overrides by their module patterns). Where the settings in force read
// the same at the base and in the change, an edit of that tool's settings in any of those files of the
// directory changes nothing the tool reads, and passes with a note; a file deleted or added that holds
// only such settings passes too. A ruff configuration that extends another file is never read this way.
import { posix } from 'node:path';
import { parseIni, parseToml } from './configdata.mjs';
import { ruffScope } from './pytools.mjs';
import { deepEqual, isPlainObject } from './util.mjs';

const ORDER = {
  ruff: ['.ruff.toml', 'ruff.toml', 'pyproject.toml'],
  flake8: ['setup.cfg', 'tox.ini', '.flake8'],
  mypy: ['mypy.ini', '.mypy.ini', 'pyproject.toml', 'setup.cfg'],
};
export const MOVED_TOOLS = Object.keys(ORDER);

const words = (value) => {
  if (typeof value === 'boolean' || typeof value === 'number') return String(value).toLowerCase();
  if (Array.isArray(value)) return value.map(words).join(' ');
  if (typeof value === 'string') return /^(?:true|false)$/i.test(value.trim()) ? value.trim().toLowerCase() : value.split(/[\s,]+/).filter(Boolean).join(' ');
  return null;
};
const flat = (table) => Object.fromEntries(Object.entries(table ?? {}).map(([key, value]) => [key.replace(/-/g, '_'), isPlainObject(value) ? flat(value) : words(value)]));
const modules = (value) => words(value).split(' ').sort().join(' ');

// The settings of `tool` a file holds, in one form, or undefined when it holds none.
function held(tool, name, text) {
  if (name.endsWith('.toml')) {
    const value = parseToml(text);
    const table = name === 'pyproject.toml' ? value?.tool?.[tool] : value;
    if (table === undefined) return undefined;
    if (tool === 'ruff') return { ruff: flat(ruffScope(table)) };
    const { overrides = [], ...rest } = table;
    return { global: flat(rest), overrides: Object.fromEntries(overrides.map((entry) => {
      const { module, ...options } = entry;
      return [modules(module), flat(options)];
    })) };
  }
  const sections = parseIni(text);
  if (tool === 'flake8') return sections.flake8 === undefined ? undefined : { flake8: flat(sections.flake8) };
  if (sections.mypy === undefined && !name.startsWith('mypy') && !name.startsWith('.mypy')) return undefined;
  const overrides = Object.entries(sections).filter(([section]) => section.startsWith('mypy-'));
  return { global: flat(sections.mypy ?? {}), overrides: Object.fromEntries(overrides.map(([section, options]) => [modules(section.slice(5)), flat(options)])) };
}

// The settings in force for each tool in a directory, at one side, by `read(path)`.
function inForce(tool, dir, read) {
  for (const name of ORDER[tool]) {
    const text = read(dir === '.' ? name : `${dir}/${name}`);
    if (text === null) continue;
    const found = held(tool, name, text);
    if (found !== undefined) return { file: name, settings: found };
  }
  return null;
}

// The tools whose settings in force read the same at both sides in the directory of `path`, each with
// the files they were read from. `read(path)` gives { before, after }; `isHome(path, tool)` says whether
// the file the settings are read from in the change is itself judged for that tool, so that a move
// never takes the settings out of the judge's sight.
export function movedTools(path, read, isHome = () => true) {
  const dir = posix.dirname(path);
  const out = new Map();
  for (const tool of MOVED_TOOLS) {
    if (!ORDER[tool].includes(posix.basename(path))) continue;
    try {
      const [was, now] = [inForce(tool, dir, (file) => read(file).before), inForce(tool, dir, (file) => read(file).after)];
      if (was === null || now === null || !deepEqual(was.settings, now.settings)) continue;
      if (tool === 'ruff' && was.settings.ruff.extend !== undefined) continue;
      if (!isHome(dir === '.' ? now.file : `${dir}/${now.file}`, tool)) continue;
      out.set(tool, was.file === now.file ? `the settings of ${tool} in force read the same` : `the settings of ${tool} moved from ${was.file} to ${now.file} with the same values`);
    } catch {
      // A file that cannot be read as data moves nothing.
    }
  }
  return out;
}

// The tools whose settings a file holds in its judged part, or null when it holds anything else.
export function toolsHeld(path, text) {
  const name = posix.basename(path);
  try {
    if (name.endsWith('.toml')) {
      const value = parseToml(text);
      if (name !== 'pyproject.toml') return ['ruff'];
      const keys = Object.keys(value);
      if (keys.some((key) => key !== 'tool') || Object.keys(value.tool ?? {}).some((key) => !MOVED_TOOLS.includes(key))) return null;
      return Object.keys(value.tool ?? {});
    }
    const sections = Object.keys(parseIni(text));
    const tools = sections.map((section) => (section === 'flake8' ? 'flake8' : section === 'mypy' || section.startsWith('mypy-') ? 'mypy' : null));
    return tools.includes(null) ? null : [...new Set(tools)];
  } catch {
    return null;
  }
}
