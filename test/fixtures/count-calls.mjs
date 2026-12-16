// Loaded with `node --import` before the CLI (NB-245 to NB-249): it counts the processes Noback starts,
// on every system, by wrapping the two functions of node:child_process that start them, and writes
// the list to the file NB_CALLS names when the process ends. Each entry is the program (git, or node
// for a search), its arguments, and for a search the shape of what it was asked.
import childProcess from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

const calls = [];

function shapeOf(options) {
  if (typeof options?.input !== 'string') return null;
  try {
    const input = JSON.parse(options.input);
    if (input.batch) return { batch: input.batch.files.length, patterns: input.batch.patterns.length };
    return { files: input.files?.length ?? 0, blobs: input.blobs?.length ?? 0, texts: input.texts?.length ?? 0 };
  } catch {
    return null;
  }
}

for (const name of ['execFileSync', 'spawnSync']) {
  const original = childProcess[name];
  childProcess[name] = function counted(file, args, options) {
    const list = Array.isArray(args) ? args.map(String) : [];
    const opts = Array.isArray(args) ? options : args;
    const program = file === process.execPath ? 'node' : String(file);
    const input = typeof opts?.input === 'string' ? opts.input : null;
    calls.push({ program, args: list, shape: program === 'node' ? shapeOf(opts) : null, lines: program === 'git' && input !== null ? input.split('\n').filter(Boolean).length : null });
    return original.apply(this, arguments);
  };
}
syncBuiltinESMExports();

process.on('exit', () => {
  if (process.env.NB_CALLS) writeFileSync(process.env.NB_CALLS, JSON.stringify(calls));
});
