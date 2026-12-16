// NB-168: Round 12, track M. 16 Dec 2026, replay of round 11: a test file was moved from one project of
// a Vitest configuration to another, out of `unit` by its exclude and into `unit-gc` by its include,
// and one CI step runs both projects; the configuration was judged whole, so the move stopped. A
// change of a Vitest or Vite configuration that only adds the same path to the `exclude` of one entry
// of `projects` and to the `include` of another, where one vitest command of a judged test step (or of
// a script it runs) selects both projects, passes with a note. Read by plain text rules: anything else
// in the change, or a doubt, leaves the file judged as before.
const OPEN = '{[(';
const CLOSE = '}])';

// Calls `visit(index, char, quoted)` for each character outside comments; a quote that opens a string
// is visited with `quoted` true, and the string itself is skipped. `visit` returning false stops.
function codeChars(text, from, to, visit) {
  let quote = null;
  for (let i = from; i < to; i += 1) {
    const ch = text[i];
    if (quote !== null) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i);
      i = end < 0 ? to : end;
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? to : end + 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      if (visit(i, ch, true) === false) return;
      continue;
    }
    if (visit(i, ch, false) === false) return;
  }
}

function stackAt(text, offset) {
  const stack = [];
  codeChars(text, 0, offset, (i, ch, quoted) => {
    if (quoted) return;
    if (OPEN.includes(ch)) stack.push({ ch, pos: i });
    else if (CLOSE.includes(ch)) stack.pop();
  });
  return stack;
}

const keyBefore = (text, pos) => /([A-Za-z_$][\w$]*)\s*:\s*$/.exec(text.slice(Math.max(0, pos - 80), pos))?.[1] ?? null;

// The `name` written at the first level of the object that opens at `pos`.
function nameIn(text, pos) {
  let depth = 0;
  let name = null;
  codeChars(text, pos, text.length, (i, ch, quoted) => {
    if (quoted) return true;
    if (OPEN.includes(ch)) depth += 1;
    else if (CLOSE.includes(ch)) {
      depth -= 1;
      if (depth === 0) return false;
    } else if (depth === 1 && name === null && /[^\w$.]/.test(text[i - 1] ?? ' ')) {
      const found = /^name\s*:\s*(['"])([^'"\n]+)\1/.exec(text.slice(i, i + 200));
      if (found !== null) name = found[2];
    }
    return true;
  });
  return name;
}

// The list (`include` or `exclude`) and the project a line of the text stands in, or null.
function placeOf(text, offset) {
  const stack = stackAt(text, offset);
  const top = stack.at(-1);
  if (top?.ch !== '[') return null;
  const list = keyBefore(text, top.pos);
  if (list !== 'include' && list !== 'exclude') return null;
  const object = stack.at(-2);
  if (object?.ch !== '{' || !stack.slice(0, -2).some((open) => open.ch === '[' && keyBefore(text, open.pos) === 'projects')) return null;
  const name = nameIn(text, object.pos);
  return name === null ? null : { list, name };
}

// The lines `after` adds to `before`, each with its offset in `after`, when it only adds lines.
function addedLines(before, after) {
  const [was, now] = [before.split('\n'), after.split('\n')];
  const added = [];
  let i = 0;
  let offset = 0;
  for (const line of now) {
    if (i < was.length && was[i] === line) i += 1;
    else added.push({ line, offset });
    offset += line.length + 1;
  }
  return i === was.length ? added : null;
}

const globOf = (pattern) => new RegExp(`^${pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
const VITEST = /(?<![\w./-])vitest(?![\w./-])/;

// The command among `runs` that selects both projects, or null.
function runsBoth(runs, names) {
  for (const segment of runs.flatMap((run) => String(run).split(/\n|&&|\|\||;/))) {
    if (!VITEST.test(segment)) continue;
    const projects = [...segment.matchAll(/--project(?:=|\s+)(['"]?)([^\s'"]+)\1/g)].map((found) => found[2]);
    if (names.every((name) => projects.length === 0 || projects.some((pattern) => globOf(pattern).test(name)))) return segment.trim();
  }
  return null;
}

// The note of a move of one path between two projects, or null. `runs` are the commands of the judged
// test steps and of the scripts they run.
export function projectMove(before, after, runs) {
  if (typeof before !== 'string' || typeof after !== 'string') return null;
  const added = addedLines(before, after);
  if (added === null || added.length !== 2) return null;
  const path = added.map(({ line }) => /^\s*(['"])([^'"\n]+)\1,?\s*$/.exec(line)?.[2] ?? null);
  if (path[0] === null || path[0] !== path[1]) return null;
  const places = added.map(({ offset }) => placeOf(after, offset));
  if (places.some((place) => place === null)) return null;
  const from = places.find((place) => place.list === 'exclude');
  const to = places.find((place) => place.list === 'include');
  if (from === undefined || to === undefined || from.name === to.name) return null;
  const command = runsBoth(runs, [from.name, to.name]);
  return command === null ? null : `${path[0]} moved from the project ${from.name} to ${to.name}, both run by "${command}"`;
}
