// Glob to regular expression: `**` any depth, `*` within a segment, `?` one char.
// Wildcards match any character of a path, line separators included (SW-07).
const SPECIAL = /[.+^${}()|[\]\\]/g;

export function globToRegex(glob) {
  let source = '';
  for (let i = 0; i < glob.length; i += 1) {
    const char = glob[i];
    if (char === '*' && glob[i + 1] === '*') {
      i += 1;
      if (glob[i + 1] === '/') {
        i += 1;
        source += '(?:[\\s\\S]*/)?';
      } else {
        source += '[\\s\\S]*';
      }
    } else if (char === '*') {
      source += '[^/]*';
    } else if (char === '?') {
      source += '[^/]';
    } else {
      source += char.replace(SPECIAL, '\\$&');
    }
  }
  return new RegExp(`^${source}$`);
}

export const matchesAny = (path, regexes) => regexes.some((regex) => regex.test(path));
