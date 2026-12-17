// NB-323: Round 16, track Z1. 17 Dec 2026, replay of round 16: a logging library added
// `ignore:unclosed event loop:ResourceWarning` to the `filterwarnings` of pytest, where its only filter
// was `once::Warning`, and stopped. A warning is a failure only where a filter turns it into an error;
// elsewhere pytest reports it in the summary and the run passes, so an `ignore` filter changes no
// outcome. An `ignore` entry added to `filterwarnings`, or a `-W ignore...` option added to `addopts`,
// passes with a note when the same scope of pytest at the base puts no warning in error: no
// `filterwarnings` entry `error` or `error:...`, and no `-W error...` or `-Werror...` in `addopts`.
// Where the base holds one, the entry stays judged, as any filter that may silence an error.
const lines = (value) => {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value)) return value.every((item) => typeof item === 'string') ? value.map((item) => item.trim()) : null;
  return typeof value === 'string' ? value.split('\n').map((line) => line.trim()).filter(Boolean) : null;
};
const tokens = (value) => {
  const text = value === undefined || value === null ? '' : Array.isArray(value) ? value.join(' ') : typeof value === 'string' ? value : null;
  return text === null ? null : text.replace(/-W\s+(\S+)/g, '-W$1').split(/\s+/).filter(Boolean);
};

const ERROR_FILTER = /^error(?::|$)/;
const OPTION_FILTER = /^-W(.*)$/;
export const isIgnoreFilter = (line) => /^ignore(?::|$)/.test(line);
const IGNORE_OPTION = /(?<!\S)-W\s*ignore\S*/g;

// The keys are read as pytest names them in an INI section, or under `ini_options.` in pyproject.toml.
const keyOf = (scope, key) => scope?.[key] ?? scope?.[`ini_options.${key}`];
// Whether a scope of pytest puts some warning in error, or null when it cannot be read.
export function errorsInForce(scope) {
  const [filters, options] = [lines(keyOf(scope, 'filterwarnings')), tokens(keyOf(scope, 'addopts'))];
  if (filters === null || options === null) return null;
  return filters.some((line) => ERROR_FILTER.test(line)) || options.some((token) => OPTION_FILTER.test(token) && ERROR_FILTER.test(OPTION_FILTER.exec(token)[1]));
}

// `filterwarnings` moved by `ignore` entries only, every other entry kept in order, where the base puts
// no warning in error.
export function ignoresAdded(before, after, scope) {
  const [was, now] = [lines(before), lines(after)];
  if (was === null || now === null || errorsInForce(scope) !== false) return false;
  const added = now.filter((line) => !was.includes(line));
  const kept = now.filter((line) => was.includes(line));
  return added.length > 0 && added.every(isIgnoreFilter) && kept.length === was.length && kept.every((line, at) => line === was[at]);
}

// `addopts` of the change without the `-W ignore...` options the base did not write, where the base puts
// no warning in error; as it is otherwise.
export function withoutAddedIgnores(before, after, scope) {
  const text = (value) => (Array.isArray(value) ? value.join(' ') : typeof value === 'string' ? value : null);
  const [was, now] = [text(before) ?? '', text(after)];
  if (now === null || errorsInForce(scope) !== false) return after;
  const kept = new Set((was.match(IGNORE_OPTION) ?? []).map((option) => option.replace(/\s/g, '')));
  return now.replace(IGNORE_OPTION, (option) => (kept.has(option.replace(/\s/g, '')) ? option : ' ')).replace(/\s+/g, ' ').trim();
}
