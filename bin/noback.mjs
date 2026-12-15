#!/usr/bin/env node
import { main } from '../src/cli.mjs';
import { escapeText } from '../src/escape.mjs';

const io = {
  cwd: process.cwd(),
  env: process.env,
  color: Boolean(process.stdout.isTTY) && process.env.NO_COLOR === undefined,
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
};

// A reader that goes away, as in `noback check | head -1`, is not an error of the check: what
// is left to print is dropped and the status stays the verdict's.
process.stdout.on('error', (error) => {
  if (error?.code !== 'EPIPE') throw error;
});

process.on('uncaughtException', (error) => {
  process.stderr.write(`noback: error: ${escapeText(String(error?.message ?? error).split('\n')[0])}\n`);
  process.exit(2);
});

process.exitCode = main(process.argv.slice(2), io);
