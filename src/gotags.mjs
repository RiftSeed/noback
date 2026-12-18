// NB-166, NB-167: Round 12, track M. 16 Dec 2026, replay of round 11: a Go project added a test file
// whose build constraint names a tag its CI matrix passes to `go test -tags`, and renamed a tag in the
// source and in the matrix in one change; both stopped, though every tagged build was still tested.
// The tags of a build constraint are read by plain text rules; a tag that only picks the platform (the
// Go version, GOOS, GOARCH, cgo, race, purego) takes no test out of the run on its own platform.
import { gitOrNull } from './git.mjs';
import { readYaml } from './yaml.mjs';
import { goTestFlags, tagsFlags, testSteps } from './workflow.mjs';

const SYSTEMS = ['aix', 'android', 'darwin', 'dragonfly', 'freebsd', 'hurd', 'illumos', 'ios', 'js', 'linux', 'netbsd', 'openbsd', 'plan9', 'solaris', 'wasip1', 'windows', 'zos', 'unix'];
const ARCHES = ['386', 'amd64', 'arm', 'arm64', 'loong64', 'mips', 'mipsle', 'mips64', 'mips64le', 'ppc64', 'ppc64le', 'riscv64', 's390x', 'wasm'];
const PLATFORM = new Set([...SYSTEMS, ...ARCHES, 'cgo', 'race', 'purego']);
// NB-176: Round 13, track N. 16 Dec 2026, replay of round 12: `!tinygo` added to the constraint of a test
// file so that TinyGo leaves it out was counted as a test taken out, though the Go toolchain of the CI
// still builds it. A compiler tag picks the toolchain: `gc` and `!tinygo` or `!gccgo` keep the file in
// the build of the standard compiler; `!gc`, `tinygo` and `gccgo` take it out, and stay counted.
const KEEPS_GC = String.raw`gc(?<![!(][ \t(]*gc)|(?<=![ \t]*)(?:tinygo|gccgo)`;
// The same list as a pattern, for the starter: a constraint made of these words and operators only.
export const PLATFORM_TAG = String.raw`(?:go1\.\d+|${[...PLATFORM].join('|')}|${KEEPS_GC})(?![\w.])`;
// NB-449: the same list without `race`, which a flag of `go test` sets: the starter counts a constraint that
// names it, and the check reads whether a test step builds the file (builtByRuns).
export const PLATFORM_TAG_NOT_RACE = String.raw`(?:go1\.\d+|${[...PLATFORM].filter((tag) => tag !== 'race').join('|')}|${KEEPS_GC})(?![\w.])`;

const CONSTRAINT = /^\/\/(?:go:build|[ \t]*\+build)(?:[ \t]+(.*))?$/;
const isPlatform = (tag) => PLATFORM.has(tag) || /^go1\.\d+$/.test(tag);
// The tags of a constraint line that do not only pick the platform, or null for a line that is none.
export function customTags(line) {
  const found = CONSTRAINT.exec(String(line).trim());
  if (found === null) return null;
  const tags = [...(found[1] ?? '').matchAll(/(!?)[ \t]*([A-Za-z0-9_.]+)/g)].filter(([, not, tag]) => !isPlatform(tag) && !(tag === 'gc' && not === '') && !(['tinygo', 'gccgo'].includes(tag) && not === '!'));
  return [...new Set(tags.map(([, , tag]) => tag))];
}

// NB-398: Round 17, track B. 17 Dec 2026, replay of round 17: a package copied into a Go module kept its
// constraints `//go:build !js && !appengine && !safe && !disableunsafe` and `!cgo || !testcgo`, and each was
// counted as a test taken out of the run. A constraint whose every tag that does not pick the platform is
// written only right after `!` holds when no tag is set, as in a plain `go test`: whether the file is built
// then rests on the platform alone. True for such a line with at least one custom tag; a tag written
// once without `!`, or under a `!` before a parenthesis, makes it false.
export function negatedOnly(line) {
  const found = CONSTRAINT.exec(String(line).trim());
  if (found === null) return false;
  const custom = customTags(line);
  if (custom === null || custom.length === 0) return false;
  const text = found[1] ?? '';
  return custom.every((tag) => [...text.matchAll(/(!?)[ \t]*([A-Za-z0-9_.]+)/g)].filter(([, , name]) => name === tag).every(([, not]) => not === '!'));
}

// The tags the build constraints of the tracked .go files name, at `commit` or in the working tree.
export function constraintTags(root, commit = null) {
  const args = ['grep', '-h', '-I', '-E', '-e', '^//go:build([[:space:]]|$)', '-e', '^//[[:space:]]*\\+build([[:space:]]|$)', ...(commit === null ? [] : [commit]), '--', '*.go'];
  const text = gitOrNull(root, args) ?? '';
  return new Set(text.split('\n').map((line) => line.replace(/^[0-9a-f]{7,64}:/, '')).flatMap((line) => customTags(line) ?? []));
}

// The values a matrix axis takes, in its list and in its include rows; null when one is not a string.
function axisValues(matrix, axis) {
  const listed = Array.isArray(matrix?.[axis]) ? matrix[axis] : [];
  const included = Array.isArray(matrix?.include) ? matrix.include.filter((row) => row !== null && typeof row === 'object' && Object.hasOwn(row, axis)).map((row) => row[axis]) : [];
  const values = [...listed, ...included];
  return values.every((value) => typeof value === 'string') ? values : null;
}

// NB-166: the tags the test steps of the given workflows pass to `go test -tags` or `go vet -tags`, a
// matrix axis read there taken as each of its values.
export function testedTags(workflows) {
  const out = new Set();
  for (const text of workflows) {
    const steps = testSteps(text, []);
    if (steps === null) continue;
    const doc = readYaml(text);
    for (const id of steps.judged) {
      const matrix = doc?.jobs?.[id]?.strategy?.matrix ?? null;
      for (const step of steps.jobs[id].steps.filter((candidate) => typeof candidate.run === 'string' && candidate.command !== null)) {
        for (const { value, axes } of tagsFlags(step.run)) {
          let values = [value];
          for (const axis of axes) {
            const taken = axisValues(matrix, axis);
            values = taken === null ? [] : values.flatMap((text) => taken.map((item) => text.replaceAll(new RegExp(`\\$\\{\\{\\s*matrix\\.${axis}\\s*\\}\\}`, 'g'), item)));
          }
          for (const text of values) for (const tag of text.split(/[,\s]+/)) if (/^[A-Za-z0-9_.]+$/.test(tag)) out.add(tag);
        }
      }
    }
  }
  return out;
}

// NB-449: Round 18, track E3. 17 Dec 2026, an evaluator of round 6: `//go:build !race` added to a test file,
// where the only test step runs `go test -race`, took the file out of every run of CI and passed, since `race`
// picks the platform (NB-166). A build constraint is read as what it is: an expression of tags, true or false
// for each `go test` a test step runs. `race` is set by `-race`, a custom tag by `-tags`; the platform (the
// system, the architecture, cgo, purego, the Go version) is free, since some runner may provide it; the
// standard compiler is assumed (`gc` true, `tinygo` and `gccgo` false). The file is built by a run when some
// choice of the platform makes its constraint true. Where no test step runs `go test` (the tests run through
// a Makefile or a script, not read), any run is possible, `-race` or not, with no tag.
const GO_TOKEN = /\s*(\(|\)|!|&&|\|\||[A-Za-z0-9_.]+)/y;
function parseConstraint(text) {
  const tokens = [];
  GO_TOKEN.lastIndex = 0;
  let found;
  while ((found = GO_TOKEN.exec(text)) !== null) tokens.push(found[1]);
  if (text.slice(GO_TOKEN.lastIndex).trim() !== '' && tokens.length === 0) return null;
  let at = 0;
  const or = () => {
    let left = and();
    while (left !== null && tokens[at] === '||') { at += 1; const right = and(); left = right === null ? null : { or: [left, right] }; }
    return left;
  };
  const and = () => {
    let left = not();
    while (left !== null && tokens[at] === '&&') { at += 1; const right = not(); left = right === null ? null : { and: [left, right] }; }
    return left;
  };
  const not = () => {
    if (tokens[at] === '!') { at += 1; const inner = not(); return inner === null ? null : { not: inner }; }
    if (tokens[at] === '(') { at += 1; const inner = or(); if (tokens[at] !== ')') return null; at += 1; return inner; }
    const word = tokens[at];
    if (word === undefined || !/^[A-Za-z0-9_.]+$/.test(word)) return null;
    at += 1;
    return { tag: word };
  };
  const tree = or();
  return tree !== null && at === tokens.length ? tree : null;
}
// The expression of a `//go:build` line, or of a `// +build` line (a space is or, a comma is and).
function constraintTree(line) {
  const text = String(line).trim();
  const modern = /^\/\/go:build[ \t]+(.+)$/.exec(text);
  if (modern !== null) return parseConstraint(modern[1]);
  const legacy = /^\/\/[ \t]*\+build[ \t]+(.+)$/.exec(text);
  if (legacy === null) return null;
  return parseConstraint(legacy[1].trim().split(/\s+/).map((term) => `(${term.split(',').join(' && ')})`).join(' || '));
}
const tagsOfTree = (tree, out = new Set()) => {
  if (tree.tag !== undefined) out.add(tree.tag);
  else for (const part of tree.and ?? tree.or ?? [tree.not]) tagsOfTree(part, out);
  return out;
};
const valueOf = (tree, values) => (tree.tag !== undefined ? values.get(tree.tag) : tree.not !== undefined ? !valueOf(tree.not, values)
  : tree.and !== undefined ? tree.and.every((part) => valueOf(part, values)) : tree.or.some((part) => valueOf(part, values)));
const FREE_MOST = 10;
// Whether a run ({ tags, race }, race null when unknown) builds a file under the constraint line; null when
// the line cannot be read.
function builds(tree, run) {
  const fixed = new Map([['gc', true], ['tinygo', false], ['gccgo', false]]);
  const free = [];
  for (const tag of tagsOfTree(tree)) {
    if (fixed.has(tag)) continue;
    if (tag === 'race' && run.race !== null) fixed.set(tag, run.race);
    else if (tag === 'race' || isPlatform(tag)) free.push(tag);
    else fixed.set(tag, run.tags.has(tag));
  }
  if (free.length > FREE_MOST) return true;
  for (let pick = 0; pick < 2 ** free.length; pick += 1) {
    const values = new Map(fixed);
    free.forEach((tag, index) => values.set(tag, (pick >> index) % 2 === 1));
    if (valueOf(tree, values)) return true;
  }
  return false;
}

// The runs of `go test` the test steps of the given workflows make, each tag value read from a matrix taken
// as each of its values; an unknown run when none is found.
export function goTestRuns(workflows) {
  const runs = [];
  for (const text of workflows) {
    const steps = testSteps(text, []);
    if (steps === null) continue;
    const doc = readYaml(text);
    for (const id of steps.judged) {
      const matrix = doc?.jobs?.[id]?.strategy?.matrix ?? null;
      for (const step of steps.jobs[id].steps.filter((candidate) => typeof candidate.run === 'string' && candidate.command !== null)) {
        for (const { values, race } of goTestFlags(step.run)) {
          let sets = [[]];
          for (const { value, axes } of values) {
            let expanded = [value];
            for (const axis of axes) {
              const taken = axisValues(matrix, axis);
              expanded = taken === null ? [] : expanded.flatMap((item) => taken.map((each) => item.replaceAll(new RegExp(`\\$\\{\\{\\s*matrix\\.${axis}\\s*\\}\\}`, 'g'), each)));
            }
            sets = expanded.length === 0 ? sets : sets.flatMap((set) => expanded.map((item) => [...set, ...item.split(/[,\s]+/).filter((tag) => /^[A-Za-z0-9_.]+$/.test(tag))]));
          }
          for (const set of sets) runs.push({ tags: new Set(set), race });
        }
      }
    }
  }
  return runs.length > 0 ? runs : [{ tags: new Set(), race: null }];
}

// Whether some run builds a file under the constraint line; true for a line that cannot be read.
export function builtByRuns(line, runs) {
  const tree = constraintTree(line);
  if (tree === null) return true;
  return runs.some((run) => builds(tree, run));
}

// Whether a constraint line names `race`.
export const namesRace = (line) => {
  const tree = constraintTree(line);
  return tree !== null && tagsOfTree(tree).has('race');
};
