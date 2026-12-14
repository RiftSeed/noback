import { escapeTitle } from './escape-title.mjs';

// Stands in for `node:test` while the test files are loaded: it records the title of every
// test that would be registered and never runs a body. A skipped or todo test is not recorded.
export const recorded = [];
const pending = [];

const optionsOf = (args) => args.find((arg) => arg !== null && typeof arg === 'object') ?? {};
const nameOf = (args) => args.find((arg) => typeof arg === 'string');
const isOff = (options) => Boolean(options.skip || options.todo);

function register(args) {
  const name = nameOf(args);
  if (name !== undefined && !isOff(optionsOf(args))) recorded.push(escapeTitle(name));
}

// describe runs its callback so that the tests inside it register; an async callback is awaited later.
function suite(args) {
  const body = args.find((arg) => typeof arg === 'function');
  if (body === undefined || isOff(optionsOf(args))) return;
  const result = body();
  if (result && typeof result.then === 'function') pending.push(result);
}

const off = () => {};

function makeRunner(handler) {
  const runner = (...args) => handler(args);
  runner.skip = off;
  runner.todo = off;
  runner.only = (...args) => handler(args);
  return runner;
}

export const test = makeRunner(register);
export const it = test;
export const describe = makeRunner(suite);
export { describe as suite };
export const before = off;
export const after = off;
export const beforeEach = off;
export const afterEach = off;
export const settle = () => Promise.all(pending);
export default test;
