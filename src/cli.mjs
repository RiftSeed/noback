import { parseArgs } from 'node:util';
import { runCheck, runInit, runTighten } from './commands.mjs';
import { runDeviate } from './deviate.mjs';
import { escapeText } from './escape.mjs';
import { fail } from './errors.mjs';
import { VERSION } from './version.mjs';

const OPTIONS = {
  base: { type: 'string' },
  'no-base': { type: 'boolean' },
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
  check: ['base', 'no-base', 'report', 'json'],
  tighten: [],
  init: [],
  deviate: ['base', 'why', 'until', 'refs', 'sign', 'key', 'judge'],
};

const MAX_POSITIONALS = { check: 0, tighten: 0, init: 0, deviate: 1 };

const USAGE = `usage: noback <command> [options]

commands:
  check [--base <ref> | --no-base] [--report <file>] [--json]
                                                    measure every ratchet against the lock
  tighten                                           lock improvements, never loosen
  init                                              write a starter noback.json
  deviate <ratchet> --why <text> [--until D] [--refs a,b] [--sign --key <file>]
  deviate --judge --base <ref> --why <text>         record a decision of a person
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
  if (positionals.length > MAX_POSITIONALS[command]) fail(`unexpected argument "${positionals[MAX_POSITIONALS[command]]}" for ${command}`);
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
  if (command === undefined) fail('no command given, try: noback check');
  if (!(command in ALLOWED)) fail(`unknown command "${command}"`);
  checkOptions(command, values, rest);
  if (command === 'check') return runCheck(io, values);
  if (command === 'tighten') return runTighten(io);
  if (command === 'deviate') return runDeviate(io, rest, values);
  return runInit(io);
}

// NB-09: fail closed. Whatever goes wrong, the status is 2 and never 0.
export function main(argv, io) {
  try {
    const code = dispatch(argv, io);
    return code === 0 || code === 1 ? code : 2;
  } catch (error) {
    const message = String(error?.message ?? error).split('\n')[0];
    io.err(`noback: error: ${escapeText(message)}\n`);
    return 2;
  }
}
