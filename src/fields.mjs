import { DEFAULT_TIMEOUT_S } from './config.mjs';
import { deepEqual } from './util.mjs';

// The fields of a wire that decide what it measures (SW-17, SW-33).
export const FIELDS = ['type', 'better', 'run', 'match', 'timeout'];

export function effectiveField(wire, field) {
  if (field === 'timeout') return wire.timeout ?? DEFAULT_TIMEOUT_S;
  return wire[field] ?? null;
}

export const changedFields = (before, after) =>
  FIELDS.filter((field) => !deepEqual(effectiveField(before, field), effectiveField(after, field)));

export const wireFields = (wire) => Object.fromEntries(FIELDS.map((field) => [field, effectiveField(wire, field)]));
