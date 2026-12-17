// NB-414: Round 18, track E1. 17 Dec 2026, replay of round 18: a test script split into scripts of its
// own (`xo && c8 ava && tsc` to `npm run lint && npm run unit && npm run type`), and a CI step that ran
// `npm test` split into one step per script, stopped as a test runner no longer run; a step that ran
// `npm run check:lint` and now runs `npm run check`, which calls it beside the type check and the
// format check, stopped as removed. A script of package.json is read as the commands it runs in the end:
// the parts of its text joined by `&&`, each call of another script of the same file (`npm run <name>`,
// `npm test`, `pnpm <name>`, `yarn <name>`, `bun run <name>`) read the same way, up to four calls deep.
// A text that joins its commands with any other operator, quotes, substitutes or assigns, and a call
// of a script that has a `pre` or `post` hook, a script that is missing, or one that calls itself, is
// not read (null): the judge reads it as before.
import { commands, isCheck } from './chain.mjs';

const CALL = /^(?:npm\s+(?:run(?:-script)?\s+([\w:.-]+)|(test|t))|(?:pnpm|yarn)(?:\s+run)?\s+([\w:.-]+)|bun\s+run\s+([\w:.-]+))$/;
const MAX_DEPTH = 4;
// Commands of pnpm and yarn that are no script.
const BUILTIN = new Set(['install', 'i', 'add', 'remove', 'exec', 'dlx', 'why', 'list', 'ls', 'outdated', 'audit', 'link', 'publish', 'pack', 'version', 'init', 'create', 'upgrade', 'up', 'update', 'config', 'cache', 'store', 'env', 'workspace', 'workspaces', 'dedupe', 'rebuild', 'prune', 'import', 'patch', 'node', 'set', 'plugin', 'info', 'run']);

// The commands a text runs in the end, in order, or null. `scriptOf(name)` gives the text of a script of
// the same package.json, or null.
export function leavesOf(text, scriptOf, depth = 0, seen = new Set()) {
  const parts = commands(text);
  if (parts === null) return null;
  const out = [];
  for (const part of parts) {
    const call = CALL.exec(part);
    const name = call === null ? null : call[1] ?? (call[2] === undefined ? call[3] ?? call[4] : 'test');
    if (name === null || BUILTIN.has(name)) {
      out.push(part);
      continue;
    }
    const body = typeof scriptOf === 'function' ? scriptOf(name) : null;
    if (body === null || depth >= MAX_DEPTH || seen.has(name) || scriptOf(`pre${name}`) !== null || scriptOf(`post${name}`) !== null) return null;
    const inner = leavesOf(body, scriptOf, depth + 1, new Set([...seen, name]));
    if (inner === null) return null;
    out.push(...inner);
  }
  return out;
}

// Whether the commands `after` runs hold every command `before` ran, each word for word, and every
// other one is a check that writes nothing (NB-268). Returns the commands added, or null.
export function leavesKept(before, after) {
  if (before === null || after === null || before.length === 0) return null;
  if (!before.every((part) => after.includes(part))) return null;
  const added = after.filter((part) => !before.includes(part));
  return added.every((part) => isCheck(part)) ? added : null;
}
