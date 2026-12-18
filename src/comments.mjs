// NB-80: a judge file whose change is only in comments and whitespace is no loosening. 16 Dec 2026,
// replay of round 8 after track D: a comment beside the test environments of tox.ini, reworded, was a
// stop each time, and the lead asked that "a comment-only edit passes". The text is normalised per
// format, without running anything: comments are taken out and whitespace that no reader of the format
// counts is collapsed. When the reader is unsure (a string, a template or a regular expression left
// open, a slash that could start either a regular expression or a division), it returns null and the
// raw text decides, as before. The digest that binds a record is still the digest of the raw file.
import { posix } from 'node:path';

const INI_NAMES = ['.flake8', '.coveragerc', '.pylintrc', 'pylintrc'];

export function formatOf(path) {
  const name = posix.basename(path).toLowerCase();
  const ext = posix.extname(name);
  if (ext === '.toml') return 'toml';
  if (ext === '.ini' || ext === '.cfg' || INI_NAMES.includes(name)) return 'ini';
  if (ext === '.json' || ext === '.jsonc') return 'json';
  if (ext === '.yml' || ext === '.yaml') return 'yaml';
  if (['.js', '.mjs', '.cjs', '.ts', '.mts', '.cts'].includes(ext)) return 'script';
  return null;
}

const lines = (text) => text.split(/\r?\n/);

// TOML: `#` outside strings starts a comment. A multi-line string is kept as it is, line for line.
function tomlString(line, at, quote) {
  for (let i = at + 1; i < line.length; i += 1) {
    if (quote === '"' && line[i] === '\\') i += 1;
    else if (line[i] === quote) return i;
  }
  return -1;
}

function tomlClose(line, from, quote) {
  for (let i = from; i < line.length; i += 1) {
    if (quote === '"""' && line[i] === '\\') {
      i += 1;
    } else if (line.startsWith(quote, i)) {
      let end = i + 3;
      while (end < line.length && end < i + 5 && line[end] === quote[0]) end += 1;
      return end;
    }
  }
  return -1;
}

function normaliseToml(text) {
  const out = [];
  let open = null;
  for (const line of lines(text)) {
    let code = '';
    let kept = '';
    let i = 0;
    const inside = open !== null;
    if (open !== null) {
      const end = tomlClose(line, 0, open);
      if (end < 0) {
        out.push(line);
        continue;
      }
      kept = line.slice(0, end);
      i = end;
      open = null;
    }
    while (i < line.length) {
      const three = line.slice(i, i + 3);
      if (three === '"""' || three === "'''") {
        const end = tomlClose(line, i + 3, three);
        if (end < 0) {
          kept += code.replace(/[ \t]+/g, ' ') + line.slice(i);
          code = '';
          open = three;
          i = line.length;
          break;
        }
        kept += code.replace(/[ \t]+/g, ' ') + line.slice(i, end);
        code = '';
        i = end;
      } else if (line[i] === '"' || line[i] === "'") {
        const end = tomlString(line, i, line[i]);
        if (end < 0) return null;
        kept += code.replace(/[ \t]+/g, ' ') + line.slice(i, end + 1);
        code = '';
        i = end + 1;
      } else if (line[i] === '#') {
        break;
      } else {
        code += line[i];
        i += 1;
      }
    }
    const joined = open === null ? `${kept}${code.replace(/[ \t]+/g, ' ')}`.trimEnd() : kept;
    const whole = inside ? joined : joined.trimStart();
    if (inside || whole !== '') out.push(whole);
  }
  return open === null ? out.join('\n') : null;
}

// INI and cfg: a line that starts with `#` or `;` is a comment, and so is the rest of a line from a
// `#` or `;` after a space or a tab. A continuation line keeps that it is indented, not by how much.
function normaliseIni(text) {
  const out = [];
  for (const line of lines(text)) {
    const body = line.trim();
    if (body === '' || body.startsWith('#') || body.startsWith(';')) continue;
    const cut = /[ \t][#;]/.exec(body);
    const value = (cut === null ? body : body.slice(0, cut.index)).trimEnd();
    out.push(/^[ \t]/.test(line) ? ` ${value}` : value);
  }
  return out.join('\n');
}

// JSON with comments: `//` and `/* */` outside strings, and every space outside strings.
function normaliseJson(text) {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"') {
      const start = i;
      for (i += 1; i < text.length && text[i] !== '"'; i += 1) {
        if (text[i] === '\\') i += 1;
        else if (text[i] === '\n') return null;
      }
      if (i >= text.length) return null;
      out += text.slice(start, i + 1);
    } else if (text.startsWith('//', i)) {
      const end = text.indexOf('\n', i);
      i = end < 0 ? text.length : end;
    } else if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) return null;
      i = end + 1;
    } else if (!/\s/.test(char)) {
      out += char;
    }
  }
  return out;
}

// YAML: `#` at the start of a line or after a space, outside quotes, starts a comment. A block scalar
// (`run: |`) and a quoted scalar that runs over lines are kept as they are. A quote met where no
// quoted scalar can start leaves the rest of its line as it is.
const blockHeader = (rest) => /^[|>][0-9+-]*[ \t]*(?:#.*)?$/.test(rest);
const indentOf = (line) => /^[ \t]*/.exec(line)[0].length;

function yamlQuote(line, at, quote) {
  for (let i = at + 1; i < line.length; i += 1) {
    if (quote === '"' && line[i] === '\\') i += 1;
    else if (quote === "'" && line[i] === "'" && line[i + 1] === "'") i += 1;
    else if (line[i] === quote) return i;
  }
  return -1;
}

function yamlLine(line, state) {
  let i = 0;
  let out = '';
  if (state.quote !== null) {
    const end = yamlQuote(` ${line}`, 0, state.quote);
    if (end < 0) return { text: line, verbatim: true };
    out = line.slice(0, end);
    i = end;
    state.quote = null;
  }
  let start = state.quote === null && i === 0;
  let flow = 0;
  for (; i < line.length; i += 1) {
    const char = line[i];
    if (char === ' ' || char === '\t') {
      out += char;
      continue;
    }
    if (char === '#' && (i === 0 || /[ \t]/.test(line[i - 1]))) break;
    if ((char === '"' || char === "'") && start) {
      const end = yamlQuote(line, i, char);
      if (end < 0) {
        state.quote = char;
        return { text: out + line.slice(i), verbatim: false, open: true };
      }
      out += line.slice(i, end + 1);
      i = end;
      start = false;
    } else if (char === '"' || char === "'") {
      return { text: out + line.slice(i), verbatim: false };
    } else if (start && (char === '|' || char === '>') && blockHeader(line.slice(i))) {
      state.block = indentOf(line);
      return { text: out + line.slice(i).replace(/[ \t]+#.*$/, ''), verbatim: false };
    } else {
      out += char;
      const next = line[i + 1];
      const spaced = next === undefined || next === ' ' || next === '\t';
      if ((char === '-' || char === '?') && start && spaced) start = true;
      else if (char === ':' && spaced) start = true;
      else if ((char === '[' || char === '{') && (start || flow > 0)) {
        flow += 1;
        start = true;
      } else if ((char === ']' || char === '}') && flow > 0) {
        flow -= 1;
        start = false;
      } else start = flow > 0 && char === ',';
    }
  }
  return { text: out, verbatim: false };
}

function normaliseYaml(text) {
  const out = [];
  const state = { quote: null, block: null };
  for (const line of lines(text)) {
    if (state.block !== null) {
      if (line.trim() === '' || indentOf(line) > state.block) {
        out.push(line);
        continue;
      }
      state.block = null;
    }
    const wasOpen = state.quote !== null;
    const { text: found, verbatim } = yamlLine(line, state);
    if (verbatim) {
      out.push(found);
      continue;
    }
    const kept = state.quote !== null ? found : found.trimEnd();
    if (wasOpen || kept.trim() !== '') out.push(kept);
  }
  return state.quote === null ? out.join('\n') : null;
}

// JavaScript and TypeScript: comments out, and whitespace outside string, template and regular
// expression literals collapsed to one space, or to one line break where there was one (a line break
// can end a statement). A slash after `)`, `}`, `++` or `--` could start either a regular expression
// or a division: unsure, so null.
const REGEX_AFTER = new Set(['default', 'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
const WORD = /[\p{ID_Continue}$\u200c\u200d\\#]/u;
// A line break between these and the next token decides nothing, as a space does not: after an
// opening bracket, a comma, a colon, `=` or a dot the statement goes on, and before a closing bracket,
// a comma, a semicolon, a colon or a dot no semicolon can be put in.
const OPEN_BEFORE = new Set(['{', '(', '[', ',', ';', ':', '=', '.']);
const CLOSE_AFTER = new Set(['}', ')', ']', ',', ';', ':', '.']);
// A space beside a bracket, a comma, a semicolon or a colon joins no two tokens into one.
const BRACKETS = new Set(['{', '}', '(', ')', '[', ']', ',', ';', ':']);
const BREAK = /[\n\r\u2028\u2029]/;

function scanQuoted(text, at, quote) {
  for (let i = at + 1; i < text.length; i += 1) {
    if (text[i] === '\\') i += 1;
    else if (text[i] === quote) return i;
    else if (BREAK.test(text[i])) return -1;
  }
  return -1;
}

// From inside a template: the index after its closing backtick, or of the `${` that opens an
// expression, with which one it was.
function scanTemplate(text, at) {
  for (let i = at; i < text.length; i += 1) {
    if (text[i] === '\\') i += 1;
    else if (text[i] === '`') return { end: i + 1, expression: false };
    else if (text[i] === '$' && text[i + 1] === '{') return { end: i + 2, expression: true };
  }
  return null;
}

function scanRegex(text, at) {
  let inClass = false;
  for (let i = at + 1; i < text.length; i += 1) {
    const char = text[i];
    if (BREAK.test(char)) return -1;
    if (char === '\\') i += 1;
    else if (char === '[') inClass = true;
    else if (char === ']') inClass = false;
    else if (char === '/' && !inClass) {
      let end = i + 1;
      while (end < text.length && /[A-Za-z]/.test(text[end])) end += 1;
      return end;
    }
  }
  return -1;
}

function slashStarts(previous) {
  if (previous === null) return 'regex';
  if (previous.kind === 'word') return REGEX_AFTER.has(previous.text) ? 'regex' : 'division';
  if (previous.kind !== 'punct') return 'division';
  if (previous.text === ']') return 'division';
  if ([')', '}', '++', '--'].includes(previous.text)) return null;
  return 'regex';
}

function normaliseScript(text, tokens = null) {
  let out = '';
  let space = '';
  let previous = null;
  const templates = [];
  const emit = (token, kind) => {
    if (space === '\n' && (OPEN_BEFORE.has(previous?.text) || (kind === 'punct' && CLOSE_AFTER.has(token)))) space = ' ';
    if (space === ' ' && (BRACKETS.has(previous?.text) || (kind === 'punct' && BRACKETS.has(token)))) space = '';
    if (out !== '' && space !== '') out += space;
    space = '';
    out += token;
    previous = { kind, text: token };
    tokens?.push(previous);
  };
  const gap = (hasBreak) => {
    space = hasBreak || space === '\n' ? '\n' : ' ';
  };
  let i = 0;
  if (text.startsWith('#!')) {
    const end = text.search(BREAK);
    i = end < 0 ? text.length : end;
    out = text.slice(0, i);
  }
  while (i < text.length) {
    const char = text[i];
    if (/\s/.test(char)) {
      gap(BREAK.test(char));
      i += 1;
    } else if (text.startsWith('//', i)) {
      const rest = text.slice(i).search(BREAK);
      i = rest < 0 ? text.length : i + rest;
    } else if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) return null;
      gap(BREAK.test(text.slice(i, end)));
      i = end + 2;
    } else if (char === '"' || char === "'") {
      const end = scanQuoted(text, i, char);
      if (end < 0) return null;
      emit(text.slice(i, end + 1), 'string');
      i = end + 1;
    } else if (char === '`' || (char === '}' && templates.length > 0 && templates.at(-1) === 0)) {
      if (char === '}') templates.pop();
      const found = scanTemplate(text, i + 1);
      if (found === null) return null;
      emit(text.slice(i, found.end), found.expression ? 'punct' : 'string');
      if (found.expression) {
        templates.push(0);
        previous = { kind: 'punct', text: '${' };
      }
      i = found.end;
    } else if (char === '/') {
      const kind = slashStarts(previous);
      if (kind === null) return null;
      if (kind === 'regex') {
        const end = scanRegex(text, i);
        if (end < 0) return null;
        emit(text.slice(i, end), 'regex');
        i = end;
      } else {
        emit('/', 'punct');
        i += 1;
      }
    } else if (/[0-9]/.test(char) || (char === '.' && /[0-9]/.test(text[i + 1] ?? ''))) {
      const found = /^(?:[0-9A-Za-z_.]|[eE][+-])+/.exec(text.slice(i))[0];
      emit(found, 'number');
      i += found.length;
    } else if (WORD.test(char)) {
      let end = i;
      while (end < text.length && WORD.test(text[end])) end += text[end] === '\\' ? 2 : 1;
      emit(text.slice(i, end), 'word');
      i = end;
    } else {
      const two = text.slice(i, i + 2);
      const token = two === '++' || two === '--' ? two : char;
      if (token === '{' && templates.length > 0) templates[templates.length - 1] += 1;
      if (token === '}' && templates.length > 0) templates[templates.length - 1] -= 1;
      emit(token, 'punct');
      i += token.length;
    }
  }
  return templates.length === 0 ? out : null;
}

// NB-84: the tokens of a JavaScript or TypeScript file, comments left out, or null where the reader is
// unsure. A template with an expression comes as its pieces: the text up to `${` as one token, the
// tokens of the expression, then the rest from `}`.
export function scriptTokens(text) {
  const tokens = [];
  return normaliseScript(text, tokens) === null ? null : tokens;
}

// NB-415: Round 18, track E1. 17 Dec 2026, replay of round 18: a formatter added trailing commas to an
// eslint and a jest configuration written in JavaScript, and each stopped. A comma right before `)`, `]`
// or `}` changes nothing in JavaScript or TypeScript, unless it follows another comma or an opener (an
// array hole, `[a, ,]`): the tokens without it.
export function withoutTrailingCommas(tokens) {
  if (tokens === null) return null;
  return tokens.filter((token, at) => !(token.text === ',' && token.kind === 'punct' && [')', ']', '}'].includes(tokens[at + 1]?.text)
    && ![',', '(', '[', '{'].includes(tokens[at - 1]?.text)));
}

const NORMALISE = { toml: normaliseToml, ini: normaliseIni, json: normaliseJson, yaml: normaliseYaml, script: normaliseScript };

// The text with its comments taken out and its whitespace collapsed, or null when the format is not
// known here or the reader is unsure.
export function withoutComments(path, text) {
  const format = formatOf(path);
  if (format === null || text === null) return null;
  return NORMALISE[format](text);
}

// True when the two texts differ only in comments and whitespace, read as the format of the path.
export function onlyCommentsChanged(path, before, after) {
  if (before === null || after === null || before === after) return false;
  const [was, now] = [withoutComments(path, before), withoutComments(path, after)];
  return was !== null && now !== null && was === now;
}
