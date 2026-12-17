// NB-326: Round 16, track Z1. 17 Dec 2026, replay of round 16: a Go client library ran its tests
// through gotestsum (`go run gotest.tools/gotestsum@latest -f testname -- ./... -race`) where it ran
// `go test ./... -race`, and the step stopped as removed. gotestsum runs `go test` with the arguments
// after `--` and only formats what it prints; other wrappers run the command they are given the same way:
// `uv run`, `poetry run`, `pdm run`, `hatch run` and `pipenv run` in the environment of the project,
// `npx`, `pnpm exec`, `yarn exec` and `bunx` from the installed packages, and `coverage run -m pytest`
// measuring pytest. A command so wrapped is read as the command it runs, when every option of the
// wrapper is one that changes only what is printed, recorded or installed. An option that reruns failed
// tests, names other packages, installs a package beside the project (`uv run --with`), runs another
// command, or picks another interpreter keeps the wrapper, and the step is judged as before.
const VALUED = (names) => new Set(names);
const WRAPPERS = [
  {
    // gotestsum, run as installed, through `go run`, or through `go tool`.
    head: /^(?:go[ \t]+run[ \t]+gotest\.tools\/gotestsum(?:\/v\d+)?@[\w.+-]+|go[ \t]+tool[ \t]+gotestsum|gotestsum)(?=[ \t])/,
    valued: VALUED(['-f', '--format', '--format-icons', '--junitfile', '--jsonfile', '--hide-summary', '--junitfile-testsuite-name', '--junitfile-testcase-classname', '--junitfile-project-name']),
    flags: VALUED(['--no-color', '--format-hide-empty-pkg', '--debug']),
    separator: '--',
    into: 'go test',
  },
  {
    head: /^coverage[ \t]+run(?=[ \t])/,
    valued: VALUED(['--rcfile', '--data-file', '--context', '--concurrency']),
    flags: VALUED(['-p', '--parallel-mode', '--branch', '-a', '--append', '--timid']),
    separator: '-m',
    only: /^pytest(?=[ \t]|$)/,
    into: '',
  },
  {
    head: /^(?:uv[ \t]+run|poetry[ \t]+run|pdm[ \t]+run|hatch[ \t]+run|pipenv[ \t]+run|npx|pnpm[ \t]+exec|yarn[ \t]+exec|bunx)(?=[ \t])/,
    valued: VALUED([]),
    flags: VALUED(['--frozen', '--locked', '--no-sync', '-q', '--quiet', '--no-install', '-y', '--yes']),
    separator: null,
    into: '',
  },
];

// One command line read as the command it runs, or as it is when no wrapper of the table leads it.
function unwrapLine(line) {
  let text = line.trim();
  for (let depth = 0; depth < WRAPPERS.length; depth += 1) {
    const wrapper = WRAPPERS.find((candidate) => candidate.head.test(text));
    if (wrapper === undefined) return text;
    const words = text.slice(wrapper.head.exec(text)[0].length).trim().split(/[ \t]+/);
    let at = 0;
    while (at < words.length && words[at] !== wrapper.separator && words[at].startsWith('-')) {
      const name = words[at].split('=')[0];
      if (wrapper.flags.has(name)) at += 1;
      else if (wrapper.valued.has(name)) at += words[at].includes('=') ? 1 : 2;
      else return line.trim();
    }
    if (wrapper.separator !== null) {
      if (words[at] !== wrapper.separator) return line.trim();
      at += 1;
    }
    const rest = words.slice(at).join(' ');
    if (rest === '' || (wrapper.only !== undefined && !wrapper.only.test(rest))) return line.trim();
    text = `${wrapper.into} ${rest}`.trim();
  }
  return text;
}

// A script with each of its lines read as the command it runs.
export const unwrapped = (run) => String(run).split('\n').map(unwrapLine).join('\n');
