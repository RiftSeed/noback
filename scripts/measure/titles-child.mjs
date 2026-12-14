// Prints, as JSON, the titles the test runner registers when every test/*.test.mjs of the
// repository given as argument is loaded (NB-29). `node:test` is replaced by a recording stub,
// so no test body runs and nothing the files do at their top level is skipped or invented.
import { readdirSync } from 'node:fs';
import { register } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

register('./titles-hooks.mjs', import.meta.url);
const { recorded, settle } = await import('./titles-stub.mjs');

const dir = join(resolve(process.argv[2]), 'test');
const files = readdirSync(dir).filter((name) => name.endsWith('.test.mjs')).sort();
for (const name of files) await import(pathToFileURL(join(dir, name)).href);
await settle();
process.stdout.write(JSON.stringify(recorded));
