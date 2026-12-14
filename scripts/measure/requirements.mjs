// Prints every NB-nn identifier of SPEC.md, one per line. The `requirements`
// ratchet may only grow, so a requirement line cannot be deleted quietly (NB-30).
import { specIds } from './titles.mjs';

process.stdout.write(specIds(process.cwd()).map((id) => `${id}\n`).join(''));
