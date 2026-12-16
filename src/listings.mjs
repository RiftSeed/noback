// NB-220, NB-221: Round 14, track Q. 16 Dec 2026, two fresh evaluators: the workflow of the tests by
// name could not run on a fresh checkout, and installing before the check would run code of the change
// where the check runs. The commands that list the tests run in a job of their own (`list-tests`),
// which writes what each printed; the check reads that file (`--listings`) and runs none of them.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DEFAULT_TIMEOUT_S } from './config.mjs';
import { escapeText as esc } from './escape.mjs';
import { fail } from './errors.mjs';
import { headCommit, repoRoot } from './git.mjs';
import { loadBaseState, loadWorkingState, resolveBaseRef } from './judge.mjs';
import { isPlainObject, stringify } from './util.mjs';

export const LISTINGS_SCHEMA = 'noback.listings/1';
const MAX_BUFFER = 256 * 1024 * 1024;
const DETAIL = 2000;

// A ratchet that holds tests by name: a set read from the listing of a runner (NB-48, NB-55).
export const isListing = (def) => def.type === 'set' && typeof def.run === 'string' && def.format !== undefined;

// The commands of both sides, once each, with the longest timeout any of them states.
function commandsOf(configs) {
  const timeouts = new Map();
  for (const config of configs) {
    for (const def of Object.values(config?.ratchets ?? {})) {
      if (!isListing(def)) continue;
      timeouts.set(def.run, Math.max(timeouts.get(def.run) ?? 0, def.timeout ?? DEFAULT_TIMEOUT_S));
    }
  }
  return [...timeouts];
}

function listOne(root, run, seconds) {
  const result = spawnSync(run, { shell: true, cwd: root, encoding: 'utf8', timeout: seconds * 1000, maxBuffer: MAX_BUFFER, stdio: ['ignore', 'pipe', 'pipe'] });
  const status = result.error?.code === 'ETIMEDOUT' ? 'timeout' : result.error ? 'error' : result.status ?? result.signal;
  const stderr = result.error && result.error.code !== 'ETIMEDOUT' ? result.error.message : String(result.stderr ?? '').trim().slice(0, DETAIL);
  return { run, timeout: seconds, status, stdout: result.stdout ?? '', stderr };
}

// NB-220: `noback list-tests --out <file> [--base <ref>]`. A command that fails is written with its
// status, and the check then fails on it as it would have failed running it (NB-221).
export function runListTests(io, options) {
  if (options.out === undefined || options.out === '') fail('list-tests: --out names the file to write');
  const root = repoRoot(io.cwd);
  const ref = resolveBaseRef(options.base, io.env);
  const base = ref === null ? null : loadBaseState(root, ref);
  const commands = commandsOf([base?.config, loadWorkingState(root).config]);
  const listings = commands.map(([run, seconds]) => listOne(root, run, seconds));
  writeFileSync(resolve(io.cwd, options.out), stringify({ schema: LISTINGS_SCHEMA, commit: headCommit(root), listings }));
  const failed = listings.filter((item) => item.status !== 0).length;
  io.out(`listed ${commands.length} command${commands.length === 1 ? '' : 's'} of the tests held by name into ${esc(options.out)}${failed > 0 ? `; ${failed} failed, and the check fails on ${failed === 1 ? 'it' : 'them'}` : ''}\n`);
  return 0;
}

const isListed = (item) => isPlainObject(item) && typeof item.run === 'string' && typeof item.stdout === 'string';

// NB-221: the file of `--listings`, bound to HEAD: a listing of another commit judges nothing here.
export function readListings(root, cwd, file) {
  if (file === '') fail('--listings needs a file');
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(resolve(cwd, file), 'utf8'));
  } catch (error) {
    return fail(`--listings: ${esc(file)} cannot be read (${error.code ?? error.message})`);
  }
  if (!isPlainObject(parsed) || parsed.schema !== LISTINGS_SCHEMA || !Array.isArray(parsed.listings) || !parsed.listings.every(isListed)) {
    fail(`--listings: ${esc(file)} is not a file of noback list-tests (schema ${LISTINGS_SCHEMA})`);
  }
  const head = headCommit(root);
  if (parsed.commit !== head) fail(`--listings: ${esc(file)} lists the tests of commit ${esc(String(parsed.commit))}, not of HEAD ${head}`);
  return { file, byRun: new Map(parsed.listings.map((item) => [item.run, item])) };
}

let current = null;
export const useListings = (listings) => {
  current = listings;
};
export const forgetListings = () => {
  current = null;
};

// What the command of a ratchet that holds tests by name printed in the job of the listings, or
// null when the check runs it itself. A failure there is the failure of the measure here.
export function listedOutput(name, def) {
  if (current === null || !isListing(def)) return null;
  const item = current.byRun.get(def.run);
  if (item === undefined) fail(`ratchet "${name}": ${esc(current.file)} holds no output of its command; noback list-tests writes it, with the base of this check`);
  if (item.status === 'timeout') fail(`ratchet "${name}": measure timed out after ${item.timeout}s`);
  if (item.status !== 0) {
    const detail = String(item.stderr ?? '').trim().split('\n')[0];
    fail(`ratchet "${name}": measure exited with status ${esc(String(item.status))}${detail ? `: ${esc(detail)}` : ''}`);
  }
  return item.stdout;
}
