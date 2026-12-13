// Prints every SW-nn identifier of SPEC.md, one per line. The `requirements`
// wire may only grow, so a requirement line cannot be deleted quietly (SW-30).
import { specIds } from './titles.mjs';

process.stdout.write(specIds(process.cwd()).map((id) => `${id}\n`).join(''));
