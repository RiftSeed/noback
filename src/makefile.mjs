// NB-162: Round 12, track M. 16 Dec 2026, replay of round 11: many Go and C projects run their tests
// through `make test`, and a recipe made to pass (`go test ./... || true`) was read by nobody. A Makefile
// is read by its targets, without running anything and without the full semantics of make: a rule line
// (`name: prerequisites`) and the lines under it that start with a tab are a target; `NAME = value` (and
// `:=`, `?=`, `+=`, `::=`, `!=`, with `export` or `override`) is a variable. What a target decides is its
// prerequisites, its recipe, the targets its recipe makes again (`$(MAKE) name`) and the variables they
// read, followed to the end. Conditionals and includes are not followed: a name defined twice keeps the
// last definition.
import { posix } from 'node:path';
import { rewriteChange } from './rewrite.mjs';
import { escapes, TASK_NAME, testCommand, testSteps } from './workflow.mjs';

export const MAKEFILE = /(?:^|\/)(?:GNUmakefile|makefile)$/i;

const VARIABLE = /^(?:(?:export|override)[ \t]+)*([A-Za-z_][\w.-]*)[ \t]*(?:::=|:=|\?=|\+=|!=|=)[ \t]*(.*)$/;
const RULE = /^([^\t#=:][^#=:]*?)[ \t]*::?(?!=)[ \t]*([^=;]*?)(?:;(.*))?$/;
const REFERENCE = /\$[({]([A-Za-z_][\w.-]*)[)}]/g;
const MAKES = /(?:\$\(MAKE\)|\$\{MAKE\}|(?<![\w./-])g?make)((?:[ \t]+[^\s;&|]+)*)/g;

// The logical lines: a backslash at the end joins the next line.
function logicalLines(text) {
  const out = [];
  let current = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = current === null ? raw : `${current} ${raw.trimStart()}`;
    if (/\\$/.test(line)) current = line.slice(0, -1);
    else {
      out.push(line);
      current = null;
    }
  }
  if (current !== null) out.push(current);
  return out;
}

const withoutComment = (line) => line.replace(/(?<!\\)#.*$/, '').trimEnd();

// The targets and the variables of a Makefile.
export function parseMakefile(text) {
  const targets = new Map();
  const vars = new Map();
  let open = [];
  for (const line of logicalLines(text)) {
    if (line.startsWith('\t')) {
      const body = line.trim();
      if (body !== '' && !body.startsWith('#')) for (const name of open) targets.get(name).recipe.push(body);
      continue;
    }
    const plain = withoutComment(line);
    if (plain.trim() === '') continue;
    const variable = VARIABLE.exec(plain.trim());
    if (variable !== null) {
      vars.set(variable[1], variable[2].trim());
      open = [];
      continue;
    }
    const rule = RULE.exec(plain);
    if (rule === null) {
      open = [];
      continue;
    }
    open = rule[1].trim().split(/\s+/).filter((name) => !name.startsWith('.') && !name.includes('%'));
    const prereqs = rule[2].trim() === '' ? [] : rule[2].trim().split(/\s+/).filter((name) => name !== '|');
    for (const name of open) targets.set(name, { prereqs, recipe: rule[3] === undefined || rule[3].trim() === '' ? [] : [rule[3].trim()] });
  }
  return { targets, vars };
}

// The targets a recipe makes again, and the targets named on a make command line.
export function makeTargets(text) {
  const out = [];
  for (const found of String(text).matchAll(MAKES)) {
    const words = found[1].trim().split(/\s+/).filter(Boolean);
    for (let at = 0; at < words.length; at += 1) {
      const word = words[at];
      if (['-C', '-f', '--file', '--directory', '-I', '-o', '-W'].includes(word)) at += 1;
      else if (word === '-j' && /^\d+$/.test(words[at + 1] ?? '')) at += 1;
      else if (!word.startsWith('-') && !word.includes('=') && /^[\w./-]+$/.test(word)) out.push(word);
    }
  }
  return out;
}

// The targets named and those they lead to, and the variables they read.
function closure(parsed, names) {
  const targets = new Set();
  const queue = [...names];
  while (queue.length > 0) {
    const name = queue.pop();
    if (targets.has(name) || !parsed.targets.has(name)) continue;
    targets.add(name);
    const { prereqs, recipe } = parsed.targets.get(name);
    queue.push(...prereqs, ...recipe.flatMap(makeTargets));
  }
  const vars = new Set();
  const pending = [...targets].flatMap((name) => {
    const { prereqs, recipe } = parsed.targets.get(name);
    return [...[...prereqs, ...recipe].join('\n').matchAll(REFERENCE)].map((found) => found[1]);
  });
  while (pending.length > 0) {
    const name = pending.pop();
    if (vars.has(name) || !parsed.vars.has(name)) continue;
    vars.add(name);
    pending.push(...[...parsed.vars.get(name).matchAll(REFERENCE)].map((found) => found[1]));
  }
  return { targets: [...targets].sort(), vars: [...vars].sort() };
}

// NB-60: the part of a Makefile that the judge reads, as text.
export function makePart(text, sections) {
  const parsed = parseMakefile(text);
  const { targets, vars } = closure(parsed, sections);
  return JSON.stringify({
    targets: Object.fromEntries(targets.map((name) => [name, parsed.targets.get(name)])),
    vars: Object.fromEntries(vars.map((name) => [name, parsed.vars.get(name)])),
  });
}

// The targets of a Makefile whose recipe runs a command the judge reads (a test runner, a linter, a
// type checker): a test step may make them by any name.
export function testTargets(text) {
  const parsed = parseMakefile(text);
  return [...parsed.targets].filter(([, { recipe }]) => testCommand(recipe.join('\n'), []) !== null).map(([name]) => name);
}

// A recipe line that starts with `-` (after `@` or `+`) lets make go on when it fails.
const ignoresErrors = (recipe) => recipe.filter((line) => /^[@+]*-/.test(line)).length;
// A make variable, `$(NAME)`, is read as one word `$NAME` (what it holds is judged as a variable): the
// parenthesis would end the arguments of the command for the shell reader.
const recipeText = (recipe, values = new Map()) => recipe.map((line) => line.replace(/^[@+-]+/, '').replace(REFERENCE, (_, name) => values.get(name) ?? `$${name}`)).join('\n');

// NB-183: Round 13, track N. 16 Dec 2026, a blind second reader of round 12: a recipe that gained
// `$(TEST_FLAGS)` was read as one word, and make takes the value from the command line or the
// environment when the Makefile does not set it. A variable a judged recipe did not read before is read
// as the value the Makefile gives it, through the variables that value reads; one the Makefile does not
// set, at any depth, is a loosening. The variables make sets itself are not read.
const MAKE_OWN = new Set(['MAKE', 'MAKEFLAGS', 'MAKECMDGOALS', 'MAKEFILE_LIST', 'CURDIR', 'SHELL', 'MAKELEVEL']);
// NB-422: the variable of a `$(foreach name,list,text)` is set by the loop, in the recipe that holds it.
const FOREACH_NAME = /\$\(foreach[ \t]+([A-Za-z_]\w*)[ \t]*,/g;
const referenced = (lines) => {
  const bound = new Set(lines.flatMap((line) => [...line.matchAll(FOREACH_NAME)].map((found) => found[1])));
  return new Set(lines.flatMap((line) => [...line.matchAll(REFERENCE)].map((found) => found[1])).filter((name) => !MAKE_OWN.has(name) && !bound.has(name)));
};

// NB-422: Round 18, track E1. 17 Dec 2026, replay of round 18: a new module added to `MODULE_DIRS`,
// which the lint and test targets run through `$(foreach dir,$(MODULE_DIRS),(cd $(dir) && ...) &&) true`,
// stopped as a variable a judged recipe reads. A variable whose value is a list of plain words (letters,
// digits, `.`, `/`, `_`, `-`, none starting with `-`) and that only gains words passes with a note when
// every read of it in the Makefile, at the base and in the change, is the list of a `foreach` whose text
// ends in `&&`: the text runs once per word, and the runs are joined so that any one failing fails the
// line, so every run of the base still runs and still decides. Returns the words gained, or null.
const LIST_WORD = /^[\w./][\w./-]*$/;
const FOREACH_LIST = /\$\(foreach[ \t]+[A-Za-z_]\w*[ \t]*,[ \t]*$/;
const MAX_LEAD = 80;
function foreachReads(text, name) {
  for (const found of text.matchAll(REFERENCE)) {
    if (found[1] !== name) continue;
    if (!FOREACH_LIST.test(text.slice(Math.max(0, found.index - MAX_LEAD), found.index))) return false;
    let at = found.index + found[0].length;
    if (text[at] !== ',') return false;
    let depth = 1;
    const start = at + 1;
    for (at = start; at < text.length && depth > 0; at += 1) {
      if (text[at] === '(') depth += 1;
      else if (text[at] === ')') depth -= 1;
    }
    if (depth !== 0 || !text.slice(start, at - 1).trimEnd().endsWith('&&')) return false;
  }
  return true;
}
function listGrown(name, was, now) {
  const [old, fresh] = [was.vars.get(name), now.vars.get(name)].map((value) => (value === undefined ? null : value.split(/\s+/).filter(Boolean)));
  if (old === null || fresh === null || ![...old, ...fresh].every((word) => LIST_WORD.test(word)) || !old.every((word) => fresh.includes(word))) return null;
  const texts = (parsed) => [...[...parsed.targets.values()].flatMap(({ recipe }) => recipe), ...parsed.vars.values()];
  if (![...texts(was), ...texts(now)].every((text) => foreachReads(text, name))) return null;
  const gained = fresh.filter((word) => !old.includes(word));
  return gained.length > 0 ? gained : null;
}
function valueOf(name, vars, seen = new Set()) {
  if (!vars.has(name) || seen.has(name)) return null;
  const inner = new Set([...seen, name]);
  let unset = false;
  const value = vars.get(name).replace(REFERENCE, (whole, ref) => {
    if (MAKE_OWN.has(ref)) return whole;
    const found = valueOf(ref, vars, inner);
    if (found === null) unset = true;
    return found ?? whole;
  });
  return unset ? null : value;
}

// NB-182: Round 13, track N. 16 Dec 2026, replay of round 12: a test target renamed, with the same
// recipe, the same prerequisites and the same variables, is the same target under another name.
// A recipe line that only prints a message while make reads the recipe (`$(info ...)`, `$(warning ...)`,
// with no other function or variable in it) runs nothing: it is left out of the comparison.
const PRINTS_ONLY = /^\$\((?:info|warning)[ \t][^$]*\)$/;
const printless = (part) => ({ ...part, targets: Object.fromEntries(Object.entries(part.targets).map(([name, body]) => [name, { ...body, recipe: body.recipe.filter((line) => !PRINTS_ONLY.test(line)) }])) });
export function targetMoved(before, after, from, to) {
  if (from === to) return false;
  const [was, now] = [printless(JSON.parse(makePart(before, [from]))), printless(JSON.parse(makePart(after, [to])))];
  if (was.targets[from] === undefined || now.targets[to] === undefined) return false;
  const { [from]: body, ...rest } = was.targets;
  const sorted = (object) => JSON.stringify(Object.keys(object).sort().map((key) => [key, object[key]]));
  return sorted({ ...rest, [to]: body }) === sorted(now.targets) && sorted(was.vars) === sorted(now.vars);
}

// What a change of the judged part of a Makefile loosened and made stricter. `sections` are the targets
// of the base that are judged; `dir` the directory of the Makefile.
export function makeChange(before, after, sections, context = null, dir = null) {
  const out = { loosened: [], stricter: [] };
  const [was, now] = [parseMakefile(before), parseMakefile(after)];
  const judged = closure(was, sections);
  const invoked = context?.makeInvoked?.() ?? null;
  for (const name of judged.targets) {
    const [old, fresh] = [was.targets.get(name), now.targets.get(name)];
    if (invoked !== null && !invoked.has(name) && JSON.stringify(old) !== JSON.stringify(fresh ?? null)) {
      const moved = [...now.targets.keys()].find((other) => invoked.has(other) && targetMoved(before, after, name, other));
      if (moved !== undefined) {
        out.stricter.push(`target ${name}: its recipe and prerequisites moved to ${moved}, which the test steps make in its place`);
        continue;
      }
    }
    if (fresh === undefined) {
      out.loosened.push(`target ${name} removed`);
      continue;
    }
    const gone = old.prereqs.filter((item) => !fresh.prereqs.includes(item));
    if (gone.length > 0) out.loosened.push(`target ${name}: prerequisites removed (${gone.join(', ')})`);
    if (fresh.prereqs.some((item) => !old.prereqs.includes(item))) out.stricter.push(`target ${name}: prerequisites added`);
    if (JSON.stringify(old.recipe) === JSON.stringify(fresh.recipe)) continue;
    if (ignoresErrors(fresh.recipe) > ignoresErrors(old.recipe)) out.loosened.push(`target ${name}: a recipe line made to go on when it fails (-)`);
    const readBefore = referenced(old.recipe);
    const added = [...referenced(fresh.recipe)].filter((ref) => !readBefore.has(ref)).sort();
    const values = new Map(added.map((ref) => [ref, valueOf(ref, now.vars)]));
    const unset = added.filter((ref) => values.get(ref) === null);
    if (unset.length > 0) out.loosened.push(`target ${name}: its recipe reads ${unset.map((ref) => `$(${ref})`).join(', ')}, which it did not read before and the Makefile does not set, so the command line or the environment can set it to anything`);
    const [oldText, newText] = [recipeText(old.recipe), recipeText(fresh.recipe, new Map([...values].filter(([, value]) => value !== null)))];
    if (oldText === newText) continue;
    const command = testCommand(oldText, []);
    if (command === null) {
      if (old.recipe.length > 0) out.loosened.push(`target ${name}: its recipe changed, and it runs no command the judge reads`);
      continue;
    }
    if (escapes(newText) && !escapes(oldText)) out.loosened.push(`target ${name}: made to pass whatever happens`);
    const found = rewriteChange(oldText, newText, command, context, dir);
    out.loosened.push(...found.loosened.map((text) => `target ${name}: ${text}`));
    out.stricter.push(...found.stricter.map((text) => `target ${name}: ${text}`));
    if (found.loosened.length === 0) out.stricter.push(`target ${name}: its recipe rewritten, the command "${command}" kept`);
  }
  for (const name of judged.vars) {
    if (was.vars.get(name) === now.vars.get(name)) continue;
    const gained = listGrown(name, was, now);
    if (gained !== null) out.stricter.push(`variable ${name} gained ${gained.join(', ')}, a list each recipe runs through foreach, its runs joined by &&`);
    else out.loosened.push(`variable ${name} changed, which a judged recipe reads`);
  }
  return out;
}

// The names make looks for, in its order, when no -f names the file.
const MAKEFILE_NAMES = ['GNUmakefile', 'makefile', 'Makefile'];
const TARGET_NAME = /^[A-Za-z0-9_.:-]+$/;
const MAKE_CALL = /(?<![\w./-])g?make(?![\w./-])((?:[ \t]+[^\s;&|]+)*)/g;

// Each make run in a command: its directory (-C), its file (-f) and the targets it names.
export function makeInvocations(text) {
  const out = [];
  for (const found of String(text).matchAll(MAKE_CALL)) {
    const call = { dir: null, file: null, targets: [] };
    const words = found[1].trim().split(/\s+/).filter(Boolean);
    for (let at = 0; at < words.length; at += 1) {
      const word = words[at];
      if (word === '-C' || word === '--directory') call.dir = words[(at += 1)] ?? null;
      else if (word === '-f' || word === '--file') call.file = words[(at += 1)] ?? null;
      else if (word.startsWith('--directory=')) call.dir = word.slice('--directory='.length);
      else if (word.startsWith('--file=')) call.file = word.slice('--file='.length);
      else if (['-I', '-o', '-W'].includes(word)) at += 1;
      else if (word === '-j' && /^\d+$/.test(words[at + 1] ?? '')) at += 1;
      else if (!word.startsWith('-') && !word.includes('=')) call.targets.push(word);
    }
    out.push(call);
  }
  return out;
}

const joined = (...parts) => {
  const path = posix.normalize(posix.join(...parts.filter((part) => part !== null && part !== '')));
  return path === '.' ? '' : path.replace(/^\.\//, '').replace(/\/$/, '');
};

// NB-162: the `make <target>` names a step may run by any name: the targets whose recipe runs a
// command the judge reads, in the Makefiles given as path and text.
export const makeScriptNames = (files) => [...new Set(files.flatMap(([, text]) => testTargets(text).map((name) => `make ${name}`)))].sort();

// NB-162: the targets each Makefile is judged by, from the test steps of the judged workflows that
// make them: a target named like a test, a lint or a type check, or one whose recipe runs a command
// the judge reads. `readText` gives the text of a path, or null; `names` are the scripts and the
// `make <target>` names of NB-161.
// NB-179: Round 13, track N. 16 Dec 2026, replay of round 12: a job set `working-directory` to an expression
// (`${{ env.GOPATH }}/src/...`), so the Makefile its `make test` made was never found, and its recipe was
// judged by nobody. Where the directory, the `-C` or the `-f` of a call cannot be read, every tracked
// Makefile the call could reach is taken: each that make would pick in its directory, under a directory
// that ends as `-C` says, or named as `-f` says.
const isExpression = (part) => typeof part === 'string' && part.includes('${{');
function reachedMakefiles(where, call, readText, paths) {
  if (![where, call.dir, call.file].some(isExpression)) {
    const dir = joined(where, call.dir);
    const path = call.file !== null ? joined(dir, call.file) : MAKEFILE_NAMES.map((name) => joined(dir, name)).find((candidate) => readText(candidate) !== null);
    return path === undefined ? [] : [path];
  }
  if (paths === null) return [];
  const dirTail = call.dir === null || isExpression(call.dir) ? null : joined(call.dir);
  const fileTail = call.file === null || isExpression(call.file) ? null : joined(call.dir === null || isExpression(call.dir) ? '' : call.dir, call.file);
  const endsWith = (path, end) => end === null || end === '' || path === end || path.endsWith(`/${end}`);
  if (call.file !== null) return paths.filter((path) => (isExpression(call.file) ? MAKEFILE.test(path) : endsWith(path, fileTail)));
  const dirs = [...new Set(paths.filter((path) => MAKEFILE.test(path)).map((path) => posix.dirname(path)))];
  return dirs.filter((dir) => isExpression(call.dir) || endsWith(dir === '.' ? '' : dir, dirTail))
    .map((dir) => MAKEFILE_NAMES.map((name) => joined(dir, name)).find((candidate) => paths.includes(candidate)))
    .filter((path) => path !== undefined);
}

export function madeTargets(workflows, readText, names, paths = null) {
  const out = new Map();
  for (const text of workflows) {
    const steps = testSteps(text, names);
    for (const id of steps?.judged ?? []) {
      const job = steps.jobs[id];
      for (const step of job.steps.filter((candidate) => candidate.run !== null && candidate.command !== null)) {
        const where = step['working-directory'] ?? job.dir ?? '';
        for (const segment of String(step.run).split(/&&|\|\||[;|\n]/)) {
          if (testCommand(segment, names) === null) continue;
          for (const call of makeInvocations(segment)) {
            for (const path of reachedMakefiles(where, call, readText, paths)) {
              const made = readText(path);
              if (made === null) continue;
              const { targets } = parseMakefile(made);
              const kept = call.targets.filter((name) => TARGET_NAME.test(name) && targets.has(name) && (TASK_NAME.test(name) || names.includes(`make ${name}`)));
              if (kept.length > 0) out.set(path, [...new Set([...(out.get(path) ?? []), ...kept])].sort());
            }
          }
        }
      }
    }
  }
  return out;
}
