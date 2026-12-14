// A file as git stores it. A checkout may convert line endings (core.autocrlf, the default of Git
// for Windows) or apply another filter, so the bytes on disk differ from one machine to the next
// while the repository holds one form. Records and judge files are read in that form: a record
// checked out on Windows is not "altered", and a digest taken there is the digest taken anywhere.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fail } from './errors.mjs';
import { underRoot } from './paths.mjs';

const MAX_BUFFER = 256 * 1024 * 1024;
const LF = 0x0a;
const CR = 0x0d;
const QUOTE = 0x22;

// `git hash-object --stdin-paths` reads one path per line and unquotes a line that starts with a
// quote. A path it would misread is read as it is on disk: no checkout converts a file it cannot name here.
const isPlainLine = (path) => path.length > 0 && path[0] !== QUOTE && !path.includes(LF) && !path.includes(CR);

function run(root, objects, args, input) {
  const result = spawnSync('git', args, {
    cwd: root, input, maxBuffer: MAX_BUFFER, stdio: ['pipe', 'pipe', 'pipe'],
    // The objects go to a directory of their own: a check writes nothing into the repository.
    env: { ...process.env, GIT_OBJECT_DIRECTORY: objects },
  });
  if (result.error) fail(`git ${args[0]} failed: ${result.error.code === 'ENOENT' ? 'git is not installed' : result.error.message}`);
  if (result.status !== 0) fail(`git ${args[0]} failed: ${String(result.stderr).trim().split('\n')[0]}`);
  return result.stdout;
}

// The output of `git cat-file --batch`: "<id> blob <size>\n<bytes>\n" for every id asked.
function splitBatch(output, count) {
  const blobs = [];
  let at = 0;
  for (let index = 0; index < count; index += 1) {
    const end = output.indexOf(LF, at);
    const header = output.subarray(at, end).toString('latin1').split(' ');
    const size = Number(header[2]);
    if (end === -1 || header[1] !== 'blob' || !Number.isInteger(size)) fail('git cat-file returned an unexpected answer');
    blobs.push(output.subarray(end + 1, end + 1 + size));
    at = end + 1 + size + 1;
  }
  return blobs;
}

// `paths` are byte strings relative to the root, of files that exist. Returns one Buffer for each.
export function storedForms(root, paths) {
  const plain = paths.filter(isPlainLine);
  if (plain.length === 0) return paths.map((path) => readFileSync(underRoot(root, path)));
  const objects = mkdtempSync(join(tmpdir(), 'noback-objects-'));
  try {
    const listed = Buffer.concat(plain.flatMap((path) => [path, Buffer.from('\n')]));
    const ids = run(root, objects, ['hash-object', '-w', '--stdin-paths'], listed).toString('latin1').split('\n').filter((id) => id !== '');
    if (ids.length !== plain.length) fail('git hash-object returned an unexpected answer');
    const blobs = splitBatch(run(root, objects, ['cat-file', '--batch'], `${ids.join('\n')}\n`), ids.length);
    const byPath = new Map(plain.map((path, index) => [path.toString('latin1'), blobs[index]]));
    return paths.map((path) => byPath.get(path.toString('latin1')) ?? readFileSync(underRoot(root, path)));
  } finally {
    rmSync(objects, { recursive: true, force: true });
  }
}

export const storedForm = (root, path) => storedForms(root, [path])[0];
