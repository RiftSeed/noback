// NB-268: Round 15, track U. 16 Dec 2026, replay of round 15: a test script gained a type check before
// its test runner (`xo && npm run build && ava` to `xo && npm run build && tsc --project
// tsconfig.test.json && ava`), and the `&&` added around the test command stopped as a loosening. A
// script made only of commands joined by `&&` runs each one only when the one before passed, and fails
// when any fails. When the change keeps every command of the base, in the same order and with the same
// words, and only inserts commands that check without writing (a type checker, a linter without its
// fix option, a formatter in check mode, a test runner), the script fails in every case it failed
// before, and more: it is stricter. Any other operator (`||`, `;`, `|`, `&`), a redirection, a
// substitution, an assignment, a `cd`, a command not on the list, or a fix or write option, leaves the
// script judged as before. What `tsc` emits where its configuration lets it is not read.
const CHECKS = /^(?:npx\s+|pnpm\s+(?:exec\s+)?|yarn\s+|bunx\s+)?(?:tsc|vue-tsc|tsd|tstyche|eslint|xo|oxlint|biome\s+(?:check|lint|ci)|prettier\s+(?:--check|-c)\b|ruff\s+check|ruff\s+format\s+--check|mypy|pyright|flake8|pylint|publint|attw|vitest|jest|ava|mocha|tap|node\s+--test|pytest)(?:\s|$)/;
const WRITES = /(?:^|\s)(?:--fix(?:-dry-run)?|--write|-w|--apply|--apply-unsafe|--unsafe|--build|-b|--watch|--update-snapshot|-u)(?=\s|=|$)/;
const UNSAFE = /[|;&<>`$()\\'"]|^\s*\w+=|(?:^|\s)cd(?:\s|$)/;

export const commands = (script) => {
  if (typeof script !== 'string' || /\n/.test(script.trim())) return null;
  const parts = script.split('&&').map((part) => part.trim().replace(/\s+/g, ' '));
  return parts.some((part) => part === '' || UNSAFE.test(part)) ? null : parts;
};

// NB-372: Round 17, track A1. 17 Dec 2026, replay of round 17: a test script gained `&& pnpm
// test:memory`, a call of a new script that runs Vitest on a new suite, and stopped. A call of another
// script of the same package.json (`pnpm <name>`, `pnpm run <name>`, `npm run <name>`, `yarn <name>`,
// `yarn run <name>`, `bun run <name>`) counts as a check when that script, read in the change, is made
// only of such checks joined by `&&` (up to four calls deep) and no `pre<name>` or `post<name>` hook
// stands beside it.
const CALL = /^(?:pnpm(?:\s+run)?|npm\s+run|yarn(?:\s+run)?|bun\s+run)\s+([\w:.-]+)$/;
const MAX_CALLS = 4;
export function isCheck(part, scriptOf, depth = 0) {
  if (CHECKS.test(part) && !WRITES.test(part)) return true;
  const call = typeof scriptOf === 'function' && depth < MAX_CALLS ? CALL.exec(part) : null;
  if (call === null || scriptOf(`pre${call[1]}`) !== null || scriptOf(`post${call[1]}`) !== null) return false;
  const parts = commands(scriptOf(call[1]));
  return parts !== null && parts.every((item) => isCheck(item, scriptOf, depth + 1));
}

// The notes of a script that only gained check commands joined by `&&`, or null. `scriptOf(name)` gives
// the text of a script of the same package.json in the change, or null.
export function chainedChecks(was, now, scriptOf = null) {
  const [before, after] = [commands(was), commands(now)];
  if (before === null || after === null || after.length <= before.length) return null;
  const added = [];
  let at = 0;
  for (const part of after) {
    if (at < before.length && part === before[at]) {
      at += 1;
      continue;
    }
    if (!isCheck(part, scriptOf)) return null;
    added.push(part);
  }
  return at === before.length ? [`a check added with &&, every command of the base kept in order: ${added.join(', ')}`] : null;
}
