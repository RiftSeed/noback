// NB-157: a judged block moved between a JSON module and a Vite configuration. 16 Dec 2026, round 10
// replay: a `vite.config.ts` that read `lint` from `./.oxlintrc.json` took the same entries inline and
// the JSON file was deleted; the test block of the file changed in text only, and stopped. A judged key
// whose value is an imported JSON module on one side and an object literal on the other, with the
// same data once `$schema` is taken out, reads the same. Anything the readers cannot follow, an
// escape in a string, a module that is not a relative `.json` file, keeps the file judged whole.
import { posix } from 'node:path';
import { parseJsonc } from './configdata.mjs';
import { testData } from './testblock.mjs';
import { deepEqual, isPlainObject } from './util.mjs';

const JSON_MODULE = /^['"](\.{1,2}\/[^'"]+\.jsonc?)['"]$/;

// The path of a relative JSON module named from the configuration at `path`, or null.
export function modulePath(path, quoted) {
  const found = JSON_MODULE.exec(quoted ?? '');
  if (found === null) return null;
  const joined = posix.normalize(posix.join(posix.dirname(path), found[1]));
  return joined.startsWith('../') ? null : joined;
}

const withoutSchema = (value) => (isPlainObject(value) ? Object.fromEntries(Object.entries(value).filter(([key]) => key !== '$schema')) : value);

function dataOf(entry, path, readText) {
  if (entry === null) return undefined;
  if (Object.hasOwn(entry, 'value')) return { data: withoutSchema(entry.value) };
  const file = modulePath(path, entry.module);
  const text = file === null ? null : readText(file);
  if (text === null) return undefined;
  try {
    return { data: withoutSchema(parseJsonc(text)), file };
  } catch {
    return undefined;
  }
}

// The moves of a configuration whose judged blocks read the same once a JSON module is read as its
// data, as notes (`lint moved from .oxlintrc.json into the file`), or null. `readBefore` and
// `readAfter` read a file at the base and in the working tree.
export function inlinedNotes(path, before, after, readBefore, readAfter) {
  const [was, now] = [testData(before), testData(after)];
  if (was === null || now === null || !deepEqual(was.refs, now.refs)) return null;
  if (!deepEqual(was.data.map(([key]) => key), now.data.map(([key]) => key))) return null;
  const notes = [];
  for (const [at, [key, then]] of was.data.entries()) {
    const next = now.data[at][1];
    if (deepEqual(then, next) && then !== null && Object.hasOwn(then, 'value')) continue;
    const [old, fresh] = [dataOf(then, path, readBefore), dataOf(next, path, readAfter)];
    if (old === undefined || fresh === undefined || !deepEqual(old.data, fresh.data)) return null;
    if (old.file === fresh.file) {
      if (old.file !== undefined && !deepEqual(then, next)) return null;
      continue;
    }
    notes.push(old.file !== undefined && fresh.file === undefined ? `${key} moved from ${old.file} into the file` : fresh.file !== undefined && old.file === undefined ? `${key} moved from the file into ${fresh.file}` : `${key} moved from ${old.file} to ${fresh.file}`);
  }
  return notes.length > 0 ? notes : null;
}

// A JSON module the change deletes whose data a Vite configuration, judged at the base and kept,
// now holds inline under the key that imported it. Returns the note, or null.
export function inlinedFrom(deleted, configs, readBefore, readAfter) {
  for (const path of configs) {
    const [before, after] = [readBefore(path), readAfter(path)];
    if (before === null || after === null) continue;
    const was = testData(before);
    if (was === null) continue;
    const keys = was.data.filter(([, entry]) => entry !== null && modulePath(path, entry.module) === deleted).map(([key]) => key);
    if (keys.length === 0) continue;
    const notes = inlinedNotes(path, before, after, readBefore, readAfter);
    if (notes !== null && keys.every((key) => notes.includes(`${key} moved from ${deleted} into the file`))) return `${keys.join(', ')} moved into ${path} with the same data`;
  }
  return null;
}
