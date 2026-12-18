// NB-504, NB-505, NB-506: Round 0.2.1. 18 Dec 2026, found by the 0.2.1 fresh-eyes attack: a workspace
// flag written after `run` (`npm run -w a lint`: the script was read as `-w`), `yarn workspaces run lint`,
// `bun run --filter a lint`, `pnpm -C packages/a lint`, `pnpm --dir packages/a lint`,
// `pnpm recursive run lint`, `npm --prefix packages/a run lint`, `npm exec -w a -- npm run lint` and
// `cd packages/a && npm run lint` ran the script of a package that nothing judged, in a package.json
// script and in a workflow step. The flags a package manager takes to reach a package, in one place.
export const NPM_FLAG = String.raw`(?:-w|--workspace)(?:=|\s+)\S+|-ws|--workspaces|--if-present|-iwr|--include-workspace-root|(?:-C|--prefix)(?:=|\s+)\S+`;
export const NPM_FLAGS = String.raw`(?:\s+(?:${NPM_FLAG}))*`;
export const PNPM_FLAG = String.raw`-r|--recursive|recursive|multi|--parallel|--stream|--no-bail|-w|--workspace-root|(?:--filter|-F|-C|--dir|--cwd)(?:=|\s+)\S+`;
export const PNPM_FLAGS = String.raw`(?:\s+(?:${PNPM_FLAG}))*`;

const flagsOf = { npm: NPM_FLAG, pnpm: PNPM_FLAG, yarn: PNPM_FLAG, bun: PNPM_FLAG };
// `<tool> [flags] run [flags] <name>`: the flags that sit after `run`.
const AFTER_RUN = new RegExp(String.raw`(?<![\w./-])(npm|pnpm|yarn|bun)((?:\s+(?:${NPM_FLAG}|${PNPM_FLAG}))*)\s+(run(?:-script)?)((?:\s+(?:${NPM_FLAG}|${PNPM_FLAG}))+)(?=\s+[A-Za-z])`, 'g');

// The text with the flags that follow `run` moved before it, where the readers of the judge expect them.
export const flagsBeforeRun = (text) => String(text).replace(AFTER_RUN, (all, tool, before, run, after) => (
  new RegExp(String.raw`^(?:\s+(?:${flagsOf[tool]}))+$`).test(after) ? `${tool}${before}${after} ${run}` : all
));

// `npm exec -w a -- <command>` runs the command in the package a names.
export const EXEC_WORKSPACE = /(?<![\w./-])npm(?:\s+-\S+)*\s+(?:exec|x)\s+(?:\S+\s+)*?(?:-w|--workspace|-ws|--workspaces)(?=[\s=]|$)/;

// The directory a `cd` or `pushd` segment moves to, or null for any other segment.
export const cdTarget = (segment) => /^\s*\(?\s*(?:cd|pushd)\s+(\S+)/.exec(segment)?.[1] ?? null;
