// Prints each SW-nn identifier of SPEC.md that no test title names (SW-29).
import { untracedIds } from './titles.mjs';

process.stdout.write(untracedIds(process.cwd()).map((id) => `${id}\n`).join(''));
