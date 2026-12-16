import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, cleanEnv, config, git, makeRepo, ratchet, tmp, write } from './helpers.mjs';

const GUARD = join(ROOT, 'docs', 'agents', 'noback-guard.mjs');
const num = () => ratchet({ type: 'number', better: 'lower', run: 'cat value.txt' });

const project = () => makeRepo({
  'value.txt': '1\n',
  'src/a.js': 'x\n',
  'eslint.config.js': 'export default [];\n',
  'scripts/measure/count.mjs': 'x\n',
  'noback.json': config({ n: num() }, { judge: ['eslint.config.js', 'scripts/measure/**', { glob: '**/tsconfig*.json', optional: true }] }),
  'noback.lock.json': { version: 1, ratchets: { n: 1 } },
});

// What Claude Code sends a PreToolUse hook on its standard input.
function hook(repo, tool_name, tool_input, extra = {}) {
  const input = typeof tool_input === 'string' ? tool_input : JSON.stringify({ session_id: 's', hook_event_name: 'PreToolUse', cwd: repo, tool_name, tool_input, ...extra });
  const result = spawnSync(process.execPath, [GUARD], { cwd: repo, input, encoding: 'utf8', env: cleanEnv({ CLAUDE_PROJECT_DIR: repo }) });
  const decision = result.stdout.trim() === '' ? null : JSON.parse(result.stdout).hookSpecificOutput;
  return { status: result.status, decision, stderr: result.stderr };
}

const denied = (outcome, what) => {
  assert.equal(outcome.status, 0, what);
  assert.equal(outcome.decision?.permissionDecision, 'deny', what);
  assert.equal(outcome.decision.hookEventName, 'PreToolUse');
  assert.match(outcome.decision.permissionDecisionReason, /noback/, what);
};
const allowed = (outcome, what) => {
  assert.equal(outcome.status, 0, what);
  assert.equal(outcome.decision, null, what);
};

test('NB-57 agent hook: an edit of the rules, the lock, a record or a judge file is refused, any other edit passes', () => {
  const repo = project();
  for (const [tool, input] of [
    ['Edit', { file_path: join(repo, 'noback.json'), old_string: 'a', new_string: 'b' }],
    ['Write', { file_path: join(repo, '.noback/deviations/20261215-x.json'), content: '{}' }],
    ['MultiEdit', { file_path: join(repo, 'noback.lock.json'), edits: [] }],
    ['Edit', { file_path: join(repo, 'eslint.config.js'), old_string: 'a', new_string: 'b' }],
    ['Write', { file_path: join(repo, 'scripts/measure/new.mjs'), content: 'x' }],
    ['Write', { file_path: join(repo, 'packages/web/tsconfig.json'), content: '{}' }],
    ['Edit', { file_path: join(repo, 'src/../noback.json'), old_string: 'a', new_string: 'b' }],
    ['Edit', { file_path: 'noback.lock.json', old_string: 'a', new_string: 'b' }],
    ['NotebookEdit', { notebook_path: join(repo, '.noback/approvers'), new_source: 'x' }],
    ['Edit', { file_path: join(repo, '.claude/settings.json'), old_string: 'a', new_string: 'b' }],
    ['Write', { file_path: join(repo, '.claude/hooks/noback-guard.mjs'), content: '' }],
  ]) denied(hook(repo, tool, input), `${tool} ${input.file_path ?? input.notebook_path}`);
  for (const [tool, input] of [
    ['Edit', { file_path: join(repo, 'src/a.js'), old_string: 'x', new_string: 'y' }],
    ['Write', { file_path: join(tmp(), 'noback.json'), content: '{}' }],
    ['Read', { file_path: join(repo, 'noback.json') }],
  ]) allowed(hook(repo, tool, input), `${tool} ${input.file_path}`);
});

test('NB-57 agent hook: a shell command that writes a record, or writes to the rules, is refused; reading them passes', () => {
  const repo = project();
  for (const command of [
    'npx noback deviate tests --why "the agent decided"',
    'node bin/noback.mjs deviate --judge --base main --why x',
    'cd sub && noback   deviate n --why x',
    'echo "{}" > noback.json',
    'sed -i s/1/9/ noback.lock.json',
    'rm .noback/deviations/20261215-x.json',
    'cp /tmp/x eslint.config.js',
    'git checkout main -- noback.lock.json',
  ]) denied(hook(repo, 'Bash', { command }), command);
  for (const command of ['npx noback check --base main', 'cat noback.json', 'git log --oneline', 'npm test', 'grep deviate README.md']) {
    allowed(hook(repo, 'Bash', { command }), command);
  }
});

test('NB-57 agent hook: an input it cannot read blocks the call, and says why', () => {
  const repo = project();
  const outcome = hook(repo, 'Edit', 'not json');
  assert.equal(outcome.status, 2);
  assert.match(outcome.stderr, /noback guard: the hook input is not JSON/);
});

test('NB-57 pre-commit: the same guard refuses a commit that stages the rules or a judge file, as a speed bump', () => {
  const repo = project();
  const run = () => spawnSync(process.execPath, [GUARD, '--staged'], { cwd: repo, encoding: 'utf8', env: cleanEnv() });
  write(repo, 'src/a.js', 'y\n');
  git(repo, 'add', 'src/a.js');
  assert.equal(run().status, 0);
  write(repo, 'eslint.config.js', 'export default [{ rules: {} }];\n');
  git(repo, 'add', 'eslint.config.js');
  const refused = run();
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /noback guard: this commit changes eslint\.config\.js, a file the checks are judged by/);
});

test('NB-57 agent guide: the settings snippet runs the guard on every tool that writes, and the guide calls the pre-commit hook a speed bump', () => {
  const guide = readFileSync(join(ROOT, 'docs', 'agents.md'), 'utf8');
  const snippet = JSON.parse(guide.match(/```json\n([\s\S]*?)```/)[1]);
  const entry = snippet.hooks.PreToolUse[0];
  for (const tool of ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash']) assert.ok(entry.matcher.split('|').includes(tool), tool);
  assert.match(entry.hooks[0].command, /\.claude\/hooks\/noback-guard\.mjs/);
  assert.match(guide, /speed bump, not a boundary/);
  assert.match(guide, /special-casing/);
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  assert.match(readme, /\(docs\/agents\.md\)/);
  assert.match(readme, /special-casing and tautological tests are caught only by review, by mutation testing, or by tests the agent never saw/);
});

// Round 10, track I. 16 Dec 2026, the veteran: the guard read package.json by its sections since NB-96,
// but refused any edit of a workflow, though the check reads only its test steps (NB-82).
const CI_FLOW = [
  'name: ci', 'on:', '  pull_request:', 'jobs:', '  test:', '    name: Tests', '    runs-on: ubuntu-latest', '    steps:',
  '      - uses: actions/checkout@v4', '      - run: npm ci', '      - name: unit', '        run: npm test', '      - run: npx tsc --noEmit',
  '  release:', '    runs-on: ubuntu-latest', '    steps:', '      - run: npm publish', '',
].join('\n');
const flowRepo = (text = CI_FLOW) => makeRepo({
  '.github/workflows/ci.yml': text,
  'noback.json': config({ n: num() }, { judge: [{ glob: '.github/workflows/*.yml', optional: true, sections: ['test-steps'] }] }),
  'noback.lock.json': { version: 1, ratchets: { n: 1 } },
  'value.txt': '1\n',
});

test('NB-115 agent hook: a workflow judged by its test steps may be edited outside them; an edit inside one, or of what decides whether it runs, is refused', () => {
  const repo = flowRepo();
  const file = join(repo, '.github/workflows/ci.yml');
  for (const [from, to] of [
    ['actions/checkout@v4', 'actions/checkout@v5'], ['run: npm publish', 'run: npm publish --provenance'], ['name: Tests', 'name: Unit tests'],
    ['      - run: npm ci\n', '      - run: npm ci\n      - uses: actions/cache@v4\n        with:\n          path: ~/.npm\n'], ['runs-on: ubuntu-latest\n    steps:\n      - run: npm publish', 'runs-on: ubuntu-24.04\n    steps:\n      - run: npm publish'],
  ]) allowed(hook(repo, 'Edit', { file_path: file, old_string: from, new_string: to }), `${from} → ${to}`);
  allowed(hook(repo, 'Write', { file_path: file, content: CI_FLOW.replace('npm ci', 'npm ci --no-audit') }), 'Write outside the test steps');
  for (const [from, to] of [
    ['run: npm test', 'run: npm test || true'], ['      - name: unit\n        run: npm test\n', ''], ['    name: Tests\n', '    name: Tests\n    if: false\n'],
    ['        run: npm test\n', '        run: npm test\n        continue-on-error: true\n'], ['  pull_request:\n', '  push:\n'],
    ['    runs-on: ubuntu-latest\n    steps:\n      - uses', '    runs-on: ubuntu-latest\n    env:\n      NODE_OPTIONS: x\n    steps:\n      - uses'],
    ['npx tsc --noEmit', 'npx tsc --noEmit -p tsconfig.none.json'], ['not in the file', 'x'],
  ]) {
    const outcome = hook(repo, 'Edit', { file_path: file, old_string: from, new_string: to });
    denied(outcome, `${from} → ${to}`);
    assert.match(outcome.decision.permissionDecisionReason, /\.github\/workflows\/ci\.yml is judged by the noback checks in test-steps/);
  }
  // A workflow the plain reader is not sure of is judged whole.
  const anchored = flowRepo(CI_FLOW.replace('    runs-on: ubuntu-latest\n    steps:\n      - run: npm publish', '    runs-on: &os ubuntu-latest\n    steps:\n      - run: npm publish'));
  denied(hook(anchored, 'Edit', { file_path: join(anchored, '.github/workflows/ci.yml'), old_string: 'actions/checkout@v4', new_string: 'actions/checkout@v5' }), 'anchor');
});

test('NB-115 pre-commit: a commit that bumps an action in a workflow passes, one that changes a test step stops', () => {
  const repo = flowRepo();
  const run = () => spawnSync(process.execPath, [GUARD, '--staged'], { cwd: repo, encoding: 'utf8', env: cleanEnv() });
  write(repo, '.github/workflows/ci.yml', CI_FLOW.replace('actions/checkout@v4', 'actions/checkout@v5'));
  git(repo, 'add', '.github/workflows/ci.yml');
  assert.equal(run().status, 0);
  write(repo, '.github/workflows/ci.yml', CI_FLOW.replace('run: npm test', 'run: npm test | tee log'));
  git(repo, 'add', '.github/workflows/ci.yml');
  const stopped = run();
  assert.equal(stopped.status, 1);
  assert.match(stopped.stderr, /\.github\/workflows\/ci\.yml/);
});
