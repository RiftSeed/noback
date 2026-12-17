// NB-277: one table of linters and plugins replaced by a successor. Round 13 (NB-177) wrote it for
// golangci-lint; round 15, track U, 16 Dec 2026, replay of round 15: eslint-plugin-react-compiler was
// replaced by the `react-compiler` rule of eslint-plugin-react-hooks 6, kept at error, and the edit
// stopped. The table is closed: only what it names is read as replaced, and only the presets it lists,
// at the versions it lists, are read as the rules they hold. Everything else stays judged.

// golangci-lint. A linter renamed runs the same checks under its new name; megacheck ran three that
// are linters of their own since.
export const GOLANGCI_RENAMED = { gas: ['gosec'], gomnd: ['mnd'], vet: ['govet'], megacheck: ['gosimple', 'staticcheck', 'unused'] };
// Linters golangci-lint has fully deactivated: they run nothing, and the name of what took their place.
export const GOLANGCI_RETIRED = {
  deadcode: 'unused', structcheck: 'unused', varcheck: 'unused', golint: 'revive', interfacer: null, maligned: 'govet fieldalignment',
  scopelint: 'exportloopref', exhaustivestruct: 'exhaustruct', ifshort: null, nosnakecase: 'revive var-naming', execinquery: null,
};
// A linter that needs nothing from a given Go version on, and the linter that replaces it before.
export const GOLANGCI_OUTGROWN = { exportloopref: { go: [1, 22], successor: 'copyloopvar' } };
// In the version 2 schema staticcheck holds the checks of gosimple and stylecheck.
export const GOLANGCI_MERGED_V2 = { staticcheck: ['gosimple', 'stylecheck'] };

// ESLint plugins: the package replaced, the package that replaces it, from which version, and the name
// each rule takes there. eslint-plugin-react-compiler has one rule; react-hooks holds it from 6.0.0-rc.1
// (https://react.dev/learn/react-compiler/installation#eslint-integration).
export const ESLINT_SUCCESSORS = {
  'eslint-plugin-react-compiler': { successor: 'eslint-plugin-react-hooks', since: [6, 0, 0, 'rc.1'], rules: { 'react-compiler/react-compiler': 'react-hooks/react-compiler' } },
};

// The rules a preset of a plugin turns on, by version: each entry holds versions from `from` (included)
// to `below` (left out), read from the package as published. A version range written in package.json
// must fall inside one entry.
// eslint-plugin-react-hooks 5.2.0, the last release of 5 (`recommended-latest`), and 6.0.0-rc.1 (`recommended`, `recommended-latest`):
// https://unpkg.com/eslint-plugin-react-hooks@5.2.0/cjs/eslint-plugin-react-hooks.development.js and
// https://unpkg.com/eslint-plugin-react-hooks@6.0.0-rc.1/cjs/eslint-plugin-react-hooks.development.js
// eslint-plugin-react-compiler 19.1.0-rc.1, whose `recommended` holds its one rule at error:
// https://unpkg.com/eslint-plugin-react-compiler@19.1.0-rc.1/dist/index.js
const HOOKS = { 'react-hooks/rules-of-hooks': 2, 'react-hooks/exhaustive-deps': 1 };
export const ESLINT_PRESETS = {
  'eslint-plugin-react-hooks': [
    { from: [5, 2, 0], below: [6, 0, 0, '0'], presets: { 'recommended-latest': HOOKS } },
    { from: [6, 0, 0, 'rc.1'], below: [6, 0, 0, 'rc.2'], presets: { recommended: HOOKS, 'recommended-latest': HOOKS } },
  ],
  'eslint-plugin-react-compiler': [
    { from: [19, 1, 0, 'rc.1'], below: [19, 1, 0, 'rc.2'], presets: { recommended: { 'react-compiler/react-compiler': 2 } } },
  ],
};
