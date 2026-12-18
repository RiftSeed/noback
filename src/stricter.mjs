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
import { toxVersionMove } from './toxversions.mjs';
import { ignoresAdded, withoutAddedIgnores } from './warnfilters.mjs';
import { scriptTokens } from './comments.mjs';
import { golangciNotes } from './golangci.mjs';
import { overridesChange as toolOverridesChange, TOOL_OVERRIDES } from './overrides.mjs';
import { judgedPart, pluginPart } from './sections.mjs';
import { readYaml } from './yaml.mjs';
import { permissionEdits } from './permissions.mjs';
import { flatEslint, offInserted } from './flatconfig.mjs';
import { RUNNER_CONFIG, runnerChange } from './runnerconfig.mjs';
import { runsNoback, WORKFLOW_PATH as WORKFLOW } from './setup.mjs';
import { includedBy, reachedAtBase, reachedNow, reachKept, reachNote } from './tsreach.mjs';
import { deepEqual, isPlainObject } from './util.mjs';
import { mayEnforce, newlyIgnored, perFileEntries, SELECTION_KEYS, selectionChange, withoutNewIgnores } from './codesets.mjs';
import { pylintKey, PYLINT_LIMITS, PYLINT_NEUTRAL, RUFF_ISORT_ORDER, RUFF_NEUTRAL, RUFF_NEUTRAL_PREFIXES, ruffRules, ruffScope } from './pytools.mjs';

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
// NB-365: `verbatimModuleSyntax` turned on adds errors on imports and exports written another way.
const TS_ON = ['strict', 'noUnusedLocals', 'noUnusedParameters', 'exactOptionalPropertyTypes', 'noImplicitReturns', 'noFallthroughCasesInSwitch', 'noUncheckedIndexedAccess', 'noImplicitOverride', 'noPropertyAccessFromIndexSignature', 'noUncheckedSideEffectImports', 'noEmitOnError', 'checkJs', 'isolatedModules', 'erasableSyntaxOnly', 'verbatimModuleSyntax'];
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
    if (after === undefined || context.floor?.after == null) return false;
    // NB-324: a target written where none was, equal to the floor the change states.
    if (before === undefined) return !versionAbove(versionNumbers(after), context.floor.after) && !versionAbove(context.floor.after, versionNumbers(after));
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
  // NB-274: what only shapes the report or the cache (https://mypy.readthedocs.io/en/stable/config_file.html).
  ...Object.fromEntries(['pretty', 'show_error_codes', 'hide_error_codes', 'color_output', 'error_summary', 'show_column_numbers', 'show_error_context', 'show_absolute_path', 'cache_dir'].map((name) => [name, NEUTRAL])),
};

// ruff, written at the top of its table or under `lint`. NB-265: each limit with the direction that is
// stricter. NB-276: where it is not written, the default of https://docs.astral.sh/ruff/settings/
// (line-length 88, lint.mccabe.max-complexity 10, lint.pylint.max-args 5, max-positional-args 5,
// max-branches 12, max-returns 6, max-statements 50, max-locals 15, max-bool-expr 5, max-nested-blocks 5,
// max-public-methods 20; lint.pycodestyle.max-doc-length unset, so W505 reports nothing).
const RUFF_RULES = {
  select: grows(null), 'extend-select': grows(), ignore: shrinks(), 'extend-ignore': shrinks(),
  exclude: shrinks(null), 'extend-exclude': shrinks(), 'line-length': lower(88), 'mccabe.max-complexity': lower(10),
  fixable: NEUTRAL, unfixable: NEUTRAL, 'extend-fixable': NEUTRAL, 'extend-unfixable': NEUTRAL, 'target-version': TARGET,
  'pylint.max-args': lower(5), 'pylint.max-positional-args': lower(5), 'pylint.max-branches': lower(12), 'pylint.max-returns': lower(6),
  'pylint.max-statements': lower(50), 'pylint.max-locals': lower(15), 'pylint.max-bool-expr': lower(5), 'pylint.max-nested-blocks': lower(5),
  'pylint.max-public-methods': lower(20), 'pycodestyle.max-doc-length': lower(Infinity),
  // NB-274: preview adds rules; fix turned on lets a run that fixed its findings exit 0.
  preview: flagOn(false), fix: flagOff(false),
  ...Object.fromEntries(RUFF_NEUTRAL.map((name) => [name, NEUTRAL])),
  ...Object.fromEntries(RUFF_ISORT_ORDER.map((name) => [`isort.${name}`, NEUTRAL])),
};
const RUFF_PREFIXES = [['per-file-ignores.', shrinks()], ['extend-per-file-ignores.', shrinks()], ...RUFF_NEUTRAL_PREFIXES.map((prefix) => [prefix, NEUTRAL])];

// pytest: options in addopts that only make a run stricter, and filterwarnings.
const STRICT_OPTIONS = ['--strict-markers', '--strict-config', '--strict', '-Werror', '-W error', '-Wdefault', '-W default'];
const addoptsTokens = (value) => {
  const text = value === undefined ? '' : Array.isArray(value) ? value.join(' ') : typeof value === 'string' ? value : unknown();
  const tokens = text.replace(/-W\s+(\S+)/g, '-W $1').split(/\s+/).filter(Boolean).map((token) => token.replace(' ', ' '));
  // NB-416: an `-o` written apart from its value is read with it.
  return tokens.flatMap((token, at) => ((token === '-o' || token === '--override-ini') && tokens[at + 1] !== undefined ? [`${token}=${tokens[at + 1]}`]
    : at > 0 && (tokens[at - 1] === '-o' || tokens[at - 1] === '--override-ini') ? [] : [token]));
};
// NB-144: options that change how a run reports or imports, not which tests it collects or how a
// failure counts. 16 Dec 2026, replay of round 10: `--import-mode=importlib` added needed a record. An
// option that selects or skips tests (`-k`, `-m`, `--deselect`, `--ignore`, `-p no:...`) is not here.
// NB-416: Round 18, track E1. 17 Dec 2026, replay of round 18: `--junitxml=junit.xml -o junit_family=legacy`
// added to addopts for a report of the test results stopped. A report written to a file (`--junitxml`,
// `--junit-xml`, `--cov-report`) and an `-o` (or `--override-ini`) of an option that only shapes the
// junit report or the console (`junit_family`, `junit_suite_name`, `junit_logging`,
// `junit_log_passing_tests`, `junit_duration_report`, `console_output_style`) decide no outcome.
const NEUTRAL_ADDOPTS = [/^--import-mode=(?:prepend|append|importlib)$/, /^-r[a-zA-Z]+$/, /^--tb=\w+$/, /^--color=\w+$/, /^-v+$/, /^-q+$/, /^--showlocals$/, /^-l$/, /^--durations=\d+$/, /^--no-header$/,
  /^--junit-?xml=[\w./-]+$/, /^--cov-report=[\w:./-]+$/, /^(?:-o|--override-ini)=(?:junit_family|junit_suite_name|junit_logging|junit_log_passing_tests|junit_duration_report|console_output_style)=[\w.-]+$/];
// What `strict = true` of pytest 9 turns on, written as options.
const STRICT_FAMILY_OPTIONS = ['--strict-markers', '--strict-config', '--strict'];
const isNeutralOption = (token) => NEUTRAL_ADDOPTS.some((pattern) => pattern.test(token));
const ADDOPTS = {
  kind: 'custom',
  check: (before, after, context = {}) => {
    // NB-323: `-W ignore...` added where the base puts no warning in error decides no outcome.
    const [was, now] = [addoptsTokens(before), addoptsTokens(withoutAddedIgnores(before, after, context.scope))];
    const kept = (token) => now.includes(token) || isNeutralOption(token) || (context.strictAfter && STRICT_FAMILY_OPTIONS.includes(token));
    return was.every(kept) && now.every((token) => was.includes(token) || STRICT_OPTIONS.includes(token) || isNeutralOption(token));
  },
};
// Later entries win. "error" put first, or an entry that ignored a warning taken out, is stricter.
const warningLines = (value) => (value === undefined ? [] : Array.isArray(value) ? asList(value).length === value.length ? value.map((item) => item.trim()) : unknown() : String(value).split('\n').map((line) => line.trim()).filter(Boolean));
const FILTERWARNINGS = {
  kind: 'custom',
  check: (before, after, context) => {
    const was = warningLines(before);
    let now = warningLines(after);
    if (now[0] === 'error' && was[0] !== 'error') now = now.slice(1);
    const kept = was.filter((line) => now.includes(line));
    return (deepEqual(kept, now) && was.filter((line) => !now.includes(line)).every((line) => line.startsWith('ignore'))) || ignoresAdded(before, after, context?.scope);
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
// NB-421: read as flake8 reads it (codesets.mjs).
const fileIgnores = (value) => {
  if (value === undefined) return new Map();
  const entries = perFileEntries(value);
  if (entries === null) unknown();
  const map = new Map();
  for (const [pattern, codes] of entries) map.set(pattern, [...(map.get(pattern) ?? []), ...asList(codes)]);
  return map;
};
const FLAKE8_RULES = {
  select: grows(null), 'extend-select': grows(), ignore: shrinks(null), 'extend-ignore': shrinks(),
  // NB-276: the defaults of https://flake8.pycqa.org/en/latest/user/options.html (max-line-length 79,
  // max-complexity -1 and max-doc-length unset, both off): a value written equal to them moves nothing.
  'max-line-length': lower(79), 'max-complexity': lower(Infinity), 'max-doc-length': lower(Infinity),
  // NB-165: the oldest Python the flake8-typing-imports plugin checks for, raised up to the floor.
  'min-python-version': TARGET, min_python_version: TARGET,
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

// NB-265: pylint, its limits lowered, `disable` shrunk and `enable` grown, in `[tool.pylint.<section>]`.
const PYLINT_RULES = {
  ...Object.fromEntries(Object.entries(PYLINT_LIMITS).map(([name, value]) => [name, lower(value)])),
  disable: shrinks(), enable: grows(), 'fail-under': higher(10),
  ...Object.fromEntries(PYLINT_NEUTRAL.map((name) => [name, NEUTRAL])),
};

const TOOLS = {
  ruff: { rules: RUFF_RULES, prefixes: RUFF_PREFIXES, alias: (key) => key.replace(/^lint\./, '') },
  pylint: { rules: PYLINT_RULES, alias: pylintKey },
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
    // NB-323: the scope of the base, for a rule that reads another key of it.
    scope: was,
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
  if (name === 'coverage') {
    const found = coverageExclusions(before, after);
    const notes = compareScope(`tool.${name}.`, tool, found.before, found.after, options);
    return notes === null ? null : [...found.notes, ...notes];
  }
  if (name === 'ruff') return ruffTable('tool.ruff.', before, after, options, context.why);
  return tool === undefined ? null : compareScope(`tool.${name}.`, tool, before, after, options);
}

// The settings of a plugin selected only now (NB-144), then the rule set and the line limit read as what
// they enforce (NB-266, NB-275), then each other key by the table.
function ruffTable(prefix, before, after, options, why = null) {
  const plugins = ruffPlugins(before, after);
  const rules = ruffRules(plugins.before, plugins.after, why);
  if (rules === null) return null;
  const [was, now] = [unsafeFixes(rules.before, rules.after), unsafeFixes(rules.after, rules.before)];
  const notes = compareScope(prefix, TOOLS.ruff, was, now, options);
  return notes === null ? null : [...plugins.notes, ...rules.notes.map((note) => (prefix === '' ? note : `${prefix.slice(0, -1)}: ${note}`)), ...notes];
}
// NB-274: `unsafe-fixes` decides what a run fixes, which counts only where `fix` is on.
const unsafeFixes = (table, other) => (table.fix === true || other.fix === true ? table : Object.fromEntries(Object.entries(table).filter(([key]) => key !== 'unsafe-fixes')));

// ruff.toml and .ruff.toml: the table of ruff at the top of the file.
function tomlRuff(before, after, context = {}) {
  const moved = context.movedTools?.().get('ruff');
  if (moved !== undefined) return [moved];
  const { value, moves } = mapTable(before, context.renames ?? NO_RENAMES);
  if (deepEqual(value, after)) return moves.map((move) => `follows the rename ${move}`);
  const notes = ruffTable('', value, after, { floor: context.floor ?? null }, context.why);
  return notes === null ? null : [...moves.map((move) => `follows the rename ${move}`), ...notes];
}

function pyproject(before, after, context = {}) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  if ([...keys].some((key) => key !== 'tool' && !deepEqual(before[key], after[key]))) return null;
  const [was, now] = [before.tool ?? {}, after.tool ?? {}];
  const names = [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((name) => !deepEqual(was[name], now[name]));
  return joinNotes(names.map((name) => {
    // NB-272: the settings in force for this tool read the same, read from this file or another.
    const moved = context.movedTools?.().get(name);
    if (moved !== undefined) return [`tool.${name}: ${moved}`];
    if (!Object.hasOwn(TOOLS, name)) return null;
    // NB-324: a tool configured where no file of the base names it: no run of it is loosened.
    if (was[name] === undefined && typeof context.namedAtBase === 'function' && !context.namedAtBase(name)) return [`tool.${name} added, and no file of the base names ${name}: no run of it is loosened`];
    // NB-143: the paths of the base read through the renames of the change.
    const { value, moves } = mapTable(was[name], context.renames ?? NO_RENAMES);
    const notes = deepEqual(value, now[name]) ? [] : tomlTool(name, value, now[name], context);
    return notes === null ? null : [...moves.map((move) => `tool.${name} follows the rename ${move}`), ...notes];
  }));
}


// NB-151: 16 Dec 2026, round 10 replay: a tsconfig that listed `node` in `types`, allowed `.ts`
// imports, moved its `outDir` or included generated types stopped as a loosening. In a changed
// tsconfig these options decide how files are emitted and found, or add what is checked, and pass:
// an entry added to `types`, `plugins`, `allowImportingTsExtensions`, `outDir`, `declarationDir`,
// `composite`, `incremental`, `tsBuildInfoFile`, and `include` that only grows. `paths`, `baseUrl`,
// `exclude`, `rootDirs`, `allowJs`, `noCheck` and the checks themselves stay judged, as before: they
// can stub or hide code. An `include` that grows to take in a declaration file (`.d.ts`) the working
// tree holds stays judged too: an ambient declaration can stub a module.
const TS_CHANGED_NEUTRAL = ['plugins', 'allowImportingTsExtensions', 'outDir', 'declarationDir', 'composite', 'incremental', 'tsBuildInfoFile'];
// NB-274: Round 15, track U. 16 Dec 2026, replay of round 15: a `types` entry moved to a subpath of the
// same package (`@testing-library/jest-dom` to `@testing-library/jest-dom/vitest`) beside a comment
// edited, and stopped. The declarations come from the same package; a path that climbs (`..`) or a
// relative one stays judged.
const PACKAGE_PATH = /^(?:@[\w.-]+\/)?[\w.-]+(?:\/[\w.-]+)*$/;
const TYPES = {
  kind: 'custom',
  check: (before, after) => {
    const [was, now] = [before === undefined ? [] : asList(before), after === undefined ? [] : asList(after)];
    const kept = (name) => now.includes(name) || now.some((other) => other.startsWith(`${name}/`) && PACKAGE_PATH.test(other) && !other.split('/').includes('..'));
    return was.every(kept);
  },
};
// NB-365: Round 17, track A1. 17 Dec 2026, replay of round 17: a TypeScript upgrade moved `target`,
// `lib`, `module` and `moduleResolution`, a test tsconfig moved `module` and `target` to esnext, and
// each stopped as a loosening. These options decide what JavaScript is emitted, which declarations of
// the standard library are known and how an import is resolved or written out, not which errors a check
// reports, and pass in a changed tsconfig too. What can hide an error stays judged: the checks
// themselves, `skipLibCheck`, `allowJs`, `noCheck`, `moduleSuffixes`, `rootDirs`, `allowArbitraryExtensions`
// and `extends`; `paths` and `baseUrl` are read by NB-367.
const TS_EMIT_NEUTRAL = ['target', 'lib', 'module', 'moduleResolution', 'esModuleInterop', 'allowSyntheticDefaultImports', 'resolveJsonModule',
  'declaration', 'declarationMap', 'emitDeclarationOnly', 'sourceMap', 'inlineSourceMap', 'inlineSources', 'removeComments', 'importHelpers',
  'noEmitHelpers', 'noEmit', 'rootDir', 'jsx', 'jsxImportSource', 'jsxFactory', 'jsxFragmentFactory', 'newLine', 'emitBOM', 'downlevelIteration',
  'preserveConstEnums', 'stripInternal', 'sourceRoot', 'mapRoot', 'customConditions'];
const TS_CHANGED = { rules: { ...TS_RULES, ...Object.fromEntries([...TS_CHANGED_NEUTRAL, ...TS_EMIT_NEUTRAL].map((name) => [name, NEUTRAL])), types: TYPES } };
const DECLARATION = /\.d\.[cm]?ts$/;
// NB-365: keys of a tsconfig besides its options: `references` may only grow (a project left out of
// `tsc -b` is checked no more), `$schema` and `watchOptions` decide nothing a check reports.
const TS_TOP_NEUTRAL = ['$schema', 'watchOptions'];
const TS_LAYOUT = ['include', 'exclude', 'files'];
const referencePaths = (value) => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every((entry) => isPlainObject(entry) && typeof entry.path === 'string')) return unknown();
  return value.map((entry) => JSON.stringify({ ...entry, path: posix.normalize(entry.path).replace(/\/+$/, '') }));
};
function referencesGrown(was, now) {
  if (deepEqual(was, now)) return [];
  const [before, after] = [referencePaths(was), referencePaths(now)];
  if (!before.every((entry) => after.includes(entry))) return null;
  return [`references ${after.filter((entry) => !before.includes(entry)).map((entry) => JSON.parse(entry).path).join(', ') || 'reordered'} added`];
}

// NB-367: Round 17, track A1. 17 Dec 2026, replay of round 17: an alias of `paths` renamed (`~/core`
// to `#core`) beside a `baseUrl` taken out stopped. `paths` maps an import to files: the change passes
// when every target it maps (read without a leading `./`) is one the base mapped in the same file, so an
// import reaches no file it could not reach before; an alias renamed or taken out makes its imports fail,
// which a check reports. `baseUrl` taken out passes when it named the folder of the file itself (the
// targets of `paths` resolve from that folder either way), the file extends no configuration that sets
// `baseUrl` in the change, and no tsconfig of the change that extends it, in another folder, writes
// `paths` without a `baseUrl` of its own. A `baseUrl` added or moved lets a bare import reach other
// files, and stays judged.
const BASE_URL = (value) => (typeof value === 'string' ? posix.normalize(value).replace(/\/+$/, '') || '.' : unknown());
const pathTargets = (value) => {
  if (value === undefined) return [];
  if (!isPlainObject(value) || !Object.values(value).every((list) => Array.isArray(list) && list.every((item) => typeof item === 'string'))) return unknown();
  return Object.values(value).flat().map((item) => posix.normalize(item).replace(/^\.\//, ''));
};
function pathsChange(path, was, now, context) {
  const notes = [];
  if (!deepEqual(was.paths, now.paths)) {
    const old = new Set(pathTargets(was.paths));
    const added = pathTargets(now.paths).filter((target) => !old.has(target));
    if (added.length > 0) {
      context.why?.push(`paths maps to ${added.slice(0, 3).join(', ')}, which the base mapped nowhere`);
      return null;
    }
    notes.push('compilerOptions.paths: every target one the base mapped');
  }
  if (deepEqual(was.baseUrl, now.baseUrl)) return notes;
  if (now.baseUrl !== undefined || BASE_URL(was.baseUrl) !== '.' || baseUrlAbove(path, context) || baseUrlBelow(path, context)) {
    context.why?.push('baseUrl added, moved or taken out where another configuration reads it: a bare import may reach other files');
    return null;
  }
  return [...notes, 'compilerOptions.baseUrl "." taken out: the targets of paths resolve from the same folder'];
}
// Whether a configuration this one extends, read in the change, sets baseUrl (or cannot be read).
function baseUrlAbove(path, context, depth = 0) {
  if (typeof context.workingFile !== 'function') return true;
  const text = context.workingFile(path);
  const value = text === null ? null : parseJsonc(text);
  if (!isPlainObject(value)) return true;
  if (depth > 0 && isPlainObject(value.compilerOptions) && value.compilerOptions.baseUrl !== undefined) return true;
  if (depth >= MAX_EXTENDS) return true;
  const targets = extendsOf(path, value);
  return targets.some((target) => target === null || baseUrlAbove(target, context, depth + 1) || (context.workingFile(target) === null && baseUrlAbove(`${target}.json`, context, depth + 1)));
}
// Whether a tsconfig of the change that extends this one, directly or through others, writes paths
// without a baseUrl of its own in another folder.
function baseUrlBelow(path, context) {
  if (typeof context.workingPaths !== 'function') return true;
  const configs = context.workingPaths().filter((file) => /(?:^|\/)[tj]sconfig[^/]*\.json$/.test(file) && file !== path);
  const below = new Set([path]);
  for (let round = 0, grown = true; grown && round < MAX_EXTENDS; round += 1) {
    grown = false;
    for (const file of configs) {
      if (below.has(file)) continue;
      const value = parseJsonc(context.workingFile(file) ?? 'null');
      if (!isPlainObject(value)) continue;
      const targets = extendsOf(file, value);
      if (!targets.some((target) => target !== null && (below.has(target) || below.has(`${target}.json`)))) continue;
      const options = isPlainObject(value.compilerOptions) ? value.compilerOptions : {};
      if (options.paths !== undefined && options.baseUrl === undefined && posix.dirname(file) !== posix.dirname(path)) return true;
      if (options.baseUrl !== undefined) continue;
      below.add(file);
      grown = true;
    }
  }
  return false;
}

function includeGrown(path, was, now, context) {
  if (deepEqual(was, now)) return [];
  if (!Array.isArray(was) || !Array.isArray(now) || !now.every((item) => typeof item === 'string') || !was.every((item) => now.includes(item))) return null;
  const added = now.filter((item) => !was.includes(item));
  const paths = context?.workingPaths?.() ?? null;
  if (paths === null) return null;
  const fresh = includedBy(path, added, paths).filter((file) => !includedBy(path, was, [file]).length);
  if (fresh.some((file) => DECLARATION.test(file))) {
    context.why?.push(`include grows to take in a declaration file (${fresh.filter((file) => DECLARATION.test(file)).slice(0, 3).join(', ')}), which can stub a module`);
    return null;
  }
  return [`include ${added.map((item) => JSON.stringify(item)).join(', ')} added`];
}

// NB-143 and NB-151: include, exclude and files are first read through the renames of the change;
// then only compilerOptions and an include that grows may differ.
function tsconfig(before, after, context = {}, path = '') {
  if (!isPlainObject(before) || !isPlainObject(after)) return null;
  const moves = [];
  const mapped = { ...before };
  for (const key of ['include', 'exclude', 'files']) {
    if (!Array.isArray(before[key])) continue;
    const found = mapList(before[key], context?.renames ?? NO_RENAMES);
    mapped[key] = found.list;
    moves.push(...found.moves.map((move) => `${key} follows the rename ${move}`));
  }
  const keys = new Set([...Object.keys(mapped), ...Object.keys(after)]);
  const allowed = ['compilerOptions', 'references', ...TS_LAYOUT, ...TS_TOP_NEUTRAL];
  const other = [...keys].filter((key) => !allowed.includes(key) && !deepEqual(mapped[key], after[key]));
  if (other.length > 0) {
    context?.why?.push(`${other.join(', ')} changed`);
    return null;
  }
  // NB-366: include, exclude and files read as the files they reach, on both commits.
  const onlyInclude = TS_LAYOUT.every((key) => key === 'include' || deepEqual(mapped[key], after[key]));
  let include = onlyInclude ? includeGrown(path, mapped.include, after.include, context) : null;
  if (include === null && TS_LAYOUT.some((key) => !deepEqual(mapped[key], after[key]))) include = canReach(context) ? reachKept(path, before, after, context) : null;
  if (include === null) return null;
  const references = referencesGrown(mapped.references, after.references);
  if (references === null) {
    context?.why?.push('a project reference taken out');
    return null;
  }
  const options = (value) => (isPlainObject(value) ? value : value === undefined ? {} : unknown());
  const [was, now] = [options(mapped.compilerOptions), options(after.compilerOptions)];
  const linked = pathsChange(path, was, now, context ?? {});
  if (linked === null) return null;
  const strip = (value) => Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'paths' && key !== 'baseUrl'));
  const notes = compareScope('compilerOptions.', TS_CHANGED, strip(was), strip(now), { strict: 'strict' });
  const top = TS_TOP_NEUTRAL.filter((key) => !deepEqual(mapped[key], after[key])).map((key) => `${key} changed, which no check reads`);
  return notes === null ? null : [...moves, ...notes, ...linked, ...references, ...top, ...include];
}
const canReach = (context) => ['baseFile', 'basePaths', 'workingPaths', 'workingFile'].every((name) => typeof context?.[name] === 'function');

// ESLint: a severity as a number, and the options after it. oxlint also writes `allow` and `deny`.
const SEVERITY = { off: 0, warn: 1, error: 2, 0: 0, 1: 1, 2: 2, allow: 0, deny: 2 };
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
// The notes of a `rules` map whose every entry moved the strict way, or null. `unknown` names the rules
// the base names nowhere: turning one of them off loses nothing the base had.
function rulesChange(where, was = {}, now = {}, extended, unknownAtBase, why) {
  if (!isPlainObject(was) || !isPlainObject(now)) return null;
  const notes = [];
  for (const name of [...new Set([...Object.keys(was), ...Object.keys(now)])].sort()) {
    if (deepEqual(was[name], now[name])) continue;
    // A rule the base names nowhere, and that no extended configuration can hold, was off for every
    // file: whatever the change sets it to loses nothing.
    const fresh = was[name] === undefined && unknownAtBase(name) && eslintEntry(now[name]) !== null;
    if (!fresh && !eslintRule(was[name], now[name], extended)) {
      const options = was[name] !== undefined && now[name] !== undefined && eslintEntry(now[name]).severity >= eslintEntry(was[name]).severity;
      why?.push(options ? `${where}${name}: its options changed, which this version cannot tell from a check taken out` : `${where}${name} ${shown(was[name])} → ${shown(now[name])}`);
      return null;
    }
    notes.push(`${where}${name} ${shown(was[name])} → ${shown(now[name])}`);
  }
  return notes;
}

function eslintrc(before, after, context = null) {
  return lintConfig(before, after, false, context?.why);
}

// NB-150: 16 Dec 2026, round 10 replay: three `.oxlintrc.json` edits that only added checks (a plugin
// rule at error, a new rule in an override, a plugin with a rule at error that one setup file turns
// off) stopped as loosenings. An `.oxlintrc.json` or an `.eslintrc.json` is read as data: a rule
// added at warn or error, a severity raised, a plugin added, an `ignorePatterns` entry taken out, an
// override added whose rules add checks, or turn off only rules the base names nowhere, pass with a
// note. A rule turned off or lowered, its options changed, an `ignorePatterns` grown, an override
// removed or changed that turned a check on, and any other key changed stay judged. Where a rule
// absent from the file may be on already (`extends`, or for oxlint a category not turned off), a rule
// added must be at error with no options.
const LINT_KEYS = ['$schema', 'rules', 'overrides', 'plugins', 'jsPlugins', 'ignorePatterns'];
const OVERRIDE_ADDED_KEYS = ['files', 'excludedFiles', 'rules'];
const categoriesOn = (categories) => {
  if (categories === undefined) return true;
  if (!isPlainObject(categories)) return true;
  return categories.correctness === undefined || Object.values(categories).some((level) => !['off', 'allow', 0].includes(level));
};
const asNames = (value) => (value === undefined ? [] : Array.isArray(value) && value.every((item) => typeof item === 'string') ? value : unknown());
const lintOverrideKey = (entry) => (isPlainObject(entry) ? JSON.stringify(Object.fromEntries(Object.entries(entry).filter(([key]) => key !== 'rules').sort())) : unknown());

function lintConfig(before, after, oxlint, why = null) {
  if (!isPlainObject(before) || !isPlainObject(after)) return null;
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const other = [...keys].filter((key) => !LINT_KEYS.includes(key) && !deepEqual(before[key], after[key]));
  if (other.length > 0) {
    why?.push(`${other.join(', ')} changed`);
    return null;
  }
  const notes = [];
  for (const key of ['plugins', 'jsPlugins']) {
    if (deepEqual(before[key], after[key])) continue;
    if (oxlint && key === 'plugins' && before[key] === undefined) return null;
    const [was, now] = [asNames(before[key]), asNames(after[key])];
    if (!was.every((name) => now.includes(name))) return null;
    notes.push(`${key}: ${now.filter((name) => !was.includes(name)).join(', ')} added`);
  }
  if (!deepEqual(before.ignorePatterns, after.ignorePatterns)) {
    const [was, now] = [asNames(before.ignorePatterns), asNames(after.ignorePatterns)];
    if (!now.every((item) => was.includes(item))) {
      why?.push('ignorePatterns grown');
      return null;
    }
    notes.push(`ignorePatterns: ${was.filter((item) => !now.includes(item)).join(', ')} taken out`);
  }
  const extended = before.extends !== undefined || (oxlint ? categoriesOn(before.categories) : before.overrides !== undefined);
  const named = new Set([...Object.keys(isPlainObject(before.rules) ? before.rules : {}), ...asOverrides(before.overrides).flatMap((entry) => Object.keys(isPlainObject(entry.rules) ? entry.rules : {}))]);
  const unknownAtBase = (name) => !extended && !named.has(name) && before.extends === undefined;
  const top = rulesChange('rules.', before.rules, after.rules, extended, unknownAtBase, why);
  if (top === null) return null;
  notes.push(...top);
  const overrides = overridesChange(asOverrides(before.overrides), asOverrides(after.overrides), unknownAtBase, why);
  if (overrides === null) return null;
  return [...notes, ...overrides];
}

const asOverrides = (value) => (value === undefined ? [] : Array.isArray(value) && value.every(isPlainObject) ? value : unknown());

function overridesChange(before, after, unknownAtBase, why) {
  const [was, now] = [before.map(lintOverrideKey), after.map(lintOverrideKey)];
  if (new Set(was).size !== was.length || new Set(now).size !== now.length) return null;
  // The overrides both sides hold keep their order: a later one wins.
  const kept = now.filter((key) => was.includes(key));
  if (!deepEqual(kept, was.filter((key) => now.includes(key)))) return null;
  const notes = [];
  for (const [at, entry] of before.entries()) {
    const where = `overrides[${(entry.files ?? []).join(', ')}].rules.`;
    const next = now.indexOf(was[at]);
    if (next < 0) {
      // Taken out: what it turned off is on again; what it turned on is lost.
      const rules = isPlainObject(entry.rules) ? entry.rules : {};
      if (!Object.values(rules).every((value) => eslintEntry(value).severity === 0)) {
        why?.push(`an override for ${(entry.files ?? []).join(', ')} that turned checks on was removed or changed`);
        return null;
      }
      notes.push(`an override that turned rules off taken out: ${(entry.files ?? []).join(', ')}`);
      continue;
    }
    const found = rulesChange(where, entry.rules, after[next].rules, true, unknownAtBase, why);
    if (found === null) return null;
    notes.push(...found);
  }
  for (const [at, entry] of after.entries()) {
    if (was.includes(now[at])) continue;
    if (!Object.keys(entry).every((key) => OVERRIDE_ADDED_KEYS.includes(key)) || entry.files === undefined) {
      why?.push(`an override added with settings other than its files and rules: ${JSON.stringify(entry.files ?? null)}`);
      return null;
    }
    const found = rulesChange(`overrides[${asNames(entry.files).join(', ')}] (added).rules.`, {}, entry.rules ?? {}, true, unknownAtBase, why);
    if (found === null) return null;
    notes.push(...found);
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
  // NB-320: else the environments read as what each runs, moved only with the supported versions.
  const posargs = { posargs: typeof context.toxArguments === 'function' && context.toxArguments() === false };
  const tox = envs.length === 0 ? [] : toxSections(pick(before), pick(after), context.renames ?? NO_RENAMES, posargs) ?? toxVersionMove(context.texts?.before, context.texts?.after, context.floor);
  return joinNotes([tox, ...names.filter((name) => !isEnvSection(name)).map((name) => {
    const found = iniTool(name);
    if (found === null) return null;
    const moved = found.tool === 'flake8' || found.tool === 'mypy' ? context.movedTools?.().get(found.tool) : undefined;
    if (moved !== undefined) return [`[${name}] ${moved}`];
    const [was, now] = [before[name] ?? {}, after[name] ?? {}];
    if (found.tool === 'coverage') return compareScope(`[${name}] `, TOOLS.coverage, { [found.scope]: was }, { [found.scope]: now });
    if (found.scope === 'override') return compareScope(`[${name}] `, TOOLS.mypy, was, now, { inherits: true, floor: context.floor ?? null });
    if (found.tool === 'flake8') return flake8Section(name, was, now, context);
    return compareScope(`[${name}] `, TOOLS[found.tool], was, now, { strict: found.tool === 'mypy' || found.tool === 'pytest' ? 'strict' : null, floor: context.floor ?? null });
  })]);
}

// NB-266: the rule set of flake8 read as what it enforces, then each other key by the table.
function flake8Section(name, was, now, context = {}) {
  let notes = [];
  let [left, right] = [was, now];
  if (SELECTION_KEYS.some((key) => !deepEqual(was[key], now[key]))) {
    const found = selectionChange('flake8', was, now);
    if (found.notes === null) {
      context.why?.push(`flake8 no longer enforces ${found.lost.slice(0, 5).join(', ')}`);
      return null;
    }
    notes = found.notes.map((note) => `[${name}] ${note}`);
    const strip = (value) => Object.fromEntries(Object.entries(value).filter(([key]) => !SELECTION_KEYS.includes(key)));
    [left, right] = [strip(was), strip(now)];
  }
  // NB-328: the line limit read by no code enforced on either side (E501, and B950 of bugbear, which runs
  // only where a selector names it) decides nothing.
  const limit = ['max-line-length', 'max_line_length'].find((key) => !deepEqual(left[key], right[key]));
  const optedIn = (table) => ['select', 'extend-select'].some((key) => String(table[key] ?? '').split(/[\s,]+/).some((code) => code !== '' && 'B950'.startsWith(code.toUpperCase())));
  if (limit !== undefined && !mayEnforce('flake8', was, 'E501') && !mayEnforce('flake8', now, 'E501') && !optedIn(was) && !optedIn(now)) {
    notes = [...notes, `[${name}] ${limit} ${shown(left[limit])} → ${shown(right[limit])}, with E501 and B950 enforced on neither side`];
    const strip = (value) => Object.fromEntries(Object.entries(value).filter(([key]) => key !== limit));
    [left, right] = [strip(left), strip(right)];
  }
  const rest = compareScope(`[${name}] `, TOOLS.flake8, left, right, { floor: context.floor ?? null });
  return rest === null ? null : [...notes, ...rest];
}

// NB-119: 16 Dec 2026, round 10, a new evaluator: a linter enabled in .golangci.yml, and an eslint rule
// raised from "off" in eslint.config.js, needed a record. golangci-lint is read as data, by the model of
// golangci.mjs (NB-177); a flat eslint configuration is read token by token, and passes only when every token that
// moved is the severity of a rule, raised.
const readYamlData = (text) => {
  const value = readYaml(text);
  return isPlainObject(value) ? value : unknown();
};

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
    // NB-208: the overrides and catalogs of the test tools.
    if (key === TOOL_OVERRIDES) {
      const change = toolOverridesChange(was.get(key) ?? null, now.get(key) ?? null);
      if (change.loosened.length > 0) return null;
      notes.push(...change.stricter);
      continue;
    }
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
  if (/^\.oxlintrc\.jsonc?$/.test(name)) return { read: parseJsonc, compare: (before, after, context) => lintConfig(before, after, true, context?.why) };
  if (name === 'pyrightconfig.json') return { read: parseJsonc, compare: pyrightJson };
  if (name === 'pyproject.toml') return { read: parseToml, compare: pyproject };
  if (name === 'ruff.toml' || name === '.ruff.toml') return { read: parseToml, compare: (before, after, context) => tomlRuff(before, after, context) };
  if (INI_NAMES.includes(name)) return { read: parseIni, compare: ini };
  if (name === 'pnpm-workspace.yaml') return { read: JSON.parse, compare: workspacePairs };
  if (name === 'go.work') return { read: readGoWork, compare: goWork };
  // NB-177: both schemas of golangci-lint read into one model, with a closed table of renamed and retired linters.
  if (/^\.golangci\.ya?ml$/.test(name)) return { read: readYamlData, compare: (before, after, context) => golangciNotes(before, after, typeof context?.goFloor === 'function' ? context.goFloor() : null) };
  if (/^eslint\.config\.(?:js|mjs|cjs|ts|mts|cts)$/.test(name)) return { read: scriptTokens, compare: flatEslint };
  // NB-370, NB-371: a test runner configuration written in JavaScript or TypeScript.
  if (RUNNER_CONFIG.test(name)) return { read: (text) => text, compare: (before, after, context, at) => runnerChange(at, before, after, context ?? {}) };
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

// `context`: `renames` (NB-143), the renames of the change; when given, it also reads the working
// tree (workingPaths) and collects why a change is not stricter (why). The floor is read from the file.
export function stricterNotes(path, before, after, sections = null, context = {}) {
  if (before === null || after === null) return null;
  if (WORKFLOW.test(path)) return actionBumps(before, after);
  // NB-200: a pytest plugin registered, removed or pointed elsewhere is never stricter.
  if (pluginPart(path, before, sections) !== pluginPart(path, after, sections)) {
    context?.why?.push('a pytest plugin registered by the entry point group pytest11 changed: pytest loads it into every run');
    return null;
  }
  const reader = readerOf(path);
  if (reader === null) return null;
  const part = (text) => (sections === null ? text : judgedPart(path, text, sections, { plugins: false }));
  // NB-165: a file that states no floor of its own (tox.ini, .flake8, mypy.ini) is read against the floor
  // of the project, from pyproject.toml or setup.cfg at the root.
  const own = { before: floorOf(before), after: floorOf(after) };
  const floor = own.after === null && typeof context?.projectFloor === 'function' ? context.projectFloor() ?? own : own;
  try {
    const [was, now] = [reader.read(part(before)), reader.read(part(after))];
    // NB-368: Round 17, track A1. 17 Dec 2026, replay of round 17: a trailing comma taken out of a
    // tsconfig stopped as a loosening. A file of JSON with comments that reads as the same data on both
    // sides sets every option as before.
    if (reader.read === parseJsonc && deepEqual(was, now)) return ['the same settings, written another way'];
    const notes = reader.compare(was, now, { ...(context ?? {}), renames: context?.renames ?? NO_RENAMES, floor, texts: { before, after } }, path);
    return notes === null || notes.length === 0 ? null : notes;
  } catch {
    return null;
  }
}

// NB-270: Round 15, track U. 16 Dec 2026, replay of round 15: a pre-commit update raised ruff from 0.14
// to 0.15, and the same change ignored the rule the new version brought for the tests. A rule newly
// ignored or turned off in a change that also raises the version of the linter that owns it is what the
// change says of itself: the new version flags it. When the rest of the edit passes on its own, the
// file is a loosening the approval of the pull request settles (NB-190), the approver told which linter
// moved from which version and which rules were turned off. Without a raise it is judged as before.
// Returns { rules, linters } (each rule with the packages that own it) or null; `raised(names)` gives
// the versions the change raises, `old → new`, by package.
const RULE_OWNERS = (rule) => {
  const scoped = /^(@[^/]+)\/(?:([^/]+)\/)?[^/]+$/.exec(rule);
  if (scoped !== null) return scoped[2] === undefined ? [`${scoped[1]}/eslint-plugin`, ...(scoped[1] === '@typescript-eslint' ? ['typescript-eslint'] : [])] : [`${scoped[1]}/eslint-plugin-${scoped[2]}`];
  const at = rule.indexOf('/');
  return at < 0 ? ['eslint', '@eslint/js'] : [`eslint-plugin-${rule.slice(0, at)}`];
};
// NB-421: the plugins of flake8 by the codes they report, each prefix one no other plugin and no code
// of flake8 itself (E, W, F, C90) begins with.
const FLAKE8_PLUGINS = [
  ['flake8-annotations', 'ANN'], ['flake8-bugbear', 'B'], ['flake8-docstrings', 'D'], ['pep8-naming', 'N8'], ['flake8-bandit', 'S'],
  ['flake8-comprehensions', 'C4'], ['flake8-simplify', 'SIM'], ['flake8-pytest-style', 'PT'], ['flake8-quotes', 'Q0'], ['flake8-print', 'T20'],
  ['flake8-builtins', 'A00'], ['flake8-type-checking', 'TC'], ['flake8-pyi', 'Y0'], ['flake8-rst-docstrings', 'RST'],
];
const flake8Owners = (item) => {
  const code = item.split(' in ')[0];
  return FLAKE8_PLUGINS.filter(([, prefix]) => code.startsWith(prefix) && !FLAKE8_PLUGINS.some(([, other]) => other !== prefix && other.length > prefix.length && code.startsWith(other))).map(([name]) => name);
};
// NB-421: the codes a flake8 section of an INI file leaves out that the base enforced, each with the
// plugin that reports it, and the file with the base selection put back; null when there are none.
function flake8Off(was, now) {
  const rules = [];
  let fixed = now;
  for (const name of Object.keys(now)) {
    if (iniTool(name)?.tool !== 'flake8' || !isPlainObject(was[name]) || !SELECTION_KEYS.some((key) => !deepEqual(was[name][key], now[name][key]))) continue;
    const found = selectionChange('flake8', was[name], now[name]);
    if (found.notes !== null) continue;
    rules.push(...found.lost.map((rule) => ({ rule, owners: flake8Owners(rule) })));
    const restored = Object.fromEntries(Object.entries(now[name]).filter(([key]) => !SELECTION_KEYS.includes(key)));
    for (const key of SELECTION_KEYS) if (was[name][key] !== undefined) restored[key] = was[name][key];
    fixed = { ...fixed, [name]: restored };
  }
  return rules.length > 0 ? { rules, fixed } : null;
}
function turnedOff(path, before, after, sections, context) {
  const reader = readerOf(path);
  if (reader === null) return null;
  const part = (text) => (sections === null ? text : judgedPart(path, text, sections, { plugins: false }));
  const ctx = { ...(context ?? {}), renames: context?.renames ?? NO_RENAMES, floor: { before: floorOf(before), after: floorOf(after) }, why: [] };
  const [was, now] = [reader.read(part(before)), reader.read(part(after))];
  const passes = (left, right) => deepEqual(left, right) || reader.compare(left, right, ctx, path) !== null;
  const name = posix.basename(path);
  if (reader.compare === flatEslint) {
    const found = offInserted(was, now);
    if (found === null || !(found.same || flatEslint(was, found.now, ctx) !== null)) return null;
    return found.rules.map((rule) => ({ rule, owners: RULE_OWNERS(rule) }));
  }
  if (reader.compare === eslintrc || /^\.oxlintrc/.test(name)) {
    const oxlint = /^\.oxlintrc/.test(name);
    const rules = [];
    const restore = (base, change, where) => {
      if (!isPlainObject(change)) return change;
      const out = { ...change };
      for (const [rule, value] of Object.entries(change)) {
        const off = eslintEntry(value).severity === 0 && (base?.[rule] === undefined || eslintEntry(base[rule]).severity > 0);
        if (!off) continue;
        rules.push({ rule: `${where}${rule}`, owners: oxlint ? ['oxlint'] : RULE_OWNERS(rule) });
        if (base?.[rule] === undefined) delete out[rule];
        else out[rule] = base[rule];
      }
      return out;
    };
    const overrides = Array.isArray(now.overrides) ? now.overrides.map((entry) => {
      const match = (Array.isArray(was.overrides) ? was.overrides : []).find((old) => lintOverrideKey(old) === lintOverrideKey(entry));
      return { ...entry, rules: restore(match?.rules, entry.rules, `overrides[${(entry.files ?? []).join(', ')}] `) };
    }) : now.overrides;
    const fixed = { ...now, rules: restore(was.rules, now.rules, ''), ...(overrides === undefined ? {} : { overrides }) };
    if (fixed.rules === undefined) delete fixed.rules;
    return rules.length > 0 && passes(was, fixed) ? rules : null;
  }
  if (reader.compare === ini) {
    const found = flake8Off(was, now);
    return found !== null && passes(was, found.fixed) ? found.rules : null;
  }
  // NB-377: the report rules of pyright lowered, in pyrightconfig.json.
  if (name === 'pyrightconfig.json') {
    const found = pyrightLowered(was, now);
    return found.rules.length > 0 && passes(was, found.table) ? found.rules : null;
  }
  if (reader.read !== parseToml) return null;
  const isPyproject = name === 'pyproject.toml';
  const ruffOf = (value) => (isPyproject ? value?.tool?.ruff : value);
  const rules = [];
  let fixed = now;
  if (ruffOf(now) !== undefined && ruffOf(was) !== undefined) {
    const [left, right] = [ruffScope(ruffOf(was)), ruffScope(ruffOf(now))];
    const codes = newlyIgnored('ruff', left, right);
    rules.push(...codes.map((rule) => ({ rule, owners: ['ruff'] })));
    const table = withoutNewIgnores('ruff', left, right);
    fixed = isPyproject ? { ...now, tool: { ...now.tool, ruff: table } } : table;
  }
  // NB-377: the report rules of pyright lowered, in [tool.pyright].
  if (isPyproject && isPlainObject(now?.tool?.pyright)) {
    const found = pyrightLowered(was?.tool?.pyright ?? {}, now.tool.pyright);
    rules.push(...found.rules);
    fixed = { ...fixed, tool: { ...fixed.tool, pyright: found.table } };
  }
  const pylint = isPyproject ? now?.tool?.pylint : undefined;
  if (isPlainObject(pylint)) {
    const section = ['messages control', 'messages_control'].find((key) => isPlainObject(pylint[key]) && Array.isArray(pylint[key].disable));
    const base = section === undefined ? [] : asList(was?.tool?.pylint?.[section]?.disable ?? []);
    if (section !== undefined) {
      const added = asList(pylint[section].disable).filter((rule) => !base.includes(rule));
      rules.push(...added.map((rule) => ({ rule, owners: ['pylint'] })));
      fixed = { ...fixed, tool: { ...fixed.tool, pylint: { ...pylint, [section]: { ...pylint[section], disable: pylint[section].disable.filter((rule) => base.includes(rule)) } } } };
    }
  }
  return rules.length > 0 && passes(was, fixed) ? rules : null;
}

// The `report*` rules of pyright the change lowers, and its table with the base values put back.
function pyrightLowered(was, now) {
  if (!isPlainObject(was) || !isPlainObject(now)) return { rules: [], table: now };
  const table = { ...now };
  const rules = [];
  for (const key of Object.keys(now).filter((name) => name.startsWith('report') && !deepEqual(was[name], now[name]))) {
    const [old, fresh] = [was[key] === undefined ? null : REPORT.rank(was[key]), REPORT.rank(now[key])];
    if (old !== null && fresh >= old) continue;
    rules.push({ rule: key, owners: ['pyright'] });
    if (was[key] === undefined) delete table[key];
    else table[key] = was[key];
  }
  return { rules, table };
}

// NB-377: Round 17, track A1. 17 Dec 2026, replay of round 17: four rules of pyright turned off in its
// configuration, in a change that took out the inline suppressions of each, needed a record. A rule
// turned off, ignored or lowered in a configuration, where the same change takes out at least one inline
// suppression that names that rule, in the syntax of its tool, and adds none, is read as what the
// change says of itself: the rule was silenced line by line, and now is silenced whole. The rest of the
// edit must pass on its own. It is a loosening the approval of the pull request settles in mode review
// (NB-190), the approver told which rules and how many suppressions went; in the other modes a record
// covers it. A comment beside the relaxed rule is not read: any text would pass. A rule relaxed where
// the suppressions taken out name another rule, or where one is added elsewhere, stays judged.
// `context.suppressionsOf(rule, tool)` gives { removed, added } over the change.
const SUPPRESSION_TOOL = (owners) => (owners.includes('pyright') ? 'pyright' : owners.includes('ruff') ? 'ruff' : owners.includes('pylint') ? 'pylint' : owners.includes('oxlint') ? 'oxlint' : 'eslint');
export function suppressionsClaim(path, before, after, sections, context) {
  if (before === null || after === null || typeof context?.suppressionsOf !== 'function') return null;
  let rules = null;
  try {
    rules = turnedOff(path, before, after, sections, context);
  } catch {
    rules = null;
  }
  if (rules === null) return null;
  const said = [];
  for (const { rule, owners } of rules) {
    const name = rule.split(' ').at(-1);
    const found = context.suppressionsOf(name, SUPPRESSION_TOOL(owners));
    if (found.removed < 1 || found.added > 0) return null;
    said.push(`${name} (${found.removed} taken out)`);
  }
  return [`these rules were turned off where the change takes out their inline suppressions: ${said.join(', ')}`];
}

export function ignoresClaim(path, before, after, sections, context) {
  if (before === null || after === null || typeof context?.raised !== 'function') return null;
  let rules = null;
  try {
    rules = turnedOff(path, before, after, sections, context);
  } catch {
    rules = null;
  }
  if (rules === null) return null;
  const owners = [...new Set(rules.flatMap((item) => item.owners))];
  // NB-421: a plugin the change adds (checkers.mjs) stands with one it raises.
  const raised = new Map([...(typeof context.added === 'function' ? context.added(owners) : []), ...context.raised(owners)]);
  const byLinter = new Map();
  for (const { rule, owners: named } of rules) {
    const owner = named.find((name) => raised.has(name));
    if (owner === undefined) return null;
    byLinter.set(owner, [...(byLinter.get(owner) ?? []), rule]);
  }
  return [...byLinter].map(([linter, names]) => (raised.get(linter) === 'added'
    ? `the plugin ${linter} was added in this change and these rules were turned off: ${names.join(', ')}`
    : `the linter ${linter} was raised from ${raised.get(linter).replace(' → ', ' to ')} and these rules were turned off: ${names.join(', ')}`));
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
    const fresh = withReach(freshPackage(path, text, reader, context));
    if (fresh !== null) return fresh;
  } catch {
    // Not a new package: the last case may still hold.
  }
  try {
    return reader.compare === tsconfig ? unreachedOnly(path, text, context) : null;
  } catch {
    return null;
  }
}

// NB-369: Round 17, track A1. 17 Dec 2026, replay of round 17: a tsconfig added to type check, strict,
// a JavaScript file no configuration checked (a service worker script) stopped as a loosening. An added
// tsconfig or jsconfig whose name no tool reads by default (not `tsconfig.json` or `jsconfig.json`,
// which a compiler, a bundler or an editor finds by its folder), and whose every included file is one no
// configuration of the base included, read at the base and followed through the renames, can loosen no
// check the base ran: whatever it sets reaches only files nothing type checked. A command or a reference
// pointed at it is judged where it is written. A file that includes nothing, or a file of the base,
// keeps it judged.
const DEFAULT_CONFIG_NAMES = new Set(['tsconfig.json', 'jsconfig.json']);
function unreachedOnly(path, text, context) {
  if (DEFAULT_CONFIG_NAMES.has(posix.basename(path)) || !canReach(context)) return null;
  const value = addedTsconfig(parseJsonc(text));
  const reached = reachedNow(path, value, context);
  if (reached.length === 0) return null;
  const before = reachedAtBase(context);
  if (before === null || reached.some((file) => before.has(file))) return null;
  return [`it type checks only files no configuration of the base included: ${reached.slice(0, 3).join(', ')}${reached.length > 3 ? ` and ${reached.length - 3} more` : ''}`];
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
  // NB-286: the permission blocks added or narrowed, compared apart from the rest of the file.
  const permissions = permissionEdits(before, after);
  if (permissions === null) return null;
  if (permissions.notes.length > 0 && permissions.before === permissions.after) return permissions.notes;
  const [was, now] = [permissions.before.split(/\r?\n/), permissions.after.split(/\r?\n/)];
  if (was.length !== now.length) return null;
  const notes = [...permissions.notes];
  for (let at = 0; at < was.length; at += 1) {
    if (was[at] === now[at]) continue;
    const [old, fresh] = [USES.exec(was[at]), USES.exec(now[at])];
    if (old === null || fresh === null || old[1] !== fresh[1] || old[3] !== fresh[3]) return null;
    const [from, to] = [versionOf(old), versionOf(fresh)];
    const pinned = !SHA.test(old[4]) && SHA.test(fresh[4]) && from !== null && to !== null && !isHigher(from, to);
    if (from === null || to === null || !(isHigher(to, from) || pinned)) return null;
    notes.push(`${fresh[3]} ${old[4]} → ${fresh[4]}`);
  }
  return notes.length === permissions.notes.length ? null : notes;
}
