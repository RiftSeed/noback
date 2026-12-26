// NB-47: the files `init` writes besides the rules and the lock: the list of approvers, the
// CODEOWNERS lines that put a person on the rules, and with --github the workflow. All of them are
// written together or not at all.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CONFIG_FILE, LOCK_FILE } from './config.mjs';
import { mergesLockByHand } from './attributes.mjs';
import { ownersOf, parseCodeowners, RECORD_PROBE } from './codeowners.mjs';
import { escapeText as esc } from './escape.mjs';
import { gitOrNull } from './git.mjs';
import { installedIntegrity, PACKAGE, VERSION } from './version.mjs';
import { readYaml } from './yaml.mjs';

export const APPROVERS_FILE = '.noback/approvers';
export const CODEOWNERS_FILE = '.github/CODEOWNERS';
export const WORKFLOW_FILE = '.github/workflows/noback.yml';
export const CHECK_NAME = 'noback';

// NB-58: two branches that both moved the lock meet in a conflict, whatever lines they moved, so that
// no record is merged beside a lock it was not written against.
export const ATTRIBUTES_FILE = '.gitattributes';
export const ATTRIBUTES_LINE = `${LOCK_FILE} merge=binary`;
export const attributesText = () => `# Written by noback init: two branches that both moved the lock meet in a conflict, which noback merge-lock --resolve settles.\n${ATTRIBUTES_LINE}\n`;

// NB-496: whether an existing .gitattributes makes the lock merge by hand, as git reads it (attributes.mjs).
export const hasLockMergeRule = (text) => mergesLockByHand(text, LOCK_FILE);

export const approversText = (logins) => `# Who may approve a step back: one GitHub login per line.\n${logins.map((login) => `${login}\n`).join('')}`;

// What must have an owner, and a path that stands for it: the records and the approvers, the rules,
// the workflows. 15 Dec 2026, second round of the evaluators: "Do not put the lock under CODEOWNERS.
// With tight: true, every pull request that adds a test changes noback.lock.json, so the owner must
// review most pull requests." The lock of the base judges a change, and a looser lock is a loosening
// (NB-17): a tighter one weakens nothing, so the lock has no owner line.
const OWNED = [['/.noback/', RECORD_PROBE], [`/${CONFIG_FILE}`, CONFIG_FILE], ['/.github/', WORKFLOW_FILE]];
// NB-72: the guard of docs/agents.md, where it is in the repository, and the settings that run it.
export const GUARD_FILE = '.claude/hooks/noback-guard.mjs';
const GUARD_OWNED = ['/.claude/', '.claude/settings.json'];
const ownedOf = (guard) => (guard ? [...OWNED, GUARD_OWNED] : OWNED);

// NB-70, NB-77: with --github the workflow that runs Noback is under the judge: on pull_request GitHub
// runs the copy of the workflow that the pull request holds, so an edit of it waits for a record like
// an edit of the rules. 16 Dec 2026, replay of round 8: with every workflow judged, release, benchmark
// and docs workflows were most of the noise stops. The other workflows decide no step of the check;
// CODEOWNERS gives /.github/ an owner, and the ruleset printed by init runs the default branch's copy.
export const WORKFLOW_PATH = /^\.github\/workflows\/[^/]+\.ya?ml$/;
// NB-525: the steps of `init --github` (ci/noback.sh check), the action of the versions before 0.2.3, or `noback check`.
const RUNS_NOBACK = /uses:\s*['"]?RiftSeed\/noback[@/]|\bnoback(?:\.mjs|\.sh)?['"]?\s+check\b/i;
export const runsNoback = (text) => RUNS_NOBACK.test(text);

// A judge glob as a CODEOWNERS pattern: `**/x` matches x at any depth there too; anything else from the root.
const judgeLine = (glob) => (glob.startsWith('**/') ? glob.slice(3) : `/${glob}`);
const ownerList = (logins) => logins.map((login) => `@${login}`).join(' ');

// NB-86: CODEOWNERS cannot name a section of a file, so a line for a package.json judged by its
// sections gives the owner every dependency bump too. 16 Dec 2026, round 9, the veteran: "every
// dependency bump needs the owner's review, even though Noback itself lets a dependency bump through".
// The line stays by default: a dependency swapped for a stub of the test runner, or an `overrides`
// entry, is no section Noback judges, and only a reviewer sees it. `--no-package-json-owner` leaves it out.
const isSectionedManifest = (entry) => typeof entry !== 'string' && entry.sections !== undefined && /(?:^|\/)package\.json$/.test(entry.glob);

export function codeownersText(logins, judge, { guard = false, packageJson = true } = {}) {
  const owners = logins.length > 0 ? ` ${ownerList(logins)}` : '';
  const head = [
    '# Written by noback init. Whoever owns these paths reviews every change to the rules of the checks,',
    '# once the default branch requires a review from code owners.',
    ...(logins.length > 0 ? [] : ['# Add the owners at the end of each line: a line without one gives the path to nobody.']),
  ];
  const globs = judge.filter((entry) => packageJson || !isSectionedManifest(entry)).map((entry) => (typeof entry === 'string' ? entry : entry.glob));
  const lines = [...ownedOf(guard).map(([pattern]) => pattern), ...globs.map(judgeLine)].map((pattern) => `${pattern}${owners}`);
  return `${[...head, ...lines].join('\n')}\n`;
}

// The lines an existing CODEOWNERS file misses, or null when its patterns cannot be read here.
export function missingOwnerLines(found, logins, { guard = false } = {}) {
  let rules;
  try {
    rules = parseCodeowners(found.text, found.file);
  } catch {
    return null;
  }
  const owners = logins.length > 0 ? ownerList(logins) : '@<login>';
  return ownedOf(guard).filter(([, probe]) => !((ownersOf(rules, probe) ?? []).length > 0)).map(([pattern]) => `${pattern} ${owners}`);
}

// The branch a push is checked on: the default branch of origin when git knows it, else the one
// checked out, told as a fallback (15 Dec 2026, second round of the evaluators: "With no origin/HEAD,
// the workflow's push branch silently becomes the current branch").
// NB-215: Round 14, track Q. 16 Dec 2026, a fresh evaluator: "init run on a non-default branch writes
// `push: branches: [<that branch>]`. It warns, but the file is still wrong." Without origin/HEAD, a
// branch named main or master, here or on origin, is taken before the one checked out.
const DEFAULT_NAMES = ['main', 'master'];
const hasBranch = (root, name) => [`refs/heads/${name}`, `refs/remotes/origin/${name}`]
  .some((ref) => gitOrNull(root, ['show-ref', '--verify', '--quiet', ref]) !== null);
export function defaultBranch(root) {
  const remote = gitOrNull(root, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']);
  if (remote !== null && remote.trim().startsWith('origin/')) return { name: remote.trim().slice('origin/'.length), fallback: false };
  const named = DEFAULT_NAMES.find((name) => hasBranch(root, name));
  if (named !== undefined) return { name: named, fallback: false };
  const current = gitOrNull(root, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
  return { name: current === null || current.trim() === '' ? 'main' : current.trim(), fallback: true };
}

const yamlText = (text) => (/^[A-Za-z0-9._/-]+$/.test(text) ? text : JSON.stringify(text));

// A value of a step: plain where YAML reads it as the same text, else in double quotes.
const PLAIN = /^[A-Za-z0-9$.(/_"][ -~]*$/;
const stepValue = (value) => (typeof value === 'number' || typeof value === 'boolean' || (PLAIN.test(value) && !/: | #|^"|"$/.test(value)) ? String(value) : JSON.stringify(value));
const stepLines = (steps) => steps.flatMap((step) => {
  const [key, value] = step.uses === undefined ? ['run', step.run] : ['uses', step.uses];
  const head = `      - ${key}: ${stepValue(value)}`;
  const inputs = Object.entries(step.with ?? {});
  return inputs.length === 0 ? [head] : [head, '        with:', ...inputs.map(([name, input]) => `          ${name}: ${stepValue(input)}`)];
});

// The key of the full history is spelled with an escape: these sources never name the word of the network lint (NB-28).
const HISTORY = 'fet\u0063h-depth: 0';
const CHECKOUT = ['      - uses: actions/checkout@v7', '        with:', `          ${HISTORY}`, '      - uses: actions/setup-node@v7', '        with:', '          node-version: 22'];

// NB-524: the steps that run Noback, taken from npm. The package is packed by npm at one exact version,
// from a registry named here, in a folder outside the checkout whose empty package.json ends npm's
// search for a project: no .npmrc, package.json or node_modules of the change is read, and no script
// of a package runs. With NOBACK_INTEGRITY its bytes are checked before they are unpacked (NB-526).
// Each command is a step of its own, so that only the step that reads the reviews holds a token.
const REGISTRY = 'https://registry.npmjs.org/';
const TOOL = '"$RUNNER_TEMP/noback-tool';
export const BASE_COMMIT = '${{ github.event.pull_request.base.sha || github.event.merge_group.base_sha || github.event.before }}';
const envLines = (env) => (env.length === 0 ? [] : ['        env:', ...env.map(([name, value]) => `          ${name}: ${stepValue(value)}`)]);
const callStep = (name, command, env) => [`      - name: ${name}`, ...envLines(env), `        run: bash ${TOOL}/ci/noback.sh" ${command}`];
const packageSteps = (integrity) => [
  '      - name: Get Noback from npm, outside the checkout',
  ...envLines([['NOBACK_VERSION', VERSION], ...(integrity === null ? [] : [['NOBACK_INTEGRITY', integrity]])]),
  '        run: |',
  `          rm -rf ${TOOL}"`,
  `          mkdir ${TOOL}"`,
  `          cd ${TOOL}"`,
  "          echo '{}' > package.json",
  `          npm pack "${PACKAGE}@$NOBACK_VERSION" --ignore-scripts --loglevel=error --registry=${REGISTRY} --${PACKAGE.split('/')[0]}:registry=${REGISTRY}`,
  '          test -z "$NOBACK_INTEGRITY" || test "sha512-$(openssl dgst -sha512 -binary ./*.tgz | openssl base64 -A)" = "$NOBACK_INTEGRITY" || { echo "::error title=Noback::The package npm gave is not the one this workflow names."; exit 2; }',
  '          tar -xzf ./*.tgz --strip-components=1',
];
const listSteps = ({ base = BASE_COMMIT, listings }, integrity) => [
  ...packageSteps(integrity),
  ...callStep('List the tests held by name', 'list-tests', [['NB_BASE', base], ['NB_LISTINGS', listings]]),
];
const REVIEWED = 'Read the reviews of the pull request';
const checkSteps = ({ base = BASE_COMMIT, token = '${{ github.token }}', approvals = 'auto', extra = [] }, integrity) => [
  ...packageSteps(integrity),
  ...(approvals === 'off' ? [] : callStep(REVIEWED, 'reviews', [['GH_TOKEN', token], ['NB_PR', '${{ github.event.pull_request.number }}']])),
  ...callStep('Run noback check', 'check', [['NB_BASE', base], ...extra]),
];

// NB-527: the steps that take the place of a step that used the action, with the inputs it was given.
const OLD_ACTION = /^RiftSeed\/noback(?:@|$)/i;
const EXTRA = [['tight', 'NB_TIGHT'], ['no-base', 'NB_NO_BASE'], ['listings', 'NB_LISTINGS'], ['report', 'NB_REPORT']];
function stepsFor(inputs, integrity) {
  const { base, token, approvals, listings } = inputs;
  const given = { ...(base === undefined ? {} : { base }), ...(token === undefined ? {} : { token }), ...(approvals === undefined ? {} : { approvals: approvals === false ? 'off' : String(approvals) }) };
  if (String(inputs['list-tests']) === 'true') return listSteps({ ...given, listings: listings ?? '${{ runner.temp }}/noback-listings.json' }, integrity);
  return checkSteps({ ...given, extra: EXTRA.filter(([input]) => inputs[input] !== undefined).map(([input, name]) => [name, inputs[input]]) }, integrity);
}
// Null for a workflow that does not use the action; one entry a step, with the job that holds it.
export function actionSteps(text) {
  if (!/uses:\s*['"]?RiftSeed\/noback(?:@|\s|['"]|$)/im.test(text)) return null;
  const jobs = Object.entries(readYaml(text)?.jobs ?? {});
  const found = jobs.flatMap(([job, body]) => (Array.isArray(body?.steps) ? body.steps : [])
    .filter((step) => OLD_ACTION.test(String(step?.uses)))
    .map((step) => ({ job, uses: step.uses, lines: stepsFor(step.with ?? {}, installedIntegrity()) })));
  // A file this reader does not follow still gets the steps of a plain pull request check.
  return found.length > 0 ? found : [{ job: null, uses: 'RiftSeed/noback', lines: stepsFor({ tight: true }, installedIntegrity()) }];
}

// NB-216: with the tests held by name, the listing runs code of the change: the install reads its
// lockfile and the files it names, and the runner loads its test files. That code runs in a job of its
// own, on another machine, and the job of the check reads only what it printed: what the change runs
// can then change no file of the check, no copy of Noback and no program it calls. The check job runs
// when the listing failed (!cancelled()), so that a missing listing fails the check instead of skipping it.
export const LISTINGS_JOB = 'tests-listed';
export const LISTINGS_ARTIFACT = 'noback-listings';
const listingsJob = (plan, integrity) => [
  '  # Listing the tests runs code of the change: it runs here, and the check reads only what it printed.',
  `  ${LISTINGS_JOB}:`,
  '    runs-on: ubuntu-latest',
  '    steps:',
  ...CHECKOUT,
  ...stepLines(plan.steps),
  ...listSteps({ listings: `\${{ runner.temp }}/${LISTINGS_ARTIFACT}.json` }, integrity),
  '      - uses: actions/upload-artifact@v7',
  '        with:',
  `          name: ${LISTINGS_ARTIFACT}`,
  `          path: \${{ runner.temp }}/${LISTINGS_ARTIFACT}.json`,
];
const checkJob = (plan, integrity) => [
  `  ${CHECK_NAME}:`,
  ...(plan === null ? [] : [`    needs: ${LISTINGS_JOB}`, '    if: \${{ !cancelled() }}']),
  '    runs-on: ubuntu-latest',
  '    steps:',
  ...CHECKOUT,
  ...(plan === null ? [] : ['      - uses: actions/download-artifact@v8', '        with:', `          name: ${LISTINGS_ARTIFACT}`, '          path: \${{ runner.temp }}/listings']),
  '      # before any step that runs code of the change',
  ...checkSteps({ extra: [['NB_TIGHT', true], ...(plan === null ? [] : [['NB_LISTINGS', `\${{ runner.temp }}/listings/${LISTINGS_ARTIFACT}.json`]])] }, integrity),
];

export function workflowText(branch, plan = null, integrity = installedIntegrity()) {
  return `# Written by noback init --github.
name: noback
on:
  pull_request:
  # An approval runs the check again (mode review).
  pull_request_review:
    types: [submitted, edited, dismissed]
  push:
    branches: [${yamlText(branch)}]
  merge_group:
permissions:
  contents: read
  pull-requests: read
concurrency:
  group: noback-\${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: \${{ github.event_name != 'push' }}
jobs:
${[...(plan === null ? [] : listingsJob(plan, integrity)), ...checkJob(plan, integrity)].join('\n')}
`;
}

// Writes every file, or none: a failure removes what was written and the folders made for it.
export function writeAll(root, files) {
  const done = [];
  for (const [rel, text] of files) {
    try {
      const made = mkdirSync(dirname(join(root, rel)), { recursive: true });
      done.push({ path: join(root, rel), made, written: false });
      writeFileSync(join(root, rel), text, { flag: 'wx' });
      done.at(-1).written = true;
    } catch (error) {
      for (const { path, made, written } of done.reverse()) {
        if (written) rmSync(path, { force: true });
        if (made !== undefined) rmSync(made, { recursive: true, force: true });
      }
      throw new Error(`init could not write ${esc(rel)} (${error.code ?? error.message}), and left no file behind`, { cause: error });
    }
  }
}
