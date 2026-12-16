// NB-48: the output of a test runner read as the names of its tests. The parsers are part of the
// tool, so a change cannot rewrite how its own tests are read: it can only change the command,
// and the command is part of the judge. Each was built against the real output of its runner.
import { realpathSync } from 'node:fs';
import { dirname } from 'node:path';
import { fail } from './errors.mjs';
import { isPlainObject, sortedUnique } from './util.mjs';

export const FORMATS = ['vitest-list', 'jest-json', 'pytest-collect', 'go-list', 'cargo-list'];

// A name built from a memory address changes from run to run, and would read as a test removed.
const ADDRESS = /0x[0-9a-fA-F]{6,}/;
const ABSOLUTE = /^(?:\/|[A-Za-z]:\/)/;

const slashes = (path) => path.replaceAll('\\', '/');
const lower = (path) => (/^[A-Za-z]:\//.test(path) ? `${path[0].toLowerCase()}${path.slice(1)}` : path);

// The printed path with its deepest existing folder replaced by that folder's real path, so a path
// printed through a link (macOS prints /var for /private/var) can be matched with the real root.
function throughLinks(path) {
  for (let folder = path, rest = ''; folder !== dirname(folder); rest = folder.slice(dirname(folder).length) + rest, folder = dirname(folder)) {
    try {
      return slashes(realpathSync.native(folder)).replace(/^\/\/\?\//, '') + slashes(rest);
    } catch {
      // not there: try the folder above
    }
  }
  return path;
}

// A path of the runner, relative to the repository and with forward slashes. `roots` holds the
// root as the tool sees it and its real path: a runner may print either, or a path through a link.
function relative(format, file, roots) {
  const path = slashes(file);
  if (!ABSOLUTE.test(path)) return path.replace(/^(?:\.\/)+/, '');
  const bases = [...new Set(roots.flatMap((candidate) => [candidate, throughLinks(slashes(candidate))]).map((candidate) => lower(slashes(candidate)).replace(/\/+$/, '')))];
  for (const candidate of [path, throughLinks(path)]) {
    for (const root of bases) {
      if (lower(candidate).startsWith(`${root}/`)) return candidate.slice(root.length + 1);
    }
  }
  return fail(`format ${format}: ${file} is outside the repository`);
}

// Round 9, track H: a configuration or a setup file that logs while the runner loads it prints before
// the JSON. NB-137: in a monorepo the command lists each member in turn, and prints one JSON document
// per member. The documents are read from each line that opens an array or an object, to the bracket
// that closes it; a line that does not parse is a log line, and a document of another shape is left out.
function closingAt(text, from) {
  let depth = 0;
  let inString = false;
  for (let at = from; at < text.length; at += 1) {
    const char = text[at];
    if (inString) {
      if (char === '\\') at += 1;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === '[' || char === '{') depth += 1;
    else if (char === ']' || char === '}') {
      depth -= 1;
      if (depth === 0) return at + 1;
    }
  }
  return -1;
}

function jsonDocuments(format, stdout, what, isShaped) {
  const documents = [];
  let at = 0;
  while (at < stdout.length) {
    const lineEnd = stdout.indexOf('\n', at) === -1 ? stdout.length : stdout.indexOf('\n', at);
    const end = /[[{]/.test(stdout[at] ?? '') ? closingAt(stdout, at) : -1;
    let parsed;
    try {
      parsed = end === -1 ? undefined : JSON.parse(stdout.slice(at, end));
    } catch {
      parsed = undefined; // a log line that opens with a bracket
    }
    if (parsed !== undefined && isShaped(parsed)) {
      documents.push(parsed);
      at = end;
    } else at = lineEnd;
    while (at < stdout.length && stdout[at] === '\n') at += 1;
  }
  if (documents.length === 0) fail(`format ${format}: the output is not the JSON of "${what}"`);
  return documents;
}

function vitestList(stdout, roots) {
  const entries = jsonDocuments('vitest-list', stdout, 'vitest list --json', Array.isArray).flat();
  return entries.map((entry) => {
    if (!isPlainObject(entry) || typeof entry.name !== 'string' || typeof entry.file !== 'string') fail('format vitest-list: each entry needs a "name" and a "file"');
    return `${relative('vitest-list', entry.file, roots)} > ${entry.name}`;
  });
}

// Run with a name pattern that matches nothing, jest loads every test file and lists each test as
// pending: skipped and todo tests are listed too.
function jestJson(stdout, roots) {
  const reports = jsonDocuments('jest-json', stdout, 'jest --json', (report) => isPlainObject(report) && Array.isArray(report.testResults));
  return reports.flatMap((report) => report.testResults).flatMap((file) => {
    if (!isPlainObject(file) || typeof file.name !== 'string' || !Array.isArray(file.assertionResults)) fail('format jest-json: each test file needs a "name" and "assertionResults"');
    const path = relative('jest-json', file.name, roots);
    if (file.testExecError) fail(`format jest-json: jest could not load ${path}`);
    return file.assertionResults.map((result) => {
      const titles = [...(Array.isArray(result?.ancestorTitles) ? result.ancestorTitles : []), result?.title];
      if (!titles.every((title) => typeof title === 'string')) fail(`format jest-json: a test of ${path} has no title`);
      return `${path} > ${titles.join(' > ')}`;
    });
  });
}

// `--collect-only -q` prints one test id per line, a blank line, then a count. Round 9, track H: with
// `-q` once more from addopts it prints a count per file, and with `-v` a tree; each is named. The node
// kinds of the tree are spelled with a class, since the lint of NB-28 refuses that word in the sources.
const PYTEST_FIX = 'the options of addopts or PYTEST_ADDOPTS reached the listing (list with -q once and -o addopts="")';
const PYTEST_TREE = /^(?:=+ test session starts =+|[ \t]*<(?:Dir|Package|Module|Class|Functio[n]|UnitTestCase|TestCaseFunctio[n])\b)/m;
function pytestCollect(stdout, roots) {
  if (PYTEST_TREE.test(stdout)) fail(`format pytest-collect: the listing is the verbose tree of pytest, not test ids: ${PYTEST_FIX}`);
  const lines = stdout.split(/\r?\n/).map((line) => line.trimEnd());
  const end = lines.findIndex((line) => line === '');
  return lines.slice(0, end === -1 ? lines.length : end).map((line) => {
    const at = line.indexOf('::');
    if (at < 0 && /^\S.*: \d+$/.test(line)) fail(`format pytest-collect: "${line}" is a count per file, not a test id: ${PYTEST_FIX}`);
    if (at <= 0) fail(`format pytest-collect: "${line}" is not a test id`);
    return `${relative('pytest-collect', line.slice(0, at), roots)}${line.slice(at)}`;
  });
}

// `go test -list . ./...` prints the names of a package, then its "ok" line.
const GO_NAME = /^(?:Test|Benchmark|Fuzz|Example)\w*$/;
function goList(stdout) {
  const items = [];
  let pending = [];
  for (const line of stdout.split(/\r?\n/).map((text) => text.trim()).filter((text) => text !== '')) {
    const ok = /^ok\s+(\S+)/.exec(line);
    if (ok) {
      items.push(...pending.map((name) => `${ok[1]} > ${name}`));
      pending = [];
    } else if (/^\?\s+\S+\s+\[no test files\]$/.test(line)) {
      continue;
    } else if (line.startsWith('FAIL')) {
      fail(`format go-list: a package did not build: ${line}`);
    } else if (GO_NAME.test(line)) {
      pending.push(line);
    } else {
      fail(`format go-list: "${line}" is not the name of a test`);
    }
  }
  if (pending.length > 0) fail(`format go-list: "${pending[0]}" comes before any "ok" line of its package`);
  return items;
}

// `cargo test --tests -- --list --format terse` prints "<path>: test" per test, one list per target;
// the same name in two targets is one item.
function cargoList(stdout) {
  return stdout.split(/\r?\n/).map((line) => line.trim()).flatMap((line) => {
    const found = /^(.+): (test|bench)$/.exec(line);
    if (!found) return [];
    if (/ - .* \(line \d+\)$/.test(found[1])) fail(`format cargo-list: "${found[1]}" is a doctest, named by its line: list with --tests`);
    return found[2] === 'test' ? [found[1]] : [];
  });
}

const PARSERS = { 'vitest-list': vitestList, 'jest-json': jestJson, 'pytest-collect': pytestCollect, 'go-list': goList, 'cargo-list': cargoList };

export function parseFormat(format, stdout, root, realRoots = []) {
  const items = PARSERS[format](stdout, [root, ...realRoots]);
  const odd = items.find((item) => ADDRESS.test(item));
  if (odd !== undefined) fail(`format ${format}: the test "${odd}" has a name that changes from run to run (a memory address): give it a stable id`);
  return sortedUnique(items);
}
