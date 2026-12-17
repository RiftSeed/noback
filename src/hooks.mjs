// NB-327: Round 16, track Z1. 17 Dec 2026, replay of round 16: a library moved `yarn build` out of
// its `pretest` script into `test:build` (`yarn build && vitest run --config ...`), which `test` runs,
// and stopped on the hook removed. npm and yarn run `pre<name>` before a script and `post<name>` after
// it. A script is read here as the commands it runs in the end: its hooks, then each command of its text
// joined by `&&`, a call of another script of the same file (`npm run <name>`, `yarn <name>`, `pnpm
// <name>`, `bun run <name>`) read the same way. A judged script, or a hook of one, removed or rewritten
// passes with a note when every script it touches runs, in the change, every command it ran at the base
// with the same words, all joined by `&&` so that any failure fails the script. Any other operator, a
// script read through more than a few calls, or a command lost keeps it judged.
const CALL = /^(?:npm[ \t]+run(?:-script)?|yarn(?:[ \t]+run)?|pnpm(?:[ \t]+run)?|bun[ \t]+run)[ \t]+([\w:.-]+)$/;
const MAX_DEPTH = 6;

// The commands a script runs, in order, or null when its text is not a chain of `&&`.
function commandsOf(scripts, name, depth = 0) {
  const text = scripts.get(name);
  if (typeof text !== 'string' || depth > MAX_DEPTH) return null;
  if (/\|\||[;|\n`]|(?<!&)&(?!&)|\$\(/.test(text)) return null;
  const out = [];
  for (const hook of [`pre${name}`, null, `post${name}`]) {
    if (hook !== null) {
      if (!scripts.has(hook)) continue;
      const found = commandsOf(scripts, hook, depth + 1);
      if (found === null) return null;
      out.push(...found);
      continue;
    }
    for (const part of text.split('&&').map((item) => item.trim().replace(/\s+/g, ' '))) {
      if (part === '') return null;
      const call = CALL.exec(part);
      if (call !== null && scripts.has(call[1])) {
        const found = commandsOf(scripts, call[1], depth + 1);
        if (found === null) return null;
        out.push(...found);
      } else {
        out.push(part);
      }
    }
  }
  return out;
}

// Whether every command of `was` is in `now`, counted.
function covers(was, now) {
  const left = [...now];
  for (const command of was) {
    const at = left.indexOf(command);
    if (at < 0) return false;
    left.splice(at, 1);
  }
  return true;
}

const HOOK = /^(?:pre|post)(.+)$/;

// The judged scripts whose change is a move of commands among a script and its hooks: a set of keys
// (`scripts.<name>`) and a note, or null. `was` and `now` map each judged key to its text.
export function hookMoves(was, now) {
  const scripts = (side) => new Map([...side].filter(([key, value]) => key.startsWith('scripts.') && typeof value === 'string').map(([key, value]) => [key.slice('scripts.'.length), value]));
  const [before, after] = [scripts(was), scripts(now)];
  const changed = [...new Set([...before.keys(), ...after.keys()])].filter((name) => before.get(name) !== after.get(name));
  if (changed.length === 0 || !changed.some((name) => before.has(name) && !after.has(name) && HOOK.test(name))) return null;
  for (const name of changed) {
    if (!before.has(name)) continue;
    // A hook removed is read through the script it ran with.
    const owner = after.has(name) ? name : HOOK.exec(name)?.[1];
    if (owner === undefined || !before.has(owner) || !after.has(owner)) return null;
    const [from, to] = [commandsOf(before, owner), commandsOf(after, owner)];
    if (from === null || to === null || !covers(from, to)) return null;
  }
  return { keys: new Set(changed.map((name) => `scripts.${name}`)), note: `${changed.map((name) => `scripts.${name}`).join(', ')}: commands moved between a script and its hooks, every command each script ran still run, joined by &&` };
}
