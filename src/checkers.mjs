// NB-171: Round 12, track M. 16 Dec 2026, replay of round 11: an update of the pre-commit hooks raised
// mypy, and the same change appended `# type: ignore[union-attr]` to a line the new version flags.
// Which checkers a change raises, read by plain text rules from the files that pin them: the `rev` of a
// pre-commit hook, a version in package.json, a pin in pyproject.toml or a requirements file, and the
// version of a package in uv.lock or poetry.lock.
import { readYaml } from './yaml.mjs';

export const CHECKERS = ['mypy', 'pyright', 'ruff', 'eslint'];
// The coded suppression of each checker, as the end of a line: a bare one names no code and is no part of this.
export const APPENDED = {
  mypy: /\s+#\s*type:\s*ignore\[[^\]\n]+\]\s*$/,
  pyright: /\s+#\s*pyright:\s*ignore\[[^\]\n]+\]\s*$/,
  ruff: /\s+#\s*noqa:\s*[A-Z]+[0-9]+(?:\s*,\s*[A-Z]+[0-9]+)*\s*$/,
  eslint: /\s*\/\/\s*eslint-disable-line\s+[@\w/-]+(?:\s*,\s*[@\w/-]+)*\s*$/,
};

const escaped = (name) => name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const versionOf = (text) => {
  const found = /(\d+(?:\.\d+)*)/.exec(String(text ?? ''));
  return found === null ? null : found[1].split('.').map(Number);
};
const compare = (a, b) => {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
  return 0;
};

// pre-commit: each hook id or repo that names a checker, with its rev.
function precommit(text, names = CHECKERS) {
  const doc = readYaml(text ?? '');
  const out = new Map();
  for (const repo of Array.isArray(doc?.repos) ? doc.repos : []) {
    const ids = [String(repo?.repo ?? ''), ...(Array.isArray(repo?.hooks) ? repo.hooks.map((hook) => String(hook?.id ?? '')) : [])].join(' ');
    for (const checker of names) if (new RegExp(`(?<![\\w-])${escaped(checker)}(?![\\w])`).test(ids) && repo.rev !== undefined) out.set(checker, String(repo.rev));
  }
  return out;
}
function packageJson(text, names = CHECKERS) {
  const out = new Map();
  try {
    const value = JSON.parse(text ?? 'null');
    for (const field of ['dependencies', 'devDependencies']) for (const checker of names) if (typeof value?.[field]?.[checker] === 'string') out.set(checker, value[field][checker]);
  } catch {
    // A package.json that does not parse pins nothing.
  }
  return out;
}
function pins(text, names = CHECKERS) {
  const out = new Map();
  for (const checker of names) {
    const found = new RegExp(`["'\\s^](?:${escaped(checker)})\\s*(?:==|>=|~=|===)\\s*([\\d.]+)`, 'm').exec(`\n${text ?? ''}`);
    if (found !== null) out.set(checker, found[1]);
  }
  return out;
}
function locked(text, names = CHECKERS) {
  const out = new Map();
  for (const checker of names) {
    const found = new RegExp(`^name = "${escaped(checker)}"\\r?\\nversion = "([^"]+)"`, 'm').exec(text ?? '');
    if (found !== null) out.set(checker, found[1]);
  }
  return out;
}
const READERS = [
  [/(?:^|\/)\.pre-commit-config\.ya?ml$/, precommit],
  [/(?:^|\/)package\.json$/, packageJson],
  [/(?:^|\/)(?:pyproject\.toml|requirements[\w.-]*\.(?:txt|in)|setup\.cfg)$/, pins],
  [/(?:^|\/)(?:uv|poetry)\.lock$/, locked],
];

// The checkers each changed path raises, as a map from checker to "old → new". `read(path)` gives
// `{ before, after }`, the texts at the base and in the change. NB-270: `names` asks for other packages
// (pylint, oxlint, the plugins of ESLint) by the same readers.
export function raisedCheckers(paths, read, names = CHECKERS) {
  const out = new Map();
  for (const path of paths) {
    const reader = READERS.find(([pattern]) => pattern.test(path))?.[1];
    if (reader === undefined) continue;
    const { before, after } = read(path);
    if (before === null || after === null) continue;
    const [was, now] = [reader(before, names), reader(after, names)];
    for (const [checker, version] of now) {
      const [old, fresh] = [versionOf(was.get(checker)), versionOf(version)];
      if (old !== null && fresh !== null && compare(fresh, old) > 0) out.set(checker, `${was.get(checker)} → ${version}`);
    }
  }
  return out;
}

// NB-421: Round 18, track E1. 17 Dec 2026, replay of round 18: flake8-annotations added to the hooks of
// pre-commit, and the codes of it the project does not follow yet ignored in the same change, stopped as
// a loosening that took a record. A checker or plugin is added by the change when a changed file that
// lists dependencies (a pre-commit configuration, package.json, pyproject.toml, setup.cfg, setup.py,
// tox.ini, a requirements file, a lock of uv or poetry) names it in the change and did not at the base,
// and no file of the base names it (`namedAtBase`): a name is a whole word of letters, digits, `.`, `_`
// and `-`. Returns a map from each name to `added`.
const LISTS = /(?:^|\/)(?:\.pre-commit-config\.ya?ml|package\.json|pyproject\.toml|setup\.cfg|setup\.py|tox\.ini|requirements[\w.-]*\.(?:txt|in)|(?:uv|poetry)\.lock)$/;
const words = (text) => new Set(String(text ?? '').toLowerCase().split(/[^\w.-]+/).filter(Boolean));
export function addedCheckers(paths, read, names, namedAtBase) {
  const out = new Map();
  for (const path of paths.filter((item) => LISTS.test(item))) {
    const { before, after } = read(path);
    if (after === null) continue;
    const [was, now] = [words(before), words(after)];
    for (const name of names) if (!out.has(name) && now.has(name.toLowerCase()) && !was.has(name.toLowerCase()) && !namedAtBase(name)) out.set(name, 'added');
  }
  return out;
}
