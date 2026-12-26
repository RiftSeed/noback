import { parseArgs } from 'node:util';
import { runCheck, runInit, runTighten } from './commands.mjs';
import { runDeviate } from './deviate.mjs';
import { runMergeLock } from './mergelock.mjs';
import { escapeText } from './escape.mjs';
import { fail } from './errors.mjs';
import { forgetFileDigests } from './digest.mjs';
import { forgetTracked } from './moved.mjs';
import { forgetListings, runListTests } from './listings.mjs';
import { forgetTrees } from './git.mjs';
import { forgetSearches } from './match.mjs';
import { VERSION } from './version.mjs';

const OPTIONS = {
  base: { type: 'string' },
  'no-base': { type: 'boolean' },
  report: { type: 'string' },
  json: { type: 'boolean' },
  tight: { type: 'boolean' },
  approvals: { type: 'string' },
  event: { type: 'string' },
  why: { type: 'string' },
  until: { type: 'string' },
  refs: { type: 'string' },
  sign: { type: 'boolean' },
  key: { type: 'string' },
  judge: { type: 'boolean' },
  approver: { type: 'string', multiple: true },
  record: { type: 'boolean' },
  signed: { type: 'boolean' },
  github: { type: 'boolean' },
  'tests-by-name': { type: 'boolean' },
  resolve: { type: 'boolean' },
  'no-package-json-owner': { type: 'boolean' },
  listings: { type: 'string' },
  out: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
};

const ALLOWED = {
  check: ['base', 'no-base', 'report', 'json', 'tight', 'approvals', 'event', 'listings'],
  tighten: ['base'],
  init: ['approver', 'record', 'signed', 'key', 'github', 'tests-by-name', 'no-package-json-owner'],
  deviate: ['base', 'why', 'until', 'refs', 'sign', 'key', 'judge'],
  'merge-lock': ['resolve'],
  'list-tests': ['base', 'out'],
};

const MAX_POSITIONALS = { check: 0, tighten: 0, init: 0, deviate: Infinity, 'merge-lock': 3, 'list-tests': 0 };

// NB-40
const USAGE = `noback: what got better does not go back

A ratchet is a measurement and the one direction it may move.
The rules are in noback.json, the values they are held to in noback.lock.json.

  noback init [--approver <login>]... [--github] [--tests-by-name] | init --record [--github]
      write a starter noback.json, put the configurations of the tools under
      judge, and lock the ratchets; --tests-by-name also holds the tests by name,
      through the test runner found (it runs code of the change);
      a step back then needs the approval of a listed login (mode review),
      or with --record only a record anyone can write;
      writes .github/CODEOWNERS when there is none, and with --github the workflow;
      --no-package-json-owner leaves /package.json out of that CODEOWNERS file
  noback init --signed --key <public key> [--github] [--tests-by-name]
      mode signed for one person: a step back needs a record signed by that key,
      listed in .noback/allowed_signers; on a noback.json not yet committed, or in
      mode record, it moves that file to mode signed
  noback check [--base <ref> | --no-base] [--tight] [--report <file>] [--json]
               [--approvals <file>] [--event <name>] [--listings <file>]
      measure every ratchet and compare it with the lock;
      with --base, the rules and the lock are read from that commit (use it in CI);
      with --tight, a lock that is behind what is measured fails too;
      in mode review, --approvals is the file of reviews the CI step writes,
      and --event the event of the run (default: GITHUB_EVENT_NAME);
      --listings reads the tests held by name from the file of list-tests
  noback tighten [--base <ref>]
      move the lock to what is measured now, when that is better; in mode review it
      also takes in narrow suppressions, which the approval of the pull request then
      settles, and so does what the change says of its own files (a new generated
      file, a copy, a checker raised); a line moved between files, or a rise a file
      generated at the base explains, is taken with a note; it loosens nothing else;
      files git does not track are not measured;
      with --base, a line moved between files is read against the commit where
      the branch left that ref, so a move already committed is settled too
  noback deviate <ratchet> --why <text> [--until YYYY-MM-DD] [--refs a,b]
      accept a worse value as the decision of a person, on record;
      several ratchets may be named: one record for each, with the same reason
  noback deviate --judge --base <ref> --why <text>
      accept a change to the rules themselves, on record
  both forms of deviate: --sign --key <file> signs the record
  noback merge-lock --resolve
      after git merge stops on noback.lock.json: keep the side that moved, the less
      strict where both did, the measured value where it is better, and write the
      records of this branch again against the lock of the base; stages the result
  noback merge-lock <ancestor> <ours> <theirs>
      the same as a git merge driver (%O %A %B): it settles a ratchet only one side moved
  noback list-tests --out <file> [--base <ref>]
      run the commands that list the tests held by name, of the base and of the
      change, and write what each printed, for a check in another job (--listings)
  noback --version
      print the version

exit status
  0  every ratchet holds
  1  a ratchet slipped, a rule was loosened without a record,
     or a new record is not valid or does nothing;
     in mode review, also while a decision waits for an approver
  2  an error; an error never counts as a pass

docs: https://www.npmjs.com/package/@riftseed/noback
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
  forgetTracked();
  forgetFileDigests();
  forgetListings();
  forgetTrees();
  forgetSearches();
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
  if (!Object.hasOwn(ALLOWED, command)) fail(`unknown command "${command}" (commands: ${Object.keys(ALLOWED).join(', ')}; see noback --help)`);
  checkOptions(command, values, rest);
  if (command === 'check') return runCheck(io, values);
  if (command === 'tighten') return runTighten(io, values);
  if (command === 'deviate') return runDeviate(io, rest, values);
  if (command === 'merge-lock') return runMergeLock(io, rest, values);
  if (command === 'list-tests') return runListTests(io, values);
  return runInit(io, values);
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
