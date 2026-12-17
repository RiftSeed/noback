// NB-436: Round 18, track E2. 17 Dec 2026, replay of round 18: a date library added type annotations with
// `@overload` stubs whose body is `...  # pragma: no cover`, and each change took a record on cover-pragmas,
// though Python never runs the body of an overload stub: `typing.overload` puts a function in its place that
// only raises. The same change marked imports under `if sys.version_info < (3, 8):`, a branch the versions the
// project supports take or not by its declared floor. On `cover-pragmas`, a pragma a Python file gained passes
// with a note when the line it stands on never runs:
//   - the whole body of a function decorated with `overload` (imported from `typing` or `typing_extensions`, or
//     read as `typing.overload` or through a module bound to one of them), that body being `...` or `pass`
//     alone, on the line of the `def` or under it;
//   - a line of a branch that no Python of the declared support takes, at the base and in the change (NB-390,
//     the highest floor of requires-python, python_requires and the classifiers): under
//     `if sys.version_info < (X, Y):` with the floor at X.Y or above, or under the `else:` of
//     `if sys.version_info >= (X, Y):` with the floor at X.Y or above.
// A pragma on a stub with any other line, on an overload of another module, on a branch some supported Python
// takes, or where no floor is declared, counts as before.
import { bodyEnd, logicalEnd } from './rows.mjs';

const DEF = /^([ \t]*)(?:async[ \t]+)?def\b/;
const BODY_ONLY = /^[ \t]*(?:\.\.\.|pass)[ \t]*(?:#[^\n]*)?\r?$/;
const ONE_LINE_STUB = /\)[ \t]*(?:->[^:\n]*)?:[ \t]*(?:\.\.\.|pass)[ \t]*(?:#[^\n]*)?\r?$/;
const indentOf = (line) => line.length - line.trimStart().length;
const isBlank = (line) => line.trim() === '' || line.trimStart().startsWith('#');

// The names an overload is read through in `text`: `overload` itself where it is imported from typing or
// typing_extensions, and `<module>.overload` for each name bound to one of those modules.
function overloadNames(text) {
  const names = new Set();
  for (const match of text.matchAll(/^[ \t]*from[ \t]+(?:typing|typing_extensions)[ \t]+import[ \t]+([^\n#]+)/gm)) {
    const listed = match[1].replace(/[()\\]/g, ' ').split(',').map((item) => item.trim());
    for (const item of listed) {
      const bound = /^overload(?:[ \t]+as[ \t]+([A-Za-z_]\w*))?$/.exec(item);
      if (bound !== null) names.add(bound[1] ?? 'overload');
    }
  }
  for (const match of text.matchAll(/^[ \t]*import[ \t]+(typing|typing_extensions)(?:[ \t]+as[ \t]+([A-Za-z_]\w*))?[ \t]*(?:#[^\n]*)?$/gm)) names.add(`${match[2] ?? match[1]}.overload`);
  return names;
}

const lineStarts = (text) => {
  const starts = [0];
  for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) starts.push(at + 1);
  return starts;
};

// The def whose header holds line `number` (1-based) or whose body does, as its line and its last body line.
function enclosingDef(text, lines, starts, number) {
  const indent = indentOf(lines[number - 1]);
  for (let at = number; at >= 1 && number - at < 40; at -= 1) {
    const found = DEF.exec(lines[at - 1]);
    if (found === null) continue;
    if (at !== number && found[1].length >= indent && !ONE_LINE_STUB.test(lines[number - 1])) continue;
    const header = logicalEnd(text, starts[at - 1]);
    if (header === -1) return null;
    const headerLine = text.slice(0, header).split('\n').length;
    const end = bodyEnd(text, header, found[1].length);
    const last = text.slice(0, end).split('\n').length;
    return { line: at, indent: found[1].length, headerLine, last };
  }
  return null;
}

// Whether the pragma on line `number` marks the body of an overload stub.
function onOverloadStub(text, lines, starts, number, names) {
  const def = enclosingDef(text, lines, starts, number);
  if (def === null) return false;
  if (number === def.headerLine) {
    if (!ONE_LINE_STUB.test(lines[number - 1]) || def.last !== def.headerLine) return false;
  } else {
    const body = lines.slice(def.headerLine, def.last).filter((line) => !isBlank(line));
    if (body.length !== 1 || !BODY_ONLY.test(lines[number - 1]) || def.last < number) return false;
  }
  for (let at = def.line - 1; at >= 1; at -= 1) {
    const line = lines[at - 1];
    if (indentOf(line) !== def.indent || !line.trimStart().startsWith('@')) break;
    const decorator = /^[ \t]*@([\w.]+)[ \t]*(?:#[^\n]*)?\r?$/.exec(line)?.[1];
    if (decorator !== undefined && names.has(decorator)) return true;
  }
  return false;
}

const VERSION = /^([ \t]*)(?:el)?if[ \t]+sys\.version_info[ \t]*(<|>=)[ \t]*\([ \t]*(\d+)[ \t]*,[ \t]*(\d+)[ \t]*(?:,[^)]*)?\)[ \t]*:/;
const ELSE = /^([ \t]*)else[ \t]*:/;
const atLeast = (floor, major, minor) => floor !== null && (floor[0] > major || (floor[0] === major && (floor[1] ?? 0) >= minor));

// Whether line `number` stands in a branch no Python of `floor` and up takes: its own `if` or `else:` line, or
// a line inside that branch.
function inDeadBranch(lines, number, floor) {
  const own = lines[number - 1];
  for (let at = number; at >= 1 && number - at < 400; at -= 1) {
    const line = lines[at - 1];
    if (isBlank(line)) continue;
    if (at !== number && indentOf(line) >= indentOf(own)) continue;
    const version = VERSION.exec(line);
    if (version !== null && version[2] === '<') return atLeast(floor, Number(version[3]), Number(version[4]));
    const other = ELSE.exec(line);
    if (other !== null) {
      for (let back = at - 1; back >= 1; back -= 1) {
        const above = lines[back - 1];
        if (isBlank(above) || indentOf(above) > other[1].length) continue;
        const opened = VERSION.exec(above);
        return opened !== null && opened[1].length === other[1].length && opened[2] === '>=' && atLeast(floor, Number(opened[3]), Number(opened[4]));
      }
      return false;
    }
    if (at !== number) return false;
  }
  return false;
}

// For each line number of `numbers` in `text`, the kind of code that never runs it stands in, or null.
export function neverRuns(text, numbers, floor) {
  const lines = text.split('\n');
  const starts = lineStarts(text);
  const names = overloadNames(text);
  return numbers.map((number) => {
    if (names.size > 0 && onOverloadStub(text, lines, starts, number, names)) return 'overload';
    if (inDeadBranch(lines, number, floor)) return 'version';
    return null;
  });
}
