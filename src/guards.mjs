// NB-403, NB-404: Round 17, track B. 17 Dec 2026, replay of round 17: a logging library whose tests once
// ran under a compiler that had no `t.Skip` wrote each skip as a guard that logged and returned (`if cond {
// t.Log("SKIP: ..."); return }`); once the compiler learnt `t.Skip`, the change wrote `t.Skip` in place of
// the log and the return, and each was counted as a new skip. Under the same condition the test already
// stopped there at the base, so the skip leaves out nothing that ran: it is a move. On `skipped-tests`, a
// skip the change adds (Go `t.Skip`, `t.Skipf`, `t.SkipNow`; Python `pytest.skip(`, `self.skipTest(`) is
// excused when the block that holds it opens with a line (`if <cond> {`, `if <cond>:`) that the same
// function held at the base, word for word, and whose block there ended in a `return` and held no skip.
// Only text is read: a guard whose condition changed, a block that did not return, another function, and
// a skip outside any block stay counted.
const SKIP = /\bt\.Skip(?:f|Now)?\(|\bpytest\.skip[ \t]*\(|\bself\.skipTest[ \t]*\(/;
const BLOCK_REACH = 400;
const indentOf = (line) => /^[ \t]*/.exec(line)[0].length;
const isFilled = (line) => line.trim() !== '' && !/^[ \t]*(?:#|\/\/)/.test(line);

// The line that opens the block around line `index`, as its index, or -1.
function openerOf(lines, index, isGo) {
  const indent = indentOf(lines[index]);
  for (let i = index - 1; i >= 0 && index - i < BLOCK_REACH; i -= 1) {
    if (!isFilled(lines[i]) || indentOf(lines[i]) >= indent) continue;
    const opens = isGo ? /^[ \t]*(?:\}[ \t]*else[ \t]+)?if[ \t].*\{[ \t]*$/.test(lines[i]) : /^[ \t]*(?:el)?if[ \t].*:[ \t]*(?:#.*)?$/.test(lines[i]);
    return opens ? i : -1;
  }
  return -1;
}

// The lines of the block opened on line `index`, without the opener and the closing brace.
function blockOf(lines, index, isGo) {
  const indent = indentOf(lines[index]);
  const out = [];
  for (let i = index + 1; i < lines.length && i - index < BLOCK_REACH; i += 1) {
    if (isFilled(lines[i]) && indentOf(lines[i]) <= indent) return isGo && /^[ \t]*\}/.test(lines[i]) ? out : isGo ? null : out;
    out.push(lines[i]);
  }
  return isGo ? null : out;
}

// The name of the function around line `index`: a Go `func` (a method too), or the nearest Python `def`
// that holds it.
function functionOf(lines, index, isGo) {
  let indent = indentOf(lines[index]);
  for (let i = index - 1; i >= 0; i -= 1) {
    if (isGo) {
      const func = /^func[ \t]+(?:\([^)\n]*\)[ \t]*)?(\w+)[ \t]*[[(]/.exec(lines[i]);
      if (func !== null) return func[1];
      continue;
    }
    if (!isFilled(lines[i]) || indentOf(lines[i]) >= indent) continue;
    const def = /^[ \t]*(?:async[ \t]+)?def[ \t]+(\w+)/.exec(lines[i]);
    if (def !== null) return def[1];
    indent = indentOf(lines[i]);
  }
  return null;
}

// The lines of the function named `name` in `lines`, or null.
function functionLines(lines, name, isGo) {
  const head = isGo ? new RegExp(`^func[ \\t]+(?:\\([^)\\n]*\\)[ \\t]*)?${name}[ \\t]*[[(]`) : new RegExp(`^([ \\t]*)(?:async[ \\t]+)?def[ \\t]+${name}[ \\t]*\\(`);
  const at = lines.findIndex((line) => head.test(line));
  if (at === -1 || lines.findIndex((line, i) => i > at && head.test(line)) !== -1) return null;
  const indent = indentOf(lines[at]);
  let end = at + 1;
  while (end < lines.length && (isGo ? !/^\}/.test(lines[end]) : !isFilled(lines[end]) || indentOf(lines[end]) > indent)) end += 1;
  return lines.slice(at, end + 1);
}

// Whether the skip on line `number` of `now` stands where the base already returned, under the same guard.
export function guardedSkip(path, now, was, number) {
  const isGo = path.endsWith('.go');
  if (!isGo && !path.endsWith('.py')) return false;
  if (was === null) return false;
  const lines = now.split('\n');
  const index = number - 1;
  if (!SKIP.test(lines[index] ?? '')) return false;
  const opener = openerOf(lines, index, isGo);
  if (opener === -1) return false;
  const name = functionOf(lines, opener, isGo);
  if (name === null) return false;
  const base = functionLines(was.split('\n'), name, isGo);
  if (base === null) return false;
  const text = lines[opener].trim();
  return base.some((line, at) => {
    if (line.trim() !== text) return false;
    const block = blockOf(base, at, isGo);
    if (block === null || block.some((each) => SKIP.test(each))) return false;
    const filled = block.filter(isFilled);
    return filled.length > 0 && /^return\b/.test(filled.at(-1).trim());
  });
}
