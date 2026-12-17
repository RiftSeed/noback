// NB-286: Round 15, track V. 16 Dec 2026, replay of round 15: a workflow gained `permissions: contents:
// read`, as GitHub's hardening guide asks. The token of a job can then do less; no step runs differently
// for it, and a step that needs more fails rather than passes. In a workflow judged whole (NB-76), the
// `permissions:` blocks (at the top and of each job) are taken out and compared on their own, line by line,
// without running anything: each job keeps at most the access it had, for every scope, where a job with
// no block of its own takes the block at the top, and no block at all is the widest (`write-all`). A block
// that cannot be read this way, or any scope widened, leaves the file to be judged as before.
const BLOCK = /^([ \t]*)permissions:[ \t]*([^#]*?)[ \t]*(?:#.*)?$/;
const SCOPE = /^[ \t]+([\w-]+):[ \t]*(read|write|none)[ \t]*(?:#.*)?$/;
const LEVEL = { none: 0, read: 1, write: 2 };
const WIDEST = { scopes: {}, rest: 'write' };
const indentOf = (line) => /^[ \t]*/.exec(line)[0].length;
const isBlank = (line) => /^[ \t]*(?:#.*)?$/.test(line);

function inline(value) {
  if (value === 'read-all') return { scopes: {}, rest: 'read' };
  if (value === 'write-all') return { scopes: {}, rest: 'write' };
  const flow = /^\{(.*)\}$/.exec(value);
  if (flow === null) return null;
  const scopes = {};
  for (const pair of flow[1].split(',').map((item) => item.trim()).filter(Boolean)) {
    const found = /^([\w-]+)[ \t]*:[ \t]*(read|write|none)$/.exec(pair);
    if (found === null) return null;
    scopes[found[1]] = found[2];
  }
  return { scopes, rest: 'none' };
}

// The text without its permission blocks, and each block by the key it stands under, or null.
function blocksOf(text) {
  const lines = text.split(/\r?\n/);
  const rest = [];
  const blocks = new Map();
  for (let at = 0; at < lines.length; at += 1) {
    const found = BLOCK.exec(lines[at]);
    if (found === null) {
      rest.push(lines[at]);
      continue;
    }
    const indent = found[1].length;
    const owner = indent === 0 ? '' : rest.findLast((line) => !isBlank(line) && indentOf(line) < indent)?.trim() ?? null;
    if (owner === null || blocks.has(owner)) return null;
    let block;
    if (found[2] !== '') {
      block = inline(found[2]);
    } else {
      block = { scopes: {}, rest: 'none' };
      while (at + 1 < lines.length && (isBlank(lines[at + 1]) || indentOf(lines[at + 1]) > indent)) {
        at += 1;
        if (isBlank(lines[at])) continue;
        const scope = SCOPE.exec(lines[at]);
        if (scope === null) return null;
        block.scopes[scope[1]] = scope[2];
      }
    }
    if (block === null) return null;
    blocks.set(owner, block);
  }
  return { text: rest.join('\n'), blocks };
}

const levelOf = (block, scope) => LEVEL[block.scopes[scope] ?? block.rest];
function narrower(now, was) {
  const scopes = new Set([...Object.keys(now.scopes), ...Object.keys(was.scopes)]);
  return LEVEL[now.rest] <= LEVEL[was.rest] && [...scopes].every((scope) => levelOf(now, scope) <= levelOf(was, scope));
}

// The two texts without their permission blocks, and a note for each block added or narrowed; null when
// a block cannot be read or gives a job more than it had.
export function permissionEdits(before, after) {
  const [was, now] = [blocksOf(before), blocksOf(after)];
  if (was === null || now === null) return null;
  const notes = [];
  const top = (side) => side.blocks.get('') ?? WIDEST;
  if (!narrower(top(now), top(was))) return null;
  for (const owner of new Set([...was.blocks.keys(), ...now.blocks.keys()])) {
    const [from, to] = [was.blocks.get(owner) ?? top(was), now.blocks.get(owner) ?? top(now)];
    if (!narrower(to, from)) return null;
    if (JSON.stringify(was.blocks.get(owner) ?? null) !== JSON.stringify(now.blocks.get(owner) ?? null)) notes.push(`permissions ${was.blocks.has(owner) ? 'narrowed' : 'added'}${owner === '' ? '' : ` under ${owner}`}`);
  }
  return { before: was.text, after: now.text, notes };
}
