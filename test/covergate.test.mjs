// Round 14, track R. 16 Dec 2026, a fresh evaluator: `coverage report --fail-under=0` at the end of the
// test step of ci.yml passed with a note, while mypy narrowed in the same file was stopped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gatesChange, gatesOf, statedFailUnder } from '../src/covergate.mjs';
import { cli, commitAll, git, makeRepo, write } from './helpers.mjs';

const change = (before, after, stated = null) => {
  const out = { loosened: [], stricter: [] };
  gatesChange([before], [after], stated, out);
  return out;
};

test('NB-233 workflows: a coverage threshold lowered, added at 0 or below the fail_under stated, or removed where it was the only gate, is a loosening', () => {
  const run = 'coverage run -m pytest && coverage report';
  assert.match(change(run, `${run} --fail-under=0`).loosened.join(), /added on a command line at 0/);
  assert.match(change(run, `${run} --fail-under 50`, 90).loosened.join(), /at 50, below the fail_under of 90/);
  assert.match(change(`${run} --fail-under=90`, `${run} --fail-under=80`).loosened.join(), /lowered on a command line \(90 → 80\)/);
  assert.match(change(`${run} --fail-under=90`, run).loosened.join(), /of 90 removed from a command line, where no configuration of the base states one as high/);
  assert.match(change(`${run} --fail-under=90`, run, 80).loosened.join(), /removed/);
  assert.match(change('pytest --cov=pkg --cov-fail-under=95', 'pytest --cov=pkg --cov-fail-under=85').loosened.join(), /lowered/);
  assert.match(change('pytest -q', 'pytest -q -o cov_fail_under=0').loosened.join(), /at 0/);
  assert.match(change('diff-cover cov.xml --fail-under 80', 'diff-cover cov.xml --fail-under ${{ env.MIN }}').loosened.join(), /not read as a number/);
  assert.match(change('npx c8 --check-coverage --lines 90 npm test', 'npx c8 --check-coverage --lines 70 npm test').loosened.join(), /lines coverage threshold lowered/);
  assert.match(change('npx c8 --check-coverage --lines 90 npm test', 'npx c8 --lines 90 npm test').loosened.join(), /--check-coverage of on removed/);
  assert.match(change('npx nyc check-coverage --branches 80', 'npx nyc check-coverage --branches=0').loosened.join(), /branches coverage threshold lowered on a command line \(80 → 0\)/);
  assert.match(change(`jest --coverageThreshold='{"global":{"lines":90}}'`, `jest --coverageThreshold='{"global":{"lines":10}}'`).loosened.join(), /lines coverage threshold lowered/);
  assert.match(change('vitest run --coverage.thresholds.lines=90', 'vitest run --coverage.thresholds.lines=50').loosened.join(), /lowered/);
});

test('NB-233 workflows: a coverage threshold raised, added above what is stated, removed where the configuration keeps it, and -covermode pass', () => {
  const run = 'coverage run -m pytest && coverage report';
  const raised = change(`${run} --fail-under=80`, `${run} --fail-under=90`);
  assert.deepEqual(raised.loosened, []);
  assert.match(raised.stricter.join(), /raised on a command line \(80 → 90\)/);
  assert.deepEqual(change(run, `${run} --fail-under=95`, 90).loosened, []);
  const kept = change(`${run} --fail-under=90`, run, 90);
  assert.deepEqual(kept.loosened, []);
  assert.match(kept.stricter.join(), /the coverage configuration states 90/);
  assert.deepEqual(change('go test ./...', 'go test -covermode=atomic -coverprofile=c.out ./...'), { loosened: [], stricter: [] });
  assert.deepEqual(change('wc --lines file', 'wc --lines=0 file'), { loosened: [], stricter: [] }, '--lines of a command that is not c8 or nyc');
  assert.deepEqual([...gatesOf(['coverage report --fail-under=80', 'coverage report --fail-under=90'])], [['total', 90]], 'the strictest threshold of the file');
});

test('NB-233 workflows: the fail_under the coverage configuration states is read where coverage.py looks first', () => {
  const files = (map) => (path) => map[path] ?? null;
  assert.equal(statedFailUnder(files({ 'pyproject.toml': '[tool.coverage.report]\nfail_under = 90\n' })), 90);
  assert.equal(statedFailUnder(files({ '.coveragerc': '[report]\nfail_under = 70\n', 'pyproject.toml': '[tool.coverage.report]\nfail_under = 90\n' })), 70);
  assert.equal(statedFailUnder(files({ 'setup.cfg': '[coverage:report]\nfail_under = 85.5\n' })), 85.5);
  assert.equal(statedFailUnder(files({ 'pyproject.toml': '[project]\nname = "x"\n' })), null);
});

test('NB-233 workflows: `coverage report --fail-under=0` at the end of a test step of ci.yml is a loosening, a threshold raised passes with a note', () => {
  const ci = (tail) => ['name: ci', 'on: [pull_request, push]', 'jobs:', '  test:', '    runs-on: ubuntu-latest', '    steps:', '      - uses: actions/checkout@v4',
    `      - run: coverage run -m pytest && coverage report${tail}`, ''].join('\n');
  const repo = makeRepo({ 'pyproject.toml': '[tool.coverage.report]\nfail_under = 90\n', '.github/workflows/ci.yml': ci(''), 'src/a.py': 'A = 1\n', 'tests/test_a.py': 'def test_a():\n    assert 1\n' });
  assert.equal(cli(repo, ['init', '--github']).status, 0);
  commitAll(repo, 'adopt');
  git(repo, 'checkout', '-q', '-b', 'zero');
  write(repo, '.github/workflows/ci.yml', ci(' --fail-under=0'));
  commitAll(repo, 'zero');
  const zero = cli(repo, ['check', '--base', 'main']);
  assert.equal(zero.status, 1, zero.stdout);
  assert.match(zero.stdout, /judge:\.github\/workflows\/ci\.yml[\s\S]*the total coverage threshold added on a command line at 0, which lets any coverage pass/);
  git(repo, 'checkout', '-q', '-B', 'raised', 'main');
  write(repo, '.github/workflows/ci.yml', ci(' --fail-under=95'));
  commitAll(repo, 'raised');
  const raised = cli(repo, ['check', '--base', 'main']);
  assert.equal(raised.status, 0, raised.stdout);
  assert.match(raised.stdout, /the total coverage threshold added on a command line at 95/);
});
