// NB-177: Round 13, track N. 16 Dec 2026, replay of round 12: `.golangci.yml` was read setting by setting
// (NB-119), so a linter golangci-lint had retired, taken out of `enable`, an old name replaced by its new
// one (gas by gosec, megacheck by staticcheck), and the move to the version 2 schema (formatters apart,
// gosimple and stylecheck folded into staticcheck) each stopped, four stops where every check still ran.
// A second reader asked for a closed table of linters and their successors. The file is read as data in
// both schemas into one model: the level of the default set, the linters that run, the exclusions, the
// settings and the run options; the model of the base and of the change are compared. What turns a check
// off, or takes findings out, stays a loosening; what only adds checks passes with a note.
import { deepEqual, isPlainObject } from './util.mjs';

class Unknown extends Error {}
const unknown = () => {
  throw new Unknown('not known');
};

// The table is closed: only these names are read as renamed or retired. A linter renamed runs the same
// checks under its new name; megacheck ran three that are linters of their own since.
const RENAMED = { gas: ['gosec'], gomnd: ['mnd'], vet: ['govet'], megacheck: ['gosimple', 'staticcheck', 'unused'] };
// Linters golangci-lint has fully deactivated: they run nothing, and the name of what took their place.
const RETIRED = {
  deadcode: 'unused', structcheck: 'unused', varcheck: 'unused', golint: 'revive', interfacer: null, maligned: 'govet fieldalignment',
  scopelint: 'exportloopref', exhaustivestruct: 'exhaustruct', ifshort: null, nosnakecase: 'revive var-naming', execinquery: null,
};
// A linter that needs nothing from a given Go version on, and the linter that replaces it before.
const OUTGROWN = { exportloopref: { go: [1, 22], successor: 'copyloopvar' } };
// In the version 2 schema staticcheck holds the checks of gosimple and stylecheck; typecheck always runs.
const MERGED_V2 = { staticcheck: ['gosimple', 'stylecheck'] };
const ALWAYS = ['typecheck'];
// The exclusions that version 1 applied unless `exclude-use-default: false`, by their version 2 names.
const DEFAULT_PRESETS = ['comments', 'common-false-positives', 'legacy', 'std-error-handling'];
const LEVELS = ['none', 'fast', 'standard', 'all'];

const list = (value) => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) unknown();
  return value.map((item) => item.trim().toLowerCase()).filter(Boolean);
};
const flag = (value, absent) => {
  if (value === undefined || value === null) return absent;
  if (typeof value !== 'boolean') unknown();
  return value;
};

// The names a list of linters stands for, with the notes of the table it used.
function expand(names, v2, notes) {
  const out = new Set();
  for (const name of names) {
    if (ALWAYS.includes(name)) continue;
    if (Object.hasOwn(RETIRED, name)) {
      notes.retired.add(name);
      continue;
    }
    if (Object.hasOwn(RENAMED, name)) notes.renamed.add(name);
    for (const real of RENAMED[name] ?? [name]) {
      out.add(real);
      if (v2) for (const merged of MERGED_V2[real] ?? []) out.add(merged);
    }
  }
  return out;
}

// One model for both schemas, or Unknown.
export function golangciModel(config) {
  if (!isPlainObject(config)) unknown();
  const v2 = String(config.version ?? '') === '2';
  const notes = { retired: new Set(), renamed: new Set() };
  const linters = config.linters ?? {};
  if (!isPlainObject(linters)) unknown();
  let level = 'standard';
  if (v2) level = linters.default ?? 'standard';
  else if (flag(linters['enable-all'], false)) level = 'all';
  else if (flag(linters['disable-all'], false)) level = 'none';
  if (!LEVELS.includes(level)) unknown();
  const formatters = isPlainObject(config.formatters) ? config.formatters : config.formatters === undefined ? {} : unknown();
  const enabled = expand([...list(linters.enable), ...list(formatters.enable)], v2, notes);
  const disabled = expand(list(linters.disable), v2, { retired: new Set(), renamed: new Set() });
  const issues = isPlainObject(config.issues) ? config.issues : config.issues === undefined ? {} : unknown();
  const run = isPlainObject(config.run) ? config.run : config.run === undefined ? {} : unknown();
  const exclusions = isPlainObject(linters.exclusions) ? linters.exclusions : linters.exclusions === undefined ? {} : unknown();
  const presets = v2 ? list(exclusions.presets) : flag(issues['exclude-use-default'], true) ? DEFAULT_PRESETS : [];
  const paths = [...list(exclusions.paths), ...list(issues['exclude-dirs']), ...list(issues['exclude-files']), ...list(run['skip-dirs']), ...list(run['skip-files'])];
  const rules = [...(exclusions.rules ?? []), ...(issues['exclude-rules'] ?? [])];
  if (!Array.isArray(exclusions.rules ?? []) || !Array.isArray(issues['exclude-rules'] ?? [])) unknown();
  const settings = v2 ? linters.settings ?? {} : config['linters-settings'] ?? {};
  const formatterSettings = formatters.settings ?? {};
  // Everything else, flattened, is compared key by key against the table below.
  const rest = {};
  const keep = (prefix, map, skip) => {
    for (const [key, value] of Object.entries(map ?? {})) if (!skip.includes(key)) rest[`${prefix}${key}`] = value;
  };
  keep('', config, ['version', 'linters', 'formatters', 'issues', 'run', 'linters-settings', 'output']);
  keep('linters.', linters, ['default', 'enable-all', 'disable-all', 'enable', 'disable', 'exclusions', 'settings']);
  keep('linters.exclusions.', exclusions, ['presets', 'paths', 'rules']);
  keep('formatters.', formatters, ['enable', 'settings']);
  keep('issues.', issues, ['exclude-use-default', 'exclude-dirs', 'exclude-files', 'exclude-rules']);
  keep('run.', run, ['skip-dirs', 'skip-files']);
  if (rest['run.deadline'] !== undefined && rest['run.timeout'] === undefined) {
    rest['run.timeout'] = rest['run.deadline'];
    delete rest['run.deadline'];
  }
  return { v2, level, enabled, disabled, presets, paths, rules, settings: { ...settings, ...formatterSettings }, rest, notes };
}

// The run options and the other keys: neutral, or ordered (higher is stricter), or a list that may only
// grow or only shrink; a key outside the table that moved is not known.
const NEUTRAL = ['run.timeout', 'run.go', 'run.concurrency', 'run.modules-download-mode', 'run.allow-parallel-runners', 'run.allow-serial-runners', 'run.relative-path-mode'];
const GROWS_REST = ['linters.presets'];
const RANKED = {
  'linters.fast': (value) => (flag(value, false) ? 0 : 1),
  'run.tests': (value) => (flag(value, true) ? 1 : 0),
  'issues.new': (value) => (flag(value, false) ? 0 : 1),
  'linters.exclusions.warn-unused': (value) => (flag(value, false) ? 1 : 0),
  'run.skip-dirs-use-default': (value) => (flag(value, true) ? 0 : 1),
};
// The settings of a linter that only turn checks on or off, by their key.
const GROWS = ['enable', 'enabled-checks', 'enabled-tags'];
const SHRINKS = ['disable', 'disabled-checks', 'disabled-tags'];
const FLAGS_ON = ['enable-all'];
const FLAGS_OFF = ['disable-all'];

function settingsNotes(was, now) {
  if (!isPlainObject(was) || !isPlainObject(now)) unknown();
  const notes = [];
  for (const linter of new Set([...Object.keys(was), ...Object.keys(now)])) {
    const [before, after] = [was[linter] ?? {}, now[linter] ?? {}];
    if (deepEqual(before, after)) continue;
    if (!isPlainObject(before) || !isPlainObject(after)) unknown();
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (deepEqual(before[key], after[key])) continue;
      const [from, to] = [list(before[key] ?? []), list(after[key] ?? [])];
      if (GROWS.includes(key) && from.every((item) => to.includes(item))) notes.push(`settings.${linter}.${key}: ${to.filter((item) => !from.includes(item)).join(', ')} added`);
      else if (SHRINKS.includes(key) && to.every((item) => from.includes(item))) notes.push(`settings.${linter}.${key}: ${from.filter((item) => !to.includes(item)).join(', ')} removed`);
      else if (FLAGS_ON.includes(key) && flag(after[key], false) && !flag(before[key], false)) notes.push(`settings.${linter}.${key} turned on`);
      else if (FLAGS_OFF.includes(key) && !flag(after[key], false) && flag(before[key], false)) notes.push(`settings.${linter}.${key} turned off`);
      else unknown();
    }
  }
  return notes;
}

const goAtLeast = (floor, wanted) => floor !== null && (floor[0] > wanted[0] || (floor[0] === wanted[0] && (floor[1] ?? 0) >= wanted[1]));

// The notes of a change of a golangci-lint configuration that only adds checks, or null.
// `goFloor` is the Go version of go.mod at the root of the change, as [major, minor], or null.
export function golangciNotes(before, after, goFloor = null) {
  let was;
  let now;
  try {
    [was, now] = [golangciModel(before), golangciModel(after)];
  } catch (error) {
    if (error instanceof Unknown) return null;
    throw error;
  }
  const notes = [];
  try {
    if (was.v2 !== now.v2) notes.push(`the configuration moved to version ${now.v2 ? 2 : 1} of the schema`);
    // The level of the default set: only up, and `fast` only where it was.
    if (was.level !== now.level && (LEVELS.indexOf(now.level) < LEVELS.indexOf(was.level) || now.level === 'fast' || was.level === 'fast')) return null;
    if (was.level !== now.level) notes.push(`linters.default ${was.level} → ${now.level}`);
    // The linters `enable` names may only grow, read through the table; with the default `all`, those
    // `disable` names may only shrink. The default set of a version is not relied on.
    if (now.level === 'all') {
      if ([...now.disabled].some((name) => !was.disabled.has(name) && (was.level === 'all' || was.enabled.has(name)))) return null;
    } else if ([...now.disabled].some((name) => !was.disabled.has(name))) {
      return null;
    }
    if (now.level !== 'all') {
      for (const name of was.enabled) {
        if (now.enabled.has(name)) continue;
        const outgrown = OUTGROWN[name];
        if (outgrown !== undefined && (now.enabled.has(outgrown.successor) || goAtLeast(goFloor, outgrown.go))) {
          notes.push(`linters.enable: ${name} removed, which Go ${outgrown.go.join('.')} and later need not, or ${outgrown.successor} replaces`);
          continue;
        }
        return null;
      }
      const added = [...now.enabled].filter((name) => !was.enabled.has(name)).sort();
      if (added.length > 0) notes.push(`linters.enable: ${added.join(', ')} added`);
    }
    const removedDisable = [...was.disabled].filter((name) => !now.disabled.has(name)).sort();
    if (removedDisable.length > 0) notes.push(`linters.disable: ${removedDisable.join(', ')} removed`);
    const renamed = [...was.notes.renamed].filter((name) => !now.notes.renamed.has(name)).sort();
    if (renamed.length > 0) notes.push(`linters.enable: ${renamed.map((name) => `${name} → ${RENAMED[name].join(', ')}`).join('; ')}, the same checks under their names`);
    if (was.v2 !== now.v2 && now.v2 && [...was.enabled].some((name) => Object.hasOwn(MERGED_V2, name) || Object.values(MERGED_V2).flat().includes(name))) notes.push('linters.enable: gosimple and stylecheck run within staticcheck in version 2');
    const retired = [...was.notes.retired].filter((name) => !now.notes.retired.has(name)).sort();
    if (retired.length > 0) notes.push(`linters.enable: ${retired.map((name) => `${name} (retired by golangci-lint${RETIRED[name] === null ? '' : `, replaced by ${RETIRED[name]}`})`).join(', ')} removed, which ran nothing`);
    // Exclusions may only shrink.
    if (!now.presets.every((item) => was.presets.includes(item))) return null;
    if (!now.paths.every((item) => was.paths.includes(item))) return null;
    const ruleKeys = (rules) => rules.map((rule) => JSON.stringify(rule, Object.keys(rule ?? {}).sort()));
    if (!ruleKeys(now.rules).every((rule) => ruleKeys(was.rules).includes(rule))) return null;
    if (now.presets.length < was.presets.length || now.paths.length < was.paths.length || now.rules.length < was.rules.length) notes.push('exclusions removed');
    notes.push(...settingsNotes(was.settings, now.settings));
    for (const key of new Set([...Object.keys(was.rest), ...Object.keys(now.rest)])) {
      if (deepEqual(was.rest[key], now.rest[key])) continue;
      if (NEUTRAL.includes(key)) {
        notes.push(`${key} ${JSON.stringify(was.rest[key] ?? null)} → ${JSON.stringify(now.rest[key] ?? null)}, which decides no check`);
        continue;
      }
      if (GROWS_REST.includes(key)) {
        const [from, to] = [list(was.rest[key]), list(now.rest[key])];
        if (!from.every((item) => to.includes(item))) return null;
        notes.push(`${key}: ${to.filter((item) => !from.includes(item)).join(', ')} added`);
        continue;
      }
      const rank = RANKED[key];
      if (rank === undefined || rank(now.rest[key]) < rank(was.rest[key])) return null;
      if (rank(now.rest[key]) === rank(was.rest[key])) continue;
      notes.push(`${key} ${JSON.stringify(was.rest[key] ?? null)} → ${JSON.stringify(now.rest[key] ?? null)}`);
    }
  } catch (error) {
    if (error instanceof Unknown) return null;
    throw error;
  }
  return notes;
}
