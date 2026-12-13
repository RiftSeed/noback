// Prints the title of every test, one per line. The `tests` wire may only grow.
import { testTitles } from './titles.mjs';

const titles = [...new Set(testTitles(process.cwd()))].sort();
process.stdout.write(titles.map((title) => `${title}\n`).join(''));
