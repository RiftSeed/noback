// NB-180: Round 13, track N. 16 Dec 2026, replay of round 12: a noxfile judged by its sessions (NB-163)
// stopped on every edit of their text: a file reformatted by a formatter, a run of mypy added at the end of
// a session, a docstring, and the list of Python versions following the support floor (as NB-145 lets a
// matrix do). The judged part is read statement by statement, as tokens, so that a change of layout,
// quotes, trailing commas or comments is no change. What a session runs stays judged: a `session.run`
// or `session.install` call changed, added in the middle, or removed, a statement of a session or of a
// helper it calls changed, a decorator argument other than `tags` and `reuse_venv` changed, and a
// constant of the module changed to another value.
import { noxUnits, pythonLineState, pythonStatements } from './sections.mjs';
import { compareVersions, flavourOf, versionOf } from './workflow.mjs';
import { deepEqual } from './util.mjs';

// Python as tokens: a string as its prefix and its text, a name, a number, a sign; comments, layout and
// the comma before a closing bracket are left out.
const STRING_START = /^([rRbBuUfF]{0,2})("""|'''|"|')/;
export function pythonTokens(text) {
  const out = [];
  let at = 0;
  while (at < text.length) {
    const rest = text.slice(at);
    const space = /^(?:[ \t\r\n\f]+|\\\r?\n)/.exec(rest);
    if (space !== null) {
      at += space[0].length;
      continue;
    }
    if (rest[0] === '#') {
      const end = text.indexOf('\n', at);
      at = end < 0 ? text.length : end;
      continue;
    }
    const string = STRING_START.exec(rest);
    if (string !== null) {
      const quote = string[2];
      let i = at + string[0].length;
      while (i < text.length && !text.startsWith(quote, i)) i += text[i] === '\\' ? 2 : 1;
      out.push({ kind: 'string', prefix: string[1].toLowerCase(), text: text.slice(at + string[0].length, i) });
      at = Math.min(text.length, i + quote.length);
      continue;
    }
    const word = /^(?:[A-Za-z_]\w*|\d[\w.]*)/.exec(rest);
    const token = word === null ? rest[0] : word[0];
    out.push({ kind: word === null ? 'sign' : 'word', text: token });
    at += token.length;
  }
  return out.filter((token, index) => !(token.text === ',' && token.kind === 'sign' && [')', ']', '}'].includes(out[index + 1]?.text)));
}
const shown = (tokens) => tokens.map((token) => (token.kind === 'string' ? `${token.prefix}${JSON.stringify(token.text)}` : token.text)).join(' ');
const norm = (text) => shown(pythonTokens(text));

// The statements of the body of a function, each as tokens, with the lines of its header left out.
function bodyOf(lines) {
  let state = { depth: 0, triple: null };
  let at = 0;
  for (; at < lines.length; at += 1) {
    state = pythonLineState(lines[at], state);
    if (state.depth === 0 && state.triple === null && /:\s*(?:#.*)?$/.test(lines[at])) break;
  }
  const body = lines.slice(at + 1);
  const indent = Math.min(...body.filter((line) => line.trim() !== '').map((line) => /^\s*/.exec(line)[0].length));
  return pythonStatements(body.map((line) => line.slice(Number.isFinite(indent) ? indent : 0)).join('\n')).map((statement) => pythonTokens(statement.join('\n')));
}

const isCall = (tokens, ...path) => path.every((part, index) => tokens[index * 2]?.text === part && (index === path.length - 1 || tokens[index * 2 + 1]?.text === '.')) && tokens[path.length * 2 - 1]?.text === '(';
const isDocstring = (tokens) => tokens.length === 1 && tokens[0].kind === 'string';
const isNotify = (tokens) => isCall(tokens, 'session', 'notify');
const CHECKERS = /^(?:pytest|py\.test|mypy|pyright|basedpyright|pytype|ruff|flake8|pylint|coverage|unittest|tox|pre-commit)$/;
// A run of a checker that only reads: its first argument names one, and nothing asks it to fix or format.
function readsOnly(tokens) {
  if (!isCall(tokens, 'session', 'run')) return false;
  const first = tokens[4];
  if (first?.kind !== 'string' || first.prefix.includes('f') || !CHECKERS.test(first.text.trim().split(/\s+/)[0])) return false;
  return !tokens.some((token) => token.kind === 'string' && (/^--(?:fix|fix-only|unsafe-fixes|in-place)$/.test(token.text) || token.text === 'format'));
}

// The arguments of a call written as tokens from its opening bracket: positional ones, and keywords.
function argumentsOf(tokens, open) {
  const args = [];
  let depth = 0;
  let current = [];
  for (let at = open + 1; at < tokens.length; at += 1) {
    const text = tokens[at].kind === 'sign' ? tokens[at].text : null;
    if (text !== null && '([{'.includes(text)) depth += 1;
    if (text !== null && ')]}'.includes(text)) {
      if (depth === 0) {
        if (current.length > 0) args.push(current);
        return { args, end: at };
      }
      depth -= 1;
    }
    if (text === ',' && depth === 0) {
      args.push(current);
      current = [];
    } else current.push(tokens[at]);
  }
  return null;
}
function callShape(tokens) {
  const open = tokens.findIndex((token) => token.text === '(');
  if (open < 0) return null;
  const found = argumentsOf(tokens, open);
  if (found === null || found.end !== tokens.length - 1) return null;
  const positional = [];
  const keywords = {};
  for (const arg of found.args) {
    if (arg.length >= 2 && arg[0].kind === 'word' && arg[1].text === '=' && arg[2]?.text !== '=') keywords[arg[0].text] = arg.slice(2);
    else positional.push(shown(arg));
  }
  return { callee: shown(tokens.slice(0, open)), positional, keywords };
}

// A value written as tokens, read with the constants defined before it: a string, a list of strings, a
// name, or a name indexed by a number; anything else is unknown.
function valueOf(tokens, constants) {
  if (tokens.length === 1 && tokens[0].kind === 'string' && !tokens[0].prefix.includes('f')) return tokens[0].text;
  if (tokens.length === 1 && tokens[0].kind === 'word' && Object.hasOwn(constants, tokens[0].text)) return constants[tokens[0].text];
  if (tokens[0]?.text === '[' && tokens.at(-1)?.text === ']') {
    const items = [];
    for (let at = 1; at < tokens.length - 1; at += 2) {
      const value = valueOf([tokens[at]], constants);
      if (typeof value !== 'string' || (tokens[at + 1].text !== ',' && at + 1 !== tokens.length - 1)) return undefined;
      items.push(value);
    }
    return items;
  }
  const index = tokens.length >= 4 && tokens[0].kind === 'word' && tokens[1].text === '[' && tokens.at(-1).text === ']' ? shown(tokens.slice(2, -1)).replace(/\s/g, '') : null;
  if (index !== null && /^-?\d+$/.test(index) && Array.isArray(constants[tokens[0].text])) return constants[tokens[0].text].at(Number(index));
  return undefined;
}
const isVersions = (value) => Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === 'string' && versionOf(item) !== null);

// NB-180: a list of Python versions may lose a version below the support floor of the change, or one the
// list still holds under another spelling; a version added passes.
function versionsMove(was, now, floor) {
  const same = (a, b) => flavourOf(a) === flavourOf(b) && compareVersions(versionOf(a), versionOf(b)) === 0;
  const lost = was.filter((item) => !now.some((other) => same(item, other)) && !(floor?.after != null && compareVersions(versionOf(item), floor.after) < 0));
  return { lost, gone: was.filter((item) => !now.some((other) => same(item, other))), added: now.filter((item) => !was.some((other) => same(item, other))) };
}

const ASSIGNED = /^([A-Za-z_]\w*)$/;
// The constants of the module, as far as they can be read, and its statements by what they assign.
function moduleOf(units) {
  const constants = {};
  const statements = [];
  for (const unit of units.filter((candidate) => candidate.name === null && candidate.kept)) {
    const tokens = pythonTokens(unit.statement.join('\n'));
    const equals = tokens.findIndex((token, index) => token.text === '=' && tokens[index + 1]?.text !== '=' && !['=', '!', '<', '>'].includes(tokens[index - 1]?.text ?? ''));
    const target = equals > 0 ? shown(tokens.slice(0, equals)).replace(/\s/g, '') : null;
    const value = target !== null && ASSIGNED.test(target) ? valueOf(tokens.slice(equals + 1), constants) : undefined;
    if (target !== null && ASSIGNED.test(target) && value !== undefined) constants[target] = value;
    statements.push({ target, value, text: shown(tokens) });
  }
  return { constants, statements };
}

// What a change of the judged part of a noxfile loosened, and the notes of what passes.
export function noxChange(before, after, floor = null) {
  const out = { loosened: [], stricter: [] };
  const [wasUnits, nowUnits] = [noxUnits(before ?? ''), noxUnits(after ?? '')];
  const [was, now] = [moduleOf(wasUnits), moduleOf(nowUnits)];
  // Statements at module level, matched by their tokens, then by the name they assign.
  const left = [...now.statements];
  const unmatched = [];
  for (const statement of was.statements) {
    const at = left.findIndex((candidate) => candidate.text === statement.text);
    if (at >= 0) left.splice(at, 1);
    else unmatched.push(statement);
  }
  for (const statement of unmatched) {
    const at = statement.target === null ? -1 : left.findIndex((candidate) => candidate.target === statement.target);
    if (at < 0) {
      out.loosened.push(`the statement "${statement.text.slice(0, 60)}" removed`);
      continue;
    }
    const next = left.splice(at, 1)[0];
    if (isVersions(statement.value) && isVersions(next.value)) {
      const move = versionsMove(statement.value, next.value, floor);
      if (move.lost.length > 0) out.loosened.push(`${statement.target}: ${move.lost.join(', ')} taken out, not below the support floor`);
      else out.stricter.push(`${statement.target}: ${[...(move.gone.length > 0 ? [`${move.gone.join(', ')} below the support floor taken out`] : []), ...(move.added.length > 0 ? [`${move.added.join(', ')} added`] : [])].join(', ') || 'the same versions'}`);
    } else if (statement.value !== undefined && deepEqual(statement.value, next.value)) {
      out.stricter.push(`${statement.target}: written another way, the same value`);
    } else {
      out.loosened.push(`${statement.target ?? 'a statement'} changed`);
    }
  }
  const names = new Set(was.statements.map((statement) => statement.target).filter((target) => target !== null));
  for (const statement of left) {
    if (statement.target !== null && ASSIGNED.test(statement.target) && !names.has(statement.target)) out.stricter.push(`${statement.target}: a constant added`);
    else out.loosened.push(`the statement "${statement.text.slice(0, 60)}" added`);
  }
  // Functions kept by the judge, matched by name.
  const functions = (units) => new Map(units.filter((unit) => unit.name !== null && unit.kept).map((unit) => [unit.name, unit]));
  const [wasFns, nowFns] = [functions(wasUnits), functions(nowUnits)];
  for (const [name, unit] of wasFns) {
    const next = nowFns.get(name);
    if (next === undefined) {
      out.loosened.push(`${name} removed`);
      continue;
    }
    decoratorsChange(name, unit.decorators, next.decorators, out, { was: was.constants, now: now.constants, floor });
    bodyChange(name, unit.statement, next.statement, out);
  }
  for (const name of nowFns.keys()) if (!wasFns.has(name)) out.stricter.push(`${name} added`);
  return out;
}

function decoratorsChange(name, before, after, out, context) {
  const statements = (lines) => pythonStatements(lines.join('\n')).map((statement) => pythonTokens(statement.join('\n')));
  const [was, now] = [statements(before), statements(after)];
  if (was.length !== now.length) {
    out.loosened.push(`${name}: its decorators changed`);
    return;
  }
  for (let at = 0; at < was.length; at += 1) {
    if (shown(was[at]) === shown(now[at])) continue;
    const [from, to] = [callShape(was[at]), callShape(now[at])];
    if (from === null || to === null || from.callee !== to.callee || !deepEqual(from.positional, to.positional)) {
      out.loosened.push(`${name}: its decorator ${shown(was[at])} changed`);
      continue;
    }
    for (const key of new Set([...Object.keys(from.keywords), ...Object.keys(to.keywords)])) {
      const [old, fresh] = [from.keywords[key], to.keywords[key]];
      if (old !== undefined && fresh !== undefined && shown(old) === shown(fresh)) continue;
      if (key === 'tags' || key === 'reuse_venv') {
        out.stricter.push(`${name}: ${key} changed, which decides no check`);
        continue;
      }
      const [oldValue, newValue] = [old === undefined ? undefined : valueOf(old, context.was), fresh === undefined ? undefined : valueOf(fresh, context.now)];
      if (key === 'python' && isVersions(oldValue) && isVersions(newValue)) {
        const move = versionsMove(oldValue, newValue, context.floor);
        if (move.lost.length > 0) out.loosened.push(`${name}: python ${move.lost.join(', ')} taken out, not below the support floor`);
        else out.stricter.push(`${name}: python follows the support floor`);
        continue;
      }
      out.loosened.push(`${name}: ${key}= changed`);
    }
  }
}

function bodyChange(name, before, after, out) {
  const plain = (statements) => statements.filter((tokens, index) => !(index === 0 && isDocstring(tokens)) && !isNotify(tokens));
  const [whole, wholeNow] = [bodyOf(before), bodyOf(after)];
  const [was, now] = [plain(whole), plain(wholeNow)];
  const prefix = was.every((tokens, index) => shown(tokens) === shown(now[index] ?? []));
  if (!prefix) {
    out.loosened.push(`${name}: a statement changed, removed or moved`);
    return;
  }
  const added = now.slice(was.length);
  if (added.some((tokens) => !readsOnly(tokens))) {
    out.loosened.push(`${name}: a statement added that is no run of a checker at its end`);
    return;
  }
  if (added.length > 0) out.stricter.push(`${name}: a run of ${added.map((tokens) => tokens[4].text).join(', ')} added at its end`);
  if (shown(whole.flat()) !== shown(wholeNow.flat()) && added.length === 0) out.stricter.push(`${name}: its docstring or session.notify changed`);
}
