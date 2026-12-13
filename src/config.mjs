import { fail } from './errors.mjs';
import { isPlainObject, parseJson, sortedUnique } from './util.mjs';

export const CONFIG_FILE = 'safetywire.json';
export const LOCK_FILE = 'safetywire.lock.json';
export const DEVIATIONS_DIR = '.safetywire/deviations';
export const DEFAULT_TIMEOUT_S = 300;

const TYPES = ['number', 'set', 'counts'];
const DIRECTIONS = ['lower', 'higher'];
const MODES = ['record', 'signed'];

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

function stringList(value, where) {
  if (!Array.isArray(value) || !value.every(isText)) fail(`${where}: must be an array of non-empty strings`);
  return value;
}

function validateMatch(raw, where) {
  requireObject(raw, where);
  onlyKeys(raw, ['pattern', 'in'], where);
  if (typeof raw.pattern !== 'string' || raw.pattern === '') fail(`${where}: "pattern" must be a non-empty string`);
  try {
    new RegExp(raw.pattern, 'g');
  } catch (error) {
    throw new Error(`${where}: "pattern" is not a valid regular expression (${error.message})`, { cause: error });
  }
  const globs = stringList(raw.in, `${where}.in`);
  if (globs.length === 0) fail(`${where}: "in" needs at least one glob`);
  return { pattern: raw.pattern, in: globs };
}

function validateWire(name, raw) {
  const where = `wire "${name}"`;
  requireObject(raw, where);
  onlyKeys(raw, ['type', 'better', 'run', 'match', 'timeout', 'why', 'refs'], where);
  if (!TYPES.includes(raw.type)) fail(`${where}: "type" must be one of ${TYPES.join(', ')}`);
  if (!DIRECTIONS.includes(raw.better)) fail(`${where}: "better" must be one of ${DIRECTIONS.join(', ')}`);
  if (!isText(raw.why)) fail(`${where}: "why" is required and must be a non-empty string`);
  const hasRun = raw.run !== undefined;
  const hasMatch = raw.match !== undefined;
  if (hasRun === hasMatch) fail(`${where}: needs exactly one of run or match`);
  const wire = { type: raw.type, better: raw.better, why: raw.why, refs: [] };
  if (raw.refs !== undefined) wire.refs = stringList(raw.refs, `${where}.refs`);
  if (hasRun) {
    if (!isText(raw.run)) fail(`${where}: "run" must be a non-empty string`);
    wire.run = raw.run;
  } else {
    if (raw.type === 'set') fail(`${where}: "match" yields counts or a number, not a set`);
    wire.match = validateMatch(raw.match, `${where}.match`);
  }
  if (raw.timeout !== undefined) {
    const ok = typeof raw.timeout === 'number' && Number.isFinite(raw.timeout) && raw.timeout > 0;
    if (!ok) fail(`${where}: "timeout" must be a positive number of seconds`);
    wire.timeout = raw.timeout;
  }
  return wire;
}

function validateApproval(raw) {
  if (raw === undefined) return { mode: 'record' };
  requireObject(raw, 'approval');
  onlyKeys(raw, ['mode', 'signers'], 'approval');
  if (!MODES.includes(raw.mode)) fail(`approval: "mode" must be one of ${MODES.join(', ')}`);
  if (raw.mode === 'record') {
    if (raw.signers !== undefined) fail('approval: "signers" is only valid in mode signed');
    return { mode: 'record' };
  }
  if (!isText(raw.signers)) fail('approval: mode signed needs "signers", the path of an allowed_signers file');
  return { mode: 'signed', signers: raw.signers };
}

// SW-08, SW-10: strict validation, returns a normalized copy.
export function validateConfig(raw) {
  requireObject(raw, CONFIG_FILE);
  onlyKeys(raw, ['version', 'judge', 'approval', 'wires'], CONFIG_FILE);
  if (raw.version !== 1) fail(`${CONFIG_FILE}: "version" must be 1`);
  const judge = raw.judge === undefined ? [] : stringList(raw.judge, 'judge');
  const wires = requireObject(raw.wires, 'wires');
  if (Object.keys(wires).length === 0) fail('wires: a configuration needs at least one wire');
  const entries = Object.keys(wires).map((name) => {
    if (name === '__proto__') fail('wire name "__proto__" is not allowed');
    return [name, validateWire(name, wires[name])];
  });
  return {
    version: 1,
    judge: sortedUnique(judge),
    approval: validateApproval(raw.approval),
    wires: Object.fromEntries(entries.sort((a, b) => (a[0] < b[0] ? -1 : 1))),
  };
}

export function parseConfig(text, label = CONFIG_FILE) {
  return validateConfig(parseJson(text, label));
}

export const emptyLock = () => ({ version: 1, wires: {} });

export function parseLock(text, label = LOCK_FILE) {
  const raw = requireObject(parseJson(text, label), label);
  onlyKeys(raw, ['version', 'wires'], label);
  if (raw.version !== 1) fail(`${label}: "version" must be 1`);
  return { version: 1, wires: requireObject(raw.wires, `${label}.wires`) };
}
