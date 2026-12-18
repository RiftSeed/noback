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

// The names, among `names`, that a text posts a commit status or a check run under: written after a
// `context` or `name` key, or as a whole value that a variable of the workflow could carry there.
export function postedNames(text, names) {
  if (text === null || !(postsStatus(text) || CHECK_RUNS.test(text))) return [];
  return [...names].filter((name) => {
    const word = escaped(name);
    const keyed = new RegExp(String.raw`(?:context|name)["']?\s*[=:]\s*(?:\\?["'\`])?${word}(?![\w-])`, 'i');
    const valued = new RegExp(String.raw`^\s*(?:-\s+)?[\w.-]+:\s*["']?${word}["']?\s*(?:#.*)?$`, 'im');
    return keyed.test(text) || valued.test(text);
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
