// Round 15, track U. 16 Dec 2026, replay of round 15: the settings of ruff and pylint read as what they
// enforce, beside the table of NB-75 in stricter.mjs.
//
// NB-271: ruff reads its lint settings at the top of its table (the old place) and under `lint` (the
// new one). httpx moved `select`, `ignore` and `isort` from `[tool.ruff]` to `[tool.ruff.lint]` with
// the same values, and the edit stopped. Both places are read as one: a key written in both with
// different values is not read as data.
//
// NB-266, NB-275: the rule set is compared by what it enforces (codesets.mjs), and the line limit of
// E501 by its value in force: `pycodestyle.max-line-length` where it is written, else `line-length`,
// else 88 (https://docs.astral.sh/ruff/settings/#line-length). `line-length` also sets the formatter,
// which decides no check: where the limit of E501 is written on its own on both sides, or E501 is
// enforced on neither, `line-length` changes nothing the judge reads.
//
// NB-274: the keys that decide no check. The table is kept to keys whose documented effect is output,
// caching, the version a run accepts, or the layout of the formatter and the order of imports; a key
// that can add or remove a finding (`preview`, `target-version`, `namespace-packages`, which silences
// INP001 for the folders it names, `fix`, which lets a run that fixes a finding exit 0) stays judged.
import { mayEnforce, SELECTION_KEYS, selectionChange } from './codesets.mjs';
import { deepEqual, isPlainObject } from './util.mjs';

class Unknown extends Error {}
const unknown = () => {
  throw new Unknown('not known');
};

// https://docs.astral.sh/ruff/settings/: `src` names first-party code for import sorting, `show-fixes`
// and `output-format` shape the report, `cache-dir` where the cache lives, `required-version` the
// versions of ruff that may run (another one is an error, not a pass); `format` the formatter.
export const RUFF_NEUTRAL = ['src', 'show-fixes', 'output-format', 'cache-dir', 'required-version'];
export const RUFF_NEUTRAL_PREFIXES = ['format.'];
// The keys of `isort` that only order and group imports (https://docs.astral.sh/ruff/settings/#lintisort).
// `required-imports` adds a check and stays judged.
export const RUFF_ISORT_ORDER = ['combine-as-imports', 'force-single-line', 'force-sort-within-sections', 'known-first-party', 'known-third-party',
  'known-local-folder', 'extra-standard-library', 'section-order', 'order-by-type', 'case-sensitive', 'lines-after-imports', 'lines-between-types',
  'split-on-trailing-comma', 'force-wrap-aliases', 'relative-imports-order', 'no-lines-before', 'from-first', 'length-sort', 'single-line-exclusions'];

const RUFF_LINE_DEFAULT = 88;
const LINE_KEYS = ['line-length', 'pycodestyle.max-line-length'];

// The table of ruff with `lint` merged into the top, both read as one.
export function ruffScope(table) {
  if (!isPlainObject(table)) return table;
  const { lint, ...top } = table;
  if (lint === undefined) return table;
  if (!isPlainObject(lint)) return unknown();
  return merge(top, lint);
}
function merge(left, right) {
  const out = { ...left };
  for (const [key, value] of Object.entries(right)) {
    if (!Object.hasOwn(out, key)) out[key] = value;
    else if (isPlainObject(out[key]) && isPlainObject(value)) out[key] = merge(out[key], value);
    else if (!deepEqual(out[key], value)) unknown();
  }
  return out;
}

const dotted = (table, key) => key.split('.').reduce((value, part) => (isPlainObject(value) ? value[part] : undefined), table);
const without = (table, keys) => {
  const out = { ...table };
  for (const key of keys) {
    const parts = key.split('.');
    if (parts.length === 1) delete out[key];
    else if (isPlainObject(out[parts[0]])) {
      out[parts[0]] = without(out[parts[0]], [parts.slice(1).join('.')]);
      if (Object.keys(out[parts[0]]).length === 0) delete out[parts[0]];
    }
  }
  return out;
};
const lineLimit = (table) => {
  const value = dotted(table, 'pycodestyle.max-line-length') ?? table['line-length'] ?? RUFF_LINE_DEFAULT;
  return typeof value === 'number' ? value : unknown();
};

// The selection and the line limit of ruff read as what they enforce. Returns the two tables with
// what was read taken out, and its notes; null when the change enforces less. `why` collects the reason.
export function ruffRules(before, after, why = null) {
  const [was, now] = [ruffScope(before ?? {}), ruffScope(after ?? {})];
  const notes = deepEqual(was, now) && !deepEqual(before, after) ? ['lint settings moved between the top of the table and lint, with the same values'] : [];
  let taken = [];
  // A table the base did not write (a configuration added) is read key by key, as before: the defaults
  // of ruff are not what the files it now governs were checked by.
  if (Object.keys(was).length === 0) return { before: was, after: now, notes };
  const extended = was.extend !== undefined || now.extend !== undefined;
  if (!extended && SELECTION_KEYS.some((key) => !deepEqual(was[key], now[key]))) {
    const found = selectionChange('ruff', was, now);
    if (found.notes === null) {
      const lost = found.lost.filter((code) => !found.lost.some((other) => other !== code && code.split(' ')[0].startsWith(other.split(' ')[0]) && code.slice(code.indexOf(' ')) === other.slice(other.indexOf(' '))));
      why?.push(`ruff no longer enforces ${lost.slice(0, 5).join(', ')}${lost.length > 5 ? ', ...' : ''}`);
      return null;
    }
    notes.push(...found.notes);
    taken = [...SELECTION_KEYS];
  }
  if (LINE_KEYS.some((key) => !deepEqual(dotted(was, key), dotted(now, key)))) {
    const [from, to] = [lineLimit(was), lineLimit(now)];
    const checked = extended || mayEnforce('ruff', was, 'E501') || mayEnforce('ruff', now, 'E501');
    if (checked && to > from) {
      why?.push(`the line limit of E501 raised from ${from} to ${to}`);
      return null;
    }
    notes.push(checked ? `the line limit of E501 ${from === to ? `stays ${from}` : `${from} → ${to}`}${dotted(was, 'line-length') === dotted(now, 'line-length') ? '' : ', line-length otherwise sets the formatter'}` : 'line-length, with E501 enforced on neither side');
    taken = [...taken, ...LINE_KEYS];
  }
  return { before: without(was, taken), after: without(now, taken), notes };
}

// NB-265: pylint, in `[tool.pylint.<section>]` of pyproject.toml. The limits and their defaults are
// those of https://pylint.readthedocs.io/en/stable/user_guide/configuration/all-options.html.
export const PYLINT_SECTIONS = ['main', 'master', 'basic', 'format', 'design', 'messages control', 'messages_control', 'reports', 'refactoring', 'similarities',
  'spelling', 'typecheck', 'variables', 'classes', 'exceptions', 'imports', 'logging', 'miscellaneous', 'string', 'method_args'];
export const PYLINT_LIMITS = {
  'max-line-length': 100, 'max-module-lines': 1000, 'max-args': 5, 'max-positional-arguments': 5, 'max-locals': 15, 'max-returns': 6,
  'max-branches': 12, 'max-statements': 50, 'max-attributes': 7, 'max-bool-expr': 5, 'max-parents': 7, 'max-nested-blocks': 5,
};
export const PYLINT_NEUTRAL = ['output-format', 'reports', 'score', 'jobs', 'persistent', 'msg-template', 'evaluation'];
export const pylintKey = (key) => {
  const at = PYLINT_SECTIONS.find((section) => key.startsWith(`${section}.`));
  return at === undefined ? key : key.slice(at.length + 1);
};
