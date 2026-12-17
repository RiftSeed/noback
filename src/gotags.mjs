// NB-166, NB-167: Round 12, track M. 16 Dec 2026, replay of round 11: a Go project added a test file
// whose build constraint names a tag its CI matrix passes to `go test -tags`, and renamed a tag in the
// source and in the matrix in one change; both stopped, though every tagged build was still tested.
// The tags of a build constraint are read by plain text rules; a tag that only picks the platform (the
// Go version, GOOS, GOARCH, cgo, race, purego) takes no test out of the run on its own platform.
import { gitOrNull } from './git.mjs';
import { readYaml } from './yaml.mjs';
import { tagsFlags, testSteps } from './workflow.mjs';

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
