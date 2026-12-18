// NB-476, NB-477: Round 0.2.1. 18 Dec 2026, the evaluators of the last round: a second workflow that posts
// a commit status or a check run named like the check of Noback (`gh api .../statuses/$SHA -f context=noback`,
// `createCommitStatus` or `checks.create` with `context: 'noback'`) made branch protection see a green
// "noback" whatever the real check said, and the change only drew a note (NB-83). Any workflow of the
// repository, judged or not, that the change adds or edits so that it posts a status or a check run under
// the name of the check, or of a workflow or job of the base that runs Noback, is a loosening. A workflow
// that posts other names passes as before; a name that is not written out (a variable) stays a note.
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { changedSince, listAt, showAt } from './git.mjs';
import { CHECK_NAME } from './setup.mjs';
import { escapeText } from './escape.mjs';
import { postsStatus } from './workflow.mjs';
import { readYaml } from './yaml.mjs';

const WORKFLOW = /^\.github\/workflows\/[^/]+\.ya?ml$/;
const CHECK_RUNS = /\/check-runs\b|\bchecks\.create\b|\bcreateCheckRun\b|\bgh\s+api\b[^\n]*check-runs/;
const RUNS_NOBACK = /\bnoback\b/i;
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const textOrNull = (buffer) => (buffer === null ? null : buffer.toString('utf8'));
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

// The names a required check can have: the one init writes, and the workflow and jobs of the base that run Noback.
export function checkNames(texts) {
  const names = new Set([CHECK_NAME]);
  for (const text of texts.filter((candidate) => RUNS_NOBACK.test(candidate))) {
    const doc = readYaml(text);
    if (!isObject(doc) || !isObject(doc.jobs)) continue;
    const flow = typeof doc.name === 'string' ? doc.name : null;
    for (const [id, job] of Object.entries(doc.jobs)) {
      const titled = isObject(job) && typeof job.name === 'string' ? job.name : null;
      const uses = isObject(job) && Array.isArray(job.steps) ? job.steps.some((step) => isObject(step) && /noback/i.test(`${step.uses ?? ''} ${step.run ?? ''}`)) : false;
      if (!uses) continue;
      for (const name of [id, titled, flow].filter((item) => item !== null)) names.add(name);
      if (flow !== null) for (const name of [id, titled].filter((item) => item !== null)) names.add(`${flow} / ${name}`);
    }
  }
  return names;
}

// NB-507 to NB-510: Round 0.2.1. 18 Dec 2026, found by the 0.2.1 fresh-eyes attack: an action of the
// marketplace given the name in its `with:` (`context: noback`, `name: noback`) posted it with no note at
// all; curl with escaped JSON (`\"context\":\"noback\"`) and a constant (`const ctx = 'noback'` then
// `context: ctx`) slipped by; and a step whose own `name:` was `noback` was stopped though it posted `docs`.
const WITH_KEYS = new Set(['context', 'name', 'check-name', 'check_name', 'status-name']);
const sameName = (value, name) => typeof value === 'string' && value.trim().toLowerCase() === name.toLowerCase();

// The steps of the jobs of a workflow, and the names its own keys carry (workflow, jobs and steps).
function stepsAndTitles(text) {
  const doc = readYaml(text);
  if (!isObject(doc)) return { steps: [], titles: [] };
  const jobs = isObject(doc.jobs) ? Object.values(doc.jobs).filter(isObject) : [];
  const steps = jobs.flatMap((job) => (Array.isArray(job.steps) ? job.steps.filter(isObject) : []));
  return { steps, titles: [doc, ...jobs, ...steps].map((item) => item.name).filter((name) => typeof name === 'string') };
}

// The text without the line of each `name:` key of the workflow, its jobs and its steps: the title of a
// step is not a status name (NB-510). One line per title, the first that spells it as a key.
function withoutTitles(text, titles) {
  const lines = text.split('\n');
  for (const title of titles) {
    const at = lines.findIndex((line) => new RegExp(String.raw`^\s*(?:-\s+)?name:\s*["']?${escaped(title)}["']?\s*(?:#.*)?$`).test(line));
    if (at >= 0) lines.splice(at, 1);
  }
  return lines.join('\n');
}

// NB-507: an action given the name of the check in `with:`.
const actionPosts = (steps, name) => steps.some((step) => typeof step.uses === 'string' && isObject(step.with)
  && Object.entries(step.with).some(([key, value]) => WITH_KEYS.has(key.toLowerCase()) && sameName(value, name)));

// NB-509: a string constant that holds the name and is then given as `context:` or `name:`.
function boundPosts(text, name) {
  const bound = new RegExp(String.raw`\b(?:const|let|var)\s+([\w$]+)\s*=\s*["'\`]${escaped(name)}["'\`]`, 'gi');
  return [...text.matchAll(bound)].some(([, variable]) => new RegExp(String.raw`\b(?:context|name)["']?\s*:\s*${escaped(variable)}(?![\w$.(])`).test(text));
}

// The names, among `names`, that a text posts a commit status or a check run under: written after a
// `context` or `name` key, or as a whole value that a variable of the workflow could carry there.
export function postedNames(text, names) {
  if (text === null) return [];
  const { steps, titles } = stepsAndTitles(text);
  const posts = postsStatus(text) || CHECK_RUNS.test(text);
  const body = withoutTitles(text, titles);
  return [...names].filter((name) => {
    if (actionPosts(steps, name)) return true;
    if (!posts) return false;
    const word = escaped(name);
    const keyed = new RegExp(String.raw`(?:context|name)(?:\\?["'])?\s*[=:]\s*(?:\\?["'\`])?${word}(?![\w-])`, 'i');
    const valued = new RegExp(String.raw`^\s*(?:-\s+)?[\w.-]+:\s*["']?${word}["']?\s*(?:#.*)?$`, 'im');
    return keyed.test(body) || valued.test(body) || boundPosts(body, name);
  });
}

// The workflows the change adds or edits that post under a name of the check and did not before.
export function statusNameLoosenings(root, base) {
  const atBase = (path) => textOrNull(showAt(root, base.commit, path));
  const names = checkNames(listAt(root, base.commit).map((entry) => entry.path).filter((path) => WORKFLOW.test(path)).map(atBase).filter((text) => text !== null));
  const out = [];
  for (const { path } of changedSince(root, base.commit).filter((entry) => WORKFLOW.test(entry.path))) {
    const full = join(root, path);
    const after = existsSync(full) && lstatSync(full).isFile() ? readFileSync(full, 'utf8') : null;
    const [was, now] = [postedNames(atBase(path), names), postedNames(after, names)];
    const fresh = now.filter((name) => !was.includes(name));
    if (fresh.length > 0) out.push({ key: `judge:${path}`, message: `${escapeText(path)} posts a commit status or a check run named like the check of Noback (${fresh.map((name) => `"${name}"`).join(', ')}): branch protection would count it for the real check` });
  }
  return out;
}
