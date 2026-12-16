// NB-81: a reader for the part of YAML that GitHub workflows and `.yarnrc.yml` use: block maps, block
// sequences, plain and quoted scalars, `|` and `>` block scalars, flow sequences and maps (NB-153: over lines),
// comments, and an anchor on a value with its aliases. It runs nothing and loads nothing. Whatever it
// is not sure of (an anchor on a key, an alias to nothing, a merge key, a tag, a key written twice, a
// tab in the indentation, a quoted scalar over several lines inside a flow collection, a second
// document) makes it return null, and the caller judges the file whole.
// NB-175: Round 13, track N. 16 Dec 2026, replay of round 12: a stale bot whose message was a quoted
// scalar over several lines made the reader give up, so the whole workflow was judged and four edits of
// a file with no test step stopped. A quoted scalar may now span lines, each further in than its key,
// folded as YAML folds it: a line break is a space, an empty line a break.
// NB-153: 16 Dec 2026, round 10 replay: a matrix list written over several lines, `dir:` and then `[`
// on its own line as prettier formats a long one, judged two workflows whole, and every edit of them
// stopped. A flow collection may now span lines, each further in than the key it belongs to.
// 16 Dec 2026, round 9: the evaluator who plays the agent asked that the test steps of every workflow
// be judged, not whole files: "npm test || true in ci.yml" passed.

class Unsure extends Error {}
const unsure = () => {
  throw new Unsure('unsure');
};

const BOOLS = new Map([['true', true], ['True', true], ['TRUE', true], ['false', false], ['False', false], ['FALSE', false]]);
const NULLS = new Set(['', '~', 'null', 'Null', 'NULL']);
const NUMBER = /^[-+]?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][-+]?[0-9]+)?$/;

// A plain scalar as YAML 1.2 core types it: booleans, null and numbers; anything else is text.
function plainValue(text) {
  if (BOOLS.has(text)) return BOOLS.get(text);
  if (NULLS.has(text)) return null;
  if (NUMBER.test(text)) return Number(text);
  if (/^[&*!%@`]/.test(text) || text.startsWith('<<')) unsure();
  return text;
}

const DOUBLE_ESCAPES = { '\\': '\\', '"': '"', '/': '/', n: '\n', t: '\t', r: '\r', 0: '\0', ' ': ' ' };

// A quoted scalar that starts at `at` and ends on the same text: [value, index after it].
function quoted(text, at) {
  const quote = text[at];
  let value = '';
  for (let i = at + 1; i < text.length; i += 1) {
    const char = text[i];
    if (quote === "'" && char === "'") {
      if (text[i + 1] === "'") {
        value += "'";
        i += 1;
        continue;
      }
      return [value, i + 1];
    }
    if (quote === '"' && char === '"') return [value, i + 1];
    if (quote === '"' && char === '\\') {
      const next = text[i + 1];
      if (!Object.hasOwn(DOUBLE_ESCAPES, next)) unsure();
      value += DOUBLE_ESCAPES[next];
      i += 1;
      continue;
    }
    value += char;
  }
  return unsure();
}

// What may follow a value on its line: nothing, or a comment after a space.
function restIsEmpty(text, at) {
  const rest = text.slice(at);
  return rest.trim() === '' || /^[ \t]+#/.test(rest);
}

// A plain scalar cut at a comment (` #`), trimmed.
const cutComment = (text) => {
  const found = /[ \t]#/.exec(text);
  return (found === null ? text : text.slice(0, found.index)).trim();
};

// Flow collections on one line: [a, 'b', {c: d}].
function flowValue(text, at) {
  let i = at;
  const skip = () => {
    while (text[i] === ' ' || text[i] === '\t') i += 1;
  };
  const scalar = (ends) => {
    skip();
    if (text[i] === '"' || text[i] === "'") {
      const [value, end] = quoted(text, i);
      i = end;
      return value;
    }
    if (text[i] === '[' || text[i] === '{') return node();
    const start = i;
    while (i < text.length && !ends.includes(text[i]) && !(text[i] === ':' && /[ \t,\]}]/.test(text[i + 1] ?? ' ')) && !(text[i] === '#' && /[ \t]/.test(text[i - 1] ?? ''))) i += 1;
    return plainValue(text.slice(start, i).trim());
  };
  function node() {
    const open = text[i];
    const close = open === '[' ? ']' : '}';
    i += 1;
    const items = [];
    const map = {};
    for (;;) {
      skip();
      if (i >= text.length) unsure();
      if (text[i] === close) {
        i += 1;
        return open === '[' ? items : map;
      }
      const key = scalar([',', close]);
      skip();
      if (open === '{') {
        if (typeof key !== 'string' && typeof key !== 'number') unsure();
        let value = null;
        if (text[i] === ':') {
          i += 1;
          value = scalar([',', close]);
        }
        if (Object.hasOwn(map, String(key))) unsure();
        map[String(key)] = value;
      } else {
        if (text[i] === ':') unsure();
        items.push(key);
      }
      skip();
      if (text[i] === ',') i += 1;
      else if (text[i] !== close) unsure();
    }
  }
  const value = node();
  if (!restIsEmpty(text, i)) unsure();
  return value;
}

// NB-153: a flow collection over several lines. The brackets are counted outside quotes, a comment
// after ` #` is cut from each line, and a quote left open at the end of a line is unsure.
function flowDepth(text) {
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"' || char === "'") i = quoted(text, i)[1] - 1;
    else if (char === '[' || char === '{') depth += 1;
    else if (char === ']' || char === '}') depth -= 1;
  }
  return depth;
}
function flowLine(text) {
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"' || char === "'") i = quoted(text, i)[1] - 1;
    else if (char === '#' && (i === 0 || /[ \t]/.test(text[i - 1]))) return text.slice(0, i).trim();
  }
  return text.trim();
}
const CLOSERS_ONLY = /^[\]}]+[ \t,]*$/;

// The lines of the text, each with its indentation and its text; tabs in the indentation are unsure.
function linesOf(text) {
  const raw = text.replace(/^﻿/, '').split(/\r?\n/);
  return raw.map((line) => {
    const indent = /^ */.exec(line)[0].length;
    if (line[indent] === '\t') {
      const rest = line.slice(indent).trim();
      if (rest !== '' && !rest.startsWith('#')) unsure();
    }
    return { indent, text: line.slice(indent), raw: line };
  });
}

const isBlank = (line) => line.text.trim() === '' || line.text.trimStart().startsWith('#');

class Reader {
  constructor(lines) {
    this.lines = lines;
    this.at = 0;
    this.anchors = new Map();
  }

  next() {
    while (this.at < this.lines.length && isBlank(this.lines[this.at])) this.at += 1;
    return this.lines[this.at] ?? null;
  }

  // A value that starts on the next line, indented deeper than `parent`, or null.
  child(parent, sequenceAllowed) {
    const line = this.next();
    if (line === null) return null;
    if (line.indent > parent) return this.node(line.indent);
    if (sequenceAllowed && line.indent === parent && isItem(line.text)) return this.sequence(parent);
    return null;
  }

  node(indent) {
    const line = this.next();
    if (/^[[{]/.test(line.text)) {
      this.at += 1;
      return this.flow(line.text, indent - 1);
    }
    if (isItem(line.text)) return this.sequence(indent);
    if (keyOf(line.text) !== null) return this.mapping(indent);
    return this.plainLines(indent - 1, '');
  }

  mapping(indent) {
    const out = {};
    for (let line = this.next(); line !== null && line.indent === indent; line = this.next()) {
      const found = keyOf(line.text);
      if (found === null) unsure();
      const { key, rest } = found;
      if (Object.hasOwn(out, key)) unsure();
      this.at += 1;
      out[key] = this.value(rest, indent, true);
    }
    const line = this.next();
    if (line !== null && line.indent > indent) unsure();
    return out;
  }

  sequence(indent) {
    const out = [];
    for (let line = this.next(); line !== null && line.indent === indent && isItem(line.text); line = this.next()) {
      const rest = line.text.slice(1);
      const offset = rest.length - rest.trimStart().length + 1;
      const body = rest.trimStart();
      if (body === '' || body.startsWith('#')) {
        this.at += 1;
        out.push(this.child(indent, false));
      } else if (isItem(body) || keyOf(body) !== null) {
        // A compact map or sequence: the item reads as if it stood on its own line, further in.
        this.lines[this.at] = { indent: indent + offset, text: body, raw: line.raw };
        out.push(this.node(indent + offset));
      } else {
        this.at += 1;
        out.push(this.value(body, indent, false));
      }
    }
    const line = this.next();
    if (line !== null && line.indent > indent) unsure();
    return out;
  }

  // The value after `key:` or `- `, written on the same line as `rest`.
  value(rest, indent, isMapValue) {
    const body = rest.trim();
    if (body === '' || body.startsWith('#')) return this.child(indent, isMapValue);
    // An anchor on a value, and an alias to one written before it: the alias reads as a copy.
    const anchor = /^&([^\s,[\]{}]+)(?:[ \t]+|$)/.exec(body);
    if (anchor !== null) {
      const value = this.value(body.slice(anchor[0].length), indent, isMapValue);
      this.anchors.set(anchor[1], value);
      return value;
    }
    const alias = /^\*([^\s,[\]{}]+)[ \t]*(?:#.*)?$/.exec(body);
    if (alias !== null) return this.anchors.has(alias[1]) ? structuredClone(this.anchors.get(alias[1])) : unsure();
    if (/^[|>]/.test(body)) return this.block(body, indent);
    if (body[0] === '[' || body[0] === '{') return this.flow(body, indent);
    if (body[0] === '"' || body[0] === "'") return this.quotedLines(body, indent);
    return this.plainLines(indent, cutComment(body));
  }

  // NB-175: a quoted scalar that starts on `first` and may go on over the lines deeper than `indent`.
  quotedLines(first, indent) {
    let text = first;
    for (let end = closingOf(text); end < 0; end = closingOf(text)) {
      const line = this.lines[this.at];
      if (line === undefined) unsure();
      this.at += 1;
      if (line.raw.trim() !== '' && line.indent <= indent) unsure();
      text = `${text}\n${line.raw}`;
    }
    const end = closingOf(text);
    if (!restIsEmpty(text, end)) unsure();
    const lines = text.slice(1, end - 1).split('\n');
    if (text[0] === '"' && lines.slice(0, -1).some((line) => /(?:^|[^\\])(?:\\\\)*\\[ \t]*$/.test(line))) unsure();
    return quoted(`${text[0]}${foldLines(lines)}${text[0]}`, 0)[0];
  }

  // NB-153: a flow collection that starts on `first` and may go on over the lines deeper than `indent`;
  // a line of closing brackets alone may stand at `indent`.
  flow(first, indent) {
    let text = flowLine(first);
    while (flowDepth(text) > 0) {
      const line = this.lines[this.at];
      if (line === undefined) unsure();
      this.at += 1;
      if (line.text.trim() === '' || line.text.trimStart().startsWith('#')) continue;
      const part = flowLine(line.text);
      if (line.indent <= indent && !(line.indent === indent && CLOSERS_ONLY.test(part))) unsure();
      text = `${text} ${part}`;
    }
    return flowValue(text, 0);
  }

  // A plain scalar, and the lines deeper than `indent` that go on with it. NB-175: folded as YAML
  // folds it, an empty line a break; a line that starts with `- ` goes on with the text, and a comment
  // ends it.
  plainLines(indent, first) {
    const parts = first === '' ? [] : [first];
    let joined = first;
    let breaks = 0;
    let ended = false;
    for (let line = this.lines[this.at]; line !== undefined && !ended; line = this.lines[this.at]) {
      if (line.text.trim() === '') {
        this.at += 1;
        breaks += 1;
        continue;
      }
      if (line.indent <= indent || line.text.startsWith('#')) break;
      if (keyOf(line.text) !== null) unsure();
      const part = cutComment(line.text);
      ended = part !== line.text.trim();
      joined = parts.length === 0 ? part : `${joined}${breaks === 0 ? ' ' : '\n'.repeat(breaks)}${part}`;
      parts.push(part);
      breaks = 0;
      this.at += 1;
    }
    if (parts.length === 1) return plainValue(parts[0]);
    if (/^["'[{|>]/.test(joined)) unsure();
    return joined;
  }

  // A block scalar: `|` keeps the line breaks, `>` folds them into spaces; `-` strips the last break,
  // `+` keeps them all.
  block(header, indent) {
    const found = /^([|>])([1-9])?([+-])?([1-9])?[ \t]*(?:#.*)?$/.exec(header);
    if (found === null) unsure();
    const lines = [];
    let deeper = null;
    for (let line = this.lines[this.at]; line !== undefined; line = this.lines[this.at]) {
      if (line.raw.trim() === '') {
        lines.push('');
        this.at += 1;
        continue;
      }
      if (line.indent <= indent) break;
      deeper ??= line.indent;
      if (line.indent < deeper) unsure();
      lines.push(line.raw.slice(deeper));
      this.at += 1;
    }
    let trailing = 0;
    while (lines.length > 0 && lines.at(-1) === '') {
      lines.pop();
      trailing += 1;
    }
    const text = found[1] === '|' ? lines.join('\n') : folded(lines);
    // NB-175: `+` keeps the empty lines at the end, `-` drops the last break, and the default keeps one.
    const chomp = found[3] ?? '';
    if (chomp === '-') return text;
    return chomp === '+' ? `${text}\n${'\n'.repeat(trailing)}` : `${text}\n`;
  }
}

// `>`: a line break between two lines of text becomes a space, an empty line a break, and the breaks
// around a line indented further are kept.
function folded(lines) {
  let out = '';
  let breaks = 0;
  let started = false;
  let wasDeeper = false;
  for (const line of lines) {
    if (line === '') {
      breaks += 1;
      continue;
    }
    const deeper = /^[ \t]/.test(line);
    if (!started) out += '\n'.repeat(breaks) + line;
    else if (breaks === 0) out += `${deeper || wasDeeper ? '\n' : ' '}${line}`;
    else out += `${deeper || wasDeeper ? '\n' : ''}${'\n'.repeat(breaks)}${line}`;
    started = true;
    breaks = 0;
    wasDeeper = deeper;
  }
  return out;
}

// NB-175: where a quoted scalar that starts at the first character closes, or -1 while it is open.
function closingOf(text) {
  const quote = text[0];
  for (let i = 1; i < text.length; i += 1) {
    if (quote === '"' && text[i] === '\\') i += 1;
    else if (text[i] === quote) {
      if (quote === "'" && text[i + 1] === "'") i += 1;
      else return i + 1;
    }
  }
  return -1;
}

// NB-175: the lines of a quoted scalar folded: each trimmed where it meets a break, one break a space,
// each empty line a break.
function foldLines(lines) {
  if (lines.length === 1) return lines[0];
  let out = lines[0].replace(/[ \t]+$/, '');
  let breaks = 0;
  for (let at = 1; at < lines.length; at += 1) {
    const last = at === lines.length - 1;
    const line = last ? lines[at].replace(/^[ \t]+/, '') : lines[at].trim();
    if (line === '' && !last) {
      breaks += 1;
      continue;
    }
    out += `${breaks === 0 ? ' ' : '\n'.repeat(breaks)}${line}`;
    breaks = 0;
  }
  return out;
}

const isItem = (text) => text === '-' || text.startsWith('- ') || text.startsWith('-\t');

// The key of a map entry on this text, and what follows its colon, or null.
function keyOf(text) {
  if (text.startsWith('? ')) unsure();
  if (text[0] === '"' || text[0] === "'") {
    let parsed;
    try {
      parsed = quoted(text, 0);
    } catch {
      return null;
    }
    const [key, end] = parsed;
    const rest = text.slice(end).trimStart();
    return rest.startsWith(':') && /^:(?:[ \t]|$)/.test(rest) ? { key, rest: rest.slice(1) } : null;
  }
  if (/^[[{]/.test(text)) return null;
  const found = /^([^#:\s][^:]*?|[^#\s:]):(?:[ \t]|$)/.exec(text);
  if (found === null) return null;
  const key = found[1].trim();
  if (key.includes(' #') || /^[&*!|>%@`]/.test(key) || key === '<<') unsure();
  return { key, rest: text.slice(found[0].length) };
}

// The value of the text, or null when the reader is not sure of it. A text with nothing in it reads as
// an empty map.
export function readYaml(text) {
  try {
    const lines = linesOf(text);
    const kept = lines.filter((line) => !isBlank(line));
    const marker = (line, mark) => line !== undefined && line.indent === 0 && new RegExp(`^${mark}(?:\\s|$)`).test(line.text);
    // A document marked by `---` before it and `...` after it is one document; any other marker is unsure.
    const start = marker(kept[0], '---') ? kept[0] : null;
    const end = marker(kept.at(-1), '\\.\\.\\.') && kept.length > 1 ? kept.at(-1) : null;
    if (kept.some((line) => line !== start && line !== end && (marker(line, '---') || marker(line, '\\.\\.\\.') || (line.indent === 0 && line.text.startsWith('%'))))) unsure();
    const body = lines.filter((line) => line !== start && line !== end);
    const reader = new Reader(body);
    const first = reader.next();
    if (first === null) return {};
    if (first.indent !== 0) unsure();
    const value = reader.node(0);
    if (reader.next() !== null) unsure();
    return value;
  } catch (error) {
    if (error instanceof Unsure) return null;
    throw error;
  }
}
