// One error type for everything the tool reports itself. Anything else that
// escapes is still mapped to exit status 2 by the CLI (NB-09).
export class NobackError extends Error {
  constructor(message) {
    super(message);
    this.name = 'NobackError';
  }
}

export function fail(message) {
  throw new NobackError(message);
}
