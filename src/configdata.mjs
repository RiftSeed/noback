// NB-75: the configurations that are data, read without running anything: JSON with comments
// (tsconfig, .eslintrc.json), the part of TOML these files use, and INI. Each reader throws on what it
// does not know, and the caller then judges the file by its digest, as before: a file this module
// cannot read is never called stricter.
import { isPlainObject } from './util.mjs';

const unreadable = (what) => {
  throw new Error(`not read as data: ${what}`);
};

// JSON with comments and trailing commas, as TypeScript and ESLint read it.
export function parseJsonc(text) {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"') {
      const end = stringEnd(text, i);
      out += text.slice(i, end);
      i = end - 1;
    } else if (char === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
      out += '\n';
    } else if (char === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) unreadable('a comment is not closed');
      i = end + 1;
      out += ' ';
    } else {
      out += char;
    }
  }
  return JSON.parse(withoutTrailingCommas(out).replace(/^﻿/, ''));
}

// NB-368: a comma before a closing bracket is taken out outside strings only, so that a string that
// holds `,]` reads as written.
function withoutTrailingCommas(text) {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '"') {
      const end = stringEnd(text, i);
      out += text.slice(i, end);
      i = end - 1;
    } else if (text[i] === ',') {
      let next = i + 1;
      while (next < text.length && /\s/.test(text[next])) next += 1;
      if (text[next] !== ']' && text[next] !== '}') out += ',';
    } else {
      out += text[i];
    }
  }
  return out;
}

function stringEnd(text, start) {
  for (let i = start + 1; i < text.length; i += 1) {
    if (text[i] === '\\') i += 1;
    else if (text[i] === '"') return i + 1;
  }
  return unreadable('a string is not closed');
}

// TOML: tables, arrays of tables, dotted and quoted keys, strings of the four kinds, numbers, booleans,
// dates kept as text, arrays and inline tables.
const BARE_KEY = /[A-Za-z0-9_-]+/y;
const TOKEN = /[0-9A-Za-z_+\-.:]+/y;
const ESCAPES = { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', '"': '"', '\\': '\\' };

export function parseToml(text) {
  const source = text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  const root = {};
  let table = root;
  let at = 0;
  const peek = (length = 1) => source.slice(at, at + length);
  const spaces = () => {
    while (source[at] === ' ' || source[at] === '\t') at += 1;
  };
  const comment = () => {
    if (source[at] === '#') while (at < source.length && source[at] !== '\n') at += 1;
  };
  const blank = () => {
    for (;;) {
      spaces();
      comment();
      if (source[at] !== '\n') return;
      at += 1;
    }
  };
  const endOfLine = () => {
    spaces();
    comment();
    if (at < source.length && source[at] !== '\n') unreadable(`unexpected text at offset ${at}`);
  };

  function basic(multi) {
    at += multi ? 3 : 1;
    if (multi && source[at] === '\n') at += 1;
    let out = '';
    for (;;) {
      if (at >= source.length) unreadable('a string is not closed');
      if (multi ? peek(3) === '"""' : source[at] === '"') {
        at += multi ? 3 : 1;
        return out;
      }
      const char = source[at];
      if (!multi && char === '\n') unreadable('a string is not closed');
      if (char === '\\') {
        const next = source[at + 1];
        if (multi && /[ \t\n]/.test(next)) {
          at += 1;
          while (/[ \t\n]/.test(source[at] ?? '')) at += 1;
          continue;
        }
        if (next === 'u' || next === 'U') {
          const size = next === 'u' ? 4 : 8;
          out += String.fromCodePoint(Number.parseInt(source.slice(at + 2, at + 2 + size), 16));
          at += 2 + size;
          continue;
        }
        if (!Object.hasOwn(ESCAPES, next)) unreadable('an unknown escape');
        out += ESCAPES[next];
        at += 2;
        continue;
      }
      out += char;
      at += 1;
    }
  }

  function literal(multi) {
    const quote = multi ? "'''" : "'";
    at += quote.length;
    if (multi && source[at] === '\n') at += 1;
    const end = source.indexOf(quote, at);
    if (end < 0 || (!multi && source.slice(at, end).includes('\n'))) unreadable('a string is not closed');
    const out = source.slice(at, end);
    at = end + quote.length;
    return out;
  }

  function simpleKey() {
    if (source[at] === '"') return basic(false);
    if (source[at] === "'") return literal(false);
    BARE_KEY.lastIndex = at;
    const found = BARE_KEY.exec(source);
    if (found === null) unreadable(`a key was expected at offset ${at}`);
    at += found[0].length;
    return found[0];
  }

  function dottedKey() {
    const parts = [];
    for (;;) {
      spaces();
      parts.push(simpleKey());
      spaces();
      if (source[at] !== '.') return parts;
      at += 1;
    }
  }

  function value() {
    if (peek(3) === '"""') return basic(true);
    if (peek(3) === "'''") return literal(true);
    if (source[at] === '"') return basic(false);
    if (source[at] === "'") return literal(false);
    if (source[at] === '[') return array();
    if (source[at] === '{') return inline();
    TOKEN.lastIndex = at;
    const found = TOKEN.exec(source);
    if (found === null) unreadable(`a value was expected at offset ${at}`);
    at += found[0].length;
    const token = found[0];
    if (token === 'true') return true;
    if (token === 'false') return false;
    if (/^[+-]?(?:\d[\d_]*)(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?$/.test(token)) return Number(token.replaceAll('_', ''));
    return token;
  }

  function array() {
    at += 1;
    const items = [];
    for (;;) {
      blank();
      if (source[at] === ']') {
        at += 1;
        return items;
      }
      items.push(value());
      blank();
      if (source[at] === ',') at += 1;
      else if (source[at] !== ']') unreadable('an array is not closed');
    }
  }

  function inline() {
    at += 1;
    const out = {};
    spaces();
    if (source[at] === '}') {
      at += 1;
      return out;
    }
    for (;;) {
      const key = dottedKey();
      if (source[at] !== '=') unreadable('= was expected');
      at += 1;
      spaces();
      put(out, key, value());
      spaces();
      if (source[at] === '}') {
        at += 1;
        return out;
      }
      if (source[at] !== ',') unreadable('an inline table is not closed');
      at += 1;
    }
  }

  while (at < source.length) {
    blank();
    if (at >= source.length) break;
    if (source[at] === '[') {
      const many = peek(2) === '[[';
      at += many ? 2 : 1;
      const key = dottedKey();
      if (peek(many ? 2 : 1) !== (many ? ']]' : ']')) unreadable('a table header is not closed');
      at += many ? 2 : 1;
      table = many ? appendTable(root, key) : openTable(root, key);
    } else {
      const key = dottedKey();
      if (source[at] !== '=') unreadable('= was expected');
      at += 1;
      spaces();
      put(table, key, value());
    }
    endOfLine();
  }
  return root;
}

// Walks down a dotted key; an array of tables leads to its last table.
function walk(root, parts) {
  let node = root;
  for (const part of parts) {
    if (!Object.hasOwn(node, part)) node[part] = {};
    node = node[part];
    if (Array.isArray(node)) node = node.at(-1);
    if (!isPlainObject(node)) unreadable(`${parts.join('.')} is a value and a table`);
  }
  return node;
}

const openTable = (root, parts) => walk(root, parts);

function appendTable(root, parts) {
  const parent = walk(root, parts.slice(0, -1));
  const name = parts.at(-1);
  if (!Object.hasOwn(parent, name)) parent[name] = [];
  if (!Array.isArray(parent[name])) unreadable(`${parts.join('.')} is a table and an array of tables`);
  const fresh = {};
  parent[name].push(fresh);
  return fresh;
}

function put(table, parts, item) {
  const parent = walk(table, parts.slice(0, -1));
  const name = parts.at(-1);
  if (Object.hasOwn(parent, name)) unreadable(`${parts.join('.')} is set twice`);
  parent[name] = item;
}

// INI as Python's configparser reads it: [section], key = value or key: value, lines that start with
// white space continue the value before, # and ; start a comment line. Keys in lower case.
export function parseIni(text) {
  const out = {};
  let section = null;
  let key = null;
  for (const raw of text.replace(/^﻿/, '').split(/\r?\n/)) {
    if (/^[ \t]*(?:[#;]|$)/.test(raw)) {
      continue;
    }
    const header = /^\[([^\]]+)\][ \t]*$/.exec(raw);
    if (header !== null) {
      section = header[1].trim();
      if (Object.hasOwn(out, section)) unreadable(`section [${section}] twice`);
      out[section] = {};
      key = null;
      continue;
    }
    if (/^[ \t]/.test(raw) && key !== null) {
      out[section][key] = `${out[section][key]}\n${raw.trim()}`;
      continue;
    }
    const pair = /^([^=:]+?)[ \t]*[=:][ \t]*(.*)$/.exec(raw);
    if (section === null || pair === null) unreadable(`a line outside a section, or no key: ${raw.slice(0, 40)}`);
    key = pair[1].trim().toLowerCase();
    if (Object.hasOwn(out[section], key)) unreadable(`${key} set twice in [${section}]`);
    out[section][key] = pair[2].trim();
  }
  return out;
}
