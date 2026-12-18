// An eslint flat configuration (`eslint.config.*`) read token by token (NB-119, NB-209), with the tokens
// of NB-80. Each part that differs between the base and the change must be one of the edits below;
// any other token moved keeps the file judged.
//
// NB-119, NB-209: a severity raised in place, and whole entries `name: 'error'` inserted into the object
// that is the value of a `rules` key.
// NB-267: Round 15, track U. 16 Dec 2026, replay of round 15: a config object that only turned rules
// off for some files was removed, an `off` entry was removed from a rules object, and a severity went
// from warn to error beside it; each stopped. An entry removed from a rules object whose value is `off`
// lets the rule follow what came before it, which is never less than off. A config object removed
// whose keys are only `files`, `ignores`, `name` and `rules`, every rule of which is off, turns nothing
// off; its `files` must each be a pattern of plain JavaScript (ESLint lints `*.js`, `*.mjs` and `*.cjs`
// by default, https://eslint.org/docs/latest/use/configure/configuration-files#specifying-files-and-ignores)
// or written in the `files` of another object of the change, since an object with `files` also adds
// those files to what ESLint lints. A rule removed at warn or error is accepted only where the change
// writes the same rule, at the same or a higher severity, in a later object with no `files`, `ignores`
// or spread (it then holds for every file, and later objects win).
// NB-265: a numeric limit in the options of a rule lowered in place (`max-len`, `complexity`, ...).
// NB-274: the `name` of a config object written or changed, and `reportUnusedDisableDirectives` raised.
// NB-273: the same configuration under another wrapper (`tseslint.config(`, `defineConfig(`, an array
// literal), and an object `{ ignores: [...] }` written as `globalIgnores([...])`, with an import from
// `eslint/config` added or removed for it: the arguments must read the same token by token.
// NB-277: presets of the plugins the table of successors.mjs lists are read as the rules they hold, at
// the version package.json names, and the rules of a plugin replaced by its successor under the names
// the successor gives them.
import { ESLINT_PRESETS, ESLINT_SUCCESSORS } from './successors.mjs';
import { withoutTrailingCommas } from './comments.mjs';

const FLAT_SEVERITY = { off: 0, warn: 1, error: 2, 0: 0, 1: 1, 2: 2 };
const severityOf = (token) => {
  if (token === undefined || (token.kind !== 'string' && token.kind !== 'number')) return null;
  const text = token.kind === 'string' ? token.text.slice(1, -1) : token.text;
  return Object.hasOwn(FLAT_SEVERITY, text) ? FLAT_SEVERITY[text] : null;
};
const OPENERS = new Set(['{', '[', '(']);
const CLOSERS = new Set(['}', ']', ')']);
const ruleKey = (token) => (token === undefined ? null : token.kind === 'string' && !token.text.startsWith('`') ? token.text.slice(1, -1) : token.kind === 'word' ? token.text : null);
const tok = (text, kind = 'punct') => ({ kind, text });

// NB-265: the rules whose options hold a limit where lower is stricter: the option key, or `0` for a
// number written as the second item of the entry (https://eslint.org/docs/latest/rules/).
const LIMITS = {
  'max-len': ['code', 'comments', 'max', 0], complexity: ['max', 'maximum', 0], 'max-lines': ['max', 0], 'max-lines-per-function': ['max', 0],
  'max-params': ['max', 'maximum', 0], 'max-depth': ['max', 'maximum', 0], 'max-statements': ['max', 'maximum', 0], 'max-nested-callbacks': ['max', 'maximum', 0],
  'max-classes-per-file': ['max', 0], '@typescript-eslint/max-params': ['max', 0],
};
// NB-274: `reportUnusedDisableDirectives` of `linterOptions`, off, warn or error (true is warn).
const DIRECTIVES = { false: 0, off: 0, 0: 0, true: 1, warn: 1, 1: 1, error: 2, 2: 2 };
const directiveOf = (token) => (token === undefined ? null : DIRECTIVES[token.kind === 'string' ? token.text.slice(1, -1) : token.text] ?? null);

// The index of the bracket that opens around `at`, or -1.
function openerOf(tokens, at) {
  for (let i = at - 1, depth = 0; i >= 0; i -= 1) {
    if (CLOSERS.has(tokens[i].text)) depth += 1;
    else if (OPENERS.has(tokens[i].text)) {
      if (depth === 0) return i;
      depth -= 1;
    }
  }
  return -1;
}
// The index of the bracket that closes the one opened at `open`, or -1.
function closerOf(tokens, open) {
  for (let i = open + 1, depth = 0; i < tokens.length; i += 1) {
    if (OPENERS.has(tokens[i].text)) depth += 1;
    else if (CLOSERS.has(tokens[i].text)) {
      if (depth === 0) return i;
      depth -= 1;
    }
  }
  return -1;
}
const isRulesObject = (tokens, open) => open >= 2 && tokens[open].text === '{' && tokens[open - 1].text === ':' && ruleKey(tokens[open - 2]) === 'rules';
// An object that is an item of an array or an argument of a call.
const isElement = (tokens, open) => open >= 1 && tokens[open].text === '{' && ['(', '[', ','].includes(tokens[open - 1].text) && ['(', '['].includes(tokens[openerOf(tokens, open)]?.text);

// The top-level entries of an object or array opened at `open`: each { key, from, to } (to excluded),
// with `spread` set for `...x`. Null when an entry cannot be read.
function entriesOf(tokens, open) {
  const close = closerOf(tokens, open);
  if (close < 0) return null;
  const out = [];
  let at = open + 1;
  while (at < close) {
    let end = at;
    for (let depth = 0; end < close; end += 1) {
      if (OPENERS.has(tokens[end].text)) depth += 1;
      else if (CLOSERS.has(tokens[end].text)) depth -= 1;
      else if (tokens[end].text === ',' && depth === 0) break;
    }
    const spread = tokens[at].text === '...';
    const key = !spread && tokens[at + 1]?.text === ':' ? ruleKey(tokens[at]) : null;
    out.push({ key, spread, from: at, to: end });
    at = end + 1;
  }
  return out;
}

// A rule entry `name: <severity>` or `name: [<severity>, ...]` from `from` to `to`: its name and severity.
function ruleEntry(tokens, from, to) {
  const name = ruleKey(tokens[from]);
  if (name === null || tokens[from + 1]?.text !== ':') return null;
  const plain = to - from === 3 ? severityOf(tokens[from + 2]) : null;
  if (plain !== null) return { name, severity: plain, options: false };
  if (tokens[from + 2]?.text !== '[' || closerOf(tokens, from + 2) !== to - 1) return null;
  const severity = severityOf(tokens[from + 3]);
  return severity === null ? null : { name, severity, options: to - from > 5 };
}

// The `files` patterns written anywhere in a token list.
function filesPatterns(tokens) {
  const out = new Set();
  for (let i = 0; i + 2 < tokens.length; i += 1) {
    if (ruleKey(tokens[i]) !== 'files' || tokens[i + 1].text !== ':' || tokens[i + 2].text !== '[') continue;
    const close = closerOf(tokens, i + 2);
    for (let j = i + 3; j < close; j += 1) if (tokens[j].kind === 'string') out.add(tokens[j].text.slice(1, -1));
  }
  return out;
}
const PLAIN_JS = /^[^{}]*\.(?:c|m)?js$/;

// Whether the object `{ ... }` from `from` to `to` (to excluded) in `tokens` only turns rules off, or
// turns on only rules `covered` names at that severity or higher.
function removableObject(tokens, from, to, patternsNow, covered) {
  if (tokens[from].text !== '{' || closerOf(tokens, from) !== to - 1) return null;
  const entries = entriesOf(tokens, from);
  if (entries === null) return null;
  const notes = [];
  for (const { key, spread, from: start, to: end } of entries) {
    if (spread || !['files', 'ignores', 'name', 'rules'].includes(key)) return null;
    const value = tokens.slice(start + 2, end);
    if (key === 'name') {
      if (value.length !== 1 || value[0].kind !== 'string') return null;
      continue;
    }
    if (key === 'files' || key === 'ignores') {
      if (value[0]?.text !== '[' || value.at(-1)?.text !== ']' || !value.slice(1, -1).every((item) => item.kind === 'string' || item.text === ',')) return null;
      if (key === 'files' && !value.filter((item) => item.kind === 'string').every((item) => PLAIN_JS.test(item.text.slice(1, -1)) || patternsNow.has(item.text.slice(1, -1)))) return null;
      continue;
    }
    if (value[0]?.text !== '{') return null;
    const rules = entriesOf(tokens, start + 2);
    if (rules === null) return null;
    for (const rule of rules) {
      const entry = ruleEntry(tokens, rule.from, rule.to);
      if (entry === null) return null;
      if (entry.severity === 0) continue;
      if (!((covered.get(entry.name) ?? -1) >= entry.severity)) return null;
      notes.push(`${entry.name} now set in a later object for every file`);
    }
  }
  return [notes.length > 0 ? `a config object removed whose rules are off or held later: ${notes.join('; ')}` : 'a config object that only turned rules off removed'];
}

// Rule entries removed from a rules object, each `off`, or held later as `covered` says.
function removedEntries(tokens, from, to, covered) {
  const open = openerOf(tokens, from);
  if (open < 0 || !isRulesObject(tokens, open)) return null;
  let [start, end] = [from, to];
  if (tokens[start].text === ',') start += 1;
  else if (tokens[end - 1]?.text === ',') end -= 1;
  else return null;
  const notes = [];
  let at = start;
  while (at < end) {
    let next = at;
    for (let depth = 0; next < end; next += 1) {
      if (OPENERS.has(tokens[next].text)) depth += 1;
      else if (CLOSERS.has(tokens[next].text)) depth -= 1;
      else if (tokens[next].text === ',' && depth === 0) break;
    }
    const entry = ruleEntry(tokens, at, next);
    if (entry === null) return null;
    if (entry.severity !== 0 && !((covered.get(entry.name) ?? -1) >= entry.severity)) return null;
    notes.push(entry.severity === 0 ? `${entry.name} 'off' removed` : `${entry.name} now set in a later object for every file`);
    at = next + 1;
  }
  return notes.length > 0 ? notes : null;
}

// A part of the base removed: rule entries off, or a whole config object. The window of the removal is
// slid over tokens that repeat at its two ends, as a diff may cut it either way.
function removedPart(was, from, count, patternsNow, covered) {
  const windows = [from];
  for (let at = from; at > 0 && was[at - 1].text === was[at + count - 1].text; at -= 1) windows.push(at - 1);
  for (let at = from; at + count < was.length && was[at].text === was[at + count].text; at += 1) windows.push(at + 1);
  for (const start of windows) {
    const end = start + count;
    const entries = removedEntries(was, start, end, covered);
    if (entries !== null) return entries;
    const taken = ignoreTaken(was, start, end);
    if (taken !== null) return taken;
    for (const [left, right] of [[start, end - 1], [start + 1, end]]) {
      const comma = left === start ? was[end - 1] : was[start];
      if (comma?.text !== ',' || !isElement(was, left)) continue;
      const found = removableObject(was, left, right, patternsNow, covered);
      if (found !== null) return found;
    }
  }
  return null;
}

// NB-209: tokens inserted inside a rules object, read as whole entries. Each entry is returned with the
// note it gives; `strict` entries (error, no option) pass alone, others only to hold a removed rule.
// An insertion the diff placed a few tokens early or late reads the same at any place the tokens slide
// to: inserting t1..tn before w equals inserting t2..tn w before the token after w when t1 is w. Each
// place is read, nearest first. 16 Dec 2026, round 15: a rule added after the last rule of an object
// was aligned as ": 'error' , name" after the name of the rule before it.
function slidInsertion(was, hunk) {
  const places = [{ at: hunk.from, tokens: hunk.added }];
  for (let { at, tokens } = places[0]; at < was.length && was[at].text === tokens[0].text;) {
    [at, tokens] = [at + 1, [...tokens.slice(1), was[at]]];
    places.push({ at, tokens });
  }
  for (let { at, tokens } = places[0]; at > 0 && was[at - 1].text === tokens.at(-1).text;) {
    [at, tokens] = [at - 1, [was[at - 1], ...tokens.slice(0, -1)]];
    places.push({ at, tokens });
  }
  for (const { at, tokens } of places) {
    const entries = insertedEntries(was, at, tokens);
    if (entries !== null) return entries;
  }
  return null;
}

function insertedEntries(was, at, tokens) {
  let list = tokens;
  if (list[0]?.text === ',') list = list.slice(1);
  else if (list.at(-1)?.text === ',') list = list.slice(0, -1);
  const open = openerOf(was, at);
  if (open < 0) return null;
  if (!isRulesObject(was, open)) return nameInserted(was, open, list) ?? objectForIgnored(was, open, list);
  const config = openerOf(was, open - 2);
  const objectEntries = config < 0 ? null : entriesOf(was, config);
  const everyFile = objectEntries !== null && isElement(was, config) && objectEntries.every((entry) => !entry.spread && entry.key !== 'files' && entry.key !== 'ignores');
  const out = [];
  for (let i = 0; i < list.length;) {
    let end = i;
    for (let depth = 0; end < list.length; end += 1) {
      if (OPENERS.has(list[end].text)) depth += 1;
      else if (CLOSERS.has(list[end].text)) depth -= 1;
      else if (list[end].text === ',' && depth === 0) break;
    }
    const entry = ruleEntry(list, i, end);
    if (entry === null || entry.options) return null;
    out.push({ ...entry, everyFile, config, note: `${list[i].text} added at ${end - i === 3 ? list[i + 2].text : list[i + 3].text}` });
    i = end + 1;
  }
  return out.length > 0 ? out : null;
}
// NB-274: `name: '<text>'` inserted into a config object.
function nameInserted(was, open, list) {
  if (!isElement(was, open) || list.length !== 3 || ruleKey(list[0]) !== 'name' || list[1].text !== ':' || list[2].kind !== 'string') return null;
  return [{ name: null, note: `the config object named ${list[2].text}` }];
}

// NB-374: Round 17, track A1. 17 Dec 2026, replay of round 17: a declaration file taken out of the
// global ignores, so that ESLint lints it, with a config object that turns two rules off for that file
// alone, stopped as a loosening. The patterns of the global ignores of the base (`globalIgnores([...])`
// from `eslint/config`, or an object with only `ignores` and `name`) left those files out of every rule.
// A pattern taken out of them (not a negation) lints more files. A config object inserted into the array
// of configurations whose keys are only `files`, `name` and `rules`, each rule `off`, where every pattern
// of its `files` is written in the global ignores of the base, and no pattern there is a negation, turns
// off rules only for files no rule of the base reached. An object with any other key, a rule left on, a
// pattern the base did not ignore, or a global ignores list of the base with a negation keep the file
// judged.
function bindsFrom(tokens, name, source) {
  return tokens.some((token, at) => {
    if (token.kind !== 'string' || token.text.slice(1, -1) !== source) return false;
    // Back to the start of the statement that names the module: its `import`, `const`, `let` or `var`.
    for (let back = at - 1; back >= 0; back -= 1) {
      if (tokens[back].text === name) return true;
      if ([';', 'import', 'const', 'let', 'var'].includes(tokens[back].text)) return false;
    }
    return false;
  });
}
// The lists of global ignores of a configuration: for each, the index of its `[`.
function globalIgnoreLists(tokens) {
  const out = [];
  const bound = bindsFrom(tokens, 'globalIgnores', 'eslint/config');
  for (let at = 0; at < tokens.length; at += 1) {
    if (bound && tokens[at].text === 'globalIgnores' && tokens[at + 1]?.text === '(' && tokens[at + 2]?.text === '[' && closerOf(tokens, at + 2) === closerOf(tokens, at + 1) - 1) out.push(at + 2);
    if (tokens[at].text !== '{' || !isElement(tokens, at)) continue;
    const entries = entriesOf(tokens, at);
    if (entries === null || !entries.some((entry) => entry.key === 'ignores') || !entries.every((entry) => !entry.spread && ['ignores', 'name'].includes(entry.key))) continue;
    const list = entries.find((entry) => entry.key === 'ignores').from + 2;
    if (tokens[list]?.text === '[') out.push(list);
  }
  return out;
}
function ignoredPatterns(tokens) {
  const out = new Set();
  for (const open of globalIgnoreLists(tokens)) {
    const close = closerOf(tokens, open);
    for (const token of tokens.slice(open + 1, close)) {
      if (token.text === ',') continue;
      if (token.kind !== 'string' || token.text.startsWith('`')) return null;
      const pattern = token.text.slice(1, -1);
      if (pattern.startsWith('!')) return null;
      out.add(pattern);
    }
  }
  return out;
}
function ignoreTaken(was, start, end) {
  const [first, last] = [was[start], was[end - 1]];
  const string = end - start === 2 ? (first.kind === 'string' && last.text === ',' ? first : first.text === ',' && last.kind === 'string' ? last : null) : null;
  if (string === null || string.text.startsWith('`') || string.text.slice(1, -1).startsWith('!')) return null;
  return globalIgnoreLists(was).includes(openerOf(was, start + (string === first ? 0 : 1))) ? [`${string.text} taken out of the global ignores`] : null;
}
function objectForIgnored(was, open, list) {
  if (!['[', '('].includes(was[open].text) || list[0]?.text !== '{' || closerOf(list, 0) !== list.length - 1) return null;
  const outer = openerOf(was, open);
  if (outer >= 0 && !(was[outer].text === '(' && was[open].text === '[' && openerOf(was, outer) < 0)) return null;
  const entries = entriesOf(list, 0);
  if (entries === null || !entries.every((entry) => !entry.spread && ['files', 'name', 'rules'].includes(entry.key))) return null;
  const files = entries.find((entry) => entry.key === 'files');
  const rules = entries.find((entry) => entry.key === 'rules');
  const ignored = ignoredPatterns(was);
  if (files === undefined || rules === undefined || ignored === null) return null;
  const value = list.slice(files.from + 2, files.to);
  if (value[0]?.text !== '[' || value.at(-1)?.text !== ']' || !value.slice(1, -1).every((item) => item.kind === 'string' || item.text === ',')) return null;
  const patterns = value.filter((item) => item.kind === 'string').map((item) => item.text.slice(1, -1));
  if (patterns.length === 0 || !patterns.every((pattern) => ignored.has(pattern))) return null;
  if (list[rules.from + 2]?.text !== '{') return null;
  const named = entriesOf(list, rules.from + 2);
  if (named === null || named.length === 0 || !named.every((entry) => ruleEntry(list, entry.from, entry.to)?.severity === 0)) return null;
  return [{ name: null, note: `a config object for files the base ignored whole (${patterns.join(', ')}), its rules off` }];
}

// NB-119, NB-265, NB-274: tokens replaced in place, one for one.
function replacedTokens(was, from, added) {
  const notes = [];
  for (let offset = 0; offset < added.length; offset += 1) {
    const at = from + offset;
    if (was[at].text === added[offset].text) continue;
    const note = raisedSeverity(was, at, added[offset]) ?? loweredLimit(was, at, added[offset]) ?? renamedObject(was, at, added[offset]) ?? raisedDirectives(was, at, added[offset]);
    if (note === null) return null;
    notes.push(note);
  }
  return notes;
}
function raisedSeverity(was, at, token) {
  const key = was[at - 1]?.text === ':' ? at - 2 : was[at - 1]?.text === '[' && was[at - 2]?.text === ':' ? at - 3 : -1;
  const [before, after] = [severityOf(was[at]), severityOf(token)];
  if (key < 0 || before === null || after === null || after <= before || was[key].kind !== 'string') return null;
  return `${was[key].text} ${was[at].text} → ${token.text}`;
}
function loweredLimit(was, at, token) {
  if (was[at].kind !== 'number' || token.kind !== 'number' || !(Number(token.text) < Number(was[at].text))) return null;
  let option = null;
  let array = openerOf(was, at);
  if (was[array]?.text === '{') {
    if (was[at - 1]?.text !== ':') return null;
    option = ruleKey(was[at - 2]);
    if (!['{', ','].includes(was[at - 3]?.text)) return null;
    array = openerOf(was, array);
  } else if (!(was[at - 1]?.text === ',' && severityOf(was[at - 2]) !== null && was[at - 3]?.text === '[')) return null;
  if (was[array]?.text !== '[' || was[array - 1]?.text !== ':') return null;
  const rule = ruleKey(was[array - 2]);
  const options = Object.hasOwn(LIMITS, rule) ? LIMITS[rule] : [];
  if (!options.includes(option ?? 0) || !isRulesObject(was, openerOf(was, array - 2))) return null;
  return `${rule}${option === null ? '' : ` ${option}`} ${was[at].text} → ${token.text}`;
}
function renamedObject(was, at, token) {
  if (was[at].kind !== 'string' || token.kind !== 'string' || was[at - 1]?.text !== ':' || ruleKey(was[at - 2]) !== 'name') return null;
  return isElement(was, openerOf(was, at)) ? `the config object ${was[at].text} named ${token.text}` : null;
}
function raisedDirectives(was, at, token) {
  if (was[at - 1]?.text !== ':' || ruleKey(was[at - 2]) !== 'reportUnusedDisableDirectives') return null;
  const [before, after] = [directiveOf(was[at]), directiveOf(token)];
  return before !== null && after !== null && after > before ? `reportUnusedDisableDirectives ${was[at].text} → ${token.text}` : null;
}

// NB-273: the configuration exported, without its wrapper: the tokens before `export default`, the
// arguments, and the tokens after them; imports from `eslint/config` left out, and `{ ignores: [...] }`
// written as `globalIgnores([...])`. Null when the export is not one of the known wrappers.
function unwrapped(tokens) {
  const at = tokens.findIndex((token, index) => token.text === 'export' && tokens[index + 1]?.text === 'default');
  if (at < 0) return null;
  const imports = importsOf(tokens);
  let open = at + 2;
  let wrapper = null;
  if (tokens[open]?.text === '[') wrapper = 'an array';
  else if (tokens[open]?.text === 'defineConfig' && tokens[open + 1]?.text === '(' && imports.get('defineConfig') === 'eslint/config') {
    wrapper = 'defineConfig(';
    open += 1;
  } else if (tokens[open + 1]?.text === '.' && tokens[open + 2]?.text === 'config' && tokens[open + 3]?.text === '(' && imports.get(tokens[open]?.text) === 'typescript-eslint') {
    wrapper = `${tokens[open].text}.config(`;
    open += 3;
  }
  const close = wrapper === null ? -1 : closerOf(tokens, open);
  if (close < 0) return null;
  const outside = [...withoutImportsFrom(tokens.slice(0, at), 'eslint/config'), ...tokens.slice(close + 1)];
  return { wrapper, outside, args: globalIgnores(tokens.slice(open + 1, close)) };
}
function importsOf(tokens) {
  const out = new Map();
  for (let i = 0; i < tokens.length; i += 1) {
    if (tokens[i].text !== 'import') continue;
    const from = tokens.findIndex((token, index) => index > i && token.text === 'from');
    if (from < 0 || tokens[from + 1]?.kind !== 'string') continue;
    const source = tokens[from + 1].text.slice(1, -1);
    for (const token of tokens.slice(i + 1, from)) if (token.kind === 'word' && token.text !== 'as' && token.text !== 'type') out.set(token.text, source);
  }
  return out;
}
function withoutImportsFrom(tokens, source) {
  const out = [];
  for (let i = 0; i < tokens.length; i += 1) {
    if (tokens[i].text === 'import') {
      const from = tokens.findIndex((token, index) => index > i && token.text === 'from');
      if (from > 0 && tokens[from + 1]?.text.slice(1, -1) === source) {
        i = tokens[from + 2]?.text === ';' ? from + 2 : from + 1;
        continue;
      }
    }
    out.push(tokens[i]);
  }
  return out;
}
function globalIgnores(args) {
  const out = [];
  for (let i = 0; i < args.length; i += 1) {
    const close = args[i].text === '{' && ['(', '[', ','].includes(out.at(-1)?.text ?? '(') ? closerOf(args, i) : -1;
    const inner = close < 0 ? null : args.slice(i + 1, close);
    const list = inner !== null && ruleKey(inner[0]) === 'ignores' && inner[1]?.text === ':' && inner[2]?.text === '[' ? closerOf(inner, 2) : -1;
    if (list > 0 && (list === inner.length - 1 || (list === inner.length - 2 && inner.at(-1).text === ','))) {
      out.push(tok('globalIgnores', 'word'), tok('('), ...inner.slice(2, list + 1), tok(')'));
      i = close;
      continue;
    }
    out.push(args[i]);
  }
  return out;
}
const sameTokens = (a, b) => a.length === b.length && a.every((token, index) => token.text === b[index].text);
function wrapperSwap(was, now) {
  const [before, after] = [unwrapped(was), unwrapped(now)];
  if (before === null || after === null || !sameTokens(before.outside, after.outside) || !sameTokens(before.args, after.args)) return null;
  if (sameTokens(was, now)) return null;
  const said = before.wrapper === after.wrapper ? 'ignores written as globalIgnores' : `the wrapper ${before.wrapper} replaced by ${after.wrapper}`;
  return [`the same configuration: ${said}, its arguments read the same`];
}

// NB-277: versions as [major, minor, patch, pre-release], compared as semver orders them.
function parseVersion(text) {
  const found = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(text);
  return found === null ? null : [Number(found[1]), Number(found[2]), Number(found[3]), found[4]];
}
function compareVersions(a, b) {
  for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  if (a[3] === b[3]) return 0;
  if (a[3] === undefined) return 1;
  if (b[3] === undefined) return -1;
  const [x, y] = [a[3].split('.'), b[3].split('.')];
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    if (x[i] === y[i]) continue;
    if (x[i] === undefined) return -1;
    if (y[i] === undefined) return 1;
    const [m, n] = [/^\d+$/.test(x[i]), /^\d+$/.test(y[i])];
    if (m && n) return Number(x[i]) < Number(y[i]) ? -1 : 1;
    if (m !== n) return m ? -1 : 1;
    return x[i] < y[i] ? -1 : 1;
  }
  return 0;
}
// The versions a range of package.json may resolve to: [low, high, high included].
function rangeOf(spec) {
  const found = /^([\^~]?)\s*(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.exec(String(spec ?? '').trim());
  const low = found === null ? null : parseVersion(found[2]);
  if (low === null) return null;
  if (found[1] === '') return [low, low, true];
  if (found[1] === '^' && low[0] > 0 && low[3] === undefined) return [low, [low[0] + 1, 0, 0, '0'], false];
  if (found[1] === '~' && low[3] === undefined) return [low, [low[0], low[1] + 1, 0, '0'], false];
  return null;
}
function presetRules(pkg, spec, preset) {
  const range = rangeOf(spec);
  if (range === null) return null;
  const [low, high, included] = range;
  const entry = (ESLINT_PRESETS[pkg] ?? []).find(({ from, below }) => compareVersions(low, from) >= 0 && (included ? compareVersions(high, below) < 0 : compareVersions(high, below) <= 0));
  return entry === undefined || !Object.hasOwn(entry.presets, preset) ? null : entry.presets[preset];
}
const atLeast = (spec, version) => {
  const range = rangeOf(spec);
  return range !== null && compareVersions(range[0], version) >= 0;
};

// Each preset of a listed plugin, an item of the array of configurations, written as the rules it holds;
// the rules of a plugin the change replaces by its successor renamed. Returns the tokens, or null when a
// preset of a listed plugin cannot be read.
function expandPresets(tokens, versions, renames) {
  const imports = importsOf(tokens);
  const out = [];
  let expanded = 0;
  for (let i = 0; i < tokens.length; i += 1) {
    const pkg = imports.get(tokens[i].text);
    const isItem = ['(', '[', ','].includes(tokens[i - 1]?.text) && tokens[i + 1]?.text === '.' && tokens[i + 2]?.text === 'configs';
    if (pkg === undefined || !Object.hasOwn(ESLINT_PRESETS, pkg) || !isItem) {
      out.push(tokens[i]);
      continue;
    }
    const path = [];
    let at = i + 3;
    while (at < tokens.length) {
      if (tokens[at].text === '.' && tokens[at + 1]?.kind === 'word') path.push(tokens[at + 1].text);
      else if (tokens[at].text === '[' && tokens[at + 1]?.kind === 'string' && tokens[at + 2]?.text === ']') path.push(tokens[at + 1].text.slice(1, -1));
      else break;
      at += tokens[at].text === '.' ? 2 : 3;
    }
    if (![',', ')', ']'].includes(tokens[at]?.text)) return null;
    const rules = presetRules(pkg, versions.get(pkg), path.join('.'));
    if (rules === null) return null;
    out.push(tok('{'), tok('rules', 'word'), tok(':'), tok('{'));
    for (const [name, severity] of Object.entries(rules)) out.push(tok(`'${renames.get(name) ?? name}'`, 'string'), tok(':'), tok(`'${['off', 'warn', 'error'][severity]}'`, 'string'), tok(','));
    out.push(tok('}'), tok('}'));
    expanded += 1;
    i = at - 1;
  }
  return { tokens: out, expanded };
}

// NB-277: the base and the change with the presets of listed plugins written as their rules, and a plugin
// the change replaces by its successor (its import gone, the successor at a version that holds its rules)
// renamed and its import left out. Null when nothing of the table is read.
function successorsRead(was, now, context) {
  const versions = context?.packageVersions?.() ?? null;
  if (versions === null) return null;
  const [before, after] = [importsOf(was), importsOf(now)];
  const renames = new Map();
  const replaced = [];
  for (const [pkg, { successor, since, rules }] of Object.entries(ESLINT_SUCCESSORS)) {
    const used = [...before.values()].includes(pkg);
    if (!used || [...after.values()].includes(pkg) || !atLeast(versions.after.get(successor), since)) continue;
    for (const [from, to] of Object.entries(rules)) renames.set(from, to);
    replaced.push(`${pkg} replaced by ${successor} ${versions.after.get(successor)}`);
  }
  const base = expandPresets(was, versions.before, renames);
  const change = expandPresets(now, versions.after, new Map());
  if (base === null || change === null || base.expanded + change.expanded === 0) return null;
  const gone = Object.keys(ESLINT_SUCCESSORS).filter((pkg) => replaced.some((note) => note.startsWith(`${pkg} `)));
  return { was: gone.reduce((tokens, pkg) => withoutImportsFrom(tokens, pkg), base.tokens), now: change.tokens, notes: [...replaced, 'presets read as the rules they hold'] };
}

// NB-415: the tokens of a flat configuration without what changes nothing: trailing commas, and a spread
// written at the top of the array an `extends` key holds (`extends: [...preset]` and `extends: [preset]`),
// since `defineConfig` and `tseslint.config` flatten what `extends` lists.
function written(tokens) {
  const plain = withoutTrailingCommas(tokens);
  const out = [];
  const stack = [];
  for (let at = 0; at < plain.length; at += 1) {
    const token = plain[at];
    if (OPENERS.has(token.text)) stack.push(token.text === '[' && plain[at - 1]?.text === ':' && ruleKey(plain[at - 2]) === 'extends');
    else if (CLOSERS.has(token.text)) stack.pop();
    // The tokens of NB-80 write a spread as three dots.
    if (token.text === '.' && plain[at + 1]?.text === '.' && plain[at + 2]?.text === '.' && stack.at(-1) === true && [',', '['].includes(plain[at - 1]?.text)) {
      at += 2;
      continue;
    }
    out.push(token);
  }
  return out;
}

// The notes of a change that only makes the configuration stricter, or null.
export function flatEslint(was, now, context = null) {
  if (was === null || now === null) return null;
  [was, now] = [written(was), written(now)];
  if (sameTokens(was, now)) return ['the same configuration, written another way: trailing commas, or a spread in extends'];
  const swapped = wrapperSwap(was, now);
  if (swapped !== null) return swapped;
  const plain = hunkNotes(was, now);
  if (plain !== null) return plain;
  const read = successorsRead(was, now, context);
  if (read === null) return null;
  const notes = hunkNotes(read.was, read.now);
  return notes === null ? null : [...read.notes, ...notes];
}

function hunkNotes(was, now) {
  const hunks = tokenHunks(was, now);
  if (hunks === null) return null;
  // The entries inserted are read first: a rule removed at warn or error may be held by a later one.
  for (const hunk of hunks.filter((item) => item.removed === 0)) {
    hunk.entries = slidInsertion(was, hunk);
    if (hunk.entries === null) return null;
  }
  const patternsNow = filesPatterns(now);
  const holding = new Set();
  const notes = [];
  for (const hunk of hunks.filter((item) => item.entries === undefined)) {
    if (hunk.removed === hunk.added.length) {
      const found = replacedTokens(was, hunk.from, hunk.added);
      if (found === null) return null;
      notes.push(...found);
      continue;
    }
    if (hunk.added.length > 0) return null;
    const later = hunks.filter((item) => item.entries !== undefined && item.from > hunk.from).flatMap((item) => item.entries).filter((entry) => entry.name !== null && entry.everyFile);
    const covered = new Map();
    for (const entry of later) covered.set(entry.name, Math.max(covered.get(entry.name) ?? -1, entry.severity));
    const found = removedPart(was, hunk.from, hunk.removed, patternsNow, covered);
    if (found === null) return null;
    for (const entry of later) if (found.some((note) => note.includes(`${entry.name} now set in a later object`))) holding.add(entry);
    notes.push(...found);
  }
  for (const entry of hunks.filter((item) => item.entries !== undefined).flatMap((item) => item.entries)) {
    if (entry.name !== null && entry.severity !== 2 && !holding.has(entry)) return null;
    notes.push(entry.note);
  }
  return notes.length > 0 ? notes : null;
}

// The hunks of a token diff, as { from: index in `was`, removed: count, added: tokens }, or null when the
// part that differs is too long to compare. A part that differs longer than this many cells is judged whole.
const MAX_CELLS = 4_000_000;
function tokenHunks(was, now) {
  let start = 0;
  while (start < was.length && start < now.length && was[start].text === now[start].text) start += 1;
  let endWas = was.length;
  let endNow = now.length;
  while (endWas > start && endNow > start && was[endWas - 1].text === now[endNow - 1].text) {
    endWas -= 1;
    endNow -= 1;
  }
  const [a, b] = [was.slice(start, endWas), now.slice(start, endNow)];
  if (a.length === 0 && b.length === 0) return [];
  if ((a.length + 1) * (b.length + 1) > MAX_CELLS) return null;
  // Longest common subsequence, from the end, then walked from the start.
  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i * width + j] = a[i].text === b[j].text ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  const hunks = [];
  let current = null;
  const flush = () => {
    if (current !== null) hunks.push(current);
    current = null;
  };
  let [i, j] = [0, 0];
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i].text === b[j].text) {
      flush();
      i += 1;
      j += 1;
    } else if (j < b.length && (i === a.length || table[i * width + j + 1] >= table[(i + 1) * width + j])) {
      current ??= { from: start + i, removed: 0, added: [] };
      current.added.push(b[j]);
      j += 1;
    } else {
      current ??= { from: start + i, removed: 0, added: [] };
      current.removed += 1;
      i += 1;
    }
  }
  flush();
  return hunks;
}

// NB-270: the entries `name: 'off'` the change inserts into rules objects, and the change without them.
// Null when there is none, or when a part that differs cannot be read.
export function offInserted(was, now) {
  if (was === null || now === null) return null;
  const hunks = tokenHunks(was, now);
  if (hunks === null) return null;
  const rules = [];
  const out = [];
  let at = 0;
  for (const hunk of hunks) {
    out.push(...was.slice(at, hunk.from));
    const entries = hunk.removed === 0 ? insertedEntries(was, hunk.from, hunk.added) : null;
    if (entries !== null && entries.every((entry) => entry.name !== null && entry.severity === 0)) rules.push(...entries.map((entry) => entry.name));
    else out.push(...hunk.added);
    at = hunk.from + hunk.removed;
  }
  out.push(...was.slice(at));
  return rules.length === 0 ? null : { rules, now: out, same: sameTokens(was, out) };
}
