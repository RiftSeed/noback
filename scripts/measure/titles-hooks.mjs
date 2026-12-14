// Resolve hook of titles-child.mjs: `node:test` becomes the recording stub.
const STUB = new URL('./titles-stub.mjs', import.meta.url).href;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'node:test') return { url: STUB, shortCircuit: true };
  return nextResolve(specifier, context);
}
