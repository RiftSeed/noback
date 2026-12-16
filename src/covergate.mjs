// NB-233: Round 14, track R. 16 Dec 2026, a fresh evaluator in a Python project changed the test step
// `coverage run -m pytest && coverage report` to end in `coverage report --fail-under=0`, and it passed
// with a note: the step was read around `pytest`, and what came after `&&` was not read. The thresholds a
// workflow gives a coverage tool on its command lines are read in every step of the file, without
// running anything:
//   - `--fail-under` (coverage.py, diff-cover), `--cov-fail-under` (pytest-cov), `--min-coverage`, and
//     `fail_under=` or `cov_fail_under=` given to `-o`, all one total threshold;
//   - `--lines`, `--branches`, `--functions`, `--statements` and `--check-coverage` of c8 and nyc, on a
//     command that runs one of them, and `--100`;
//   - `--coverageThreshold` of Jest (the `global` entries of its JSON), and `--coverage.thresholds.*` of Vitest.
// A threshold lowered, or added below the `fail_under` the coverage configuration of the base states,
// or added at 0, is a loosening; so is one removed when no configuration of the base states one as high.
// A threshold raised, or added above what the configuration states, passes with a note. `-covermode` of
// go picks how coverage is counted, and is no threshold.
import { parseIni, parseToml } from './configdata.mjs';

const TOTAL = ['--fail-under', '--cov-fail-under', '--min-coverage'];
const OVERRIDES = ['-o', '--override-ini'];
const OVERRIDDEN = /^(?:cov_)?fail_under=(.+)$/;
const MEASURES = ['lines', 'branches', 'functions', 'statements'];
const RUNS_C8 = /^(?:c8|nyc)$/;
const VITEST = /^--coverage\.thresholds\.(lines|branches|functions|statements|100)$/;

const words = (text) => [...text.matchAll(/'([^']*)'|"((?:[^"\\]|\\.)*)"|(\S+)/g)].map((found) => found[1] ?? found[2] ?? found[3]);
const valueOf = (text) => (text !== '' && Number.isFinite(Number(text)) ? Number(text) : text);

// The flags of one command: `--name=value` or `--name value`.
function flagsOf(list) {
  const out = [];
  for (let at = 0; at < list.length; at += 1) {
    const word = list[at];
    if (!word.startsWith('-')) continue;
    const eq = word.indexOf('=');
    if (eq > 0) out.push({ name: word.slice(0, eq), value: word.slice(eq + 1).replace(/^(['"])(.*)\1$/, '$2') });
    else out.push({ name: word, value: list[at + 1] !== undefined && !list[at + 1].startsWith('-') ? list[at + 1] : null });
  }
  return out;
}

function jestThresholds(text, put) {
  let value = null;
  try {
    value = JSON.parse(text);
  } catch {
    put('coverageThreshold', text);
    return;
  }
  const global = value?.global;
  if (global === null || typeof global !== 'object') {
    put('coverageThreshold', text);
    return;
  }
  for (const measure of MEASURES) if (global[measure] !== undefined) put(measure, String(global[measure]));
}

// The thresholds of one command, into `put(key, text)`.
function commandGates(list, put) {
  const c8 = list.some((word) => RUNS_C8.test(word));
  for (const { name, value } of flagsOf(list)) {
    if (TOTAL.includes(name) && value !== null) put('total', value);
    else if (OVERRIDES.includes(name) && value !== null && OVERRIDDEN.test(value)) put('total', OVERRIDDEN.exec(value)[1]);
    else if (name === '--coverageThreshold' && value !== null) jestThresholds(value, put);
    else if (VITEST.test(name)) {
      const measure = VITEST.exec(name)[1];
      for (const key of measure === '100' ? MEASURES : [measure]) put(key, measure === '100' ? '100' : value ?? '');
    } else if (c8 && MEASURES.includes(name.slice(2)) && value !== null) put(name.slice(2), value);
    else if (c8 && name === '--100') for (const key of MEASURES) put(key, '100');
    else if (c8 && name === '--check-coverage' && value !== 'false') put('check-coverage', 'on');
  }
  if (c8 && list.includes('check-coverage')) put('check-coverage', 'on');
}

// The thresholds the run scripts give, as key → the strictest value read (a number, or a text).
export function gatesOf(runs) {
  const gates = new Map();
  const put = (key, text) => {
    const value = valueOf(text);
    const was = gates.get(key);
    if (was === undefined || (typeof value === 'number' && typeof was === 'number' && value > was) || (typeof was !== 'number' && typeof value === 'number')) gates.set(key, value);
  };
  for (const run of runs) {
    for (const command of String(run ?? '').split(/\n|&&|\|\||;|\|/)) commandGates(words(command), put);
  }
  return gates;
}

const shown = (key) => (key === 'total' ? 'the total coverage threshold' : key === 'check-coverage' ? '--check-coverage' : `the ${key} coverage threshold`);

// What the change did to the thresholds; `stated` is the `fail_under` of the coverage configuration of
// the base, or null.
export function gatesChange(beforeRuns, afterRuns, stated, out) {
  const [was, now] = [gatesOf(beforeRuns), gatesOf(afterRuns)];
  for (const key of new Set([...was.keys(), ...now.keys()])) {
    const [before, after] = [was.get(key), now.get(key)];
    if (before !== undefined && after !== undefined) {
      if (before === after) continue;
      if (typeof before !== 'number' || typeof after !== 'number') out.loosened.push(`${shown(key)} changed on a command line (${before} → ${after}), not read as a number`);
      else if (after < before) out.loosened.push(`${shown(key)} lowered on a command line (${before} → ${after})`);
      else out.stricter.push(`${shown(key)} raised on a command line (${before} → ${after})`);
    } else if (before !== undefined) {
      const kept = key === 'total' && typeof stated === 'number' && typeof before === 'number' && stated >= before;
      if (kept) out.stricter.push(`${shown(key)} of ${before} removed from a command line, the coverage configuration states ${stated}`);
      else out.loosened.push(`${shown(key)} of ${before} removed from a command line, where no configuration of the base states one as high`);
    } else if (typeof after !== 'number') {
      if (key !== 'check-coverage') out.loosened.push(`${shown(key)} added on a command line (${after}), not read as a number`);
      else out.stricter.push('--check-coverage added on a command line');
    } else if (after <= 0) {
      out.loosened.push(`${shown(key)} added on a command line at ${after}, which lets any coverage pass`);
    } else if (key === 'total' && typeof stated === 'number' && after < stated) {
      out.loosened.push(`${shown(key)} added on a command line at ${after}, below the fail_under of ${stated} the coverage configuration states`);
    } else {
      out.stricter.push(`${shown(key)} added on a command line at ${after}`);
    }
  }
}

const tomlFailUnder = (text) => {
  try {
    return parseToml(text)?.tool?.coverage?.report?.fail_under;
  } catch {
    return undefined;
  }
};
const iniFailUnder = (text, section) => {
  try {
    return parseIni(text)?.[section]?.fail_under;
  } catch {
    return undefined;
  }
};

// The `fail_under` coverage.py reads at the root, where it looks first: `.coveragerc`, then `setup.cfg`,
// `tox.ini` and `pyproject.toml`; null when none states one as a number. `readText(path)` gives a text or null.
export function statedFailUnder(readText) {
  const reads = [
    ['.coveragerc', (text) => iniFailUnder(text, 'report')],
    ['setup.cfg', (text) => iniFailUnder(text, 'coverage:report')],
    ['tox.ini', (text) => iniFailUnder(text, 'coverage:report')],
    ['pyproject.toml', tomlFailUnder],
  ];
  for (const [path, read] of reads) {
    const text = readText(path);
    const found = text === null ? undefined : read(text);
    if (found === undefined || found === null) continue;
    const value = Number(found);
    return Number.isFinite(value) ? value : null;
  }
  return null;
}
