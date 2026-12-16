// NB-75, NB-76: a change to a judge file that only makes a tool stricter passes with a note. 15 Dec
// 2026, second round of the evaluators: "A stricter lint change (a rule added, a severity raised)
// should be recognised as stricter" (the engineering lead), and "making tsconfig stricter" needs a
// record (the veteran). Only files that are data are read: tsconfig and jsconfig, .eslintrc.json,
// pyrightconfig.json, the tool sections of pyproject.toml, ruff.toml, setup.cfg, tox.ini, mypy.ini,
// pytest.ini, .flake8 and .coveragerc. Each setting that moved must be one this table knows, and move
// the strict way; anything else, a file that cannot be read, an added or a deleted file, and every
// JavaScript or TypeScript configuration stay a loosening, judged by the digest as before.
import { posix } from 'node:path';
import { parseIni, parseJsonc, parseToml } from './configdata.mjs';
import { mapList, mapTable, NO_RENAMES } from './renames.mjs';
import { isEnvSection, toxSections } from './tox.mjs';
import { scriptTokens } from './comments.mjs';
import { judgedPart } from './sections.mjs';
import { readYaml } from './yaml.mjs';
import { runsNoback, WORKFLOW_PATH as WORKFLOW } from './setup.mjs';
import { reachNote } from './tsreach.mjs';
import { deepEqual, isPlainObject } from './util.mjs';

class Unknown extends Error {}
const unknown = () => {
  throw new Unknown('not known');
};

const BOOL_TEXT = new Map([['true', true], ['false', false], ['yes', true], ['no', false], ['on', true], ['off', false], ['1', true], ['0', false]]);
const asBool = (value) => {
  if (typeof value === 'boolean') return value;
  const text = typeof value === 'string' ? value.trim().toLowerCase() : null;
  return BOOL_TEXT.has(text) ? BOOL_TEXT.get(text) : unknown();
};
const asList = (value) => {
  if (Array.isArray(value)) return value.every((item) => typeof item === 'string') ? value.map((item) => item.trim()).filter(Boolean) : unknown();
  return typeof value === 'string' ? value.split(/[\s,]+/).filter(Boolean) : unknown();
};
const asNumber = (value) => {
  const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
  return Number.isFinite(number) ? number : unknown();
};

// An ordered setting: `rank` gives a number, higher is stricter. `absent` is the rank of a setting
// that is not written: a number, FAMILY (what `strict` turns on), or null when it cannot be known.
const FAMILY = 'family';
const ordered = (rank, absent, low, high) => ({ kind: 'ordered', rank, absent, low, high });
const flagOn = (absent = false) => ordered((value) => (asBool(value) ? 1 : 0), absent === FAMILY || absent === null ? absent : absent ? 1 : 0, 0, 1);
const flagOff = (absent = false) => ordered((value) => (asBool(value) ? 0 : 1), absent === FAMILY || absent === null ? absent : absent ? 0 : 1, 0, 1);
const lower = (absent = null) => ordered((value) => -asNumber(value), absent === null ? null : -absent, -Infinity, Infinity);
const higher = (absent = null) => ordered((value) => asNumber(value), absent, -Infinity, Infinity);
const level = (order, absent = null, words = {}) => ordered((value) => {
  const word = typeof value === 'boolean' ? words[value] : String(value).trim().toLowerCase();
  const at = order.indexOf(word);
  return at < 0 ? unknown() : at;
}, absent === null ? null : order.indexOf(absent), 0, order.length - 1);
// A list that may only grow, or only shrink. `absent` is the list a setting that is not written stands
// for, or null when it is a default this table does not hold.
const grows = (absent = []) => ({ kind: 'grows', absent });
const shrinks = (absent = []) => ({ kind: 'shrinks', absent });
// What decides nothing about how strict a tool is (which fixes it applies by itself).
const NEUTRAL = { kind: 'neutral' };

// The range of ranks a value stands for. In a scope that inherits (an override of mypy) a setting
// that is not written takes the value of the scope above, which this table does not read.
function range(rule, value, strict, inherits) {
  if (value !== undefined) {
    const rank = rule.rank(value);
    return [rank, rank];
  }
  if (inherits || rule.absent === null) return [rule.low, rule.high];
  if (rule.absent === FAMILY) return strict ? [rule.high, rule.high] : [rule.low, rule.low];
  return [rule.absent, rule.absent];
}

function isStricter(rule, before, after, context) {
  if (rule.kind === 'neutral') return true;
  if (rule.kind === 'custom') return rule.check(before, after, context);
  if (rule.kind === 'ordered') {
    const [, highBefore] = range(rule, before, context.strictBefore, context.inherits);
    const [lowAfter] = range(rule, after, context.strictAfter, context.inherits);
    return lowAfter >= highBefore;
  }
  const list = (value) => (value === undefined ? (context.inherits ? null : rule.absent) : asList(value));
  const [was, now] = [list(before), list(after)];
  if (was === null || now === null) return false;
  return rule.kind === 'grows' ? was.every((item) => now.includes(item)) : now.every((item) => was.includes(item));
}

// TypeScript: compilerOptions only. FAMILY: what "strict" turns on when the flag is not written.
const TS_FAMILY = ['noImplicitAny', 'strictNullChecks', 'strictFunctionTypes', 'strictBindCallApply', 'strictPropertyInitialization', 'strictBuiltinIteratorReturn', 'noImplicitThis', 'useUnknownInCatchVariables', 'alwaysStrict'];
const TS_ON = ['strict', 'noUnusedLocals', 'noUnusedParameters', 'exactOptionalPropertyTypes', 'noImplicitReturns', 'noFallthroughCasesInSwitch', 'noUncheckedIndexedAccess', 'noImplicitOverride', 'noPropertyAccessFromIndexSignature', 'noUncheckedSideEffectImports', 'noEmitOnError', 'checkJs', 'isolatedModules', 'erasableSyntaxOnly'];
const TS_OFF = ['skipLibCheck', 'skipDefaultLibCheck', 'suppressExcessPropertyErrors', 'suppressImplicitAnyIndexErrors', 'noStrictGenericChecks', 'keyofStringsOnly'];
// allowUnreachableCode and allowUnusedLabels: true ignores, unset warns in an editor, false is an error.
const TS_TRISTATE = ordered((value) => (asBool(value) ? 0 : 2), 1, 0, 2);
const TS_RULES = {
  ...Object.fromEntries(TS_FAMILY.map((name) => [name, flagOn(FAMILY)])),
  ...Object.fromEntries(TS_ON.map((name) => [name, flagOn(false)])),
  ...Object.fromEntries(TS_OFF.map((name) => [name, flagOff(false)])),
  forceConsistentCasingInFileNames: flagOn(true),
  allowUnreachableCode: TS_TRISTATE,
  allowUnusedLabels: TS_TRISTATE,
};

// NB-144: the version a type checker or linter targets, raised to at most the floor of requires-python
// (or python_requires) of the same file in the change: the versions below it are no longer supported.
const versionNumbers = (value) => {
  const found = /^(?:py)?(\d+)\.?(\d+)?$/.exec(String(value).trim().replace(/^py(\d)(\d+)$/, 'py$1.$2'));
  return found === null ? unknown() : [Number(found[1]), Number(found[2] ?? 0)];
};
const versionAbove = (a, b) => a[0] !== b[0] ? a[0] > b[0] : a[1] > b[1];
const TARGET = {
  kind: 'custom',
  check: (before, after, context = {}) => {
    if (before === undefined || after === undefined || context.floor?.after == null) return false;
    const [from, to] = [versionNumbers(before), versionNumbers(after)];
    return versionAbove(to, from) && !versionAbove(to, context.floor.after);
  },
};
// mypy, its global section and its overrides.
const MYPY_FAMILY = ['warn_unused_configs', 'disallow_any_generics', 'disallow_subclassing_any', 'disallow_untyped_calls', 'disallow_untyped_defs', 'disallow_incomplete_defs', 'check_untyped_defs', 'disallow_untyped_decorators', 'warn_redundant_casts', 'warn_unused_ignores', 'warn_return_any', 'no_implicit_reexport', 'strict_equality', 'strict_concatenate', 'extra_checks'];
const MYPY_ON = ['strict', 'disallow_any_unimported', 'disallow_any_expr', 'disallow_any_decorated', 'disallow_any_explicit', 'warn_unreachable', 'local_partial_types', 'strict_bytes', 'warn_incomplete_stub'];
const MYPY_OFF = ['ignore_missing_imports', 'ignore_errors', 'allow_untyped_globals', 'allow_redefinition', 'allow_redefinition_new', 'implicit_optional'];
const MYPY_RULES = {
  ...Object.fromEntries(MYPY_FAMILY.map((name) => [name, flagOn(FAMILY)])),
  ...Object.fromEntries(MYPY_ON.map((name) => [name, flagOn(false)])),
  ...Object.fromEntries(MYPY_OFF.map((name) => [name, flagOff(false)])),
  warn_no_return: flagOn(true), strict_optional: flagOn(true), no_implicit_optional: flagOn(true),
  implicit_reexport: ordered((value) => (asBool(value) ? 0 : 1), FAMILY, 0, 1),
  enable_error_code: grows(), disable_error_code: shrinks(),
  follow_imports: level(['skip', 'silent', 'normal', 'error'], 'normal'),
  files: grows(null), exclude: shrinks(), python_version: TARGET,
};

// ruff, written at the top of its table or under `lint`.
const RUFF_RULES = {
  select: grows(null), 'extend-select': grows(), ignore: shrinks(), 'extend-ignore': shrinks(),
  exclude: shrinks(null), 'extend-exclude': shrinks(), 'line-length': lower(88), 'mccabe.max-complexity': lower(10),
  fixable: NEUTRAL, unfixable: NEUTRAL, 'extend-fixable': NEUTRAL, 'extend-unfixable': NEUTRAL, 'target-version': TARGET,
};
const RUFF_PREFIXES = [['per-file-ignores.', shrinks()], ['extend-per-file-ignores.', shrinks()]];

// pytest: options in addopts that only make a run stricter, and filterwarnings.
const STRICT_OPTIONS = ['--strict-markers', '--strict-config', '--strict', '-Werror', '-W error', '-Wdefault', '-W default'];
const addoptsTokens = (value) => {
  const text = value === undefined ? '' : Array.isArray(value) ? value.join(' ') : typeof value === 'string' ? value : unknown();
  return text.replace(/-W\s+(\S+)/g, '-W $1').split(/\s+/).filter(Boolean).map((token) => token.replace(' ', ' '));
};
// NB-144: options that change how a run reports or imports, not which tests it collects or how a
// failure counts. 16 Dec 2026, replay of round 10: `--import-mode=importlib` added needed a record. An
// option that selects or skips tests (`-k`, `-m`, `--deselect`, `--ignore`, `-p no:...`) is not here.
const NEUTRAL_ADDOPTS = [/^--import-mode=(?:prepend|append|importlib)$/, /^-r[a-zA-Z]+$/, /^--tb=\w+$/, /^--color=\w+$/, /^-v+$/, /^-q+$/, /^--showlocals$/, /^-l$/, /^--durations=\d+$/, /^--no-header$/];
// What `strict = true` of pytest 9 turns on, written as options.
const STRICT_FAMILY_OPTIONS = ['--strict-markers', '--strict-config', '--strict'];
const isNeutralOption = (token) => NEUTRAL_ADDOPTS.some((pattern) => pattern.test(token));
const ADDOPTS = {
  kind: 'custom',
  check: (before, after, context = {}) => {
    const [was, now] = [addoptsTokens(before), addoptsTokens(after)];
    const kept = (token) => now.includes(token) || isNeutralOption(token) || (context.strictAfter && STRICT_FAMILY_OPTIONS.includes(token));
    return was.every(kept) && now.every((token) => was.includes(token) || STRICT_OPTIONS.includes(token) || isNeutralOption(token));
  },
};
// Later entries win. "error" put first, or an entry that ignored a warning taken out, is stricter.
const warningLines = (value) => (value === undefined ? [] : Array.isArray(value) ? asList(value).length === value.length ? value.map((item) => item.trim()) : unknown() : String(value).split('\n').map((line) => line.trim()).filter(Boolean));
const FILTERWARNINGS = {
  kind: 'custom',
  check: (before, after) => {
    const was = warningLines(before);
    let now = warningLines(after);
    if (now[0] === 'error' && was[0] !== 'error') now = now.slice(1);
    const kept = was.filter((line) => now.includes(line));
    return deepEqual(kept, now) && was.filter((line) => !now.includes(line)).every((line) => line.startsWith('ignore'));
  },
};
// Round 9, track H. 16 Dec 2026, a fresh evaluator: registering a pytest marker needed a record,
// though it loosens nothing. A marker added, every other kept as it was, passes; it selects no test.
// Its value is read as the lines of filterwarnings are.
const MARKERS = { kind: 'custom', check: (before, after) => warningLines(before).every((line) => warningLines(after).includes(line)) };
// NB-144: `strict = true` (pytest 9) turns on the four strict options; testpaths may only grow.
const PYTEST_RULES = {
  xfail_strict: flagOn(FAMILY), strict: flagOn(false), strict_markers: flagOn(FAMILY), strict_config: flagOn(FAMILY),
  strict_xfail: flagOn(FAMILY), strict_parametrization_ids: flagOn(FAMILY), addopts: ADDOPTS, filterwarnings: FILTERWARNINGS,
  markers: MARKERS, testpaths: grows(null),
};

// flake8 in an INI section. per-file-ignores is lines of "path: codes".
const fileIgnores = (value) => {
  if (value === undefined) return new Map();
  const map = new Map();
  for (const line of String(value).split('\n').map((item) => item.trim()).filter(Boolean)) {
    const at = line.lastIndexOf(':');
    if (at < 0) unknown();
    map.set(line.slice(0, at).trim(), asList(line.slice(at + 1)));
  }
  return map;
};
const FLAKE8_RULES = {
  select: grows(null), 'extend-select': grows(), ignore: shrinks(null), 'extend-ignore': shrinks(),
  'max-line-length': lower(79), 'max-complexity': lower(Infinity),
  'per-file-ignores': {
    kind: 'custom',
    check: (before, after) => {
      const [was, now] = [fileIgnores(before), fileIgnores(after)];
      return [...now].every(([path, codes]) => was.has(path) && codes.every((code) => was.get(path).includes(code)));
    },
  },
};

// pyright, in pyrightconfig.json or [tool.pyright]. A report setting not written follows the mode.
const REPORT = level(['none', 'information', 'warning', 'error'], null, { true: 'error', false: 'none' });
const PYRIGHT_RULES = {
  typeCheckingMode: level(['off', 'basic', 'standard', 'strict'], 'standard'),
  strict: grows(), ignore: shrinks(), exclude: shrinks(null), enableTypeIgnoreComments: flagOff(true), include: grows(null), pythonVersion: TARGET,
};
const PYRIGHT_PREFIXES = [['report', REPORT]];

// coverage.py: the threshold, and what is left out of the measure.
const COVERAGE_RULES = {
  'report.fail_under': higher(0), 'run.omit': shrinks(), 'report.omit': shrinks(), 'report.exclude_also': shrinks(),
  'report.exclude_lines': shrinks(null), 'run.branch': flagOn(false),
};
// NB-144: `paths` maps the same files measured in two places to one name; it leaves no line unmeasured.
const COVERAGE_PREFIXES = [['paths.', NEUTRAL]];

const TOOLS = {
  ruff: { rules: RUFF_RULES, prefixes: RUFF_PREFIXES, alias: (key) => key.replace(/^lint\./, '') },
  mypy: { rules: MYPY_RULES },
  pytest: { rules: PYTEST_RULES, alias: (key) => key.replace(/^ini_options\./, '') },
  flake8: { rules: FLAKE8_RULES },
  pyright: { rules: PYRIGHT_RULES, prefixes: PYRIGHT_PREFIXES },
  coverage: { rules: COVERAGE_RULES, prefixes: COVERAGE_PREFIXES },
  typescript: { rules: TS_RULES },
};

function ruleOf(tool, key) {
  for (const name of [key, tool.alias?.(key)].filter(Boolean)) {
    if (Object.hasOwn(tool.rules, name)) return tool.rules[name];
    const found = (tool.prefixes ?? []).find(([prefix]) => name.startsWith(prefix));
    if (found !== undefined) return found[1];
  }
  return null;
}

// Nested tables as dotted keys; a list, an array of tables included, is one value.
function flatten(value, prefix = '', out = {}) {
  for (const [key, item] of Object.entries(value ?? {})) {
    if (isPlainObject(item)) flatten(item, `${prefix}${key}.`, out);
    else out[`${prefix}${key}`] = item;
  }
  return out;
}

const shown = (value) => {
  const text = value === undefined ? 'unset' : JSON.stringify(value);
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
};

// The notes for one scope, or null when a setting moved that is not known, or not the strict way.
function compareScope(name, tool, before, after, { inherits = false, strict = null, floor = null } = {}) {
  const [was, now] = [flatten(before), flatten(after)];
  const context = {
    inherits,
    floor,
    strictBefore: strict === null ? false : Boolean(was[strict] !== undefined && asBool(was[strict])),
    strictAfter: strict === null ? false : Boolean(now[strict] !== undefined && asBool(now[strict])),
  };
  const notes = [];
  for (const key of [...new Set([...Object.keys(was), ...Object.keys(now)])].sort()) {
    if (deepEqual(was[key], now[key])) continue;
    const rule = ruleOf(tool, key);
    if (rule === null || !isStricter(rule, was[key], now[key], context)) return null;
    notes.push(`${name}${key} ${shown(was[key])} → ${shown(now[key])}`);
  }
  return notes;
}

// mypy overrides by module: one removed, added or changed is judged setting by setting, against a
// value of the scope above that is not read here.
function overrideKey(entry) {
  if (!isPlainObject(entry) || entry.module === undefined) unknown();
  return JSON.stringify(entry.module);
}
function compareOverrides(prefix, before = [], after = []) {
  if (!Array.isArray(before) || !Array.isArray(after)) return null;
  const byModule = (list) => new Map(list.map((entry) => [overrideKey(entry), entry]));
  const [was, now] = [byModule(before), byModule(after)];
  if (was.size !== before.length || now.size !== after.length) return null;
  const notes = [];
  for (const key of new Set([...was.keys(), ...now.keys()])) {
    const strip = (entry) => (entry === undefined ? {} : Object.fromEntries(Object.entries(entry).filter(([name]) => name !== 'module')));
    const found = compareScope(`${prefix}[${key}].`, TOOLS.mypy, strip(was.get(key)), strip(now.get(key)), { inherits: true });
    if (found === null) return null;
    notes.push(...found);
  }
  return notes;
}

const joinNotes = (parts) => (parts.some((part) => part === null) ? null : parts.flat());

// NB-144: pytest reads `[tool.pytest.ini_options]` and, since pytest 9, `[tool.pytest]`: the options
// of both are one scope. An option written in both is not read as data.
function pytestScope(value) {
  if (!isPlainObject(value)) return value;
  const { ini_options: ini, ...rest } = value;
  if (ini === undefined) return value;
  if (!isPlainObject(ini) || Object.keys(ini).some((key) => Object.hasOwn(rest, key))) return unknown();
  return { ...rest, ...ini };
}

// NB-144: coverage's `exclude_lines` replaces the default patterns, `exclude_also` adds to them. A
// switch from one to the other is read as the patterns in force: the defaults stand for the lines these
// samples show, and must have been excluded at the base already; every pattern written after it must
// have been there before.
const DEFAULT_EXCLUDED = ['    x = 1  # pragma: no cover', '    ...', '    def f(self) -> int: ...'];
function excludedPatterns(report) {
  const lines = report?.exclude_lines;
  const also = report?.exclude_also ?? [];
  if ((lines !== undefined && !Array.isArray(lines)) || !Array.isArray(also)) return unknown();
  return { written: [...(lines ?? []), ...also], defaults: lines === undefined };
}
function coverageExclusions(before, after) {
  const [was, now] = [before?.report, after?.report];
  if (deepEqual(was?.exclude_lines, now?.exclude_lines) && deepEqual(was?.exclude_also, now?.exclude_also)) return { before, after, notes: [] };
  const [old, fresh] = [excludedPatterns(was), excludedPatterns(now)];
  const patterns = old.written.map((text) => new RegExp(String(text)));
  const defaultsKept = !fresh.defaults || old.defaults || DEFAULT_EXCLUDED.every((line) => patterns.some((pattern) => pattern.test(line)));
  if (!defaultsKept || !fresh.written.every((text) => old.written.includes(text))) return { before, after, notes: [] };
  const strip = (value) => (isPlainObject(value?.report) ? { ...value, report: Object.fromEntries(Object.entries(value.report).filter(([key]) => key !== 'exclude_lines' && key !== 'exclude_also')) } : value);
  return { before: strip(before), after: strip(after), notes: [`tool.coverage.report exclusions ${old.written.length} → ${fresh.written.length} patterns, ${fresh.defaults ? 'the defaults kept' : 'no default added'}, none added`] };
}

// NB-144: the settings table of a ruff plugin whose rules the change selects, where the base selected
// none of them, can only shape checks that did not run before.
const RUFF_PLUGINS = {
  'flake8-import-conventions': ['ICN'], 'flake8-quotes': ['Q'], 'flake8-tidy-imports': ['TID'], pydocstyle: ['D'], 'flake8-annotations': ['ANN'],
  'flake8-pytest-style': ['PT'], 'pep8-naming': ['N'], 'flake8-builtins': ['A'], 'flake8-comprehensions': ['C4'], 'flake8-errmsg': ['EM'],
  'flake8-unused-arguments': ['ARG'], 'flake8-self': ['SLF'], 'flake8-boolean-trap': ['FBT'], 'flake8-copyright': ['CPY'], 'flake8-bandit': ['S'],
  'flake8-implicit-str-concat': ['ISC'], 'flake8-type-checking': ['TC', 'TCH'], 'flake8-gettext': ['INT'], pylint: ['PL'], mccabe: ['C90'],
};
const RUFF_DEFAULT = ['E4', 'E7', 'E9', 'F'];
function ruffSelected(value) {
  const lint = isPlainObject(value?.lint) ? value.lint : {};
  const select = lint.select ?? value?.select ?? RUFF_DEFAULT;
  const extend = [...(lint['extend-select'] ?? []), ...(value?.['extend-select'] ?? [])];
  return Array.isArray(select) && Array.isArray(extend) ? [...select, ...extend].map(String) : unknown();
}
// A selector names a linter or rules of it: `I` is isort, not flake8-import-conventions (`ICN`); `C`
// reaches `C4` and `C90`.
const selects = (entries, code) => entries.some((entry) => entry === 'ALL' || entry.startsWith(code) || (code.startsWith(entry) && /^\d/.test(code.slice(entry.length))));
function ruffPlugins(before, after) {
  const [was, now] = [ruffSelected(before), ruffSelected(after)];
  const notes = [];
  const without = (table, name) => Object.fromEntries(Object.entries(table).filter(([key]) => key !== name));
  const strip = (value, name) => {
    if (!isPlainObject(value)) return value;
    const out = without(value, name);
    return isPlainObject(value.lint) ? { ...out, lint: without(value.lint, name) } : out;
  };
  let [left, right] = [before, after];
  for (const [name, codes] of Object.entries(RUFF_PLUGINS)) {
    const table = (value) => value?.lint?.[name] ?? value?.[name];
    if (deepEqual(table(before), table(after))) continue;
    if (codes.some((code) => selects(was, code)) || !codes.some((code) => selects(now, code))) continue;
    [left, right] = [strip(left, name), strip(right, name)];
    notes.push(`tool.ruff ${name} settings, for rules this change selects (${codes.join(', ')})`);
  }
  return { before: left, after: right, notes };
}

function tomlTool(name, before, after, context = {}) {
  const tool = TOOLS[name === 'pyright' ? 'pyright' : name];
  const options = { floor: context.floor ?? null };
  if (name === 'mypy') {
    const strip = (value) => Object.fromEntries(Object.entries(value ?? {}).filter(([key]) => key !== 'overrides'));
    return joinNotes([compareScope('tool.mypy.', tool, strip(before), strip(after), { ...options, strict: 'strict' }), compareOverrides('tool.mypy.overrides', before?.overrides, after?.overrides)]);
  }
  if (name === 'pytest') {
    // Both sides written under ini_options keep their names; a move between the two forms is merged.
    const onlyIni = (value) => !isPlainObject(value) || Object.keys(value).every((key) => key === 'ini_options');
    if (onlyIni(before) && onlyIni(after)) return compareScope('tool.pytest.', tool, before, after, { ...options, strict: 'ini_options.strict' });
    return compareScope('tool.pytest.', tool, pytestScope(before), pytestScope(after), { ...options, strict: 'strict' });
  }
  if (name === 'coverage' || name === 'ruff') {
    const found = name === 'coverage' ? coverageExclusions(before, after) : ruffPlugins(before, after);
    const notes = compareScope(`tool.${name}.`, tool, found.before, found.after, options);
    return notes === null ? null : [...found.notes, ...notes];
  }
  return tool === undefined ? null : compareScope(`tool.${name}.`, tool, before, after, options);
}

// ruff.toml and .ruff.toml: the table of ruff at the top of the file.
function tomlRuff(before, after, context = {}) {
  const { value, moves } = mapTable(before, context.renames ?? NO_RENAMES);
  if (deepEqual(value, after)) return moves.map((move) => `follows the rename ${move}`);
  const found = ruffPlugins(value, after);
  const notes = compareScope('', TOOLS.ruff, found.before, found.after, { floor: context.floor ?? null });
  return notes === null ? null : [...moves.map((move) => `follows the rename ${move}`), ...found.notes, ...notes];
}

function pyproject(before, after, context = {}) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  if ([...keys].some((key) => key !== 'tool' && !deepEqual(before[key], after[key]))) return null;
  const [was, now] = [before.tool ?? {}, after.tool ?? {}];
  const names = [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((name) => !deepEqual(was[name], now[name]));
  return joinNotes(names.map((name) => {
    if (!Object.hasOwn(TOOLS, name)) return null;
    // NB-143: the paths of the base read through the renames of the change.
    const { value, moves } = mapTable(was[name], context.renames ?? NO_RENAMES);
    const notes = deepEqual(value, now[name]) ? [] : tomlTool(name, value, now[name], context);
    return notes === null ? null : [...moves.map((move) => `tool.${name} follows the rename ${move}`), ...notes];
  }));
}

function onlyKey(before, after, key) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].every((name) => name === key || deepEqual(before[name], after[name]));
}

function tsconfig(before, after, context = {}) {
  if (!isPlainObject(before) || !isPlainObject(after)) return null;
  // NB-143: include, exclude and files read through the renames of the change.
  const moves = [];
  const mapped = { ...before };
  for (const key of ['include', 'exclude', 'files']) {
    if (!Array.isArray(before[key])) continue;
    const found = mapList(before[key], context.renames ?? NO_RENAMES);
    mapped[key] = found.list;
    moves.push(...found.moves.map((move) => `${key} follows the rename ${move}`));
  }
  if (!onlyKey(mapped, after, 'compilerOptions')) return null;
  const notes = compareScope('compilerOptions.', TOOLS.typescript, mapped.compilerOptions ?? {}, after.compilerOptions ?? {}, { strict: 'strict' });
  return notes === null ? null : [...moves, ...notes];
}

// ESLint: a severity as a number, and the options after it.
const SEVERITY = { off: 0, warn: 1, error: 2, 0: 0, 1: 1, 2: 2 };
function eslintEntry(value) {
  const [severity, ...options] = Array.isArray(value) ? value : [value];
  const key = String(severity).toLowerCase();
  return Object.hasOwn(SEVERITY, key) ? { severity: SEVERITY[key], options } : unknown();
}
function eslintRule(before, after, extended) {
  if (after === undefined) return eslintEntry(before).severity === 0;
  const now = eslintEntry(after);
  if (before === undefined) return extended ? now.severity === 2 && now.options.length === 0 : now.severity > 0 || !extended;
  const was = eslintEntry(before);
  return now.severity >= was.severity && deepEqual(now.options, was.options);
}
function eslintrc(before, after) {
  if (!isPlainObject(before) || !isPlainObject(after) || !onlyKey(before, after, 'rules')) return null;
  const [was, now] = [before.rules ?? {}, after.rules ?? {}];
  if (!isPlainObject(was) || !isPlainObject(now)) return null;
  const extended = before.extends !== undefined || before.overrides !== undefined;
  const notes = [];
  for (const name of [...new Set([...Object.keys(was), ...Object.keys(now)])].sort()) {
    if (deepEqual(was[name], now[name])) continue;
    if (!eslintRule(was[name], now[name], extended)) return null;
    notes.push(`rules.${name} ${shown(was[name])} → ${shown(now[name])}`);
  }
  return notes;
}

function pyrightJson(before, after, context = {}) {
  if (!isPlainObject(before) || !isPlainObject(after)) return null;
  const { value, moves } = mapTable(before, context.renames ?? NO_RENAMES);
  const notes = deepEqual(value, after) ? [] : compareScope('', TOOLS.pyright, value, after, { floor: context.floor ?? null });
  return notes === null ? null : [...moves.map((move) => `follows the rename ${move}`), ...notes];
}

// INI files: each section a tool knows, under the name it has in that file.
function iniTool(section) {
  if (section === 'mypy') return { tool: 'mypy', scope: 'global' };
  if (section.startsWith('mypy-')) return { tool: 'mypy', scope: 'override' };
  if (section === 'pytest' || section === 'tool:pytest') return { tool: 'pytest', scope: 'global' };
  if (section === 'flake8') return { tool: 'flake8', scope: 'global' };
  const coverage = /^(?:coverage:)?(run|report)$/.exec(section);
  return coverage === null ? null : { tool: 'coverage', scope: coverage[1] };
}
function ini(before, after, context = {}) {
  const names = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((name) => !deepEqual(before[name], after[name]));
  // NB-141, NB-142: the environments of tox, read together so that a renamed one is followed.
  const envs = names.filter(isEnvSection);
  const pick = (value) => Object.fromEntries(Object.entries(value).filter(([name]) => isEnvSection(name)));
  const tox = envs.length === 0 ? [] : toxSections(pick(before), pick(after), context.renames ?? NO_RENAMES);
  return joinNotes([tox, ...names.filter((name) => !isEnvSection(name)).map((name) => {
    const found = iniTool(name);
    if (found === null) return null;
    const [was, now] = [before[name] ?? {}, after[name] ?? {}];
    if (found.tool === 'coverage') return compareScope(`[${name}] `, TOOLS.coverage, { [found.scope]: was }, { [found.scope]: now });
    if (found.scope === 'override') return compareScope(`[${name}] `, TOOLS.mypy, was, now, { inherits: true, floor: context.floor ?? null });
    return compareScope(`[${name}] `, TOOLS[found.tool], was, now, { strict: found.tool === 'mypy' || found.tool === 'pytest' ? 'strict' : null, floor: context.floor ?? null });
  })]);
}

// NB-119: 16 Dec 2026, round 10, a new evaluator: a linter enabled in .golangci.yml, and an eslint rule
// raised from "off" in eslint.config.js, needed a record. golangci-lint is read as data, setting by
// setting; a flat eslint configuration is read token by token, and passes only when every token that
// moved is the severity of a rule, raised.
const GOLANGCI_RULES = {
  'linters.enable': grows(), 'linters.disable': shrinks(), 'linters.enable-all': flagOn(false), 'linters.disable-all': flagOff(false),
  'linters.default': level(['none', 'fast', 'standard', 'all'], 'standard'), 'linters.exclusions.paths': shrinks(), 'issues.exclude-dirs': shrinks(),
  'issues.exclude-files': shrinks(), 'issues.exclude': shrinks(), 'run.skip-dirs': shrinks(), 'run.skip-files': shrinks(), 'issues.new': flagOff(false),
  version: NEUTRAL, 'run.timeout': NEUTRAL, 'run.go': NEUTRAL,
};
const readYamlData = (text) => {
  const value = readYaml(text);
  return isPlainObject(value) ? value : unknown();
};

const FLAT_SEVERITY = { off: 0, warn: 1, error: 2, 0: 0, 1: 1, 2: 2 };
const severityOf = (token) => {
  if (token === undefined || (token.kind !== 'string' && token.kind !== 'number')) return null;
  const text = token.kind === 'string' ? token.text.slice(1, -1) : token.text;
  return Object.hasOwn(FLAT_SEVERITY, text) ? FLAT_SEVERITY[text] : null;
};
function flatEslint(was, now) {
  if (was === null || now === null || was.length !== now.length) return null;
  const notes = [];
  for (let at = 0; at < was.length; at += 1) {
    if (was[at].text === now[at].text) continue;
    const key = was[at - 1]?.text === ':' ? at - 2 : was[at - 1]?.text === '[' && was[at - 2]?.text === ':' ? at - 3 : -1;
    const [from, to] = [severityOf(was[at]), severityOf(now[at])];
    if (key < 0 || from === null || to === null || to <= from || was[key].kind !== 'string') return null;
    notes.push(`${was[key].text} ${was[at].text} → ${now[at].text}`);
  }
  return notes;
}

// NB-119: the packages of a workspace. A pattern added passes; one removed, or an exclusion (`!`)
// added, leaves a package out.
export function workspaceList(was, now) {
  const list = (value) => (Array.isArray(value) && value.every((item) => typeof item === 'string') ? value : unknown());
  const [before, after] = [list(was ?? []), list(now ?? [])];
  const added = after.filter((item) => !before.includes(item));
  if (before.some((item) => !after.includes(item)) || added.some((item) => item.startsWith('!'))) return null;
  return added;
}
function workspacePairs(before, after) {
  if (!Array.isArray(before) || !Array.isArray(after)) return null;
  const [was, now] = [new Map(before), new Map(after)];
  const notes = [];
  for (const key of new Set([...was.keys(), ...now.keys()])) {
    const added = workspaceList(was.get(key) ?? null, now.get(key) ?? null);
    if (added === null) return null;
    if (added.length > 0) notes.push(`${key}: ${added.join(', ')} added`);
  }
  return notes;
}

// go.work: the modules it uses, and its other directives, which must stay as they were (the go and
// toolchain versions aside).
function readGoWork(text) {
  const use = [];
  const other = [];
  let block = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\/\/.*$/, '').trim();
    if (line === '') continue;
    if (block !== null) {
      if (line === ')') block = null;
      else (block === 'use' ? use : other).push(block === 'use' ? line : `${block} ${line}`);
      continue;
    }
    const found = /^(\w+)\s*(.*)$/.exec(line);
    if (found === null) unknown();
    if (found[2] === '(') block = found[1];
    else if (found[1] === 'use') use.push(found[2]);
    else if (found[1] !== 'go' && found[1] !== 'toolchain') other.push(line);
  }
  return { use: use.map((path) => path.replace(/^\.\//, '').replace(/\/$/, '')), other };
}
function goWork(before, after) {
  if (!deepEqual(before.other, after.other)) return null;
  const added = workspaceList(before.use, after.use);
  return added === null ? null : added.map((path) => `use ${path} added`);
}

const INI_NAMES = ['setup.cfg', 'tox.ini', 'mypy.ini', '.mypy.ini', 'pytest.ini', '.flake8', '.coveragerc'];
function readerOf(path) {
  const name = posix.basename(path);
  if (/^(?:ts|js)config(?:\..*)?\.json$/.test(name)) return { read: parseJsonc, compare: tsconfig };
  if (name === '.eslintrc.json' || name === '.eslintrc') return { read: parseJsonc, compare: eslintrc };
  if (name === 'pyrightconfig.json') return { read: parseJsonc, compare: pyrightJson };
  if (name === 'pyproject.toml') return { read: parseToml, compare: pyproject };
  if (name === 'ruff.toml' || name === '.ruff.toml') return { read: parseToml, compare: (before, after, context) => tomlRuff(before, after, context) };
  if (INI_NAMES.includes(name)) return { read: parseIni, compare: ini };
  if (name === 'pnpm-workspace.yaml') return { read: JSON.parse, compare: workspacePairs };
  if (name === 'go.work') return { read: readGoWork, compare: goWork };
  if (/^\.golangci\.ya?ml$/.test(name)) return { read: readYamlData, compare: (before, after) => compareScope('', { rules: GOLANGCI_RULES }, before, after) };
  if (/^eslint\.config\.(?:js|mjs|cjs|ts|mts|cts)$/.test(name)) return { read: scriptTokens, compare: flatEslint };
  return null;
}

// The notes of a change that only makes the file stricter, or null. `sections` as in NB-60: then only
// the judged part is read, and what lies outside it is no concern of the judge.
// NB-144: the support floor a file states, `requires-python` of pyproject.toml or `python_requires` of
// setup.cfg, as [major, minor], or null.
export function floorOf(text) {
  if (typeof text !== 'string') return null;
  const found = /^[ \t]*(?:requires-python|python_requires)[ \t]*=[ \t]*["']?[ \t]*>=[ \t]*(\d+)\.(\d+)/m.exec(text);
  return found === null ? null : [Number(found[1]), Number(found[2])];
}

// `context`: `renames` (NB-143), the renames of the change; the floor is read from the file itself.
export function stricterNotes(path, before, after, sections = null, context = {}) {
  if (before === null || after === null) return null;
  if (WORKFLOW.test(path)) return actionBumps(before, after);
  const reader = readerOf(path);
  if (reader === null) return null;
  const part = (text) => (sections === null ? text : judgedPart(path, text, sections));
  const floor = { before: floorOf(before), after: floorOf(after) };
  try {
    const notes = reader.compare(reader.read(part(before)), reader.read(part(after)), { renames: context.renames ?? NO_RENAMES, floor });
    return notes === null || notes.length === 0 ? null : notes;
  } catch {
    return null;
  }
}

// NB-79: a judge file the change adds, which `--base` cannot compare with anything. 16 Dec 2026, replay
// of round 8: a new package or a new type-test fixture brought its own tsconfig.json, extending the
// judged one with an outDir and a module, and each was a loosening. It passes with a note in two cases.
// A tsconfig or jsconfig that extends, by a relative path, configurations judged at the base, with
// include, exclude and files inside its own directory, and every compiler option it sets either
// neutral (the list below decides how files are emitted and found, not which errors are reported) or
// stricter than what it inherits, read at the base. And a configuration that is data in a directory
// that held no tracked file at the base (a new package), where every setting it writes is neutral or
// on the strict side: one that turns nothing off. JavaScript and TypeScript configurations never pass.
// 16 Dec 2026, replay after track D: `preserveSymlinks` joined the neutral options (how files are found).
// `allowImportingTsExtensions` did not: it lets an import pass that is an error otherwise.
const TS_NEUTRAL = ['outDir', 'rootDir', 'composite', 'declaration', 'declarationMap', 'sourceMap', 'baseUrl', 'paths', 'types', 'lib', 'target', 'module', 'moduleResolution', 'jsx',
  'noEmit', 'emitDeclarationOnly', 'declarationDir', 'jsxImportSource', 'customConditions', 'preserveSymlinks'];
const TS_ADDED = { rules: { ...TS_RULES, ...Object.fromEntries(TS_NEUTRAL.map((name) => [name, NEUTRAL])) }, prefixes: [['paths.', NEUTRAL]] };
const ADDED_KEYS = ['$schema', 'extends', 'compilerOptions', 'include', 'exclude', 'files', 'references'];
const MAX_EXTENDS = 8;
const isLocal = (entry) => typeof entry === 'string' && !entry.startsWith('/') && !/^[A-Za-z]:/.test(entry) && !entry.split(/[\\/]+/).includes('..');

function addedTsconfig(value) {
  if (!isPlainObject(value) || !Object.keys(value).every((key) => ADDED_KEYS.includes(key))) return unknown();
  if (!['include', 'exclude', 'files'].every((key) => value[key] === undefined || (Array.isArray(value[key]) && value[key].every(isLocal)))) return unknown();
  if (value.compilerOptions !== undefined && !isPlainObject(value.compilerOptions)) return unknown();
  return value;
}

// What a tsconfig extends, each a path from the root, or null for a package or a path outside the repository.
function extendsOf(path, value) {
  const list = value.extends === undefined ? [] : Array.isArray(value.extends) ? value.extends : [value.extends];
  if (!list.every((item) => typeof item === 'string')) unknown();
  return list.map((item) => {
    if (!/^\.\.?\//.test(item)) return null;
    const target = posix.normalize(posix.join(posix.dirname(path), item));
    return target.startsWith('../') ? null : target;
  });
}

// The compiler options inherited, read at the base; `complete` is false when a link of the chain is a
// package, missing, or not read as data.
function inherited(targets, context, depth = 0) {
  let options = {};
  let complete = true;
  for (const target of targets) {
    const found = target === null || depth >= MAX_EXTENDS ? null : context.baseFile(target);
    let value = null;
    try {
      value = found === null ? null : parseJsonc(found.text);
    } catch {
      value = null;
    }
    if (!isPlainObject(value)) {
      complete = false;
      continue;
    }
    let above = { options: {}, complete: false };
    try {
      above = inherited(extendsOf(found.path, value), context, depth + 1);
    } catch {
      above = { options: {}, complete: false };
    }
    complete = complete && above.complete;
    options = { ...options, ...above.options, ...(isPlainObject(value.compilerOptions) ? value.compilerOptions : {}) };
  }
  return { options, complete };
}

function extendsJudged(path, value, context) {
  const targets = extendsOf(path, value).map((target) => (target === null ? null : context.baseFile(target)));
  if (targets.length === 0 || targets.some((found) => found === null || !context.judgedAtBase(found.path))) return null;
  const { options, complete } = inherited(targets.map((found) => found.path), context);
  const notes = compareScope('compilerOptions.', TS_ADDED, options, { ...options, ...(value.compilerOptions ?? {}) }, { strict: 'strict', inherits: !complete });
  return notes === null ? null : [`extends ${targets.map((found) => found.path).join(', ')}, judged at the base`, ...notes];
}

const NEW_DIRECTORY = 'in a directory new in this change, nothing turned off';

function freshPackage(path, text, reader, context) {
  if (!context.isNewDirectory(posix.dirname(path))) return null;
  if (reader.compare === tsconfig) {
    const value = addedTsconfig(parseJsonc(text));
    extendsOf(path, value);
    const notes = compareScope('compilerOptions.', TS_ADDED, {}, value.compilerOptions ?? {}, { strict: 'strict', inherits: true });
    return notes === null ? null : [NEW_DIRECTORY, ...notes];
  }
  const part = (source) => (context.sections === null ? source : judgedPart(path, source, context.sections));
  const empty = reader.read === parseJsonc ? '{}' : '';
  const notes = reader.compare(reader.read(part(empty)), reader.read(part(text)));
  return notes === null ? null : [NEW_DIRECTORY, ...notes];
}

// The notes of a judge file the change adds when it passes (NB-79), or null. `context` reads the base:
// baseFile(path) gives { path, text } or null, judgedAtBase(path), isNewDirectory(dir), and sections
// as in NB-60.
export function addedNotes(path, text, context) {
  const reader = readerOf(path);
  if (reader === null) return null;
  // NB-97: an added tsconfig that passes says when it includes nothing a judged one does not.
  const withReach = (notes) => {
    if (notes === null || reader.compare !== tsconfig || context.workingPaths === undefined) return notes;
    const note = reachNote(path, text, context);
    return note === null ? notes : [...notes, note];
  };
  try {
    if (reader.compare === tsconfig) {
      const found = extendsJudged(path, addedTsconfig(parseJsonc(text)), context);
      if (found !== null) return withReach(found);
    }
  } catch {
    // Not read as data, or a setting not known: the other case may still hold.
  }
  try {
    return withReach(freshPackage(path, text, reader, context));
  } catch {
    return null;
  }
}

// NB-76: a workflow whose only change is the version of an action it already uses. Each changed line
// keeps the owner, the name and the path of the action, and moves to a higher version: a tag such as
// v4 or v4.2.1, or a commit pinned with its version in a comment, as Dependabot writes it. A tag
// pinned to a commit of the same version passes too. The workflow that runs Noback is not read this
// way: a step that runs before the check could change what the check reads, so any edit of it waits
// for a record, as before.
const USES = /^(\s*(?:-\s+)?uses:\s*)(['"]?)([A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+)@([A-Za-z0-9_.-]+)\2(\s*#\s*(\S+))?\s*$/;
const VERSION = /^v?(\d+(?:\.\d+)*)$/;
const SHA = /^[0-9a-f]{40}$/;

function versionOf(found) {
  const ref = found[4];
  const tag = SHA.test(ref) ? found[6] : ref;
  const parsed = VERSION.exec(tag ?? '');
  return parsed === null ? null : parsed[1].split('.').map(Number);
}

function isHigher(next, was) {
  for (let at = 0; at < Math.max(next.length, was.length); at += 1) {
    const [a, b] = [next[at] ?? 0, was[at] ?? 0];
    if (a !== b) return a > b;
  }
  return false;
}

export function actionBumps(before, after) {
  if (runsNoback(before) || runsNoback(after)) return null;
  const [was, now] = [before.split(/\r?\n/), after.split(/\r?\n/)];
  if (was.length !== now.length) return null;
  const notes = [];
  for (let at = 0; at < was.length; at += 1) {
    if (was[at] === now[at]) continue;
    const [old, fresh] = [USES.exec(was[at]), USES.exec(now[at])];
    if (old === null || fresh === null || old[1] !== fresh[1] || old[3] !== fresh[3]) return null;
    const [from, to] = [versionOf(old), versionOf(fresh)];
    const pinned = !SHA.test(old[4]) && SHA.test(fresh[4]) && from !== null && to !== null && !isHigher(from, to);
    if (from === null || to === null || !(isHigher(to, from) || pinned)) return null;
    notes.push(`${fresh[3]} ${old[4]} → ${fresh[4]}`);
  }
  return notes.length === 0 ? null : notes;
}
