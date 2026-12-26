import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { bindApprovals, checkLogin, eventOf, readApprovals } from './approvals.mjs';
import { codeownersCheck, codeownersInTree } from './codeowners.mjs';
import { CONFIG_FILE, LOCK_FILE, validateConfig } from './config.mjs';
import { escapeText as esc } from './escape.mjs';
import { evaluate } from './evaluate.mjs';
import { fail } from './errors.mjs';
import { headCommit, mergeBaseWithHead, repoRoot, trackedPaths, untrackedPaths } from './git.mjs';
import { assertJudgeReaches, assertOwnFiles, loadBaseState, loadWorkingState, resolveBaseRef } from './judge.mjs';
import { HELD_EMPTY_LOCK, NOTHING_REACHED, reachedBy, searchAll } from './match.mjs';
import { globsOf, measureDetailed, measureRatchet } from './measure.mjs';
import { goneKeys, hasFileKeys, lineMoves } from './moved.mjs';
import { testMoves } from './testmoves.mjs';
import { narrowTighten } from './narrow.mjs';
import { removalClaim, removalWhy } from './removed.mjs';
import { brief, optOutLine, renderHuman } from './render.mjs';
import { assertCleanStart, trackedState } from './tree.mjs';
import { renderAnnotations, renderSummary } from './summary.mjs';
import { buildReport } from './report.mjs';
import { detectJudge, nobackWorkflows, runnerPlaces, WORKFLOW_GLOBS } from './detect.mjs';
import { installPlan } from './install.mjs';
import { readListings, useListings } from './listings.mjs';
import { TEST_STEPS } from './sections.mjs';
import { madeTargets, MAKEFILE, makeScriptNames } from './makefile.mjs';
import { compileGlob } from './glob.mjs';
import { pythonFilesOf } from './pytestfiles.mjs';
import { declaredFloor } from './support.mjs';
import { byNameRatchet, hasPython, hasTypeScript, languageLines, RUNNERS, starterConfig, TEST_PLACES, testGlobs, typeTestGlobs } from './starter.mjs';
import { actionSteps, APPROVERS_FILE, ATTRIBUTES_FILE, ATTRIBUTES_LINE, attributesText, hasLockMergeRule, approversText, CHECK_NAME, CODEOWNERS_FILE, codeownersText, defaultBranch, GUARD_FILE, missingOwnerLines, WORKFLOW_FILE, workflowText, writeAll } from './setup.mjs';
import { loadConfig, loadLock, lockEntry, readOptional, writeLock } from './state.mjs';
import { installedIntegrity, PACKAGE, VERSION } from './version.mjs';
import { todayOf } from './today.mjs';
import { readPublicKey, SIGNED_APPROVAL, SIGNERS_FILE, signedLines, signerEmail, signersText, switchToSigned } from './signed.mjs';
import { stringify } from './util.mjs';
import { isSame, lockValue, worsening } from './values.mjs';

const JUDGE_LINE = 'judge: working tree (a change can edit its own judge here: in CI every change is checked with --base)';
const ADOPTION_LINE = 'judge: working tree (the base has no noback.json)';
const isCi = (env) => env.CI !== undefined && env.CI !== '' && env.CI !== 'false';

// NB-15, NB-32: the base, or null when the working tree judges itself.
function chooseBase(root, options, env) {
  if (options['no-base'] && options.base !== undefined) fail('--no-base and --base exclude each other');
  const inCi = isCi(env) && !options['no-base'];
  const ref = options['no-base'] ? null : resolveBaseRef(options.base, env);
  if (ref === null) {
    if (inCi) fail('CI is set and no base is given: a change may not judge itself (use --base <ref>, or --no-base)');
    return null;
  }
  const base = loadBaseState(root, ref);
  if (inCi && base.commit === headCommit(root)) fail(`CI is set and the base "${ref.ref}" is the HEAD commit: a change may not judge itself`);
  return base;
}

// NB-62: the command that settles a move, as check prints it. In a pull request on GitHub Actions
// the branch it targets, as a clone names it; else the ref check was given; with no base, the move
// is read against HEAD and plain tighten settles it.
function tightenCommand(base, options, env) {
  if (base === null) return 'noback tighten';
  if (env.GITHUB_BASE_REF) return `noback tighten --base origin/${env.GITHUB_BASE_REF}`;
  return options.base === undefined ? 'noback tighten' : `noback tighten --base ${options.base}`;
}

export function runCheck(io, options) {
  const root = repoRoot(io.cwd);
  assertOwnFiles(root);
  const working = loadWorkingState(root);
  const base = chooseBase(root, options, io.env);
  assertJudgeReaches(root, base, working);
  const before = trackedState(root);
  if (isCi(io.env)) assertCleanStart(before);
  const today = todayOf(io.env);
  // NB-43: the reviews, as the CI step wrote them, bound to the commit under check. Read before any
  // measure: a file for another commit is an error whatever the mode.
  const event = eventOf(options.event, io.env);
  if (options.approvals === '') fail('--approvals needs a file');
  const approvals = options.approvals === undefined ? null : bindApprovals(root, readApprovals(resolve(io.cwd, options.approvals)), io.env);
  // NB-221: the tests held by name, as the job of the listings printed them.
  if (options.listings !== undefined) useListings(readListings(root, io.cwd, options.listings));
  // NB-45: mode `record` in CI, and who owns the records at the base.
  const codeowners = codeownersCheck(root, base, base?.config ?? working.config, isCi(io.env), working.config);
  const evaluated = evaluate({ root, working, base, today: today.date, before, tight: Boolean(options.tight), approvals, event, annotate: Boolean(io.env.GITHUB_STEP_SUMMARY) });
  const result = { ...evaluated, codeowners, tighten: tightenCommand(base, options, io.env), exit: evaluated.exit === 1 || codeowners.state === 'unowned' ? 1 : 0 };
  const report = buildReport({ root, base, result, today });
  if (options.report) writeFileSync(resolve(io.cwd, options.report), stringify(report));
  if (io.env.GITHUB_STEP_SUMMARY) appendFileSync(io.env.GITHUB_STEP_SUMMARY, renderSummary(result, { byWorkingTree: !base?.config }));
  if (options.json) {
    io.out(stringify(report));
    return report.exit;
  }
  // NB-45: the reason mode `record` goes without a code owner comes first, on every run.
  if (codeowners.without_codeowners !== null) io.out(`${optOutLine(codeowners.without_codeowners)}\n`);
  if (base === null) io.out(`${JUDGE_LINE}\n`);
  else if (base.config === null) io.out(`${ADOPTION_LINE}\n`);
  if (today.source !== 'clock') io.out(`today: ${today.date} (${today.source})\n`);
  io.out(renderHuman(result, { color: io.color }));
  if (io.env.GITHUB_STEP_SUMMARY) io.out(renderAnnotations(result));
  return report.exit;
}

// `since` is where a moved line is read from before the change: HEAD, or with --base the commit
// where the branch left that ref (NB-62). `review`: the configuration is in mode review (NB-74).
export function tightenOne(root, name, def, lockRaw, measured, since = headCommit(root), review = false, ratchets = {}) {
  if (lockRaw === undefined) return { kept: measured, line: `locked ${esc(name)} at its measured value`, worse: false };
  const lock = lockValue(def.type, lockRaw, name);
  // NB-50: a line moved since then is no step back, and the lock takes the values per file.
  // NB-190: what the change claims for itself (a new generated file, a copy, a checker raised) is taken in
  // mode review only, where the approval of the pull request settles it; elsewhere it is left to a record.
  // NB-222: on a set of tests held by name, a test moved with the same body is no step back either.
  const lines = hasFileKeys(def) ? lineMoves(root, name, def, since, measured, lock, { asserted: review }) : testMoves(root, def, since, measured, lock);
  const worse = worsening(def.type, def.better, measured, lock, goneKeys(hasFileKeys(def), lock, root), lines?.excuse ?? null);
  // NB-74: in mode review a rise of narrow suppressions only takes the lock, and the check then waits
  // for the approval of the pull request, which settles it with no record.
  const narrow = worse.length > 0 && review ? narrowTighten(root, name, def, since, worse) : null;
  if (narrow === 'narrow') {
    return { kept: measured, line: `raised ${esc(name)}: ${brief(def.type, lock, true)} → ${brief(def.type, measured, true)}, narrow suppressions only: the approval of the pull request settles them, with no record`, worse: false };
  }
  // NB-296: in mode review a fall of tests or assertions that a feature removed with them explains takes
  // the lock, and the check then waits for the approval of the pull request, which settles it with no record.
  const removal = worse.length > 0 && review && def.better === 'higher' ? removalClaim(root, name, def, since, measured, lock, ratchets) : null;
  if (removal !== null) {
    return { kept: measured, line: `lowered ${esc(name)}: ${brief(def.type, lock, true)} → ${brief(def.type, measured, true)}, ${removalWhy(removal, esc)}: the approval of the pull request settles it, with no record`, worse: false };
  }
  if (worse.length > 0) {
    const hint = narrow === 'committed' ? '; a rise of narrow suppressions committed on this branch is read with noback tighten --base <the branch it left>' : '';
    return { kept: lockRaw, line: `worse ${esc(name)}: left untouched, loosening is a decision for a person${hint}`, worse: true };
  }
  // NB-40: "tightened" only when the lock moved.
  if (isSame(measured, lock)) return { kept: measured, line: `unchanged ${esc(name)}`, worse: false };
  if ((lines?.excused ?? []).some((item) => item.claim !== undefined)) {
    return { kept: measured, line: `raised ${esc(name)}: ${brief(def.type, lock, true)} → ${brief(def.type, measured, true)}, as the change says of its own files: the approval of the pull request settles it, with no record`, worse: false };
  }
  const fileKeys = hasFileKeys(def);
  // NB-358: a fall that findings lost from a helper nothing calls explain passes with a note.
  const dead = def.better === 'higher' ? (lines?.excused ?? []) : [];
  if (dead.length > 0) {
    return { kept: measured, line: `lowered ${esc(name)}: ${brief(def.type, lock, fileKeys)} → ${brief(def.type, measured, fileKeys)}, ${dead.map((item) => `${esc(item.file)}: ${esc(item.reason)}`).join('; ')}`, worse: false };
  }
  return { kept: measured, line: `tightened ${esc(name)}: ${brief(def.type, lock, fileKeys)} → ${brief(def.type, measured, fileKeys)}`, worse: false };
}

// NB-62: with --base, a move already committed on the branch is read against where it began.
function tightenSince(root, options) {
  if (options.base === undefined) return headCommit(root);
  if (options.base === '') fail('--base needs a ref');
  return mergeBaseWithHead(root, options.base);
}

// NB-12: measure everything first so a measure error writes nothing.
export function runTighten(io, options = {}) {
  const root = repoRoot(io.cwd);
  const config = loadConfig(root);
  const lock = loadLock(root);
  const since = tightenSince(root, options);
  const names = Object.keys(config.ratchets);
  // A ratchet that has a lock entry was measured with its globs before: one of them may reach nothing now.
  const settled = (name) => (lockEntry(lock, name) === undefined ? [] : globsOf(config.ratchets[name]));
  searchAll(root, Object.entries(config.ratchets));
  // NB-318: a lock entry that holds the ratchet empty is what tighten would write when its globs reach nothing.
  const detailed = names.map((name) => measureDetailed(name, config.ratchets[name], root, settled(name), { lockRaw: lockEntry(lock, name), before: since, accepted: lockEntry(lock, name) !== undefined }));
  const measured = detailed.map((detail) => detail.value);
  const ratchets = { ...lock.ratchets };
  const lines = [];
  let worse = 0;
  names.forEach((name, index) => {
    const step = tightenOne(root, name, config.ratchets[name], lockEntry(lock, name), measured[index], since, config.approval.mode === 'review', config.ratchets);
    ratchets[name] = step.kept;
    lines.push(step.line);
    if (step.worse) worse += 1;
  });
  // An entry of a ratchet that is gone is not removed here: taking it out is part of removing the ratchet.
  const orphans = Object.keys(lock.ratchets).filter((name) => !names.includes(name)).sort();
  lines.push(...orphans.map((name) => `kept ${esc(name)}: the lock holds it and ${CONFIG_FILE} has no ratchet of that name`));
  // NB-07: a glob that reaches nothing passes, and is named, as in `check`.
  lines.push(...names.flatMap((name, index) => detailed[index].idleGlobs.map((glob) => `note  ${esc(name)}: the glob "${esc(glob)}" reaches no tracked file now`)));
  lines.push(...names.filter((name, index) => detailed[index].heldEmpty).map((name) => `note  ${esc(name)}: ${HELD_EMPTY_LOCK}`));
  lines.push(...untrackedWarnings(root, config));
  writeLock(root, ratchets);
  io.out(`${lines.join('\n')}\n`);
  return worse > 0 ? 1 : 0;
}

// NB-95: 16 Dec 2026, third round of the evaluators: "tighten run while a new test file was still
// untracked silently wrote a stricter lock" (the veteran). A match ratchet reads what git tracks, so
// such a file is not measured until it is committed.
const SHOWN_UNTRACKED = 3;
function untrackedWarnings(root, config) {
  const untracked = untrackedPaths(root);
  if (untracked.length === 0) return [];
  return Object.entries(config.ratchets).filter(([, def]) => def.match !== undefined).flatMap(([name, def]) => {
    const reached = reachedBy(def, untracked);
    if (reached.length === 0) return [];
    const more = reached.length > SHOWN_UNTRACKED ? `, and ${reached.length - SHOWN_UNTRACKED} more` : '';
    const files = `${reached.slice(0, SHOWN_UNTRACKED).map(esc).join(', ')}${more}`;
    if (reached.length === 1) return [`warning: ${esc(name)}: ${files} reaches its globs and git does not track it, so it is not measured until it is committed; git add it, then run noback tighten again`];
    return [`warning: ${esc(name)}: ${reached.length} files reach its globs and git does not track them, so they are not measured until they are committed: ${files}; git add them, then run noback tighten again`];
  });
}

const ABOUT_THREE = 'These three stop a silenced warning, a test switched off and a test removed.';
const ABOUT_SIX = 'These six stop a silenced warning (a @ts-expect-error only outside the tests), a test switched off or marked only, a test removed and an assertion deleted.';
// NB-128: without TypeScript there is no expect-error.
const ABOUT_FIVE = 'These five stop a silenced warning, a test switched off or marked only, a test removed and an assertion deleted.';
// NB-164: with Python, the coverage pragmas are counted apart, outside the tests.
const ABOUT_PRAGMAS = 'These six stop a silenced warning (a coverage pragma only outside the tests), a test switched off or marked only, a test removed and an assertion deleted.';
const ABOUT_SEVEN = 'These seven stop a silenced warning (a @ts-expect-error and a coverage pragma only outside the tests), a test switched off or marked only, a test removed and an assertion deleted.';
const aboutLine = (typescript, python) => (typescript ? (python ? ABOUT_SEVEN : ABOUT_SIX) : (python ? ABOUT_PRAGMAS : ABOUT_FIVE));
const ABOUT_TEXT = 'They are text searches: adjust the patterns and the "in" globs to your project.';
const NO_TESTS = `no test file found (${TEST_PLACES}): focused-tests and assertions are not written`;
const JUDGE_HEAD = 'judge: a change to one of these files is a loosening, unless it only makes a configuration that is data stricter';
const NO_JUDGE = `judge: no configuration of a linter, a type checker, a test runner or coverage found; list yours under "judge" in ${CONFIG_FILE}`;
const RECORD_NEXT = 'next: commit both files, then run "noback check --base <your main branch>" on every change';
const RECORD_LINE = 'mode record: anyone who can commit writes a record, and the check shows it as visible, not approved (noback init --approver <login> asks a person)';
const NOBODY_YET = `nobody can approve yet: list GitHub logins in ${APPROVERS_FILE} and as owners in ${CODEOWNERS_FILE}, in a change of its own`;
// NB-71: 15 Dec 2026, second round of the evaluators: "init's printed branch rule should include
// GitHub's Require approval of the most recent reviewable push".
const PROTECT = [
  'protect the default branch: a pull request with a review from code owners, stale approvals dismissed when new commits are pushed,',
  `     and the status check "${CHECK_NAME}" must pass`,
  '     and "Require approval of the most recent reviewable push", so that whoever pushed last is not the one who approves',
].join('\n');
// NB-70: the copy of the workflow a pull request runs is its own; a ruleset can run the default branch's.
const RULESET = [
  `run the workflow of the default branch: a ruleset with "Require workflows to pass before merging" that names ${WORKFLOW_FILE} at the default branch;`,
  `     on pull_request GitHub runs the copy of the workflow in the pull request, and the judge of ${WORKFLOW_FILE} makes an edit of it wait for a record; the other workflows are reviewed by the code owners of /.github/`,
].join('\n');
// NB-73: 15 Dec 2026, second round of the evaluators: "Most people working with agents are solo, and
// the agent commits under their identity. Then the owner is the author of the pull request, [...] and
// nothing can ever pass."
const oneApprover = (login) => `one approver: a pull request that @${login} opens, or whose commits carry that login, can be approved by nobody. An agent that works under that account needs an account of its own, or mode signed with a key it cannot read: see "Working alone with an agent" in the README`;

// NB-40: someone trying it out has not seen a glob yet, and the reason is what git tracks.
function starterValue(name, def, root) {
  try {
    return measureRatchet(name, def, root);
  } catch (error) {
    if (!String(error?.message).endsWith(NOTHING_REACHED)) throw error;
    return fail('git tracks only files the starter leaves out here (prose, vendored code, generated files): add a source file (git add), then run noback init');
  }
}

// NB-47: the logins of --approver, each checked, without repeats.
function initLogins(options) {
  const given = options.approver ?? [];
  if (options.record && given.length > 0) fail('--record and --approver exclude each other');
  // NB-93: mode signed has no approvers, and needs the public key that signs.
  if (options.signed && (options.record || given.length > 0)) fail('--signed excludes --record and --approver');
  if (!options.signed && options.key !== undefined) fail('--key goes with --signed');
  const seen = new Set();
  return given.map((word) => checkLogin(word, `--approver "${esc(word)}"`)).filter((login) => !seen.has(login.toLowerCase()) && seen.add(login.toLowerCase()));
}

// NB-53: what init put under the judge, and why a file that holds dependencies is there.
function judgeLines(found) {
  return [
    found.paths.length === 0 && found.reached.length === 0 ? NO_JUDGE : JUDGE_HEAD,
    ...[...found.paths, ...found.reached].map(({ path, note }) => `  ${esc(path)}${note === null ? '' : `   ${note}`}`),
    ...(found.optional.length > 0 ? [`  optional, for one added later: ${found.optional.map(esc).join(', ')}`] : []),
    ...found.sectioned.map(({ glob, sections }) => `  optional, by ${sections[0] === 'test-steps' ? 'its test steps' : `${sections.join(', ')} only`}: ${esc(glob)}`),
    ...found.skipped.map(({ glob, reaches }) => `  not written: ${esc(glob)} (it reaches ${esc(reaches)}, vendored code)`),
  ];
}

const listOf = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

// NB-55: the runners found, as an offer, or with --tests-by-name as a ratchet each, and its cost.
function byNameRatchets(places, options) {
  if (!options['tests-by-name']) return {};
  if (places.length === 0) fail('--tests-by-name: no test runner found (vitest, jest, pytest, go, cargo)');
  return Object.fromEntries(places.map(({ runner, dirs }) => [`tests-${runner}`, byNameRatchet(runner, dirs)]));
}

// NB-217 to NB-219: the install named is the one of the project, read from its lockfile and its files.
// NB-216: with --github the workflow lists the tests in a job of its own; without, the way to do it.
const LISTED_BY_WORKFLOW = 'the workflow lists the tests in a job of its own, tests-listed, and the check reads that listing without running code of the change';
const LISTED_BY_HAND = 'in CI, list the tests in a job of their own with noback list-tests --out <file>, and pass that file to noback check --listings <file>, so that the check runs no code of the change';
function byNameLines(places, options, plan) {
  if (!options['tests-by-name']) {
    return places.map(({ runner }) => `tests by name: ${runner} found; noback init --tests-by-name adds tests-${runner}, which runs code of the change on every check (see the README)`);
  }
  return [...places.map(({ runner, dirs }) => {
    const where = dirs.length === 1 && dirs[0] === '.' ? '' : ` in ${listOf(dirs)}`;
    return `tests-${runner} runs "${RUNNERS[runner].run}"${where} on every check: that runs code of the change, so CI installs the dependencies first (${plan.advice[runner]}); a test moved or renamed with the same body passes, any other test that goes needs a record`;
  }), ...(places.length > 0 ? [options.github ? LISTED_BY_WORKFLOW : LISTED_BY_HAND] : []), ...buildLines(plan, options)];
}

// NB-469: the build the job of the listings runs before it lists, or where to add one.
function buildLines(plan, options) {
  if (plan.built === null) return [];
  const job = options.github ? 'the job tests-listed' : 'the job that lists the tests';
  if (plan.build !== null) return [`${job} runs "${plan.build}" after the install, since ${plan.built}`];
  const where = options.github ? ` in ${WORKFLOW_FILE}` : '';
  return [`${job} builds nothing before it lists the tests: when they import built files, add the build step after the install${where}`];
}

// NB-47: what the existing CODEOWNERS misses, in the words of a person who has to add it.
function ownerAdvice(found, logins, guard) {
  if (found === null) return [];
  const missing = missingOwnerLines(found, logins, { guard });
  if (missing === null) return [`${found.file} uses a pattern this version cannot read: check by hand that it gives an owner to /.noback/, /${CONFIG_FILE}${guard ? ', /.claude/' : ''} and /.github/`];
  if (missing.length === 0) return [];
  return [`${found.file} gives no owner to some files of the rules; add these lines to it:\n${missing.map((line) => `  ${line}`).join('\n')}`];
}

// NB-58: the merge rule of the lock, written where there is no .gitattributes, else named.
function attributesAdvice(existing) {
  if (existing === undefined) return [];
  if (existing === null) return [`wrote ${ATTRIBUTES_FILE}: ${ATTRIBUTES_LINE}, so that two branches that both moved the lock meet in a conflict, which noback merge-lock --resolve settles`];
  return hasLockMergeRule(existing) ? [] : [`${ATTRIBUTES_FILE} has no merge rule for ${LOCK_FILE}; add this line to it: ${ATTRIBUTES_LINE}`];
}

// NB-526: npm noted no hash for this copy, so the workflow names the version alone.
const NO_INTEGRITY = `the workflow names the version of Noback and not its hash, which npm did not note for this copy: add NOBACK_INTEGRITY under NOBACK_VERSION in ${WORKFLOW_FILE}, with what "npm view ${PACKAGE}@${VERSION} dist.integrity" prints`;

function nextSteps(options) {
  if (options.record && !options.github) return [RECORD_NEXT];
  if (options.signed && !options.github) return ['next: commit the files written, then run "noback check --base <your main branch>" on every change'];
  const steps = options.github
    ? [`commit the files written, push them, and open a pull request: the check "${CHECK_NAME}" runs on it`, PROTECT, RULESET]
    : [
      `run "noback check --base <your main branch> --tight" on every pull request (on GitHub Actions: the workflow of noback init --github, in the README)`,
      'commit the files written, push them, and open a pull request',
      PROTECT.replace(`the status check "${CHECK_NAME}"`, 'that check'),
    ];
  return ['next:', ...steps.map((step, index) => `  ${index + 1}. ${step}`)];
}

// NB-527: a repository that adopted Noback before 0.2.3 runs it through the action RiftSeed/noback,
// which is no longer published: the steps that take its place, and the record that change needs.
function fromTheAction(root, tracked, main) {
  const files = nobackWorkflows(root, tracked).map((path) => [path, actionSteps(readOptional(root, path) ?? '')]).filter(([, steps]) => steps !== null);
  if (files.length === 0) return [];
  return [
    'this repository still runs Noback through the action RiftSeed/noback, which is no longer published: new versions come only from npm.',
    'To move, in a change of its own:',
    ...files.flatMap(([path, steps]) => steps.flatMap(({ job, uses, lines }) => [
      `  in ${esc(path)}${job === null ? '' : `, job ${esc(job)}`}, put these steps in the place of the step "uses: ${esc(uses)}" and its "with:":`,
      '', ...lines, '',
    ])),
    `  then write the record of that edit, commit it with the change and have it approved: noback deviate --judge --base ${/^[\w./-]+$/.test(main) ? `origin/${main}` : '<your main branch>'} --why "Noback comes from npm"`,
  ];
}

// NB-162: with --github, each Makefile by the targets the test steps of the workflows make.
function madeMakefiles(root, tracked) {
  const readText = (path) => {
    if (!tracked.includes(path)) return null;
    try {
      return readFileSync(join(root, path), 'utf8');
    } catch {
      return null;
    }
  };
  const workflows = WORKFLOW_GLOBS.map(compileGlob).flatMap((glob) => tracked.filter((path) => glob.test(path) && path !== WORKFLOW_FILE)).map(readText).filter((text) => text !== null);
  const names = makeScriptNames(tracked.filter((path) => MAKEFILE.test(path)).map((path) => [path, readText(path)]).filter(([, text]) => text !== null));
  return [...madeTargets(workflows, readText, names, tracked)].map(([path, sections]) => ({ path, sections, note: `by the targets a test step makes: ${sections.join(', ')}` }));
}

// NB-14, NB-47
export function runInit(io, options = {}) {
  const root = repoRoot(io.cwd);
  const logins = initLogins(options);
  const key = options.signed ? readPublicKey(io.cwd, options.key) : null;
  // NB-93: with noback.json there already, --signed moves it to mode signed where that is no loosening.
  if (key !== null && existsSync(join(root, CONFIG_FILE))) {
    io.out(`${switchToSigned(root, key).join('\n')}\n`);
    return 0;
  }
  const signed = key !== null;
  const review = !options.record && !signed;
  const owners = review || options.github;
  const found = owners ? codeownersInTree(root) : null;
  const attributes = owners ? readOptional(root, ATTRIBUTES_FILE) : undefined;
  const tracked = trackedPaths(root);
  const tests = testGlobs(tracked, { pythonFiles: pythonFilesOf((path) => readOptional(root, path)) });
  // NB-53: the configurations of the tools, by path, then the optional globs.
  const detectedTools = detectJudge(root, tracked);
  const made = options.github ? madeMakefiles(root, tracked).filter(({ path }) => !detectedTools.paths.some((entry) => entry.path === path)) : [];
  const tools = { ...detectedTools, paths: [...detectedTools.paths, ...made] };
  const detected = { ...tools, sectioned: [...(options.github ? WORKFLOW_GLOBS.map((glob) => ({ glob, sections: [TEST_STEPS] })) : []), ...tools.sectioned] };
  const { sectioned } = detected;
  const judge = [
    ...detected.paths.map(({ path, sections }) => (sections === undefined ? path : { glob: path, sections })), ...detected.optional.map((glob) => ({ glob, optional: true, ...(detected.optionalSections[glob] === undefined ? {} : { sections: detected.optionalSections[glob] }) })),
    // NB-82, NB-85: the test steps of every workflow, and the settings that change how scripts run.
    ...sectioned.map(({ glob, sections }) => ({ glob, optional: true, sections })),
    // NB-77: the workflow init writes, and the workflows that already run Noback.
    ...(options.github ? [...nobackWorkflows(root, tracked).filter((path) => path !== WORKFLOW_FILE), { glob: WORKFLOW_FILE, optional: true }] : []),
  ];
  const guard = tracked.includes(GUARD_FILE);
  const branch = options.github ? defaultBranch(root) : null;
  const runners = runnerPlaces(root, tracked);
  const plan = options['tests-by-name'] ? installPlan(root, tracked, runners) : null;
  const typescript = hasTypeScript(tracked);
  const python = hasPython(tracked);
  // NB-450: the oldest Python the project declares decides which version conditions hold for all it supports.
  const readRoot = (path) => (tracked.includes(path) ? readOptional(root, path) : null);
  const pythonFloor = python ? declaredFloor(readRoot, readRoot, 'python').after : null;
  const base = starterConfig(tests, { typescript, python, typeTests: typeTestGlobs(tracked), pythonFloor });
  const ratchets = { ...base.ratchets, ...byNameRatchets(runners, options) };
  const approval = signed ? SIGNED_APPROVAL : review ? { mode: 'review', approvers: APPROVERS_FILE } : { mode: 'record' };
  const starter = { ...base, judge, approval, ratchets };
  const config = validateConfig(starter);
  const planned = [CONFIG_FILE, LOCK_FILE, ...(review ? [APPROVERS_FILE] : []), ...(signed ? [SIGNERS_FILE] : []), ...(owners && found === null ? [CODEOWNERS_FILE] : []), ...(options.github ? [WORKFLOW_FILE] : [])];
  for (const file of planned) {
    if (!existsSync(join(root, file))) continue;
    const move = fromTheAction(root, tracked, branch?.name ?? defaultBranch(root).name);
    if (move.length > 0) io.out(`${move.join('\n')}\n`);
    fail(`${file} already exists, init will not overwrite it`);
  }
  // NB-40: in an empty repository the starter globs reach nothing, and the reason is not the globs.
  if (tracked.length === 0) fail('git tracks no file here yet: add your files (git add), then run noback init');
  // Measure first: a failed measure must leave no file behind.
  searchAll(root, Object.entries(config.ratchets));
  const entries = Object.entries(config.ratchets).map(([name, def]) => [name, starterValue(name, def, root)]);
  const texts = {
    [CONFIG_FILE]: `${JSON.stringify(starter, null, 2)}\n`,
    [LOCK_FILE]: stringify({ version: 1, ratchets: Object.fromEntries(entries) }),
    [APPROVERS_FILE]: approversText(logins),
    [SIGNERS_FILE]: signed ? signersText(signerEmail(root), key) : '',
    [CODEOWNERS_FILE]: codeownersText(logins, starter.judge, { guard, packageJson: !options['no-package-json-owner'] }),
    [WORKFLOW_FILE]: options.github ? workflowText(branch.name, plan) : '',
  };
  const extra = attributes === null ? [[ATTRIBUTES_FILE, attributesText()]] : [];
  writeAll(root, [...planned.map((file) => [file, texts[file]]), ...extra]);
  const width = Math.max(...entries.map(([name]) => name.length));
  const values = entries.map(([name, value]) => `  ${name.padEnd(width)}   ${brief(config.ratchets[name].type, value, true)}`);
  const who = logins.length > 0 ? `A step back needs the approval of ${logins.map((login) => `@${login}`).join(' or ')} on the pull request (mode review).` : NOBODY_YET;
  const lines = [
    `wrote ${listOf(planned)}`, '', ...values, '', ...(tests.length === 0 ? [ABOUT_THREE] : [aboutLine(typescript, python), ...languageLines(tracked)]), ABOUT_TEXT,
    ...(tests.length > 0 ? [] : [NO_TESTS]),
    ...judgeLines(detected),
    ...byNameLines(runners, options, plan),
    ...(signed ? signedLines(signerEmail(root), key.given) : [review ? who : RECORD_LINE]),
    ...(review && logins.length === 1 ? [oneApprover(logins[0])] : []),
    ...(!review && options.github && found === null ? [`the lines of ${CODEOWNERS_FILE} have no owner yet: mode record needs one in CI, add a login at the end of each line`] : []),
    ...ownerAdvice(found, logins, guard),
    ...(owners && found === null && !options['no-package-json-owner'] && starter.judge.some((entry) => typeof entry !== 'string' && /(?:^|\/)package\.json$/.test(entry.glob))
      ? [`${CODEOWNERS_FILE} gives package.json to its owners, so a dependency bump waits for them too; Noback judges its test scripts either way (noback init --no-package-json-owner leaves the line out)`] : []),
    ...(branch?.fallback ? [`warning: origin/HEAD is not set, so the workflow checks the pushes to "${esc(branch.name)}", the branch checked out; if the default branch is another, change it in ${WORKFLOW_FILE} (git remote set-head origin --auto sets origin/HEAD)`] : []),
    ...attributesAdvice(attributes),
    ...(options.github && installedIntegrity() === null ? [NO_INTEGRITY] : []),
    ...nextSteps(options),
  ];
  io.out(`${lines.join('\n')}\n`);
  return 0;
}
