// A file as git stores it. A checkout may convert line endings (core.autocrlf, the default of Git
// for Windows) or apply another filter, so the bytes on disk differ from one machine to the next
// while the repository holds one form. Records and judge files are read in that form: a record
// checked out on Windows is not "altered", and a digest taken there is the digest taken anywhere.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fail } from './errors.mjs';

const MAX_BUFFER = 256 * 1024 * 1024;
const LF = 0x0a;
const NUL = Buffer.from([0]);
const TAB = 0x09;
// One second after the epoch: for git a time of zero means that the index has no time at all.
const OLDEST = 1;

function git(root, env, args, input) {
  const name = args.find((arg) => !arg.startsWith('-') && !arg.includes('='));
  const result = spawnSync('git', args, { cwd: root, input, maxBuffer: MAX_BUFFER, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...env } });
  if (result.error) fail(`git ${name} failed: ${result.error.code === 'ENOENT' ? 'git is not installed' : result.error.message}`);
  if (result.status !== 0) fail(`git ${name} failed: ${String(result.stderr).trim().split('\n')[0]}`);
  return result.stdout;
}

const gitPath = (root, name) => resolve(root, git(root, {}, ['rev-parse', '--git-path', name]).toString('utf8').replace(/\r?\n$/, ''));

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

// `git ls-files -s -z`: "<mode> <id> <stage>\t<path>\0". Returns the id of each path, by its bytes.
function stagedIds(listing) {
  const ids = new Map();
  let at = 0;
  while (at < listing.length) {
    const end = listing.indexOf(0, at);
    const tab = listing.indexOf(TAB, at);
    ids.set(listing.subarray(tab + 1, end).toString('latin1'), listing.subarray(at, tab).toString('latin1').split(' ')[1]);
    at = end + 1;
  }
  return ids;
}

// `paths` are byte strings relative to the root, of files that exist. Returns one Buffer for each.
// The files are added to a copy of the index, the way `git add` would: git then applies every rule
// it has, the one that leaves alone a file it already stores with CRLF included. The copy and the
// objects it writes live in a directory of their own: a check writes nothing into the repository.
export function storedForms(root, paths) {
  if (paths.length === 0) return [];
  const scratch = mkdtempSync(join(tmpdir(), 'noback-stored-'));
  try {
    const index = gitPath(root, 'index');
    if (existsSync(index)) {
      copyFileSync(index, join(scratch, 'index'));
      // Git trusts the size and the times of a file that is older than its index, and reads the
      // content of one that is not. A copy made now would make every file look older, and a file
      // rewritten in the instant of a commit would be read as it was. With the oldest date git
      // accepts on the copy, no file is older than the index, and each one asked for is read.
      utimesSync(join(scratch, 'index'), OLDEST, OLDEST);
    }
    mkdirSync(join(scratch, 'objects'));
    const env = { GIT_INDEX_FILE: join(scratch, 'index'), GIT_OBJECT_DIRECTORY: join(scratch, 'objects'), GIT_ALTERNATE_OBJECT_DIRECTORIES: gitPath(root, 'objects') };
    git(root, env, ['-c', 'core.fsmonitor=false', 'update-index', '--add', '-z', '--stdin'], Buffer.concat(paths.flatMap((path) => [path, NUL])));
    const ids = stagedIds(git(root, env, ['ls-files', '-s', '-z']));
    const wanted = paths.map((path) => ids.get(path.toString('latin1')));
    if (wanted.includes(undefined)) fail('git update-index returned an unexpected answer');
    return splitBatch(git(root, env, ['cat-file', '--batch'], `${wanted.join('\n')}\n`), wanted.length);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

export const storedForm = (root, path) => storedForms(root, [path])[0];
