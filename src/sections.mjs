// NB-60: a file that holds the configuration of a tool beside other things (pyproject.toml,
// setup.cfg, tox.ini, package.json, Cargo.toml) is judged by the sections of the tools only, so that
// a version bump in it is no loosening. The part judged is cut out by plain text rules, on the side
// of judging too much: the lines before the first header, a table whose name leads to a judged one
// (`[tool]` can hold `ruff.x = 1`), and a header that cannot be told from a value are kept.
// 15 Dec 2026, replay on public repositories: in one Python project 28 of 200 changes were stopped
// on its pyproject.toml, most of them a release.
import { fail } from './errors.mjs';
import { MAKEFILE, makePart } from './makefile.mjs';
import { readYaml } from './yaml.mjs';

// NB-162: a Makefile is read by its targets.
export const SECTION_FILE = /\.(?:toml|cfg|ini|json|ya?ml)$|(?:^|\/)\.npmrc$|(?:^|\/)(?:GNUmakefile|[Mm]akefile)$/i;
export const SECTION_FILES_TEXT = '.toml, .cfg, .ini and .json files, from .yml and .yaml files, from .npmrc and from Makefiles';
// NB-82: a workflow judged by its test steps names this one section, alone.
export const TEST_STEPS = 'test-steps';
export const YAML_FILE = /\.ya?ml$/i;
// NB-123: a conftest.py judged by what decides which tests run names this one section, alone.
export const PYTEST_HOOKS = 'pytest-hooks';
export const CONFTEST_FILE = /(?:^|\/)conftest\.py$/;
// NB-163: a noxfile.py judged by its sessions that run tests, linters or type checkers names this one section, alone.
export const NOX_SESSIONS = 'nox-sessions';
export const NOXFILE = /(?:^|\/)noxfile\.py$/;
export const SECTION_NAME = /^(?:[A-Za-z0-9_.:-]+|\[[A-Za-z0-9_.:*-]+\])$/;
// NB-78: a name written as its header, `[testenv]`, is that header alone in a .cfg or .ini file, and a
// `*` in it stands for any text: `[testenv:py*]`.
export const HEADER_NAME = /^\[[^\]]+\]$/;
export const HEADER_FILE = /\.(?:cfg|ini)$/i;
const headerPattern = (name) => new RegExp(`^${name.slice(1, -1).split('*').map((part) => part.replace(/[.+?^$()|{}\\]/g, '\\$&')).join('.*')}$`);

const kindOf = (path) => {
  if (MAKEFILE.test(path)) return 'make';
  if (/(?:^|\/)\.npmrc$/i.test(path)) return 'npmrc';
  if (YAML_FILE.test(path)) return 'yaml';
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

// NB-85: `.npmrc` is read key by key: `key=value` lines, `#` and `;` starting a comment. npm reads a
// key with `_` as the same key with `-`, so the names are compared that way.
const npmKey = (key) => key.trim().toLowerCase().replace(/_/g, '-');
function npmrcPart(text, sections) {
  const wanted = sections.map(npmKey);
  const kept = [];
  for (const line of text.split(/\r?\n/)) {
    const body = line.trim();
    if (body === '' || body.startsWith('#') || body.startsWith(';')) continue;
    const at = body.indexOf('=');
    const key = npmKey(at < 0 ? body : body.slice(0, at));
    if (wanted.includes(key)) kept.push(`${key}=${at < 0 ? '' : body.slice(at + 1).trim()}`);
  }
  return kept.join('\n');
}

// NB-85: a YAML file is read by its top-level keys (`.yarnrc.yml`: `scriptShell`, `enableScripts`). A
// file the reader of NB-81 is not sure of is judged whole.
function yamlPart(text, sections) {
  const value = readYaml(text);
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return text;
  return JSON.stringify(sections.map((key) => [key, Object.hasOwn(value, key) ? value[key] : null]));
}

// NB-123: Round 10, track J. 16 Dec 2026, the veteran and a fresh reviewer: "conftest.py is judged
// whole, so adding a fixture is a stop". Read line by line, without running anything: a statement at
// module level starts at the first column, outside brackets and strings. A function whose name does not
// start with `pytest_`, with its decorators, is left out unless a decorator says `autouse`, `hookimpl` or
// `hookwrapper`; so is an import that names no `pytest_` and no `*`. Everything else stays: the hooks,
// `collect_ignore`, `collect_ignore_glob`, `pytest_plugins`, `pytestmark`, `sys.path`, a call at module
// level, a class. Comments and blank lines outside strings are left out.
const TRIPLES = ['"""', "'''"];
export function pythonLineState(line, state) {
  let { depth, triple } = state;
  let quote = null;
  for (let i = 0; i < line.length; i += 1) {
    if (triple !== null) {
      if (line[i] === '\\') i += 1;
      else if (line.startsWith(triple, i)) {
        i += 2;
        triple = null;
      }
    } else if (quote !== null) {
      if (line[i] === '\\') i += 1;
      else if (line[i] === quote) quote = null;
    } else if (line[i] === '#') {
      break;
    } else if (TRIPLES.some((mark) => line.startsWith(mark, i))) {
      triple = line.slice(i, i + 3);
      i += 2;
    } else if (line[i] === '"' || line[i] === "'") {
      quote = line[i];
    } else if ('([{'.includes(line[i])) {
      depth += 1;
    } else if (')]}'.includes(line[i])) {
      depth = Math.max(0, depth - 1);
    }
  }
  return { depth, triple };
}

export function pythonStatements(text) {
  const statements = [];
  let state = { depth: 0, triple: null };
  for (const line of text.split(/\r?\n/)) {
    const inString = state.triple !== null;
    const atTop = state.depth === 0 && !inString;
    const body = line.trim();
    state = pythonLineState(line, state);
    if (!inString && (body === '' || body.startsWith('#'))) continue;
    if (atTop && !/^\s/.test(line)) statements.push([line.trimEnd()]);
    else if (statements.length > 0) statements.at(-1).push(line.trimEnd());
    else statements.push([line.trimEnd()]);
  }
  return statements;
}

const DEFINITION = /^(?:async[ \t]+)?def[ \t]+(\w+)|^class\b/;
const KEPT_DECORATOR = /\b(?:autouse|hookimpl|hookwrapper)\b/;

function isKept(decorators, statement) {
  const head = statement[0];
  if (/^(?:import|from)[ \t]/.test(head)) return /\bpytest_|\*/.test(statement.join('\n'));
  const name = DEFINITION.exec(head)?.[1];
  if (name === undefined) return true;
  return name.startsWith('pytest_') || KEPT_DECORATOR.test(decorators.join('\n'));
}

function conftestPart(text) {
  const kept = [];
  let decorators = [];
  for (const statement of pythonStatements(text)) {
    if (statement[0].startsWith('@')) {
      decorators = [...decorators, ...statement];
      continue;
    }
    if (isKept(decorators, statement)) kept.push(...decorators, ...statement);
    decorators = [];
  }
  return [...kept, ...decorators].join('\n');
}

// NB-163: Round 12, track M. 16 Dec 2026, replay of round 11: a noxfile.py was judged by no rule, so a
// session that gained `--deselect` passed. Read by the statements of NB-123: a function, with its
// decorators, is kept when its body names a test runner, a linter or a type checker in a string
// (`session.run("pytest", ...)`), or when it calls a kept function or a kept function calls it, to
// the end; the imports are left out, and every other statement at module level (`nox.options`, a
// list of versions) stays. A session that runs something else (docs, a build) is left out.
const CHECKER = /["'](?:pytest|py\.test|mypy|pyright|basedpyright|pytype|ruff|flake8|pylint|coverage|unittest|tox|nox|pre-commit)\b/;
const DEFINED = /^(?:async[ \t]+)?def[ \t]+([A-Za-z_]\w*)/;
const calls = (body, name) => new RegExp(`(?<![\\w.])${name}\\s*\\(`).test(body);

// NB-180: the units of a noxfile: each statement at module level, and each function with its decorators,
// and whether the judge keeps it.
export function noxUnits(text) {
  const units = [];
  let decorators = [];
  for (const statement of pythonStatements(text)) {
    if (statement[0].startsWith('@')) {
      decorators = [...decorators, ...statement];
      continue;
    }
    const name = DEFINED.exec(statement[0])?.[1] ?? null;
    units.push({ name, decorators, statement, lines: [...decorators, ...statement], body: statement.slice(1).join('\n'), imports: /^(?:import|from)[ \t]/.test(statement[0]) });
    decorators = [];
  }
  const defs = units.filter((unit) => unit.name !== null);
  const kept = new Set(defs.filter((unit) => CHECKER.test(unit.body)).map((unit) => unit.name));
  for (let grown = true; grown;) {
    grown = false;
    for (const unit of defs.filter((candidate) => !kept.has(candidate.name))) {
      const linked = defs.some((other) => kept.has(other.name) && (calls(other.body, unit.name) || calls(unit.body, other.name)));
      if (linked) {
        kept.add(unit.name);
        grown = true;
      }
    }
  }
  const out = units.map((unit) => ({ ...unit, kept: unit.name === null ? !unit.imports : kept.has(unit.name) }));
  return decorators.length === 0 ? out : [...out, { name: null, decorators: [], statement: decorators, lines: decorators, body: '', imports: false, kept: true }];
}

function noxPart(text) {
  return noxUnits(text).filter((unit) => unit.kept).flatMap((unit) => unit.lines).join('\n');
}

const isHooks = (sections) => sections.length === 1 && sections[0] === PYTEST_HOOKS;
const isNox = (sections) => sections.length === 1 && sections[0] === NOX_SESSIONS;

// The part of a file that the judge reads, as text. An absent file is the empty text.
export function judgedPart(path, text, sections) {
  if (isHooks(sections) && CONFTEST_FILE.test(path)) return text === null ? '' : conftestPart(text);
  if (isNox(sections) && NOXFILE.test(path)) return text === null ? '' : noxPart(text);
  const kind = kindOf(path);
  if (kind === null) fail(`judge: sections are read only from ${SECTION_FILES_TEXT}, and ${path} is none`);
  if (text === null) return '';
  if (kind === 'toml') return tomlPart(text, sections);
  if (kind === 'ini') return iniPart(text, sections);
  if (kind === 'npmrc') return npmrcPart(text, sections);
  if (kind === 'yaml') return yamlPart(text, sections);
  if (kind === 'make') return makePart(text, sections);
  return jsonPart(text, sections);
}
