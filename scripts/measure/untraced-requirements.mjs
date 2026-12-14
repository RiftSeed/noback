// Prints each NB-nn identifier of SPEC.md that no test title names (NB-29).
import { untracedIds } from './titles.mjs';

process.stdout.write(untracedIds(process.cwd()).map((id) => `${id}\n`).join(''));
