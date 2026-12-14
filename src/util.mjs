// Deterministic helpers: code-unit ordering and sorted-key JSON.
export const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export const sortedUnique = (items) => [...new Set(items)].sort(cmp);

export const isPlainObject = (value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!isPlainObject(value)) return value;
  const keys = Object.keys(value).sort(cmp);
  return Object.fromEntries(keys.map((key) => [key, canonical(value[key])]));
}

// Two-space indentation, sorted keys, final newline (NB-13).
export const stringify = (value) => `${JSON.stringify(canonical(value), null, 2)}\n`;

export const deepEqual = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

export function parseJson(text, label) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${label}: invalid JSON (${error.message})`, { cause: error });
  }
}
