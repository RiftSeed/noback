import { DEFAULT_TIMEOUT_S } from './config.mjs';
import { deepEqual } from './util.mjs';

// The fields of a ratchet that decide what it measures (NB-17, NB-33, NB-48).
export const FIELDS = ['type', 'better', 'run', 'match', 'format', 'timeout'];

export function effectiveField(ratchet, field) {
  if (field === 'timeout') return ratchet.timeout ?? DEFAULT_TIMEOUT_S;
  return ratchet[field] ?? null;
}

export const changedFields = (before, after) =>
  FIELDS.filter((field) => !deepEqual(effectiveField(before, field), effectiveField(after, field)));

// A ratchet without a format digests as it did before formats existed, so the records already
// written still bind what they accepted.
export const ratchetFields = (ratchet) => Object.fromEntries(FIELDS
  .filter((field) => field !== 'format' || ratchet.format !== undefined)
  .map((field) => [field, effectiveField(ratchet, field)]));
