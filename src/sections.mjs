// NB-60: a file that holds the configuration of a tool beside other things (pyproject.toml,
// setup.cfg, tox.ini, package.json, Cargo.toml) is judged by the sections of the tools only, so that
// a version bump in it is no loosening. The part judged is cut out by plain text rules, on the side
// of judging too much: the lines before the first header, a table whose name leads to a judged one
// (`[tool]` can hold `ruff.x = 1`), and a header that cannot be told from a value are kept.
// 15 Dec 2026, replay on public repositories: in one Python project 28 of 200 changes were stopped
// on its pyproject.toml, most of them a release.
import { fail } from './errors.mjs';

export const SECTION_FILE = /\.(?:toml|cfg|ini|json)$/i;
export const SECTION_NAME = /^(?:[A-Za-z0-9_.:-]+|\[[A-Za-z0-9_.:*-]+\])$/;
// NB-78: a name written as its header, `[testenv]`, is that header alone in a .cfg or .ini file, and a
// `*` in it stands for any text: `[testenv:py*]`.
export const HEADER_NAME = /^\[[^\]]+\]$/;
export const HEADER_FILE = /\.(?:cfg|ini)$/i;
const headerPattern = (name) => new RegExp(`^${name.slice(1, -1).split('*').map((part) => part.replace(/[.+?^$()|{}\\]/g, '\\$&')).join('.*')}$`);

const kindOf = (path) => {
  const found = /\.(toml|cfg|ini|json)$/i.exec(path);
  if (found === null) return null;
  const ext = found[1].toLowerCase();
  return ext === 'cfg' || ext === 'ini' ? 'ini' : ext;
};

// A TOML name without quotes or spaces: [tool."ruff"] and [ tool . ruff ] are [tool.ruff].
const tomlName = (raw) => raw.replace(/["'\s]/g, '');
const TOML_HEADER = /^[ \t]*\[\[?([A-Za-z0-9_.\-"' \t]*)\]\]?[ \t]*(?:#.*)?$/;
const tomlKept = (name, sections) => sections.some((section) => name === section || name.startsWith(`${section}.`) || section.startsWith(`${name}.`));

// Brackets and triple quotes outside strings, line by line: a header stands only where no array and
// no multi-line string is open.
function tomlDepth(line, state) {
  let { depth, string } = state;
  for (let i = 0; i < line.length; i += 1) {
    if (string !== null) {
      if (line.startsWith(string, i)) {
        i += string.length - 1;
        string = null;
      } else if (string === '"' && line[i] === '\\') {
        i += 1;
      }
      continue;
    }
    if (line[i] === '#') break;
    if (line.startsWith('"""', i) || line.startsWith("'''", i)) {
      string = line.slice(i, i + 3);
      i += 2;
    } else if (line[i] === '"' || line[i] === "'") {
      string = line[i];
    } else if (line[i] === '[') {
      depth += 1;
    } else if (line[i] === ']') {
      depth = Math.max(0, depth - 1);
    }
  }
  // A one-line string left open is a broken line, not a multi-line string.
  return { depth, string: string === '"' || string === "'" ? null : string };
}

function tomlPart(text, sections) {
  const out = [];
  let kept = true;
  let state = { depth: 0, string: null };
  for (const line of text.split(/\r?\n/)) {
    const header = state.depth === 0 && state.string === null ? TOML_HEADER.exec(line) : null;
    if (header !== null) kept = tomlKept(tomlName(header[1]), sections);
    else state = tomlDepth(line, state);
    if (kept) out.push(line);
  }
  return out.join('\n');
}

const INI_HEADER = /^[ \t]*\[([^\]\n]+)\][ \t]*$/;
const iniKept = (name, sections) => sections.some((section) => (HEADER_NAME.test(section) ? headerPattern(section).test(name)
  : name === section || (section.endsWith(':') && name.startsWith(section)) || ['-', ':', '.'].some((mark) => name.startsWith(`${section}${mark}`))));

function iniPart(text, sections) {
  const out = [];
  let kept = true;
  for (const line of text.split(/\r?\n/)) {
    const header = INI_HEADER.exec(line);
    if (header !== null) kept = iniKept(header[1].trim(), sections);
    if (kept) out.push(line);
  }
  return out.join('\n');
}

// NB-72: a name with a dot names a key inside a top-level object (`scripts.test`), unless the file
// has a top-level key of that very name.
function jsonValue(value, section) {
  if (Object.hasOwn(value, section)) return value[section];
  const dot = section.indexOf('.');
  if (dot < 0) return null;
  const outer = value[section.slice(0, dot)];
  const key = section.slice(dot + 1);
  return outer !== null && typeof outer === 'object' && !Array.isArray(outer) && Object.hasOwn(outer, key) ? outer[key] : null;
}

// A JSON file that does not parse is judged whole.
function jsonPart(text, sections) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return text;
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return text;
  return JSON.stringify(sections.map((key) => [key, jsonValue(value, key)]));
}

// The part of a file that the judge reads, as text. An absent file is the empty text.
export function judgedPart(path, text, sections) {
  const kind = kindOf(path);
  if (kind === null) fail(`judge: sections are read only from .toml, .cfg, .ini and .json files, and ${path} is none`);
  if (text === null) return '';
  if (kind === 'toml') return tomlPart(text, sections);
  if (kind === 'ini') return iniPart(text, sections);
  return jsonPart(text, sections);
}
