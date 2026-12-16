#!/usr/bin/env node
// A guard for coding agents, with no dependency (see ../agents.md).
//
// As a Claude Code PreToolUse hook it reads the call on its standard input and refuses an edit of
// the files the checks are judged by (.noback/, noback.json, noback.lock.json, the files under
// "judge", the signers file, this hook and .claude/settings.json), and a shell command that writes a
// record (`noback deviate`) or writes to one of those files. Anything else passes in silence.
//
// With --staged it runs as a git pre-commit hook: a commit that changes one of those files stops.
//
// A JSON file judged only by `sections` (package.json, judged by its test scripts) is read as the
// check reads it: an edit that leaves those sections as they are passes, a dependency bump among them.
//
// It is a speed bump, not a boundary: whoever can run other commands can write a file another way.
// The boundary is the check in CI, judged by the base branch, and a person who reviews the records.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const OWN = ['.noback/**', 'noback.json', 'noback.lock.json', '.claude/settings.json', '.claude/settings.local.json', '.claude/hooks/noback-guard.mjs'];
const WRITE_TOOLS = { Edit: 'file_path', Write: 'file_path', MultiEdit: 'file_path', NotebookEdit: 'notebook_path' };
const DEVIATE = /\bnoback(?:\.mjs)?\b[^\n;&|]*\bdeviate\b/;
// A redirection, or a command that writes or removes a file it names.
const WRITES = /(?:^|[^<>&0-9])>>?|\b(?:rm|mv|cp|tee|truncate|dd|install|ln|chmod)\b|\bsed\b[^\n;&|]*\s-[a-zA-Z]*i|\bperl\b[^\n;&|]*\s-[a-zA-Z]*i|\bgit\s+(?:rm|mv|checkout|restore|apply|am|stash)\b/;

// `**` spans folders, `*` and `?` stay inside one.
function globRegex(glob) {
  let out = '';
  for (let i = 0; i < glob.length; i += 1) {
    const char = glob[i];
    if (char === '*' && glob[i + 1] === '*') {
      const slash = glob[i + 2] === '/';
      out += slash ? '(?:.*/)?' : '.*';
      i += slash ? 2 : 1;
    } else if (char === '*') out += '[^/]*';
    else if (char === '?') out += '[^/]';
    else out += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${out}$`);
}

// The globs of this repository, each with the sections it judges or null for the whole file: Noback's
// own files, and what noback.json judges by.
function protectedEntries(root) {
  const entries = OWN.map((glob) => ({ glob, sections: null }));
  const file = join(root, 'noback.json');
  if (!existsSync(file)) return entries;
  try {
    const config = JSON.parse(readFileSync(file, 'utf8'));
    for (const entry of config.judge ?? []) {
      if (typeof entry === 'string') entries.push({ glob: entry, sections: null });
      else entries.push({ glob: entry?.glob, sections: Array.isArray(entry?.sections) ? entry.sections : null });
    }
    if (typeof config.approval?.signers === 'string') entries.push({ glob: config.approval.signers, sections: null });
    if (typeof config.approval?.approvers === 'string') entries.push({ glob: config.approval.approvers, sections: null });
  } catch {
    // A noback.json that cannot be read is still protected by name; the check will say what is wrong with it.
  }
  return entries.filter((entry) => typeof entry.glob === 'string' && entry.glob !== '');
}

const relativeTo = (root, path) => {
  const rel = relative(root, path).split('\\').join('/');
  return rel === '' || rel.startsWith('../') || isAbsolute(rel) ? null : rel;
};

function guarded(root, path) {
  const rel = relativeTo(root, path);
  if (rel === null) return null;
  return protectedEntries(root).some((entry) => globRegex(entry.glob).test(rel)) ? rel : null;
}

// The sections that judge a JSON file, when every glob that reaches it names some; else null.
function sectionsOf(root, rel) {
  const hits = protectedEntries(root).filter((entry) => globRegex(entry.glob).test(rel));
  if (!rel.endsWith('.json') || hits.length === 0 || hits.some((entry) => entry.sections === null)) return null;
  return [...new Set(hits.flatMap((entry) => entry.sections))];
}

// The part of a JSON file the check judges, as noback reads it: the value of each top-level key named,
// and for a name with a dot that is no top-level key, the key after the dot inside the object before
// it (`scripts.test`). A file that does not parse is judged whole; an absent one is the empty text.
function judgedPart(text, sections) {
  if (text === null) return '';
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return text;
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return text;
  const pick = (section) => {
    if (Object.hasOwn(value, section)) return value[section];
    const dot = section.indexOf('.');
    if (dot < 0) return null;
    const outer = value[section.slice(0, dot)];
    const key = section.slice(dot + 1);
    return outer !== null && typeof outer === 'object' && !Array.isArray(outer) && Object.hasOwn(outer, key) ? outer[key] : null;
  };
  return JSON.stringify(sections.map((section) => [section, pick(section)]));
}

function readOrNull(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

// The text a write tool leaves, or null when it cannot be told (an edit whose text is not there).
function replaceOnce(text, from, to, all) {
  if (from === '') return text === '' ? to : null;
  const at = text.indexOf(from);
  if (at < 0) return null;
  return all ? text.split(from).join(to) : `${text.slice(0, at)}${to}${text.slice(at + from.length)}`;
}
function textAfter(tool, input, before) {
  if (tool === 'Write') return typeof input.content === 'string' ? input.content : null;
  const edits = tool === 'Edit' ? [input] : tool === 'MultiEdit' && Array.isArray(input.edits) ? input.edits : null;
  if (edits === null) return null;
  let text = before ?? '';
  for (const edit of edits) {
    if (typeof edit?.old_string !== 'string' || typeof edit?.new_string !== 'string') return null;
    text = replaceOnce(text, edit.old_string, edit.new_string, edit.replace_all === true);
    if (text === null) return null;
  }
  return text;
}

// A write to a file judged by sections only passes when those sections read the same after it.
function keepsSections(root, rel, tool, input, path) {
  const sections = sectionsOf(root, rel);
  if (sections === null) return false;
  const before = readOrNull(path);
  const after = textAfter(tool, input ?? {}, before);
  return after !== null && judgedPart(before, sections) === judgedPart(after, sections);
}

function realRoot(root) {
  try {
    return realpathSync(root);
  } catch {
    return root;
  }
}

// The reason a call is refused, or null.
function refusal(input, root) {
  const field = WRITE_TOOLS[input.tool_name];
  if (field !== undefined) {
    const path = resolve(input.cwd ?? root, String(input.tool_input?.[field] ?? ''));
    const hit = guarded(root, path) ?? guarded(realRoot(root), path);
    if (hit === null) return null;
    if (keepsSections(root, hit, input.tool_name, input.tool_input, path)) return null;
    const sections = sectionsOf(root, hit);
    if (sections !== null) return `${hit} is judged by the noback checks in ${sections.join(', ')}, and this edit changes them (or cannot be read): a change there is for a person to make and review`;
    return `${hit} is one of the files the noback checks are judged by: a change to it is for a person to make and review`;
  }
  if (input.tool_name !== 'Bash') return null;
  const command = String(input.tool_input?.command ?? '');
  if (DEVIATE.test(command)) return 'noback deviate writes a decision record: that is for a person to run, not an agent; say what got worse and ask';
  if (!WRITES.test(command)) return null;
  const words = command.split(/[\s"'=;&|<>()]+/).filter((word) => word !== '');
  const hit = words.find((word) => guarded(root, resolve(input.cwd ?? root, word)) !== null);
  return hit === undefined ? null : `this command writes to ${hit}, one of the files the noback checks are judged by: that is for a person to change and review`;
}

function deny(reason) {
  process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } })}\n`);
}

// The commit of a file judged by sections only passes when those sections read as they did at HEAD.
function stagedKeepsSections(root, rel) {
  const sections = sectionsOf(root, rel);
  if (sections === null) return false;
  const show = (spec) => {
    try {
      return execFileSync('git', ['show', spec], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      return null;
    }
  };
  return judgedPart(show(`HEAD:${rel}`), sections) === judgedPart(show(`:${rel}`), sections);
}

function staged() {
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  const paths = execFileSync('git', ['diff', '--cached', '--name-only', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter((path) => path !== '');
  const hits = paths.filter((path) => guarded(root, join(root, path)) !== null && !stagedKeepsSections(root, path));
  if (hits.length === 0) return 0;
  process.stderr.write(`noback guard: this commit changes ${hits.join(', ')}, a file the checks are judged by. A person makes that change; to commit it anyway: git commit --no-verify\n`);
  return 1;
}

function main() {
  if (process.argv.includes('--staged')) return staged();
  let input;
  try {
    input = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    process.stderr.write('noback guard: the hook input is not JSON, so the call is blocked\n');
    return 2;
  }
  const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const reason = refusal(input, root);
  if (reason !== null) deny(`noback: ${reason}`);
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = main();
