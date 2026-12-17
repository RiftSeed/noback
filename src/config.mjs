import { posix } from 'node:path';
import { fail } from './errors.mjs';
import { FORMATS } from './formats.mjs';
import { isPlainObject, parseJson, sortedUnique } from './util.mjs';
import { CONFTEST_FILE, HEADER_FILE, HEADER_NAME, NOX_SESSIONS, NOXFILE, PYTEST_HOOKS, PYTEST_PLUGINS, SECTION_FILE, SETUP_PY, SECTION_FILES_TEXT, SECTION_NAME, TEST_STEPS, YAML_FILE } from './sections.mjs';

export const CONFIG_FILE = 'noback.json';
export const LOCK_FILE = 'noback.lock.json';
export const DEVIATIONS_DIR = '.noback/deviations';
export const DEFAULT_TIMEOUT_S = 300;
const MIN_TIMEOUT_S = 1;
const MAX_TIMEOUT_S = 3600;

const TYPES = ['number', 'set', 'counts'];
const DIRECTIONS = ['lower', 'higher'];
const MODES = ['record', 'review', 'signed'];
const MIN_REASON = 10;

export function onlyKeys(object, allowed, where) {
  for (const key of Object.keys(object)) {
    if (!allowed.includes(key)) fail(`${where}: unknown field "${key}"`);
  }
}

export function requireObject(value, where) {
  if (!isPlainObject(value)) fail(`${where}: must be an object`);
  return value;
}

const isText = (value) => typeof value === 'string' && value.trim() !== '';

// NB-10: C0, DEL, C1, U+2028 and U+2029 can forge or hide a line of output.
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const NAME = /^[A-Za-z0-9._-]{1,64}$/;

function stringList(value, where) {
  if (!Array.isArray(value) || !value.every(isText)) fail(`${where}: must be an array of non-empty strings`);
  return value;
}

function validateMatch(raw, where) {
  requireObject(raw, where);
  onlyKeys(raw, ['pattern', 'narrow', 'in', 'rows', 'runner_include', 'skip_strings'], where);
  if (raw.rows !== undefined && typeof raw.rows !== 'boolean') fail(`${where}: "rows" must be true or false`);
  // NB-425: a match that starts inside a plain string literal is text, not counted.
  if (raw.skip_strings !== undefined && typeof raw.skip_strings !== 'boolean') fail(`${where}: "skip_strings" must be true or false`);
  // NB-207: count only the test files that the include of their runner reaches, where it is read as data.
  if (raw.runner_include !== undefined && typeof raw.runner_include !== 'boolean') fail(`${where}: "runner_include" must be true or false`);
  validPattern(raw.pattern, `${where}: "pattern"`);
  // NB-74: the findings of `pattern` that name their rule or code on one line.
  if (raw.narrow !== undefined) validPattern(raw.narrow, `${where}: "narrow"`);
  const globs = stringList(raw.in, `${where}.in`);
  if (globs.some((glob) => glob === '!')) fail(`${where}: "in" has a glob that is only "!"`);
  if (!globs.some((glob) => !glob.startsWith('!'))) fail(`${where}: "in" needs at least one glob that does not start with "!"`);
  return { pattern: raw.pattern, ...(raw.narrow === undefined ? {} : { narrow: raw.narrow }), in: globs, ...(raw.rows === undefined ? {} : { rows: raw.rows }), ...(raw.runner_include === undefined ? {} : { runner_include: raw.runner_include }), ...(raw.skip_strings === undefined ? {} : { skip_strings: raw.skip_strings }) };
}

function validPattern(pattern, where) {
  if (typeof pattern !== 'string' || pattern === '') fail(`${where} must be a non-empty string`);
  let regex;
  try {
    regex = new RegExp(pattern, 'gm');
  } catch (error) {
    throw new Error(`${where} is not a valid regular expression (${error.message})`, { cause: error });
  }
  // A pattern that matches the empty text matches between any two characters: it counts positions, not findings.
  if (regex.test('')) fail(`${where} matches the empty text, so it would count every position of every file`);
}

function validateRatchet(name, raw) {
  const where = `ratchet "${name}"`;
  requireObject(raw, where);
  onlyKeys(raw, ['type', 'better', 'run', 'match', 'format', 'timeout', 'why', 'refs'], where);
  if (!TYPES.includes(raw.type)) fail(`${where}: "type" must be one of ${TYPES.join(', ')}`);
  if (!DIRECTIONS.includes(raw.better)) fail(`${where}: "better" must be one of ${DIRECTIONS.join(', ')}`);
  if (!isText(raw.why)) fail(`${where}: "why" is required and must be a non-empty string`);
  if (CONTROL.test(raw.why)) fail(`${where}: "why" must not contain a control character`);
  const hasRun = raw.run !== undefined;
  const hasMatch = raw.match !== undefined;
  if (hasRun === hasMatch) fail(`${where}: needs exactly one of run or match`);
  const ratchet = { type: raw.type, better: raw.better, why: raw.why, refs: [] };
  if (raw.refs !== undefined) ratchet.refs = stringList(raw.refs, `${where}.refs`);
  if (ratchet.refs.some((ref) => CONTROL.test(ref))) fail(`${where}: "refs" must not contain a control character`);
  if (hasRun) {
    if (!isText(raw.run)) fail(`${where}: "run" must be a non-empty string`);
    ratchet.run = raw.run;
  } else {
    if (raw.type === 'set') fail(`${where}: "match" yields counts or a number, not a set`);
    ratchet.match = validateMatch(raw.match, `${where}.match`);
    if (ratchet.match.narrow !== undefined && (raw.type !== 'counts' || raw.better !== 'lower')) fail(`${where}: "match.narrow" is only valid on a counts ratchet where lower is better`);
  }
  // NB-48: the output of a test runner, read by the tool's own parser.
  if (raw.format !== undefined) {
    if (!FORMATS.includes(raw.format)) fail(`${where}: "format" must be one of ${FORMATS.join(', ')}`);
    if (raw.type !== 'set') fail(`${where}: "format" is only valid on a set`);
    if (!hasRun) fail(`${where}: "format" is only valid with run`);
    ratchet.format = raw.format;
  }
  if (raw.timeout !== undefined) {
    const ok = Number.isInteger(raw.timeout) && raw.timeout >= MIN_TIMEOUT_S && raw.timeout <= MAX_TIMEOUT_S;
    if (!ok) fail(`${where}: "timeout" must be a whole number of seconds from ${MIN_TIMEOUT_S} to ${MAX_TIMEOUT_S}`);
    ratchet.timeout = raw.timeout;
  }
  return ratchet;
}

// NB-10: the mode is stated, so that a step back is never left to a default nobody chose. A base
// written before 0.2 has no such field, and there it meant mode `record`: the change that adds it
// must be judged by something.
const REQUIRED_APPROVAL = '"approval" is required: { "mode": "review", "approvers": ".noback/approvers" }, { "mode": "signed", "signers": "<allowed_signers file>" } or { "mode": "record" }';

function validateApproval(raw, { base }) {
  if (raw === undefined) {
    if (base) return { mode: 'record' };
    fail(`${CONFIG_FILE}: ${REQUIRED_APPROVAL}`);
  }
  requireObject(raw, 'approval');
  onlyKeys(raw, ['mode', 'signers', 'approvers', 'without_codeowners'], 'approval');
  if (!MODES.includes(raw.mode)) fail(`approval: "mode" must be one of ${MODES.join(', ')}`);
  if (raw.approvers !== undefined && raw.mode !== 'review') fail('approval: "approvers" is only valid in mode review');
  if (raw.without_codeowners !== undefined && raw.mode !== 'record') fail('approval: "without_codeowners" is only valid in mode record');
  if (raw.mode === 'record') {
    if (raw.signers !== undefined) fail('approval: "signers" is only valid in mode signed or review');
    if (raw.without_codeowners === undefined) return { mode: 'record' };
    // NB-45: the reason mode `record` goes without a code owner, shown on every run.
    const reason = raw.without_codeowners;
    if (typeof reason !== 'string' || reason.trim().length < MIN_REASON) fail(`approval: "without_codeowners" needs a reason of at least ${MIN_REASON} characters`);
    if (CONTROL.test(reason)) fail('approval: "without_codeowners" must not contain a control character');
    return { mode: 'record', without_codeowners: reason };
  }
  if (raw.mode === 'review') {
    if (!isText(raw.approvers)) fail('approval: mode review needs "approvers", the path of a file with one GitHub login per line');
    approvalPath(raw.approvers, 'approvers');
    if (raw.signers !== undefined && !isText(raw.signers)) fail('approval: "signers" must be the path of an allowed_signers file');
    return raw.signers === undefined ? { mode: 'review', approvers: raw.approvers } : { mode: 'review', approvers: raw.approvers, signers: raw.signers };
  }
  if (!isText(raw.signers)) fail('approval: mode signed needs "signers", the path of an allowed_signers file');
  return { mode: 'signed', signers: raw.signers };
}

// NB-23, NB-44: a file of the approval setting, as a path inside the repository.
function approvalPath(text, field) {
  const path = posix.normalize(text);
  if (posix.isAbsolute(path) || path.split('/').includes('..')) fail(`approval.${field} "${path}" must be inside the repository`);
  return path;
}

export const approversPath = (approval) => approvalPath(approval.approvers, 'approvers');

// NB-23: the list of signers, as a path inside the repository.
export const signersPath = (approval) => approvalPath(approval.signers, 'signers');

// NB-46: a judge entry is a glob, or { "glob": "...", "optional": true } for a glob that may reach
// no file. The normal form keeps a plain glob as a string, so a judge without optional globs reads,
// and is digested, as before; the entries are sorted by glob.
// NB-60: an entry may name the sections of the file that are judged ({ "glob": "pyproject.toml",
// "sections": ["tool.ruff"] }), sorted and without repeats; without them the whole file is judged.
const sameList = (a, b) => (a === null ? b === null : b !== null && a.length === b.length && a.every((item, index) => item === b[index]));

function judgeSections(entry, glob) {
  if (!isPlainObject(entry) || entry.sections === undefined) return null;
  const { sections } = entry;
  if (!Array.isArray(sections) || sections.length === 0 || !sections.every((name) => typeof name === 'string' && SECTION_NAME.test(name))) {
    fail(`judge: "sections" must be a non-empty list of section names (letters, digits, _ . : -, or a header such as [testenv:py*]) for "${glob}"`);
  }
  // NB-123: the hooks of a conftest.py.
  if (sections.includes(PYTEST_HOOKS)) {
    if (sections.length > 1 || !CONFTEST_FILE.test(glob)) fail(`judge: "${PYTEST_HOOKS}" stands alone, on a glob that names conftest.py files, and "${glob}" does not`);
    return sections;
  }
  // NB-163: the sessions of a noxfile.py.
  if (sections.includes(NOX_SESSIONS)) {
    if (sections.length > 1 || !NOXFILE.test(glob)) fail(`judge: "${NOX_SESSIONS}" stands alone, on a glob that names noxfile.py files, and "${glob}" does not`);
    return sections;
  }
  // NB-200: the pytest plugins a setup.py registers.
  if (sections.includes(PYTEST_PLUGINS)) {
    if (sections.length > 1 || !SETUP_PY.test(glob)) fail(`judge: "${PYTEST_PLUGINS}" stands alone, on a glob that names setup.py files, and "${glob}" does not`);
    return sections;
  }
  if (!SECTION_FILE.test(glob)) fail(`judge: sections are read only from ${SECTION_FILES_TEXT}, and "${glob}" names none`);
  // NB-82: the test steps of a workflow are one section of their own, in a YAML file only.
  if (sections.includes(TEST_STEPS) && (sections.length > 1 || !YAML_FILE.test(glob))) fail(`judge: "${TEST_STEPS}" stands alone, on a glob that names .yml or .yaml files, and "${glob}" does not`);
  // NB-78: a section written as its header is read only in .cfg and .ini files.
  if (!HEADER_FILE.test(glob) && sections.some((name) => HEADER_NAME.test(name))) fail(`judge: sections written as a header, [name], are read only from .cfg and .ini files, and "${glob}" names none`);
  return sortedUnique(sections);
}

function validateJudge(raw) {
  if (!Array.isArray(raw)) fail('judge: must be an array of globs');
  const optional = new Map();
  const sectionsOf = new Map();
  for (const entry of raw) {
    const isEntry = isText(entry) || (isPlainObject(entry) && isText(entry.glob));
    if (!isEntry) fail('judge: each entry is a glob, or an object with a non-empty "glob" and "optional"');
    if (isPlainObject(entry)) {
      onlyKeys(entry, ['glob', 'optional', 'sections'], 'judge');
      if (entry.optional !== undefined && typeof entry.optional !== 'boolean') fail('judge: "optional" must be true or false');
    }
    const glob = isText(entry) ? entry : entry.glob;
    // `!` leaves files out of a `match`. In the judge it would leave them unguarded, so it is kept free.
    if (glob.startsWith('!')) fail(`judge: "${glob}" starts with !, and a judge glob cannot leave files out`);
    const isOptional = isPlainObject(entry) && entry.optional === true;
    if (optional.has(glob) && optional.get(glob) !== isOptional) fail(`judge: "${glob}" is listed both as optional and not`);
    const sections = judgeSections(entry, glob);
    if (sectionsOf.has(glob) && !sameList(sectionsOf.get(glob), sections)) fail(`judge: "${glob}" is listed with different sections`);
    optional.set(glob, isOptional);
    sectionsOf.set(glob, sections);
  }
  return sortedUnique([...optional.keys()]).map((glob) => {
    const sections = sectionsOf.get(glob);
    if (!optional.get(glob) && sections === null) return glob;
    return { glob, ...(optional.get(glob) ? { optional: true } : {}), ...(sections === null ? {} : { sections }) };
  });
}

// NB-60: the sections judged in the files of a glob, or null when the whole file is.
export const sectionsByGlob = (config) => new Map(config.judge.map((entry) => [typeof entry === 'string' ? entry : entry.glob, typeof entry === 'string' ? null : entry.sections ?? null]));

// NB-46: the globs of a judge, and those of them that may reach no file.
export const judgeGlobs = (config) => config.judge.map((entry) => (typeof entry === 'string' ? entry : entry.glob));
export const optionalGlobs = (config) => config.judge.filter((entry) => typeof entry !== 'string' && entry.optional === true).map((entry) => entry.glob);

// NB-08, NB-10: strict validation, returns a normalized copy.
export function validateConfig(raw, { base = false } = {}) {
  requireObject(raw, CONFIG_FILE);
  onlyKeys(raw, ['version', 'judge', 'approval', 'ratchets'], CONFIG_FILE);
  if (raw.version !== 1) fail(`${CONFIG_FILE}: "version" must be 1`);
  const judge = raw.judge === undefined ? [] : validateJudge(raw.judge);
  const ratchets = requireObject(raw.ratchets, 'ratchets');
  if (Object.keys(ratchets).length === 0) fail('ratchets: a configuration needs at least one ratchet');
  const entries = Object.keys(ratchets).map((name) => {
    if (name === '__proto__') fail('ratchet name "__proto__" is not allowed');
    if (!NAME.test(name)) fail(`ratchet name ${JSON.stringify(name)} is invalid: use 1 to 64 characters from A-Z a-z 0-9 . _ -`);
    return [name, validateRatchet(name, ratchets[name])];
  });
  return {
    version: 1,
    judge,
    approval: validateApproval(raw.approval, { base }),
    ratchets: Object.fromEntries(entries.sort((a, b) => (a[0] < b[0] ? -1 : 1))),
  };
}

export function parseConfig(text, label = CONFIG_FILE, options = {}) {
  return validateConfig(parseJson(text, label), options);
}

export const emptyLock = () => ({ version: 1, ratchets: {} });

export function parseLock(text, label = LOCK_FILE) {
  const raw = requireObject(parseJson(text, label), label);
  onlyKeys(raw, ['version', 'ratchets'], label);
  if (raw.version !== 1) fail(`${label}: "version" must be 1`);
  return { version: 1, ratchets: requireObject(raw.ratchets, `${label}.ratchets`) };
}
