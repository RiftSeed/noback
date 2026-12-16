// NB-58: two branches that both moved noback.lock.json. As a git merge driver
// (`noback merge-lock %O %A %B`) it settles only what needs no record; after a conflict
// (`noback merge-lock --resolve`) it reads the three stages of the index, keeps the less strict
// where both sides moved, measures, and writes the records of this branch again against the lock
// that results. It never takes a value worse than the lock of the base that no record of this
// branch accepted. Round 6 of the plan to ten (15 Dec 2026, the engineering lead: "no hand-resolved
// conflict in noback.lock.json"; "never ends in covers nothing").
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tightenOne } from './commands.mjs';
import { CONFIG_FILE, DEVIATIONS_DIR, LOCK_FILE, emptyLock, parseLock } from './config.mjs';
import { CHANGED, WHOLE, createRecord, loadWorkingDeviations, writeRecord } from './deviations.mjs';
import { digestLockEntry } from './digest.mjs';
import { escapeText as esc } from './escape.mjs';
import { fail } from './errors.mjs';
import { blobAt, gitOrNull, identity, listAt, repoIdentifier, repoRoot, stagePaths, unmergedEntries } from './git.mjs';
import { globsOf, measureDetailed } from './measure.mjs';
import { searchAll } from './match.mjs';
import { goneKeys, hasFileKeys, lineMoves } from './moved.mjs';
import { brief } from './render.mjs';
import { loadConfig, lockEntry, writeLock } from './state.mjs';
import { todayOf } from './today.mjs';
import { sortedUnique, stringify } from './util.mjs';
import { checkValue, isSame, lockValue, normalizeValue, onlyChanged, worsening } from './values.mjs';

const own = (counts, key) => (Object.hasOwn(counts, key) ? counts[key] : 0);
const ASK_FIRST = '        (an AI agent asks the person first: this is not its decision to take)';
const RESOLVE = 'run noback merge-lock --resolve';

// The less strict of two values that both moved from the ancestor. A per-file count is merged key
// by key by the same rule: the side that moved, else the less strict of the two.
function lessStrict(def, ancestor, ours, theirs) {
  const lower = def.better === 'lower';
  if (def.type === 'number') return lower ? Math.max(ours, theirs) : Math.min(ours, theirs);
  if (def.type === 'set') return lower ? sortedUnique([...ours, ...theirs]) : ours.filter((item) => theirs.includes(item));
  const before = ancestor ?? {};
  const keys = sortedUnique([...Object.keys(before), ...Object.keys(ours), ...Object.keys(theirs)]);
  const merged = keys.map((key) => {
    const [o, a, b] = [own(before, key), own(ours, key), own(theirs, key)];
    if (a === b || b === o) return [key, a];
    if (a === o) return [key, b];
    return [key, lower ? Math.max(a, b) : Math.min(a, b)];
  });
  return Object.fromEntries(merged.filter(([, count]) => count > 0));
}

// NB-58: the side that moved from the ancestor, else the less strict of the two. `how` says which.
export function mergeValue(def, ancestor, ours, theirs) {
  if (isSame(ours, theirs)) return { value: ours, how: 'same' };
  if (isSame(ours, ancestor)) return { value: theirs, how: 'theirs' };
  if (isSame(theirs, ancestor)) return { value: ours, how: 'ours' };
  return { value: lessStrict(def, ancestor, ours, theirs), how: 'both' };
}

const digestOf = (entry) => (entry === undefined ? null : digestLockEntry(entry));

// As a driver: a ratchet that only one side moved is taken from it; one that both moved, to
// different values, is left to a conflict, since a record of either side may name the entry it
// replaced, and this driver sees only the three locks.
function runDriver(io, files) {
  const [ancestorPath, oursPath, theirsPath] = files.map((file) => resolve(io.cwd, file));
  const text = (path) => readFileSync(path, 'utf8');
  const ancestor = text(ancestorPath).trim() === '' ? emptyLock() : parseLock(text(ancestorPath), `${LOCK_FILE} (ancestor)`);
  const [ours, theirs] = [parseLock(text(oursPath), `${LOCK_FILE} (this side)`), parseLock(text(theirsPath), `${LOCK_FILE} (other side)`)];
  const names = sortedUnique([...Object.keys(ours.ratchets), ...Object.keys(theirs.ratchets)]);
  const merged = {};
  const both = [];
  for (const name of names) {
    const [o, a, b] = [ancestor, ours, theirs].map((lock) => digestOf(lockEntry(lock, name)));
    const pick = a === b || b === o ? lockEntry(ours, name) : a === o ? lockEntry(theirs, name) : null;
    if (pick === null) both.push(name);
    else if (pick !== undefined) merged[name] = pick;
  }
  if (both.length > 0) {
    io.out(both.map((name) => `noback merge-lock: ${esc(name)} was moved on both sides: ${RESOLVE}\n`).join(''));
    return 1;
  }
  writeFileSync(oursPath, stringify({ version: 1, ratchets: merged }));
  return 0;
}

function lockAtStage(root, entries, stage) {
  const entry = entries.find((candidate) => candidate.stage === stage);
  if (entry === undefined) return null;
  return parseLock(blobAt(root, entry.sha).toString('utf8'), `${LOCK_FILE} at stage ${stage}`);
}

// The entries of the three stages, merged ratchet by ratchet, with a line for each one that moved.
function mergeLocks(config, [ancestor, ours, theirs]) {
  const names = sortedUnique([...Object.keys(ours.ratchets), ...Object.keys(theirs.ratchets)]);
  const merged = {};
  const lines = [];
  for (const name of names) {
    const [o, a, b] = [ancestor, ours, theirs].map((lock) => lockEntry(lock, name));
    const def = Object.hasOwn(config.ratchets, name) ? config.ratchets[name] : undefined;
    if (def === undefined || a === undefined || b === undefined) {
      const [dO, dA, dB] = [o, a, b].map(digestOf);
      const pick = dA === dB || dB === dO ? a : dA === dO ? b : def === undefined ? null : a ?? b;
      if (pick === null) fail(`${name} was moved on both sides and ${CONFIG_FILE} has no ratchet of that name, so the less strict cannot be told: settle ${LOCK_FILE} by hand`);
      if (pick !== undefined) merged[name] = pick;
      continue;
    }
    const value = (raw) => (raw === undefined || checkValue(def.type, raw) !== null ? undefined : normalizeValue(def.type, raw, name));
    if (value(a) === undefined || value(b) === undefined) fail(`ratchet "${name}": a lock entry of one side is not a ${def.type} value: settle ${LOCK_FILE} by hand`);
    const result = mergeValue(def, value(o), value(a), value(b));
    merged[name] = result.value;
    const line = moveLine(name, def, result, value(a), value(b));
    if (line !== null) lines.push(line);
  }
  return { merged, lines };
}

function moveLine(name, def, result, ours, theirs) {
  if (result.how === 'theirs') return `${esc(name)}: taken from the base`;
  if (result.how === 'ours') return `${esc(name)}: taken from this branch`;
  if (result.how !== 'both') return null;
  if (def.type === 'number') return `${esc(name)}: moved on both sides (this branch ${ours}, the base ${theirs}), the less strict kept: ${result.value}`;
  if (def.type === 'counts') return `${esc(name)}: moved on both sides, merged ${hasFileKeys(def) ? 'file by file' : 'key by key'}`;
  return `${esc(name)}: moved on both sides, the less strict kept: ${def.better === 'lower' ? 'the items of either side' : 'the items both sides hold'}`;
}

// Whether `value` is worse than the lock of the base, by the rule the check uses for a lock (NB-17).
function worseThanBase(root, name, def, value, base, commit) {
  const gone = goneKeys(hasFileKeys(def), base, root);
  const lines = hasFileKeys(def) ? lineMoves(root, name, def, commit, value, base) : null;
  return worsening(def.type, def.better, value, base, gone, lines?.excuse ?? null);
}

// Whether a record made this entry worse, and the value now is no worse than the one it accepted.
function accepts(def, record, entry, value) {
  if (record.from === null || record.to === null || checkValue(def.type, record.from) !== null || checkValue(def.type, record.to) !== null) return false;
  if (def.type === 'number') return worsening('number', def.better, record.to, record.from).length > 0 && worsening('number', def.better, value, record.to).length === 0;
  if (def.type === 'set') {
    const [gained, lost] = entry.change === 'added' ? [record.to, record.from] : [record.from, record.to];
    return gained.includes(entry.item) && !lost.includes(entry.item);
  }
  const [was, now, merged] = [own(record.from, entry.key), own(record.to, entry.key), own(value, entry.key)];
  return def.better === 'lower' ? now > was && merged <= now : now < was && merged >= now;
}

const coverOf = (record) => record.covers.find((entry) => entry.item === `lock:${record.ratchet}`);

// The records of this branch on one ratchet, against the lock that results: kept, written again,
// or removed. Returns the entry the lock keeps (the base's when nothing accepts the step back).
function settleRecords(context, name, def, settled) {
  const { root, theirs, commit, mine, out } = context;
  const value = lockValue(def.type, settled, name);
  const raw = lockEntry(theirs, name);
  const records = mine.filter((entry) => entry.record.ratchet === name);
  if (raw === undefined || checkValue(def.type, raw) !== null) return value;
  const base = lockValue(def.type, raw, name);
  const worse = worseThanBase(root, name, def, value, base, commit);
  const fits = (record) => coverOf(record).was === digestLockEntry(raw) && coverOf(record).digest === digestLockEntry(value);
  if (worse.length === 0) {
    for (const { path, record } of records) {
      if (record.renews !== null) {
        if (!fits(record)) context.rewrite(path, record, def, base, value);
        continue;
      }
      context.remove(path, `${esc(record.id)}: ${esc(name)} is no worse than the lock of the base, so the record would do nothing`);
    }
    return value;
  }
  if (records.length === 1 && fits(records[0].record)) return value;
  if (records.length === 1 && worse.every((entry) => accepts(def, records[0].record, entry, value))) {
    context.rewrite(records[0].path, records[0].record, def, base, value);
    return value;
  }
  for (const { path, record } of records) {
    const why = records.length === 1 ? 'it accepted less than the merge asks' : `it is one of ${records.length} records of this branch, which merge-lock does not join into one`;
    context.remove(path, `${esc(record.id)}: ${why} on ${esc(name)} (${esc(record.why)})`);
  }
  out.failed.push([
    `✖ ${esc(name)}: the merge measures ${brief(def.type, value, hasFileKeys(def))}, worse than ${brief(def.type, base, hasFileKeys(def))} in the lock of the base, and no record of this branch accepts it`,
    `  fix   Fix it. Or a person accepts it, on record: noback deviate ${esc(name)} --why "..."`,
    ASK_FIRST,
  ].join('\n'));
  return base;
}

function recordWriter(root, io, out) {
  const at = `${todayOf(io.env).date}${new Date().toISOString().slice(10)}`;
  const removeFile = (path) => {
    for (const file of [path, `${path}.sig`]) {
      if (!existsSync(join(root, file))) continue;
      rmSync(join(root, file));
      out.staged.push(file);
    }
  };
  return {
    remove(path, text) {
      removeFile(path);
      out.lines.push(`removed ${text}`);
    },
    rewrite(path, record, def, base, value) {
      // NB-19: with an end date the value due back is kept whole, as `deviate` writes it.
      const isWhole = record.until !== null || def.type === 'number';
      const shown = isWhole ? { from: base, to: value } : onlyChanged(def.type, base, value);
      const next = createRecord({
        repo: repoIdentifier(root), covers: [{ item: `lock:${record.ratchet}`, was: digestLockEntry(base), digest: digestLockEntry(value) }],
        ratchet: record.ratchet, ...shown, values: isWhole ? WHOLE : CHANGED, why: record.why, refs: record.refs, by: identity(root), at, until: record.until, renews: record.renews,
      });
      const written = writeRecord(root, next);
      removeFile(path);
      out.staged.push(written);
      out.written.push(written);
      const kept = record.until === null ? 'the same reason' : `the same reason and end date ${record.until}`;
      out.lines.push(`wrote ${esc(record.id)} again as ${esc(next.id)}: ${esc(record.ratchet)} is held against the lock of the base, with ${kept}`);
    },
  };
}

function assertMergeState(root, entries) {
  if (entries.some((entry) => entry.path === CONFIG_FILE)) fail(`${CONFIG_FILE} is not merged yet: resolve it by hand, the rules of both sides are decisions, then ${RESOLVE}`);
  const other = entries.find((entry) => entry.path !== LOCK_FILE);
  if (other !== undefined) fail(`${other.path} is not merged yet: resolve it first (git status), then ${RESOLVE}`);
  const commit = gitOrNull(root, ['rev-parse', '--verify', '--quiet', 'MERGE_HEAD^{commit}']);
  if (commit === null) fail('no merge is in progress here: merge-lock --resolve settles a conflict left by git merge (for a rebase, abort it and merge instead)');
  return commit.trim();
}

// The lock that results, then the value measured where that is not worse, as `tighten` does (NB-12).
function measuredLock(root, config, merged, out) {
  const names = Object.keys(config.ratchets);
  searchAll(root, names.map((name) => [name, config.ratchets[name]]));
  const measured = names.map((name) => measureDetailed(name, config.ratchets[name], root, merged[name] === undefined ? [] : globsOf(config.ratchets[name])).value);
  const result = { ...merged };
  names.forEach((name, index) => {
    const step = tightenOne(root, name, config.ratchets[name], merged[name], measured[index]);
    result[name] = step.kept;
    if (step.worse) out.failed.push(`✖ ${step.line}`);
    else if (!step.line.startsWith('unchanged')) out.lines.push(step.line);
  });
  return result;
}

function nextSteps(config, out) {
  if (out.failed.length > 0) return ['next: settle what is named above, git add what it changes, then git commit --no-edit'];
  if (config.approval.mode !== 'signed' || out.written.length === 0) return ['next: git commit --no-edit'];
  return [
    ...out.written.map((path) => `sign: ssh-keygen -Y sign -f <your key> -n noback ${esc(path)}`),
    'then: git add .noback',
    'next: git commit --no-edit',
  ];
}

function runResolve(io) {
  const root = repoRoot(io.cwd);
  const entries = unmergedEntries(root);
  const stages = entries.filter((entry) => entry.path === LOCK_FILE);
  if (stages.length === 0) {
    io.out(`nothing to resolve: ${LOCK_FILE} has no merge conflict\n`);
    return 0;
  }
  const commit = assertMergeState(root, entries);
  const [ancestor, ours, theirs] = [1, 2, 3].map((stage) => lockAtStage(root, stages, stage));
  if (ours === null || theirs === null) fail(`${LOCK_FILE} was removed on one side of the merge: settle it by hand`);
  const config = loadConfig(root);
  const out = { lines: [], failed: [], staged: [LOCK_FILE], written: [] };
  const { merged, lines } = mergeLocks(config, [ancestor ?? emptyLock(), ours, theirs]);
  out.lines.push(...lines);
  const measured = measuredLock(root, config, merged, out);
  // The branch merged in is the base: what it holds of the records cannot change.
  const inBase = new Set(listAt(root, commit, DEVIATIONS_DIR).map((entry) => entry.path));
  const mine = loadWorkingDeviations(root).records.filter((entry) => !inBase.has(entry.path) && entry.record.ratchet !== null);
  const context = { root, theirs, commit, mine, out, ...recordWriter(root, io, out) };
  const settled = { ...measured };
  for (const name of Object.keys(config.ratchets)) {
    if (settled[name] !== undefined) settled[name] = settleRecords(context, name, config.ratchets[name], settled[name]);
  }
  writeLock(root, settled);
  stagePaths(root, sortedUnique(out.staged));
  const staged = `staged ${sortedUnique(out.staged).map(esc).join(', ')}`;
  io.out(`${[...out.lines, ...out.failed, staged, ...nextSteps(config, out)].join('\n')}\n`);
  return out.failed.length > 0 ? 1 : 0;
}

export function runMergeLock(io, positionals, options) {
  if (options.resolve) {
    if (positionals.length > 0) fail('merge-lock --resolve takes no file');
    return runResolve(io);
  }
  if (positionals.length !== 3) fail('merge-lock takes the three files git passes to a merge driver (%O %A %B), or --resolve after a conflict');
  return runDriver(io, positionals);
}
