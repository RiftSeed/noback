// One error type for everything the tool reports itself. Anything else that
// escapes is still mapped to exit status 2 by the CLI (SW-09).
export class SafetywireError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SafetywireError';
  }
}

export function fail(message) {
  throw new SafetywireError(message);
}
