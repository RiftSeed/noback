import { DEFAULT_TIMEOUT_S } from './config.mjs';
import { deepEqual } from './util.mjs';

// The fields of a ratchet that decide what it measures (NB-17, NB-33).
export const FIELDS = ['type', 'better', 'run', 'match', 'timeout'];

export function effectiveField(ratchet, field) {
  if (field === 'timeout') return ratchet.timeout ?? DEFAULT_TIMEOUT_S;
  return ratchet[field] ?? null;
}

export const changedFields = (before, after) =>
  FIELDS.filter((field) => !deepEqual(effectiveField(before, field), effectiveField(after, field)));

export const ratchetFields = (ratchet) => Object.fromEntries(FIELDS.map((field) => [field, effectiveField(ratchet, field)]));
