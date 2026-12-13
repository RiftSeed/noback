import { parseArgs } from 'node:util';
import { runCheck, runInit, runTighten } from './commands.mjs';
import { fail } from './errors.mjs';
import { VERSION } from './version.mjs';

const OPTIONS = {
  base: { type: 'string' },
  report: { type: 'string' },
  json: { type: 'boolean' },
  why: { type: 'string' },
  until: { type: 'string' },
  refs: { type: 'string' },
  sign: { type: 'boolean' },
  key: { type: 'string' },
  judge: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
};

const ALLOWED = {
  check: ['base', 'report', 'json'],
  tighten: [],
  init: [],
};

const USAGE = `usage: safetywire <command> [options]

commands:
  check [--base <ref>] [--report <file>] [--json]   measure every wire against the lock
  tighten                                           lock improvements, never loosen
  init                                              write a starter safetywire.json
`;

function parse(argv) {
  try {
    return parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (error) {
    throw new Error(`invalid arguments: ${error.message.split('\n')[0]}`, { cause: error });
  }
}

function checkOptions(command, values, positionals) {
  const allowed = [...(ALLOWED[command] ?? []), 'help', 'version'];
  for (const key of Object.keys(values)) {
    if (!allowed.includes(key)) fail(`option --${key} is not valid for ${command}`);
  }
  if (positionals.length > 0) fail(`unexpected argument "${positionals[0]}" for ${command}`);
}

function dispatch(argv, io) {
  const { values, positionals } = parse(argv);
  if (values.version) {
    io.out(`${VERSION}\n`);
    return 0;
  }
  const [command, ...rest] = positionals;
  if (values.help) {
    io.out(USAGE);
    return 0;
  }
  if (command === undefined) fail('no command given, try: safetywire check');
  if (!(command in ALLOWED)) fail(`unknown command "${command}"`);
  checkOptions(command, values, rest);
  if (command === 'check') return runCheck(io, values);
  if (command === 'tighten') return runTighten(io);
  return runInit(io);
}

// SW-09: fail closed. Whatever goes wrong, the status is 2 and never 0.
export function main(argv, io) {
  try {
    const code = dispatch(argv, io);
    return code === 0 || code === 1 ? code : 2;
  } catch (error) {
    const message = String(error?.message ?? error).split('\n')[0];
    io.err(`safetywire: error: ${message}\n`);
    return 2;
  }
}
