// NB-178: the support floor a project states for a runtime, read from the files at its root: the `go`
// line of go.mod, `engines.node` of package.json. NB-145 reads the floor of Python (`requires-python`,
// `python_requires`) in stricter.mjs. Each is [major, minor, ...] or null.

// The `go` directive of a go.mod: `go 1.22` or `go 1.22.3`.
export function goFloorOf(text) {
  if (typeof text !== 'string') return null;
  const found = /^[ \t]*go[ \t]+(\d+)\.(\d+)(?:\.(\d+))?[ \t]*(?:\/\/.*)?$/m.exec(text);
  return found === null ? null : found.slice(1).filter((part) => part !== undefined).map(Number);
}

// The oldest version a range of `engines.node` admits: the lowest version it names (`>=18`,
// `^18.17.0 || >=20`, `18.x`). A range that names none, or that only bounds from above, is null.
export function nodeFloorOf(text) {
  if (typeof text !== 'string') return null;
  let engines;
  try {
    engines = JSON.parse(text)?.engines?.node;
  } catch {
    return null;
  }
  return rangeFloorOf(engines);
}

// NB-390: the oldest version a range of npm admits, read as `engines.node` is; null when it cannot say.
export function rangeFloorOf(range) {
  if (typeof range !== 'string') return null;
  const versions = [];
  for (const part of range.split('||')) {
    const found = /^\s*(?:>=|\^|~|=)?\s*v?(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?/.exec(part);
    if (found === null || /^\s*</.test(part)) return null;
    versions.push(found.slice(1).filter((item) => item !== undefined && /^\d+$/.test(item)).map(Number));
  }
  return versions.sort((a, b) => {
    for (let at = 0; at < Math.max(a.length, b.length); at += 1) if ((a[at] ?? 0) !== (b[at] ?? 0)) return (a[at] ?? 0) - (b[at] ?? 0);
    return 0;
  })[0] ?? null;
}
