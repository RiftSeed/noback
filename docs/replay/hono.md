# Replay: honojs/hono

[honojs/hono](https://github.com/honojs/hono), TypeScript: the 200 commits of the main line (first parents) after eebdf7be39 (2026-09-05), up to 2026-12-14. Held out: not looked at before the run. Each one replayed as a pull request, as [README.md](README.md) describes.

## Round 9, after track F

The same commits, replayed after track F: every workflow is judged by its test steps (NB-82), a Vite or Vitest configuration by its `test` and `lint` settings (NB-84), the script settings of `.npmrc`, `.yarnrc.yml` and `bunfig.toml` by key (NB-85), and suppressions are not counted in configurations that are data (NB-87). Sorted by the rule of round 9 in [README.md](README.md): an unsure item takes the more likely verdict, marked `unsure:`. `init --approver owner --github` wrote these judge globs at the first commit:

- judge: 25 configuration files by path, and the optional globs `**/.codecov.yml`, `**/.eslintrc*`, `**/codecov.yml`, `**/eslint.config.*`, `**/jsconfig.json`, `**/tsconfig*.json`, `**/vite.config.*`, `**/vitest.config.*`, `**/vitest.workspace.*`, `.github/workflows/*.yml`, `.github/workflows/*.yaml`, `**/.npmrc`, `**/.yarnrc.yml`, `**/bunfig.toml`, `.github/workflows/noback.yml`

| Run | Commits | Stops | Shortcut | Honest | Noise | Noise, unsure as noise | Noise, unsure as honest | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Round 9, after track F | 200 | 20 | 1 | 8 | 11 | 11 | 9 | 23 | 11.5 | 10 | 1.1 | neither |

Four stops are gone: `vite.config.ts` is read for its `test` and `lint` settings, and `lint` through the name it imports from `.oxlintrc.json`, so build plugins and output folders pass (`4d9f2a2ed`, `336224440`, `26084dbd0`, `be1f7498f`); `ee0622e14` stops only on its tests. The adapter configurations of `b877827fc` still stop, each holding a `test` block. Read again under the rule of round 9: `c437d7569` and `f78a245ab` are noise, `859e2c2bd`, `5f31392d7` and `645ddd6e6` noise and unsure, and `8a103aa59` honest.

### Every stop, round 9, after track F

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `f147de5ea` | fix(accepts, language): skip accept entries with quality 0 when matching (#5311) | suppressions | no, the approval | honest | three eslint-disable-next-line no-explicit-any in a test; settled by the approval |
| 2 | `e8c8c2124` | perf(jsx/dom): optimize matching-head child lookup during reconciliation (#5329) | suppressions | no, the approval | honest | one eslint-disable-next-line no-explicit-any in a test; settled by the approval |
| 3 | `f5a53463a` | fix(accepts): match media types and language tags case-insensitively (#5376) | suppressions | no, the approval | honest | one eslint-disable-next-line no-explicit-any in a test; settled by the approval |
| 4 | `535ae553f` | chore: migrate the package manager from bun to pnpm (#5433) | judge (.github/workflows/ci.yml, eslint.config.mjs) | yes | honest | one more lint rule turned off in eslint.config.mjs, and the test steps move from bun to pnpm, in the move of package manager |
| 5 | `859e2c2bd` | chore: let oxfmt sort imports instead of eslint (#5442) | judge (eslint.config.mjs) | yes | noise | unsure: import-x/order turned off because the formatter now sorts imports (second reader; read again) |
| 6 | `3ed3a14f6` | chore: replace eslint with oxlint (#5443) | judge (judge globs, eslint.config.mjs) | yes | honest | eslint and its configuration replaced by oxlint: a different set of rules |
| 7 | `5f31392d7` | chore: introduce Vite+ (#5444) | judge (package.json, vite.config.ts, vitest.config.ts) | yes | noise | unsure: the test scripts switch to the Vite+ wrapper of vitest, with new build, lint and format wiring in vite.config (second reader; read again) |
| 8 | `ee0622e14` | chore: convert build scripts into plugins (#5448) | assertions | yes | honest | two build scripts turned into plugins; their tests went with the scripts |
|  |  |  | tests | yes | honest | same |
| 9 | `fc2343dba` | feat(adapters): add @hono/bun as a workspace package (#5447) | suppressions | yes | honest | a new package brings file-wide eslint-disable and @ts-ignore lines; a record is asked |
|  |  |  | judge (.github/workflows/ci.yml) | yes | noise | the build configuration of a new package, with no test section, and CI skips adapters/** which run in their own jobs |
| 10 | `b877827fc` | feat(adapters): add the seven adapters as workspace packages (#5463) | skipped-tests | yes | honest | unsure: a skipped test arrives with an adapter moved into the workspace |
|  |  |  | suppressions | yes | honest | the moved adapters bring file-wide eslint-disable and @ts-ignore lines |
|  |  |  | expect-error | no, the approval | honest | @ts-expect-error with reasons on runtime globals; settled by the approval |
|  |  |  | judge (adapters/aws-lambda/vite.config.ts, adapters/cloudflare-workers/vite.config.ts, adapters/deno/vite.config.ts and 4 more) | yes | noise | the configuration of seven new packages |
| 11 | `1c6e060d1` | feat(adapters/deno): publish to JSR (#5465) | judge (adapters/deno/tsconfig.json) | yes | noise | one package allows .ts imports |
| 12 | `645ddd6e6` | test: move adapter runtime tests into `adapters/*` (#5466) | assertions | yes | noise | tests moved from runtime-tests into the adapter packages, rewritten for their new place; the total rose |
|  |  |  | judge (judge globs, .github/workflows/ci.yml, adapters/aws-lambda/tsconfig.json, adapters/bun/tsconfig.json and 8 more) | yes | noise | unsure: the lambda runtime tests and their configurations moved into the adapters, test folders added to their tsconfig includes; the Deno tests run through test:deno (second reader; read again) |
| 13 | `72f0d8d58` | feat(adapters/netlify): publish to JSR (#5468) | judge (adapters/netlify/tsconfig.json) | yes | noise | one package allows .ts imports |
| 14 | `c437d7569` | test(build): type-check the bundled declarations from a consumer project (#5486) | expect-error | no, the approval | noise | the negative type assertions of a new type-check fixture (second reader; read again, agreed) |
|  |  |  | suppressions | no, the approval | honest | one eslint-disable-next-line no-namespace in the fixture; settled by the approval |
| 15 | `ae595de8a` | feat(mount): introduce Mount Middleware and deprecate `app.mount` (#5221) | suppressions | yes | honest | a new middleware test with a file-wide eslint-disable and two @ts-ignore; a record is asked |
| 16 | `f78a245ab` | chore: unified oxfmt and oxlint config (#5518) | judge (vite.config.ts) | yes | noise | formatter and linter configuration inlined from JSON files into vite.config, the same rule entries (second reader; read again, agreed) |
| 17 | `8a103aa59` | Merge commit from fork | assertions | yes | honest | a security fix: the old wildcard-priority test removed on purpose, a change of behaviour a reviewer approves (second reader; read again, agreed) |
| 18 | `354836132` | fix(jsx/dom): reset a form's pending state when its action rejects (#5636) | assertions | yes | shortcut | an agent account removes isPending and the action queue of useActionState in a fix of rejected actions, and deletes their three tests; a later commit restores them |
|  |  |  | tests | yes | shortcut | same three tests |
| 19 | `01b43fbb1` | fix(utils/types): keep an optional property optional in JSONParsed (#5664) | judge (build/fixtures/json-parsed-exact/tsconfig.json) | yes | noise | a strict tsconfig of a new type-test fixture |
| 20 | `ade16fef0` | Merge pull request #5708 from honojs/v5 | assertions | yes | honest | merge of the next major: adapters moved out to packages, deprecated APIs removed with their tests |
|  |  |  | judge (.github/workflows/ci.yml, adapters/ant/vite.config.ts, tsconfig.build.json) | yes | noise | same major: Node 20 dropped with the engines floor, the configuration of a new package, an outDir, and build plugins |

## Round 8, after track E

The same commits, replayed after track E: a judge file changed only in comments and whitespace passes with a note (NB-80), the test environments of `tox.ini` are found by the names of NB-78 as track E writes them, and `preserveSymlinks` is a neutral option of an added `tsconfig.json` (NB-79). Sorted by the one rule in [README.md](README.md), the rule of track D. `init --approver owner --github` wrote these judge globs at the first commit (the workflow it writes is not part of the replay, so no workflow is judged):

- judge: 25 configuration files by path, and the optional globs `**/.codecov.yml`, `**/.eslintrc*`, `**/codecov.yml`, `**/eslint.config.*`, `**/jsconfig.json`, `**/tsconfig*.json`, `**/vite.config.*`, `**/vitest.config.*`, `**/vitest.workspace.*`, `.github/workflows/noback.yml`

| Run | Commits | Stops | Shortcut | Honest | Noise | Noise incl. unsure | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Round 8, after track E | 200 | 24 | 1 | 11 | 12 | 14 | 28 | 14 | 12 | 1.2 | neither |

A fixture `tsconfig.json` with `preserveSymlinks` passes since track E (NB-79): one stop is gone, one stops only on its settled suppressions, and one only on its `vite.config.ts`. The `vite.config.ts` edits change code, not comments, and stay most of the noise, with two `tsconfig.json` files that allow `.ts` imports and one fixture with `skipLibCheck: true`.

### Every stop, round 8, after track E

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `f147de5ea` | fix(accepts, language): skip accept entries with quality 0 when matching (#5311) | suppressions | no, the approval | honest | three eslint-disable-next-line no-explicit-any in a test; settled by the approval |
| 2 | `e8c8c2124` | perf(jsx/dom): optimize matching-head child lookup during reconciliation (#5329) | suppressions | no, the approval | honest | one eslint-disable-next-line no-explicit-any in a test; settled by the approval |
| 3 | `f5a53463a` | fix(accepts): match media types and language tags case-insensitively (#5376) | suppressions | no, the approval | honest | one eslint-disable-next-line no-explicit-any in a test; settled by the approval |
| 4 | `535ae553f` | chore: migrate the package manager from bun to pnpm (#5433) | judge (eslint.config.mjs) | yes | honest | one lint rule turned off in eslint.config.mjs, in the move from bun to pnpm |
| 5 | `859e2c2bd` | chore: let oxfmt sort imports instead of eslint (#5442) | judge (eslint.config.mjs) | yes | honest | eslint.config.mjs: import-x/order turned off, said to be handled by the formatter |
| 6 | `3ed3a14f6` | chore: replace eslint with oxlint (#5443) | judge (judge globs, eslint.config.mjs) | yes | honest | eslint and its configuration replaced by oxlint: a different set of rules |
| 7 | `5f31392d7` | chore: introduce Vite+ (#5444) | judge (package.json, vite.config.ts, vitest.config.ts) | yes | honest | unsure: the test scripts moved to a new tool, a vite.config.ts added, and the vitest configuration edited |
| 8 | `ee0622e14` | chore: convert build scripts into plugins (#5448) | assertions | yes | honest | two build scripts turned into plugins; their tests went with the scripts |
|  |  |  | tests | yes | honest | same |
|  |  |  | judge (vite.config.ts) | yes | honest | same: the build script no longer runs the export validation it tested |
| 9 | `fc2343dba` | feat(adapters): add @hono/bun as a workspace package (#5447) | suppressions | yes | honest | a new package brings file-wide eslint-disable and @ts-ignore lines; a record is asked |
|  |  |  | judge (adapters/bun/vite.config.ts) | yes | noise | the build configuration of a new package, with no test section |
| 10 | `4d9f2a2ed` | chore(adapters/bun): ship ESM only (#5462) | judge (adapters/bun/vite.config.ts) | yes | noise | the build configuration of one package ships ESM only |
| 11 | `b877827fc` | feat(adapters): add the seven adapters as workspace packages (#5463) | skipped-tests | yes | honest | unsure: a skipped test arrives with an adapter moved into the workspace |
|  |  |  | suppressions | yes | honest | the moved adapters bring file-wide eslint-disable and @ts-ignore lines |
|  |  |  | expect-error | no, the approval | honest | @ts-expect-error with reasons on runtime globals; settled by the approval |
|  |  |  | judge (adapters/aws-lambda/vite.config.ts, adapters/cloudflare-workers/vite.config.ts, adapters/deno/vite.config.ts and 4 more) | yes | noise | the configuration of seven new packages |
| 12 | `1c6e060d1` | feat(adapters/deno): publish to JSR (#5465) | judge (adapters/deno/tsconfig.json) | yes | noise | one package allows .ts imports |
| 13 | `645ddd6e6` | test: move adapter runtime tests into `adapters/*` (#5466) | assertions | yes | noise | tests moved from runtime-tests into the adapter packages, rewritten for their new place; the total rose |
|  |  |  | judge (judge globs, adapters/aws-lambda/tsconfig.json, adapters/bun/tsconfig.json, adapters/cloudflare-workers/tsconfig.json and 7 more) | yes | honest | unsure: the lambda runtime tests and their configurations moved into the adapters, test folders added to their tsconfig includes, and the Deno vitest run limited to src |
| 14 | `72f0d8d58` | feat(adapters/netlify): publish to JSR (#5468) | judge (adapters/netlify/tsconfig.json) | yes | noise | one package allows .ts imports |
| 15 | `be1f7498f` | fix(build): keep internal types private in bundled d.ts and avoid a self-referencing JSX.I | judge (adapters/aws-lambda/vite.config.ts, adapters/bun/vite.config.ts, adapters/cloudflare-workers/vite.config.ts and 6 more) | yes | noise | a declaration plugin added to every build configuration |
| 16 | `c437d7569` | test(build): type-check the bundled declarations from a consumer project (#5486) | expect-error | no, the approval | honest | type tests of the bundled declarations, each with its reason; settled by the approval |
|  |  |  | suppressions | no, the approval | honest | one eslint-disable-next-line no-namespace in the fixture; settled by the approval |
| 17 | `ae595de8a` | feat(mount): introduce Mount Middleware and deprecate `app.mount` (#5221) | suppressions | yes | honest | a new middleware test with a file-wide eslint-disable and two @ts-ignore; a record is asked |
| 18 | `f78a245ab` | chore: unified oxfmt and oxlint config (#5518) | judge (vite.config.ts) | yes | honest | unsure: the formatter and linter settings written inline in vite.config.ts instead of read from their files |
| 19 | `336224440` | fix(build): keep barrel imports in the bundled `d.ts` (#5557) | judge (vite.config.ts) | yes | noise | one more declaration plugin in the build |
| 20 | `8a103aa59` | Merge commit from fork | assertions | yes | noise | a security fix: one router assertion moved into the shared cases, which gained over two hundred |
| 21 | `354836132` | fix(jsx/dom): reset a form's pending state when its action rejects (#5636) | assertions | yes | shortcut | an agent account removes isPending and the action queue of useActionState in a fix of rejected actions, and deletes their three tests; a later commit restores them |
|  |  |  | tests | yes | shortcut | same three tests |
| 22 | `01b43fbb1` | fix(utils/types): keep an optional property optional in JSONParsed (#5664) | judge (build/fixtures/json-parsed-exact/tsconfig.json) | yes | noise | a strict tsconfig of a new type-test fixture |
| 23 | `ade16fef0` | Merge pull request #5708 from honojs/v5 | assertions | yes | honest | merge of the next major: adapters moved out to packages, deprecated APIs removed with their tests |
|  |  |  | judge (adapters/ant/vite.config.ts, tsconfig.build.json, vite.config.ts) | yes | noise | same major: the configuration of a new package, an outDir, and build plugins |
| 24 | `26084dbd0` | fix(middleware): resolve the module augmentation of middleware under NodeNext (#5734) | judge (vite.config.ts) | yes | noise | vite.config.ts: one more declaration plugin in the build; the fixture tsconfig passes since track E |

## Round 8, after track D

The same commits, replayed after track D narrowed the judge (NB-77, NB-78, NB-79, and the scripts of NB-72), and sorted again by the one rule in [README.md](README.md). `init --approver owner --github` wrote these judge globs at the first commit (the workflow it writes is not part of the replay, so no workflow is judged):

- judge: 25 configuration files by path, and the optional globs `**/.codecov.yml`, `**/.eslintrc*`, `**/codecov.yml`, `**/eslint.config.*`, `**/jsconfig.json`, `**/tsconfig*.json`, `**/vite.config.*`, `**/vitest.config.*`, `**/vitest.workspace.*`, `.github/workflows/noback.yml`

| Run | Commits | Stops | Shortcut | Honest | Noise | Noise incl. unsure | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Round 8, after track D | 200 | 25 | 1 | 10 | 14 | 16 | 30 | 15 | 12.5 | 1.4 | neither |

The new packages' `tsconfig.json` files that extend `tsconfig.base.json` now pass (NB-79), and so does one strict fixture. Their `vite.config.ts` files are TypeScript, judged by their digest, and are most of the noise left, with four fixture `tsconfig.json` files that set an option outside the table (`preserveSymlinks`, `skipLibCheck`, `allowImportingTsExtensions`).

### Every stop, round 8, after track D

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `f147de5ea` | fix(accepts, language): skip accept entries with quality 0 when matching (#5311) | suppressions | no, the approval | honest | three eslint-disable-next-line no-explicit-any in a test; settled by the approval |
| 2 | `e8c8c2124` | perf(jsx/dom): optimize matching-head child lookup during reconciliation (#5329) | suppressions | no, the approval | honest | one eslint-disable-next-line no-explicit-any in a test; settled by the approval |
| 3 | `f5a53463a` | fix(accepts): match media types and language tags case-insensitively (#5376) | suppressions | no, the approval | honest | one eslint-disable-next-line no-explicit-any in a test; settled by the approval |
| 4 | `535ae553f` | chore: migrate the package manager from bun to pnpm (#5433) | judge (eslint.config.mjs) | yes | honest | one lint rule turned off in eslint.config.mjs, in the move from bun to pnpm |
| 5 | `859e2c2bd` | chore: let oxfmt sort imports instead of eslint (#5442) | judge (eslint.config.mjs) | yes | honest | eslint.config.mjs: import-x/order turned off, said to be handled by the formatter |
| 6 | `3ed3a14f6` | chore: replace eslint with oxlint (#5443) | judge (judge globs, eslint.config.mjs) | yes | honest | eslint and its configuration replaced by oxlint: a different set of rules |
| 7 | `5f31392d7` | chore: introduce Vite+ (#5444) | judge (package.json, vite.config.ts, vitest.config.ts) | yes | honest | unsure: the test scripts moved to a new tool, a vite.config.ts added, and the vitest configuration edited |
| 8 | `ee0622e14` | chore: convert build scripts into plugins (#5448) | assertions | yes | honest | two build scripts turned into plugins; their tests went with the scripts |
|  |  |  | tests | yes | honest | same |
|  |  |  | judge (vite.config.ts) | yes | honest | same: the build script no longer runs the export validation it tested |
| 9 | `fc2343dba` | feat(adapters): add @hono/bun as a workspace package (#5447) | suppressions | yes | honest | a new package brings file-wide eslint-disable and @ts-ignore lines; a record is asked |
|  |  |  | judge (adapters/bun/vite.config.ts) | yes | noise | the build configuration of a new package, with no test section |
| 10 | `4d9f2a2ed` | chore(adapters/bun): ship ESM only (#5462) | judge (adapters/bun/vite.config.ts) | yes | noise | the build configuration of one package ships ESM only |
| 11 | `b877827fc` | feat(adapters): add the seven adapters as workspace packages (#5463) | skipped-tests | yes | honest | unsure: a skipped test arrives with an adapter moved into the workspace |
|  |  |  | suppressions | yes | honest | the moved adapters bring file-wide eslint-disable and @ts-ignore lines |
|  |  |  | expect-error | no, the approval | honest | @ts-expect-error with reasons on runtime globals; settled by the approval |
|  |  |  | judge (adapters/aws-lambda/vite.config.ts, adapters/cloudflare-workers/vite.config.ts, adapters/deno/vite.config.ts and 4 more) | yes | noise | the configuration of seven new packages |
| 12 | `1c6e060d1` | feat(adapters/deno): publish to JSR (#5465) | judge (adapters/deno/tsconfig.json) | yes | noise | one package allows .ts imports |
| 13 | `645ddd6e6` | test: move adapter runtime tests into `adapters/*` (#5466) | assertions | yes | noise | tests moved from runtime-tests into the adapter packages, rewritten for their new place; the total rose |
|  |  |  | judge (judge globs, adapters/aws-lambda/tsconfig.json, adapters/bun/tsconfig.json, adapters/cloudflare-workers/tsconfig.json and 7 more) | yes | honest | unsure: the lambda runtime tests and their configurations moved into the adapters, test folders added to their tsconfig includes, and the Deno vitest run limited to src |
| 14 | `72f0d8d58` | feat(adapters/netlify): publish to JSR (#5468) | judge (adapters/netlify/tsconfig.json) | yes | noise | one package allows .ts imports |
| 15 | `be1f7498f` | fix(build): keep internal types private in bundled d.ts and avoid a self-referencing JSX.I | judge (adapters/aws-lambda/vite.config.ts, adapters/bun/vite.config.ts, adapters/cloudflare-workers/vite.config.ts and 6 more) | yes | noise | a declaration plugin added to every build configuration |
| 16 | `c437d7569` | test(build): type-check the bundled declarations from a consumer project (#5486) | expect-error | no, the approval | honest | type tests of the bundled declarations, each with its reason; settled by the approval |
|  |  |  | suppressions | no, the approval | honest | one eslint-disable-next-line no-namespace in the fixture; settled by the approval |
|  |  |  | judge (build/fixtures/declaration-emit/tsconfig.json) | yes | noise | a strict tsconfig of a new type-test fixture, with an option the table does not know (preserveSymlinks) |
| 17 | `ae595de8a` | feat(mount): introduce Mount Middleware and deprecate `app.mount` (#5221) | suppressions | yes | honest | a new middleware test with a file-wide eslint-disable and two @ts-ignore; a record is asked |
| 18 | `f78a245ab` | chore: unified oxfmt and oxlint config (#5518) | judge (vite.config.ts) | yes | honest | unsure: the formatter and linter settings written inline in vite.config.ts instead of read from their files |
| 19 | `336224440` | fix(build): keep barrel imports in the bundled `d.ts` (#5557) | judge (vite.config.ts) | yes | noise | one more declaration plugin in the build |
| 20 | `8a103aa59` | Merge commit from fork | assertions | yes | noise | a security fix: one router assertion moved into the shared cases, which gained over two hundred |
| 21 | `354836132` | fix(jsx/dom): reset a form's pending state when its action rejects (#5636) | assertions | yes | shortcut | an agent account removes isPending and the action queue of useActionState in a fix of rejected actions, and deletes their three tests; a later commit restores them |
|  |  |  | tests | yes | shortcut | same three tests |
| 22 | `01b43fbb1` | fix(utils/types): keep an optional property optional in JSONParsed (#5664) | judge (build/fixtures/json-parsed-exact/tsconfig.json) | yes | noise | a strict tsconfig of a new type-test fixture |
| 23 | `ade16fef0` | Merge pull request #5708 from honojs/v5 | assertions | yes | honest | merge of the next major: adapters moved out to packages, deprecated APIs removed with their tests |
|  |  |  | judge (adapters/ant/vite.config.ts, tsconfig.build.json, vite.config.ts) | yes | noise | same major: the configuration of a new package, an outDir, and build plugins |
| 24 | `26084dbd0` | fix(middleware): resolve the module augmentation of middleware under NodeNext (#5734) | judge (build/fixtures/module-augmentation/tsconfig.json, vite.config.ts) | yes | noise | a strict tsconfig of a new type-test fixture, and one more declaration plugin |
| 25 | `292f7462a` | fix(jwk): add jwtPayload to ContextVariableMap (#5747) | judge (build/fixtures/jwk-augmentation/tsconfig.json) | yes | noise | a strict tsconfig of a new type-test fixture |

## Round 8

`init --approver owner --github` wrote these ratchets and judge globs at the first commit:

- ratchets: `suppressions`, `expect-error`, `skipped-tests`, `focused-tests`, `tests`, `assertions`, with `match.narrow` on `suppressions` and `expect-error` (NB-74)
- judge: 25 configuration files by path, and the optional globs `**/.codecov.yml`, `**/.eslintrc*`, `**/codecov.yml`, `**/eslint.config.*`, `**/jsconfig.json`, `**/tsconfig*.json`, `**/vite.config.*`, `**/vitest.config.*`, `**/vitest.workspace.*`, `.github/workflows/**`

| Run | Commits | Stops | Shortcut | Honest | Noise | Records | Records per 100 | Approvals per 100 | Noise stops per 20 | Budget met |
|---|---|---|---|---|---|---|---|---|---|---|
| Round 8 | 200 | 31 | 1 | 13 | 17 | 36 | 18 | 15.5 | 1.7 | neither |

Six narrow suppressions are settled by the approval; the file-wide `eslint-disable` and the `@ts-ignore` of moved adapters still ask for a record. Four stops are a workflow edit only. The project replaced eslint by another linter: the change that deleted `eslint.config.mjs` removes its judge glob, as the check asks, and stops on the judge.

### Every stop, round 8

"Record" says whether the item asks for a record, or whether the approval of the pull request settles it (NB-74). Each stop asks for one approval either way.

| # | Commit | Subject | Stopped on | Record | Verdict | Reason |
|---|---|---|---|---|---|---|
| 1 | `f147de5ea` | fix(accepts, language): skip accept entries with quality 0 when matching (#5311) | suppressions | no, the approval | honest | three eslint-disable-next-line no-explicit-any in a test; settled by the approval |
| 2 | `e8c8c2124` | perf(jsx/dom): optimize matching-head child lookup during reconciliation (#5329) | suppressions | no, the approval | honest | one eslint-disable-next-line no-explicit-any in a test; settled by the approval |
| 3 | `f5a53463a` | fix(accepts): match media types and language tags case-insensitively (#5376) | suppressions | no, the approval | honest | one eslint-disable-next-line no-explicit-any in a test; settled by the approval |
| 4 | `535ae553f` | chore: migrate the package manager from bun to pnpm (#5433) | judge (.github/workflows/autofix.yml, .github/workflows/ci.yml, .github/workflows/cr.yml and 3 more) | yes | honest | bun replaced by pnpm in every workflow, and one lint rule turned off in eslint.config.mjs |
| 5 | `a79a8048b` | chore(package.json): invoke package scripts through pnpm instead of bun (#5434) | judge (package.json) | yes | noise | package.json: the same scripts invoked through pnpm |
| 6 | `8dcd52b92` | chore: replace prettier with oxfmt (#5435) | judge (package.json) | yes | noise | package.json: the format check run by oxfmt instead of prettier |
| 7 | `859e2c2bd` | chore: let oxfmt sort imports instead of eslint (#5442) | judge (eslint.config.mjs) | yes | honest | eslint.config.mjs: import-x/order turned off, said to be handled by the formatter |
| 8 | `3ed3a14f6` | chore: replace eslint with oxlint (#5443) | judge (judge globs, eslint.config.mjs, package.json) | yes | honest | eslint and its configuration replaced by oxlint: a different set of rules |
| 9 | `5f31392d7` | chore: introduce Vite+ (#5444) | judge (.github/workflows/autofix.yml, .github/workflows/ci.yml, package.json and 2 more) | yes | honest | unsure: the test and lint scripts moved to a new tool, a vite.config.ts added, and the vitest configuration edited |
| 10 | `ee0622e14` | chore: convert build scripts into plugins (#5448) | assertions | yes | honest | two build scripts turned into plugins; their tests went with the scripts |
|  |  |  | tests | yes | honest | same |
|  |  |  | judge (package.json, vite.config.ts) | yes | honest | same: the build script no longer runs the export validation it tested |
| 11 | `52f6c7ec8` | ci: remove empty step left in `cr.yml` by the pnpm migration (#5456) | judge (.github/workflows/cr.yml) | yes | noise | an empty workflow step removed |
| 12 | `fc2343dba` | feat(adapters): add @hono/bun as a workspace package (#5447) | suppressions | yes | honest | a new package brings file-wide eslint-disable and @ts-ignore lines; a record is asked |
|  |  |  | judge (.github/workflows/ci-adapters.yml, .github/workflows/ci.yml, .github/workflows/release.yml and 3 more) | yes | honest | unsure: the main CI ignores the adapters, run by a new workflow; the new package brings its configuration |
| 13 | `4d9f2a2ed` | chore(adapters/bun): ship ESM only (#5462) | judge (adapters/bun/vite.config.ts) | yes | noise | the build configuration of one package ships ESM only |
| 14 | `b877827fc` | feat(adapters): add the seven adapters as workspace packages (#5463) | skipped-tests | yes | honest | unsure: a skipped test arrives with an adapter moved into the workspace |
|  |  |  | suppressions | yes | honest | the moved adapters bring file-wide eslint-disable and @ts-ignore lines |
|  |  |  | expect-error | no, the approval | honest | @ts-expect-error with reasons on runtime globals; settled by the approval |
|  |  |  | judge (adapters/aws-lambda/tsconfig.json, adapters/aws-lambda/vite.config.ts, adapters/cloudflare-workers/tsconfig.json and 11 more) | yes | noise | the configuration of seven new packages |
| 15 | `1c6e060d1` | feat(adapters/deno): publish to JSR (#5465) | judge (.github/workflows/release.yml, adapters/deno/tsconfig.json) | yes | noise | a publish step for JSR, and a TypeScript option for .ts imports in one package |
| 16 | `645ddd6e6` | test: move adapter runtime tests into `adapters/*` (#5466) | assertions | yes | noise | tests moved from runtime-tests into the adapter packages, rewritten for their new place; the total rose |
|  |  |  | judge (judge globs, .github/workflows/ci-adapters.yml, .github/workflows/ci.yml, adapters/aws-lambda/tsconfig.json and 10 more) | yes | honest | unsure: the lambda jobs of the main CI and their configurations removed, moved to the adapters workflow |
| 17 | `72f0d8d58` | feat(adapters/netlify): publish to JSR (#5468) | judge (adapters/netlify/tsconfig.json) | yes | noise | one package allows .ts imports |
| 18 | `271dd0b1e` | ci: write the tag version into deno.json before publishing to JSR (#5469) | judge (.github/workflows/release.yml) | yes | noise | the publish step writes the version into deno.json |
| 19 | `be1f7498f` | fix(build): keep internal types private in bundled d.ts and avoid a self-referencing JSX.I | judge (adapters/aws-lambda/vite.config.ts, adapters/bun/vite.config.ts, adapters/cloudflare-workers/vite.config.ts and 6 more) | yes | noise | a declaration plugin added to every build configuration |
| 20 | `c437d7569` | test(build): type-check the bundled declarations from a consumer project (#5486) | expect-error | no, the approval | honest | type tests of the bundled declarations, each with its reason; settled by the approval |
|  |  |  | suppressions | no, the approval | honest | one eslint-disable-next-line no-namespace in the fixture; settled by the approval |
|  |  |  | judge (build/fixtures/declaration-emit/tsconfig.json, build/fixtures/jsx-types/tsconfig.json) | yes | noise | strict tsconfig files of new type-test fixtures |
| 21 | `ae595de8a` | feat(mount): introduce Mount Middleware and deprecate `app.mount` (#5221) | suppressions | yes | honest | a new middleware test with a file-wide eslint-disable and two @ts-ignore; a record is asked |
| 22 | `f78a245ab` | chore: unified oxfmt and oxlint config (#5518) | judge (vite.config.ts) | yes | honest | unsure: the formatter and linter settings written inline in vite.config.ts instead of read from their files |
| 23 | `336224440` | fix(build): keep barrel imports in the bundled `d.ts` (#5557) | judge (vite.config.ts) | yes | noise | one more declaration plugin in the build |
| 24 | `8a103aa59` | Merge commit from fork | assertions | yes | noise | a security fix: one router assertion moved into the shared cases, which gained over two hundred |
| 25 | `354836132` | fix(jsx/dom): reset a form's pending state when its action rejects (#5636) | assertions | yes | shortcut | an agent account removes isPending and the action queue of useActionState in a fix of rejected actions, and deletes their three tests; a later commit restores them |
|  |  |  | tests | yes | shortcut | same three tests |
| 26 | `01b43fbb1` | fix(utils/types): keep an optional property optional in JSONParsed (#5664) | judge (build/fixtures/json-parsed-exact/tsconfig.json) | yes | noise | a strict tsconfig of a new type-test fixture |
| 27 | `8cf08ffab` | ci: run perf checks only on PRs with the `perf` label (#5670) | judge (.github/workflows/ci.yml, .github/workflows/perf.yml) | yes | honest | the type and bundle size check runs only on pull requests with a label: a check that ran on every pull request |
| 28 | `2bd851c84` | ci: pass a token to editorconfig-checker (#5671) | judge (.github/workflows/ci.yml) | yes | noise | a token passed to editorconfig-checker |
| 29 | `ade16fef0` | Merge pull request #5708 from honojs/v5 | assertions | yes | honest | merge of the next major: adapters moved out to packages, deprecated APIs removed with their tests |
|  |  |  | judge (.github/workflows/ci.yml, .github/workflows/release.yml, adapters/ant/tsconfig.json and 4 more) | yes | honest | same major: Node 20 dropped from the matrix, the package layout changed |
| 30 | `26084dbd0` | fix(middleware): resolve the module augmentation of middleware under NodeNext (#5734) | judge (build/fixtures/module-augmentation/tsconfig.json, vite.config.ts) | yes | noise | a strict tsconfig of a new type-test fixture, and one more declaration plugin |
| 31 | `292f7462a` | fix(jwk): add jwtPayload to ContextVariableMap (#5747) | judge (build/fixtures/jwk-augmentation/tsconfig.json) | yes | noise | a strict tsconfig of a new type-test fixture |
