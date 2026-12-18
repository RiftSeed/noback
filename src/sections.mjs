// NB-60: a file that holds the configuration of a tool beside other things (pyproject.toml,
// setup.cfg, tox.ini, package.json, Cargo.toml) is judged by the sections of the tools only, so that
// a version bump in it is no loosening. The part judged is cut out by plain text rules, on the side
// of judging too much: the lines before the first header, a table whose name leads to a judged one
// (`[tool]` can hold `ruff.x = 1`), and a header that cannot be told from a value are kept.
// 15 Dec 2026, replay on public repositories: in one Python project 28 of 200 changes were stopped
// on its pyproject.toml, most of them a release.
import { fail } from './errors.mjs';
import { MAKEFILE, makePart } from './makefile.mjs';
import { TOOL_OVERRIDES, toolOverrides } from './overrides.mjs';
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
function jsonPart(path, text, sections) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return text;
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return text;
  return JSON.stringify([...sections.map((key) => [key, jsonValue(value, key)]), ...toolPair(path, value, false)]);
}

// NB-208: the overrides of the test tools, a pair of their own after the sections, where there are some.
const PACKAGE_JSON = /(?:^|\/)package\.json$/;
const PNPM_WORKSPACE = /(?:^|\/)pnpm-workspace\.yaml$/;
function toolPair(path, value, workspace) {
  if (!(workspace ? PNPM_WORKSPACE : PACKAGE_JSON).test(path)) return [];
  const found = toolOverrides(value, { workspace });
  return found === null ? [] : [[TOOL_OVERRIDES, found]];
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
function yamlPart(path, text, sections) {
  const value = readYaml(text);
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return text;
  return JSON.stringify([...sections.map((key) => [key, Object.hasOwn(value, key) ? value[key] : null]), ...toolPair(path, value, true)]);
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

// NB-289: Round 15, track V. 16 Dec 2026, replay of round 15: a coverage pragma on a method of a test
// server class in conftest.py stopped, since a class was kept whole as a statement at module level. A
// class is read as a function is: it is kept when it holds a hook (`def pytest_...`), when its bases or
// decorators name pytest (a collector or an item of its own, a plugin), or when a kept statement names it.
// The other way round, a helper function or class that a kept statement names (a hook, an autouse
// fixture, a statement at module level, followed to the end) is kept too, since it decides what the hook
// does: a helper the hooks do not call stays out.
const CLASS = /^class[ \t]+(\w+)/;
const PYTEST_CLASS = /\b_?pytest\b|\bhookimpl\b/;
const outsideStrings = (text) => text.replace(/'''[\s\S]*?'''|"""[\s\S]*?"""|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, "''").replace(/#.*$/gm, '');
const namesIn = (lines, name) => new RegExp(`(?<![\\w.])${name}(?!\\w)`).test(outsideStrings(lines.join('\n')));

function unitOf(decorators, statement) {
  const head = statement[0];
  if (/^(?:import|from)[ \t]/.test(head)) return { name: null, kept: /\bpytest_|\*/.test(statement.join('\n')), imports: true };
  const name = DEFINITION.exec(head)?.[1] ?? CLASS.exec(head)?.[1];
  if (name === undefined) return { name: null, kept: true, imports: false };
  if (CLASS.test(head)) return { name, kept: PYTEST_CLASS.test(head) || KEPT_DECORATOR.test(decorators.join('\n')) || PYTEST_CLASS.test(decorators.join('\n')) || statement.some((line) => /^\s+(?:async[ \t]+)?def[ \t]+pytest_/.test(line)), imports: false };
  return { name, kept: name.startsWith('pytest_') || KEPT_DECORATOR.test(decorators.join('\n')), imports: false };
}

// NB-413: Round 18, track E1. 17 Dec 2026, replay of round 18: a conftest.py stopped where it gained type
// variables for a helper (`T = TypeVar("T")`), an import made optional (`try: from zoneinfo import ...
// except ImportError: ...`), or lost a branch of `if sys.version_info >= ...:` that defined a helper,
// since every statement at module level but a function and an import was kept. A statement that only
// binds names is read as a helper is: an assignment whose value is a literal, a name or a type variable
// (`TypeVar`, `ParamSpec`, `TypeVarTuple`, `NewType`); a `try` whose every branch only imports, binds
// such values or passes; an `if` on the version, the platform or `TYPE_CHECKING` whose every branch only
// imports, binds, passes or defines a plain function with no decorator. It is kept when a kept statement
// names a name it binds, and always when it binds a name pytest reads (`pytest_*`, `collect_ignore`,
// `collect_ignore_glob`, `pytestmark`).
const CONTINUES = /^(?:elif\b|else\s*:|except\b|finally\s*:)/;
const SPECIAL = /^(?:pytest_\w*|collect_ignore(?:_glob)?|pytestmark)$/;
const ARGUMENT = String.raw`(?:[rbuf]?"[^"\\\n]*"|[rbuf]?'[^'\\\n]*'|(?:bound\s*=\s*)?[A-Za-z_][\w.]*(?:\[[\w., ]*\])?)`;
const PLAIN_VALUE = new RegExp(String.raw`^(?:None|True|False|-?\d[\w.]*|[rbuf]?"[^"\\\n]*"|[rbuf]?'[^'\\\n]*'|[A-Za-z_][\w.]*|(?:typing\.)?(?:TypeVar|ParamSpec|TypeVarTuple|NewType)\(\s*(?:${ARGUMENT}\s*(?:,\s*${ARGUMENT}\s*)*,?\s*)?\))$`);
const BINDING = /^([A-Za-z_]\w*)(?:\s*:\s*[\w.[\],]+)?\s*=\s*(.+)$/;
const CONDITION = /^(?:if|elif)\s+(?:not\s+)?(?:TYPE_CHECKING|typing\.TYPE_CHECKING|sys\.version_info\s*(?:\[\s*:?\s*\d\s*\]\s*)?[<>=!]=?\s*\([\d, ]+\)|sys\.platform(?:\.startswith\(\s*["'][\w]+["']\s*\))?(?:\s*[=!]=\s*["'][\w]+["'])?|platform\.system\(\)\s*[=!]=\s*["'][\w]+["'])\s*:\s*$/;

// The names a block of lines binds, or null when a line of it does more than bind (at the depth of the
// block; the body of a plain function is the function's own).
function blockBinds(lines, functions) {
  const names = [];
  const body = lines.filter((line) => line.trim() !== '' && !line.trim().startsWith('#'));
  const indent = Math.min(...body.map((line) => /^\s*/.exec(line)[0].length));
  for (const line of body) {
    if (/^\s*/.exec(line)[0].length > indent) continue;
    const text = line.trim();
    const imported = /^(?:from\s+[\w.]+\s+)?import\s+(.+)$/.exec(text);
    if (imported !== null) {
      if (/\*|\(/.test(imported[1]) || /\bpytest_/.test(text)) return null;
      names.push(...imported[1].split(',').map((part) => part.trim().split(/\s+as\s+/).at(-1).split('.')[0]));
      continue;
    }
    if (text === 'pass' || text === '...') continue;
    const defined = /^def\s+(\w+)\s*\(/.exec(text);
    if (defined !== null && functions) {
      names.push(defined[1]);
      continue;
    }
    const bound = BINDING.exec(text);
    if (bound === null || !PLAIN_VALUE.test(bound[2].trim())) return null;
    names.push(bound[1]);
  }
  return names.some((name) => SPECIAL.test(name)) ? null : names;
}

// A compound statement at module level, read for the names it binds, or null.
function bindingOf(lines) {
  const head = lines[0].trim();
  if (!/^(?:try|if)\b/.test(head)) {
    const bound = BINDING.exec(lines.join(' ').replace(/\s+/g, ' ').trim());
    return bound !== null && !SPECIAL.test(bound[1]) && PLAIN_VALUE.test(bound[2].trim()) ? [bound[1]] : null;
  }
  const names = [];
  let block = [];
  const close = () => {
    if (block.length === 0) return true;
    const bound = blockBinds(block, head.startsWith('if'));
    block = [];
    if (bound === null) return false;
    names.push(...bound);
    return true;
  };
  for (const line of lines) {
    if (/^\S/.test(line)) {
      if (!close()) return null;
      const text = line.trim();
      const fits = head.startsWith('try') ? /^(?:try\s*:|except\b[\w\s.,()]*:|else\s*:|finally\s*:)$/.test(text) : CONDITION.test(text) || /^else\s*:$/.test(text);
      if (!fits) return null;
    } else block.push(line);
  }
  return close() ? names : null;
}

function conftestPart(text) {
  const units = [];
  let decorators = [];
  for (const statement of pythonStatements(text)) {
    if (statement[0].startsWith('@')) {
      decorators = [...decorators, ...statement];
      continue;
    }
    // NB-413: `elif`, `else`, `except` and `finally` continue the statement before them.
    if (decorators.length === 0 && CONTINUES.test(statement[0]) && units.length > 0) {
      const last = units.pop();
      const lines = [...last.lines, ...statement];
      units.push({ ...unitOf([], lines), lines });
      continue;
    }
    units.push({ ...unitOf(decorators, statement), lines: [...decorators, ...statement] });
    decorators = [];
  }
  for (const unit of units) {
    if (unit.name !== null || unit.imports || !unit.kept || unit.lines[0].startsWith('@')) continue;
    const bound = bindingOf(unit.lines);
    if (bound !== null && bound.length > 0) Object.assign(unit, { kept: false, binds: bound });
  }
  const kept = new Set(units.filter((unit) => unit.kept));
  for (let grown = true; grown;) {
    grown = false;
    for (const unit of units.filter((candidate) => !kept.has(candidate) && candidate.binds !== undefined)) {
      if ([...kept].some((other) => !other.imports && unit.binds.some((name) => namesIn(other.lines, name)))) {
        kept.add(unit);
        grown = true;
      }
    }
    for (const unit of units.filter((candidate) => !kept.has(candidate) && candidate.name !== null)) {
      if ([...kept].some((other) => !other.imports && namesIn(other.lines, unit.name))) {
        kept.add(unit);
        grown = true;
      }
    }
  }
  return [...units.filter((unit) => kept.has(unit)).flatMap((unit) => unit.lines), ...decorators].join('\n');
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

// NB-200: Round 14, track P. 16 Dec 2026, an evaluator in a Python project: a pytest plugin registered
// under `[project.entry-points.pytest11]` rewrote the failed reports, and every test passed with the bug
// in place. pytest loads every plugin a package registers by the entry point group `pytest11`, so where a
// pyproject.toml or a setup.cfg is judged by its pytest section, its pytest11 entries are judged with it:
// a table whose name holds `pytest11` (`[project.entry-points.pytest11]`, `[tool.poetry.plugins."pytest11"]`),
// a statement of another table that names it (`pytest11 = {...}` under `[project.entry-points]`), and the
// `pytest11 =` key of `[options.entry_points]` with its lines. A setup.py is judged by the section
// `pytest-plugins` alone: the text from each `pytest11` to the end of its value. Nothing else of the file
// is read, so a version bump or another entry point passes.
export const PYTEST_PLUGINS = 'pytest-plugins';
export const SETUP_PY = /(?:^|\/)setup\.py$/;
const PLUGIN_GROUP = /\bpytest11\b/;

function tomlPlugins(text) {
  const out = [];
  let table = '';
  let whole = false;
  let state = { depth: 0, string: null };
  let statement = [];
  for (const line of text.split(/\r?\n/)) {
    const open = state.depth === 0 && state.string === null;
    const header = open ? TOML_HEADER.exec(line) : null;
    if (header !== null) {
      table = tomlName(header[1]);
      whole = /(?:^|\.)pytest11(?:\.|$)/.test(table);
      continue;
    }
    if (open) statement = [];
    statement.push(line.trim());
    state = tomlDepth(line, state);
    if (state.depth !== 0 || state.string !== null) continue;
    const body = statement.filter((part) => part !== '' && !part.startsWith('#')).join(' ');
    if (body !== '' && (whole || PLUGIN_GROUP.test(body))) out.push(`[${table}] ${body}`);
  }
  return out;
}

function iniPlugins(text) {
  const out = [];
  let section = '';
  let taking = false;
  for (const line of text.split(/\r?\n/)) {
    const header = INI_HEADER.exec(line);
    if (header !== null) {
      section = header[1].trim();
      taking = false;
      continue;
    }
    if (taking && /^[ \t]+\S/.test(line)) {
      out.push(line.trim());
      continue;
    }
    taking = section === 'options.entry_points' && /^[ \t]*pytest11[ \t]*[=:]/.test(line);
    if (taking) out.push(line.trim());
  }
  return out;
}

// From each `pytest11` of a setup.py to where the brackets opened after it close, or to the end of its line.
function pythonPlugins(text) {
  const out = [];
  for (const found of text.matchAll(/pytest11/g)) {
    let depth = 0;
    let end = found.index;
    for (; end < text.length; end += 1) {
      const c = text[end];
      if ('([{'.includes(c)) depth += 1;
      else if (')]}'.includes(c)) {
        depth -= 1;
        if (depth <= 0) {
          end += depth === 0 ? 1 : 0;
          break;
        }
      } else if ((c === ',' || c === '\n') && depth === 0) break;
    }
    out.push(text.slice(found.index, end).replace(/\s+/g, ' ').trim());
  }
  return out;
}

const PYTEST_TOML = (section) => section === 'tool.pytest' || section.startsWith('tool.pytest.');
const PYTEST_INI = (section) => ['pytest', 'tool:pytest', '[pytest]', '[tool:pytest]'].includes(section);

// The pytest11 entries a judged file holds, as lines, empty where it holds none or is not read for them.
export function pluginPart(path, text, sections) {
  if (text === null || sections === null) return '';
  if (SETUP_PY.test(path)) return sections.includes(PYTEST_PLUGINS) ? pythonPlugins(text).join('\n') : '';
  const kind = kindOf(path);
  if (kind === 'toml' && sections.some(PYTEST_TOML)) return tomlPlugins(text).join('\n');
  if (kind === 'ini' && sections.some(PYTEST_INI)) return iniPlugins(text).join('\n');
  return '';
}

const isHooks = (sections) => sections.length === 1 && sections[0] === PYTEST_HOOKS;
const isNox = (sections) => sections.length === 1 && sections[0] === NOX_SESSIONS;

// The part of a file that the judge reads, as text. An absent file is the empty text. NB-200: with
// `plugins`, the pytest11 entries follow it, where the file holds some.
export function judgedPart(path, text, sections, { plugins = true } = {}) {
  if (isHooks(sections) && CONFTEST_FILE.test(path)) return text === null ? '' : conftestPart(text);
  if (isNox(sections) && NOXFILE.test(path)) return text === null ? '' : noxPart(text);
  if (SETUP_PY.test(path) && sections.length === 1 && sections[0] === PYTEST_PLUGINS) return pluginPart(path, text, sections);
  const part = sectionsPart(path, text, sections);
  const found = plugins ? pluginPart(path, text, sections) : '';
  return found === '' ? part : `${part}\n${found}`;
}

function sectionsPart(path, text, sections) {
  const kind = kindOf(path);
  if (kind === null) fail(`judge: sections are read only from ${SECTION_FILES_TEXT}, and ${path} is none`);
  if (text === null) return '';
  if (kind === 'toml') return tomlPart(text, sections);
  if (kind === 'ini') return iniPart(text, sections);
  if (kind === 'npmrc') return npmrcPart(text, sections);
  if (kind === 'yaml') return yamlPart(path, text, sections);
  if (kind === 'make') return makePart(text, sections);
  return jsonPart(path, text, sections);
}
