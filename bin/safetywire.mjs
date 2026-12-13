#!/usr/bin/env node
import { main } from '../src/cli.mjs';

const io = {
  cwd: process.cwd(),
  env: process.env,
  color: Boolean(process.stdout.isTTY) && process.env.NO_COLOR === undefined,
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
};

process.on('uncaughtException', (error) => {
  process.stderr.write(`safetywire: error: ${String(error?.message ?? error).split('\n')[0]}\n`);
  process.exit(2);
});

process.exitCode = main(process.argv.slice(2), io);
