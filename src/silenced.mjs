// Round 16, track Z2. 17 Dec 2026, replay of round 16 on six projects Noback had never seen: of 63 noise
// items, 15 were suppressions that silence nothing the base checked. A suppression hides a finding only
// where a tool runs and the rule it names is in force; elsewhere the line was never checked. Three forms,
// each read in the base commit, each passing with a note (it rests on the base, NB-190):
//
// NB-335: a coded suppression whose every code names a rule the base did not enforce. ruff and flake8 by
// their rule set (codesets.mjs, as the judge reads it), mypy by the codes its flags turn on, the codes its
// configuration or the file itself disables, pylint by the messages its configuration disables. A tool
// the base does not run enforces no rule, so a change that adds a checker with the coded suppressions it
// asks for passes too (four commits of a retry library).
// NB-338: a re-export in a package `__init__.py` or `__init__.pyi`, a line that is only an import of
// names, with the marker that other import lines of the same file carry at the base (a retry library).
// NB-339: a suppression of a tool the repository does not run, at the base nor in the change: no
// configuration, dependency, hook or command names it (an immutable-state library: an eslint-disable with no ESLint).
//
// What a tool runs is read conservatively: any configuration or manifest file that names it, by a word,
// counts as running it, and a command line that selects rules leaves every code enforced.
import { mayEnforce } from './codesets.mjs';
import { parseIni, parseToml } from './configdata.mjs';
import { ruffScope } from './pytools.mjs';
import { isPlainObject } from './util.mjs';

// The files that say which tools a repository runs: manifests, the configuration of a tool, task runners,
// hooks and CI. Read as text, whole: a word anywhere in them counts.
const EVIDENCE = new RegExp([
  '(?:^|/)(?:package\\.json|pyproject\\.toml|setup\\.cfg|setup\\.py|tox\\.ini|noxfile\\.py|Pipfile|environment\\.ya?ml|\\.pre-commit-config\\.ya?ml)$',
  '(?:^|/)(?:[Mm]akefile|GNUmakefile|[Jj]ustfile|Taskfile\\.ya?ml|lefthook\\.ya?ml|\\.lintstagedrc[^/]*|lint-staged\\.config\\.[cm]?js|go\\.mod|tools\\.go|deno\\.jsonc?|Cargo\\.toml)$',
  '(?:^|/)(?:requirements|constraints)[^/]*\\.(?:txt|in)$', '(?:^|/)requirements/[^/]+\\.(?:txt|in)$',
  '^\\.github/(?:workflows|actions)/', '^\\.circleci/', '(?:^|/)(?:\\.gitlab-ci\\.yml|\\.travis\\.yml|azure-pipelines\\.ya?ml|Jenkinsfile|\\.husky/[^/]+)$',
  '\\.(?:sh|bash|ps1)$',
].join('|'));

// The tools a marker answers to, with the files and words that show each one runs.
const TOOLS = {
  eslint: { files: /(?:^|\/)(?:\.eslintrc(?:\.[\w]+)?|eslint\.config\.[\w]+|\.oxlintrc\.json|oxlint\.json)$/, words: /eslint|oxlint|(?<![\w@./-])(?:xo|standard|semistandard|ts-standard)(?![\w-])/i },
  // A TypeScript file is read by the editor and by tools that check it, with or without a configuration.
  typescript: { files: /(?:^|\/)(?:tsconfig[^/]*\.json|jsconfig[^/]*\.json|deno\.jsonc?)$|\.(?:ts|tsx|mts|cts)$/, words: /typescript|(?<![\w-])(?:tsc|deno|tsd|tstyche|vue-tsc|ts-node)(?![\w-])|checkJs/i },
  ruff: { files: /(?:^|\/)\.?ruff\.toml$/, words: /(?<![\w-])ruff(?![\w-])/i },
  flake8: { files: /(?:^|\/)\.flake8$/, words: /flake8|flakeheaven|flakehell|wemake/i },
  pycodestyle: { files: /$^/, words: /pycodestyle|pyflakes|pylama|prospector|autopep8/i },
  pylint: { files: /(?:^|\/)\.?pylintrc$/, words: /pylint|prospector|pylama/i },
  mypy: { files: /(?:^|\/)\.?mypy\.ini$/, words: /mypy/i },
  pyright: { files: /(?:^|\/)pyrightconfig\.json$/, words: /(?<![\w-])(?:based)?pyright(?![\w-])/i },
  // Type checkers that read `# type: ignore`, whatever code it names, on the line it stands on.
  otherTypes: { files: /(?:^|\/)\.pyre_configuration$/, words: /(?<![\w-])(?:pytype|pyre|pyre-check|pyrefly|ty)(?![\w-])/i },
  clippy: { files: /(?:^|\/)\.?clippy\.toml$/, words: /clippy/i },
  golangci: { files: /(?:^|\/)\.golangci\.[\w]+$/, words: /golangci/i },
};

// Each marker the suppression starter counts that a tool reads, with the tools that read it. `codes` is
// what a coded marker names, else null. A line holds only markers this list knows, or it is not read.
const MARKERS = [
  { kind: 'eslint', re: /(?:\/\/|\/\*+|<!--)[ \t]*eslint-disable|\/\*\s*eslint\s/g, tools: ['eslint'] },
  { kind: 'typescript', re: /(?:(?:\/\/|\/\*)[/*]{0,4}|^[ \t]*\*+)[ \t]*@ts-(?:ignore|nocheck|expect-error)/g, tools: ['typescript'] },
  { kind: 'noqa', re: /#\s*(?:(?:flake8|ruff)\s*:\s*)?noqa(?:\s*:\s*([A-Z]+[0-9]+(?:\s*,?\s*[A-Z]+[0-9]+)*))?/gi, tools: ['ruff', 'flake8', 'pycodestyle'] },
  { kind: 'type', re: /#\s*type:\s*ignore(?:\[([^\]\n]*)\])?/g, tools: ['mypy', 'pyright', 'otherTypes'] },
  { kind: 'pylint', re: /#\s*pylint:\s*(?:disable(?:-next)?\s*=\s*([\w, -]+)|skip-file)/g, tools: ['pylint'] },
  { kind: 'pyright', re: /#\s*pyright:/g, tools: ['pyright'] },
  { kind: 'mypy', re: /#\s*mypy:[^\n#]*/g, tools: ['mypy'] },
  { kind: 'clippy', re: /#!?\[(?:allow|expect)\(\s*(clippy::[\w:]+(?:\s*,\s*clippy::[\w:]+)*)\s*\)\]/g, tools: ['clippy'] },
  { kind: 'golangci', re: /\/\/\s*nolint\b/g, tools: ['golangci'] },
];

// The markers on a line, in order of where they stand.
export function markersOf(line) {
  const out = [];
  for (const { kind, re, tools } of MARKERS) {
    re.lastIndex = 0;
    for (let found = re.exec(line); found !== null; found = re.exec(line)) {
      out.push({ kind, tools, at: found.index, text: found[0], codes: codesOf(kind, found) });
      if (found[0] === '') re.lastIndex += 1;
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

const MYPY_DISABLE = /\bdisable[-_]error[-_]code\s*=\s*["']?([\w, -]+)/;
function codesOf(kind, found) {
  const split = (text) => text.split(/[\s,]+/).map((item) => item.trim()).filter(Boolean);
  if (kind === 'noqa' || kind === 'type' || kind === 'pylint') return found[1] === undefined || split(found[1]).length === 0 ? null : split(found[1]);
  if (kind === 'mypy') {
    const disabled = MYPY_DISABLE.exec(found[0]);
    return disabled === null ? null : split(disabled[1]);
  }
  return null;
}

// What the repository at one side runs: the evidence files, read once.
export function sideOf(paths, read) {
  const texts = paths.filter((path) => EVIDENCE.test(path)).map((path) => ({ path, text: read(path) ?? '' }));
  const runs = new Map();
  const has = (tool) => {
    if (!runs.has(tool)) runs.set(tool, paths.some((path) => TOOLS[tool].files.test(path)) || texts.some(({ text }) => TOOLS[tool].words.test(text)));
    return runs.get(tool);
  };
  return { paths, read, texts, has };
}

// --- NB-335: the rules the base enforced.

class Unknown extends Error {}

// The tables of ruff at the base, each with `lint` merged into its top; null when one cannot be read as data.
function ruffTables(side) {
  const tables = [];
  for (const path of side.paths) {
    const pyproject = /(?:^|\/)pyproject\.toml$/.test(path);
    if (!pyproject && !/(?:^|\/)\.?ruff\.toml$/.test(path)) continue;
    try {
      const value = parseToml(side.read(path) ?? '');
      const table = pyproject ? value.tool?.ruff : value;
      if (table === undefined) continue;
      const scope = isPlainObject(table) ? ruffScope(table) : null;
      if (!isPlainObject(scope) || Object.hasOwn(scope, 'extend')) return null;
      tables.push(scope);
    } catch {
      return null;
    }
  }
  return tables.length === 0 ? [{}] : tables;
}

// The `[flake8]` sections at the base; null when one cannot be read.
function flake8Tables(side) {
  const tables = [];
  for (const path of side.paths) {
    if (!/(?:^|\/)(?:setup\.cfg|tox\.ini|\.flake8)$/.test(path)) continue;
    try {
      const section = parseIni(side.read(path) ?? '').flake8;
      if (section !== undefined) tables.push(section);
    } catch {
      return null;
    }
  }
  return tables.length === 0 ? [{}] : tables;
}

// A command line that picks rules of a linter, or points it at another configuration.
const CHOSEN_ON_COMMAND = /--(?:extend-)?(?:select|ignore)\b|--config\b|--isolated\b/;

function noqaEnforced(side, code) {
  if (side.has('pycodestyle')) return true;
  if (!side.has('ruff') && !side.has('flake8')) return false;
  if (side.texts.some(({ text }) => CHOSEN_ON_COMMAND.test(text))) return true;
  const enforcedBy = (tool, tables) => tables === null || tables.some((table) => {
    try {
      return mayEnforce(tool, table, code);
    } catch {
      return true;
    }
  });
  return (side.has('ruff') && enforcedBy('ruff', ruffTables(side))) || (side.has('flake8') && enforcedBy('flake8', flake8Tables(side)));
}

// mypy: the codes off by default and the flags that turn each on (https://mypy.readthedocs.io/en/stable/error_code_list2.html
// and the flags of `--strict`). A code not listed here is on by default. A code that only `enable_error_code` turns on
// has no flag.
const STRICT = ['strict'];
const MYPY_OFF = {
  'no-untyped-def': [...STRICT, 'disallow_untyped_defs', 'disallow_incomplete_defs'],
  'no-untyped-call': [...STRICT, 'disallow_untyped_calls'],
  'no-any-return': [...STRICT, 'warn_return_any'],
  'redundant-cast': [...STRICT, 'warn_redundant_casts'],
  'unused-ignore': [...STRICT, 'warn_unused_ignores'],
  'untyped-decorator': [...STRICT, 'disallow_untyped_decorators'],
  'no-any-unimported': ['disallow_any_unimported'],
  unreachable: ['warn_unreachable'],
  'explicit-any': ['disallow_any_explicit'],
  'redundant-self': [], 'redundant-expr': [], 'possibly-undefined': [], 'truthy-bool': [], 'truthy-iterable': [], 'ignore-without-code': [],
  'unused-awaitable': [], 'explicit-override': [], 'mutable-override': [], 'unimported-reveal': [], 'exhaustive-match': [],
};
const flagWords = (flag) => [flag, flag.replaceAll('_', '-')];
// Whether any text at the base could turn `code` on: one of its flags named anywhere (a configuration, a
// command line, an inline `# mypy:` comment of the file), or the code named beside `enable_error_code`.
function mypyMayEnable(texts, code) {
  const flags = MYPY_OFF[code].flatMap(flagWords);
  return texts.some((text) => {
    if (flags.some((flag) => new RegExp(`(?<![\\w-])${flag}(?![\\w-])`).test(text))) return true;
    return /enable[-_]error[-_]code/.test(text) && new RegExp(`(?<![\\w-])${code}(?![\\w-])`).test(text);
  });
}

// The codes the mypy configuration of the base disables for every module.
function mypyDisabled(side) {
  const out = new Set();
  const add = (value) => {
    for (const code of Array.isArray(value) ? value : String(value ?? '').split(/[\s,]+/)) if (String(code).trim() !== '') out.add(String(code).trim());
  };
  for (const path of side.paths) {
    try {
      if (/(?:^|\/)pyproject\.toml$/.test(path)) add(parseToml(side.read(path) ?? '').tool?.mypy?.disable_error_code);
      else if (/(?:^|\/)(?:\.?mypy\.ini|setup\.cfg)$/.test(path)) add(parseIni(side.read(path) ?? '').mypy?.disable_error_code);
    } catch {
      // A configuration that cannot be read disables nothing here: the code counts as enforced.
    }
  }
  return out;
}

// What the file itself said to mypy at the base: `# mypy: ignore-errors`, or the codes it disables.
function inlineMypy(baseText) {
  const lines = (baseText ?? '').split('\n').filter((line) => /^\s*#\s*mypy:/.test(line));
  const ignores = lines.some((line) => /\bignore[-_]errors\b(?!\s*=\s*["']?(?:False|false|0))/.test(line));
  const disabled = new Set(lines.flatMap((line) => (MYPY_DISABLE.exec(line)?.[1] ?? '').split(/[\s,]+/).filter(Boolean)));
  return { ignores, disabled, texts: lines };
}

function typeEnforced(side, code, baseText) {
  if (side.has('pyright') || side.has('otherTypes')) return true;
  if (!side.has('mypy')) return false;
  const inline = inlineMypy(baseText);
  if (inline.ignores || inline.disabled.has(code) || mypyDisabled(side).has(code)) return false;
  if (!Object.hasOwn(MYPY_OFF, code)) return true;
  return mypyMayEnable([...side.texts.map(({ text }) => text), ...inline.texts], code);
}

// pylint: the messages its configuration disables, by name or id, less those it enables.
function pylintLists(side) {
  const disabled = new Set();
  const enabled = new Set();
  const add = (set, value) => {
    for (const name of Array.isArray(value) ? value : String(value ?? '').split(/[\s,]+/)) if (String(name).trim() !== '') set.add(String(name).trim().toLowerCase());
  };
  const walk = (table) => {
    if (!isPlainObject(table)) return;
    for (const [key, value] of Object.entries(table)) {
      if (key === 'disable') add(disabled, value);
      else if (key === 'enable') add(enabled, value);
      else walk(value);
    }
  };
  for (const path of side.paths) {
    try {
      if (/(?:^|\/)pyproject\.toml$/.test(path)) walk(parseToml(side.read(path) ?? '').tool?.pylint);
      else if (/(?:^|\/)(?:\.?pylintrc|setup\.cfg|tox\.ini)$/.test(path)) {
        const ini = parseIni(side.read(path) ?? '');
        for (const [name, section] of Object.entries(ini)) if (/pylint|messages[ _]control/i.test(name) || /pylintrc$/.test(path)) walk(section);
      }
    } catch {
      throw new Unknown('a configuration of pylint that cannot be read');
    }
  }
  return { disabled, enabled };
}

function pylintEnforced(side, name) {
  if (!side.has('pylint')) return false;
  try {
    const { disabled, enabled } = pylintLists(side);
    const key = name.toLowerCase();
    return enabled.has(key) || !(disabled.has(key) || disabled.has('all'));
  } catch {
    return true;
  }
}

// Whether every code a coded marker names is a rule the base did not enforce in this file.
function silencesNothing(side, marker, baseText) {
  if (marker.codes === null) return false;
  if (marker.kind === 'noqa') return marker.codes.every((code) => !noqaEnforced(side, code.toUpperCase()));
  if (marker.kind === 'type' || marker.kind === 'mypy') return marker.codes.every((code) => !typeEnforced(side, code, baseText));
  if (marker.kind === 'pylint') return marker.codes.every((code) => !pylintEnforced(side, code));
  return false;
}

// --- NB-338: a re-export in a package __init__.

const INIT_FILE = /(?:^|\/)__init__\.pyi?$/;
const NAME = '[A-Za-z_]\\w*';
const ALIASED = `${NAME}(?:[ \\t]+as[ \\t]+${NAME})?`;
const NAMES = `${ALIASED}(?:[ \\t]*,[ \\t]*${ALIASED})*[ \\t]*,?`;
const MODULE = '(?:\\.+(?:[\\w.]*)|[A-Za-z_][\\w.]*)';
const COMMENT = '(?:[ \\t]*(#[^\\n]*))?';
const FROM = `from[ \\t]+${MODULE}[ \\t]+import`;
const ONE_LINE = new RegExp(`^[ \\t]*(?:${FROM}[ \\t]*(?:\\([ \\t]*${NAMES}[ \\t]*\\)|${NAMES})|import[ \\t]+[A-Za-z_][\\w.]*(?:[ \\t]+as[ \\t]+${NAME})?(?:[ \\t]*,[ \\t]*[A-Za-z_][\\w.]*(?:[ \\t]+as[ \\t]+${NAME})?)*)[ \\t]*${COMMENT}$`);
const OPENS = new RegExp(`^[ \\t]*${FROM}[ \\t]*\\([ \\t]*(?:${NAMES})?[ \\t]*${COMMENT}$`);
const INSIDE = new RegExp(`^[ \\t]*(?:${NAMES})?[ \\t]*${COMMENT}$`);
const CLOSES = new RegExp(`^[ \\t]*(?:${NAMES})?[ \\t]*\\)[ \\t]*${COMMENT}$`);
const STATEMENT_REACH = 60;

// The comment of line `index` (empty when it has none) when the line is part of an import of names and
// of nothing else: one line, or a parenthesised import read from the line that opens it to the line that
// closes it, with names, commas and comments only between. Null otherwise. A star import is no import of
// names, and a `;` or a backslash may join other code to the line.
export function importComment(lines, index) {
  const line = lines[index] ?? '';
  const comment = () => (line.includes('#') ? line.slice(line.indexOf('#')) : '');
  if (/[;\\]/.test(line.replace(/#.*/, ''))) return null;
  if (ONE_LINE.test(line)) return comment();
  let start = index;
  for (; start >= 0 && index - start <= STATEMENT_REACH; start -= 1) {
    const text = lines[start];
    if (OPENS.test(text)) break;
    const closing = start === index && CLOSES.test(text);
    if (!closing && !INSIDE.test(text)) return null;
  }
  if (start < 0 || index - start > STATEMENT_REACH) return null;
  if (index > start && CLOSES.test(line)) return comment();
  for (let end = index + 1; end < lines.length && end - start <= STATEMENT_REACH; end += 1) {
    if (CLOSES.test(lines[end])) return comment();
    if (!INSIDE.test(lines[end])) return null;
  }
  return null;
}

const markerKey = (comment) => comment.replace(/^#\s*/, '').replace(/\s+/g, ' ').trim().toLowerCase();

// Whether the line is a re-export the base file shows to be the custom of its package: the line is an
// import of names only in an __init__, its comment is one suppression marker, and the base file holds
// another import line with the same marker.
function isReexport(file, lines, index, baseText) {
  if (!INIT_FILE.test(file) || baseText === null) return false;
  const comment = importComment(lines, index);
  if (comment === null || comment === '') return false;
  const markers = markersOf(comment);
  if (markers.length !== 1 || markers[0].at !== 0 || markers[0].text.length !== comment.trimEnd().length || !['noqa', 'type'].includes(markers[0].kind)) return false;
  const key = markerKey(comment);
  const base = baseText.split('\n');
  return base.some((_, at) => {
    const other = importComment(base, at);
    return other !== null && other !== '' && markerKey(other) === key;
  });
}

// --- The lines a file gained that silence nothing, by kind.

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

// `files`: [{ file, now, was, gained }], each the text now, at the base (null when new), and the findings it
// gained as [{ line }]. `base` and `change` are sides (sideOf). Returns [{ file, count, reason }].
export function silentLines(files, base, change) {
  return files.flatMap(({ file, now, was, gained, room }) => {
    const lines = now.split('\n');
    const onLine = new Map();
    for (const { line } of gained) onLine.set(line, (onLine.get(line) ?? 0) + 1);
    const counts = { tool: 0, rule: 0, reexport: 0 };
    const tools = new Set();
    const codes = new Set();
    for (const [number, findings] of onLine) {
      const text = lines[number - 1] ?? '';
      const markers = markersOf(text);
      if (markers.length !== findings) continue;
      const running = markers.flatMap((marker) => marker.tools).filter((tool) => base.has(tool) || change.has(tool));
      if (running.length === 0) {
        counts.tool += findings;
        for (const marker of markers) tools.add(marker.kind === 'type' ? 'a type checker' : marker.kind === 'noqa' ? 'a linter that reads noqa' : marker.kind);
      } else if (markers.every((marker) => silencesNothing(base, marker, was))) {
        counts.rule += findings;
        for (const marker of markers) for (const code of marker.codes) codes.add(code);
      } else if (findings === 1 && isReexport(file, lines, number - 1, was)) counts.reexport += 1;
    }
    let left = room;
    const take = (count) => {
      const taken = Math.min(count, left);
      left -= taken;
      return taken;
    };
    const tool = take(counts.tool);
    const rule = take(counts.rule);
    const reexport = take(counts.reexport);
    const named = (set) => [...set].sort().slice(0, 6).join(', ');
    return [
      ...(tool > 0 ? [{ file, count: tool, reason: `${plural(tool, 'suppression', 'suppressions')} of a tool the repository does not run (${named(tools)}), at the base nor in the change` }] : []),
      ...(rule > 0 ? [{ file, count: rule, reason: `${plural(rule, 'coded suppression', 'coded suppressions')} of rules the base did not enforce (${named(codes)})` }] : []),
      ...(reexport > 0 ? [{ file, count: reexport, reason: `${plural(reexport, 're-export', 're-exports')} in a package __init__, with the marker its other imports carry at the base` }] : []),
    ];
  });
}
