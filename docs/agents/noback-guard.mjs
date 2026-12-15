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

// The globs of this repository: Noback's own files, and what noback.json judges by.
function protectedGlobs(root) {
  const globs = [...OWN];
  const file = join(root, 'noback.json');
  if (!existsSync(file)) return globs;
  try {
    const config = JSON.parse(readFileSync(file, 'utf8'));
    for (const entry of config.judge ?? []) globs.push(typeof entry === 'string' ? entry : entry.glob);
    if (typeof config.approval?.signers === 'string') globs.push(config.approval.signers);
    if (typeof config.approval?.approvers === 'string') globs.push(config.approval.approvers);
  } catch {
    // A noback.json that cannot be read is still protected by name; the check will say what is wrong with it.
  }
  return globs.filter((glob) => typeof glob === 'string' && glob !== '');
}

function guarded(root, path) {
  const rel = relative(root, path).split('\\').join('/');
  if (rel === '' || rel.startsWith('../') || isAbsolute(rel)) return null;
  return protectedGlobs(root).some((glob) => globRegex(glob).test(rel)) ? rel : null;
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
    return hit === null ? null : `${hit} is one of the files the noback checks are judged by: a change to it is for a person to make and review`;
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

function staged() {
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  const paths = execFileSync('git', ['diff', '--cached', '--name-only', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter((path) => path !== '');
  const hits = paths.filter((path) => guarded(root, join(root, path)) !== null);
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
