// NB-281: Round 15, track V. 16 Dec 2026, replay of round 15: a job that built the docs through `tox -e
// docs` was removed, and a benchmark comparison (`go test -run=- -bench=.` on two checkouts, then
// benchstat, which fails on nothing) was limited to pull requests; both stopped, since `tox` and `go test`
// make a job a test job (NB-82). A job is read by what each of its steps runs, without running anything.
// It runs no check when every `uses` is an action that only sets up or moves files (checkout, cache,
// artifacts, pages, `<owner>/setup-<name>`), and every command of every `run` (cut at new lines and shell
// operators, installers left out as NB-282 says) is one of these: a `go test` whose `-run` matches no test
// name, beside `-bench`; `tox -e` (or `tox run -e`) with literal environments whose `commands`,
// `commands_pre` and `commands_post` in the tox.ini of the base, or those of `[testenv]` where the section
// writes none, each run no check; or a command that names no test, lint, type check or coverage tool and
// runs no script the reader cannot see (a file of the repository, a package or make script, an interpreter
// given a file or code). Any other job stays a test job.

// The actions that only set up a runtime or move files.
const PLAIN_ACTIONS = /^(?:actions\/(?:checkout|cache|cache\/restore|cache\/save|upload-artifact|download-artifact|configure-pages|upload-pages-artifact|deploy-pages)|pnpm\/action-setup|[\w.-]+\/setup-[\w.-]+)@/;
// Words that name a test, a lint, a type check or coverage.
const CHECK_WORD = /(?<![\w-])(?:tests?|lint\w*|check\w*|vet|spec|doctest\w*|pre-commit|prek|coverage|cov|codecov|coveralls|typecheck|type-check|golangci-lint|staticcheck|shellcheck|prettier|black|isort|flake8|pylint|mypy|pyright|ruff|eslint|biome|oxlint|tsc|pytest|jest|vitest|mocha|ava|tap|tox|nox|unittest|playwright|cypress)(?![\w-])/i;
// What runs a script the reader does not see: a file of the repository, a package, make or task script,
// an interpreter given a file or inline code, a container. The shell builtin that runs its arguments is
// written `e[v]al`, a word of this pattern that the dynamic-code ratchet of this repository would count.
const OPAQUE = /(?:^|\s)(?:\.{0,2}\/\S|~\/)|^(?:make|gmake|just|task|npm|pnpm|yarn|bun|npx|pnpx|bunx|turbo|nx|lerna|cargo|gradle|gradlew|mvn|ant|rake|invoke|poe|hatch|pdm|poetry|docker|podman|e[v]al|source|\.|xargs|sudo|env|exec|time|nohup|bash|sh|zsh|pwsh|powershell|cmd|python[0-9.]*|node|deno|ruby|perl|php)(?![\w.-])|^go[ \t]+(?:run|generate)(?![\w.-])|\$\(|`/;
// Launchers that run the command after them.
const LAUNCHER = /^(?:(?:uv[ \t]+run|uvx|pipx[ \t]+run)[ \t]+)+/;

const segments = (text) => String(text).split(/\n|&&|\|\||[;|&]/).map((part) => part.trim()).filter(Boolean);
const unquote = (word) => word.replace(/^(['"])(.*)\1$/, '$2');
// The words of a command up to a redirection, each with quotes around it or around its value taken off.
function wordsOf(segment) {
  const cut = segment.search(/[<>]/);
  return (cut < 0 ? segment : segment.slice(0, cut)).match(/(?:[^\s'"]+|'[^']*'|"[^"]*")+/g)?.map((word) => word.replace(/(['"])(.*?)\1/g, '$2')) ?? [];
}

// A `-run` pattern that matches no name of a test: `^$`, or one with no operator of a regular expression
// that needs a character no Go name holds (`-`, `^-$`). A `/` splits the pattern by subtest, and is read as
// unsure.
function matchesNoTest(pattern) {
  if (pattern === '^$') return true;
  if (/[.[\](){}*+?|\\/]/.test(pattern)) return false;
  const bare = pattern.replace(/^\^/, '').replace(/\$$/, '');
  return bare !== '' && /[^\w]/.test(bare);
}
function benchOnly(words) {
  if (words[0] !== 'go' || words[1] !== 'test') return false;
  let run = null;
  let bench = false;
  for (let at = 2; at < words.length; at += 1) {
    // Fuzzing fails on a crash, and a coverage profile may feed a gate: neither is a bare benchmark.
    if (/^--?(?:fuzz|cover)/.test(words[at])) return false;
    const found = /^--?(run|bench)(?:=(.*))?$/.exec(words[at]);
    if (found === null) continue;
    const value = found[2] ?? words[at + 1];
    if (found[2] === undefined) at += 1;
    if (found[1] === 'run') run = unquote(value ?? '');
    else bench = true;
  }
  return bench && run !== null && matchesNoTest(run);
}

// The environments a tox command selects by name, when it selects only literal names; else null.
function toxSelected(words) {
  if (words[0] !== 'tox') return null;
  const names = [];
  for (let at = 1; at < words.length; at += 1) {
    const word = words[at];
    if (at === 1 && ['run', 'r'].includes(word)) continue;
    const found = /^(?:-e|--env)(?:=(.*))?$/.exec(word);
    if (found === null) return null;
    const value = found[1] ?? words[at + 1];
    if (found[1] === undefined) at += 1;
    if (value === undefined || !/^[\w.,-]+$/.test(value)) return null;
    names.push(...value.split(',').filter(Boolean));
  }
  return names.length > 0 ? names : null;
}

// Whether one command runs no check. `toxCommands(name)` gives the command lines of an environment at
// the base, or null.
function quietCommand(segment, toxCommands, depth) {
  const text = segment.replace(/^(?:[A-Za-z_]\w*=\S*[ \t]+)+/, '').replace(LAUNCHER, '');
  if (text.startsWith('-')) return false;
  const words = wordsOf(text);
  if (benchOnly(words)) return true;
  const envs = toxSelected(words);
  if (envs !== null) {
    if (depth > 0 || toxCommands === null) return false;
    return envs.every((name) => {
      const lines = toxCommands(name);
      return lines !== null && lines.every((line) => segments(line).every((part) => quietCommand(part, null, depth + 1)));
    });
  }
  return !CHECK_WORD.test(text) && !OPAQUE.test(text);
}

// Whether a job of a workflow read by NB-82 runs no check. `withoutInstalls` takes the installers out of a
// script (NB-282).
export function runsNoCheck(job, { withoutInstalls, toxCommands = null }) {
  if (job.uses !== null || job.steps.length === 0) return false;
  for (const step of job.steps) {
    if (step.uses !== null && !PLAIN_ACTIONS.test(step.uses)) return false;
    if (step.run === null) continue;
    if (!segments(withoutInstalls(step.run)).every((part) => quietCommand(part, toxCommands, 0))) return false;
  }
  return true;
}
