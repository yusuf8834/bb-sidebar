# Working in bb-sidebar

Behavior-preserving refactors only unless the task says otherwise. Keep test
meaning intact.

Contributor lists are for people only. Do not list AI tools, models, or agents
as contributors or add `Co-authored-by` commit trailers crediting them.

Pull requests follow `.github/pull_request_template.md`, including when the body
is passed to `gh pr create`. A PR that changes anything a user can see includes
before and after screenshots; `npm run e2e` starts a scratch bb to take them.

Inbox layout: `src/inbox-layout.ts`; shelves: `ThreadInboxShelves.tsx`.
Inbox hooks use `src/use*.ts`; gesture helpers use `src/drag-*.ts`.
Inbox rendering: `src/ThreadInboxView.tsx` and `src/ThreadInboxEmptyStates.tsx`.
Inbox context: `src/InboxContext.tsx` shares environment, actions, and activity.

## Live threads: polls and scheduled work skip Settled

A settled thread is done, practically archived. Any automatic, recurring work
you add (poll, scheduled pass, scan, background lookup) must cover only threads
that are not settled. Look a settled thread up on demand instead: when its
hover card opens, when the thread is open, or when it returns to Active (it is
live again). Snoozed, Parked and Inactive-shelf threads stay live.

- App: `useLiveThreads`, over shared `src/live-threads.ts`, gives `settled`;
  it is null until lifecycle rows load, so start nothing before then.
  On-demand lookups use `useOnDemandLookups`, fired from
  `ThreadDetailsTooltip.tsx`.
- `ThreadInbox` reads rows with `useLifecycleRows` above `RateLimitsProvider`;
  `useLifecycle(threads, lifecycleRows)` classifies.
- `RateLimitsProvider` and `OpenPortsProvider` poll live threads only. Ports
  go by workspace: one shared with a live thread is still polled.
- `getOpenPorts` takes `{ environmentIds }` (1-500, strict) and rejects `{}`;
  the app sends live workspaces and splits longer lists.
- Server: `server-policy` passes (run by the 5-minute `auto-settle` schedule,
  among others) skip PR lookups for policy-settled threads; only
  `cannotAutoSettle` in `src/auto-settle.ts` can return them to Active. A
  full re-check is pending from server start and from each auto-settle
  settings change until a pass completes; unanswered lookups retry each pass.
  With both rules off, no re-check pending and no policy-settled row, a pass
  returns before listing threads.
  New server jobs decide "settled" with `resolveRowShelf` or `resolveShelf`
  from shared `src/lifecycle.ts`.
- Exception: `server-auto-archive` (daily `auto-archive` schedule) is the one
  recurring job that targets settled threads, because archiving them is its
  purpose. Off by default; while off a pass reads settings and returns. On, it
  decides from lifecycle rows, its `auto_archive_state` table and the
  turn-on time in `auto_archive_rule` (written by the settings handler), lists bb's
  threads only when a row is due, and reads bb Git status only for workspaces
  of due trees that no live thread shares. For those whose status is clean it
  also reads the environment (`environments.get`): Git status covers only the
  main repository, so a workspace with extra folders (`additionalPaths`, bb's
  "Also branch") or an unreadable environment keeps its thread. A due thread
  it must keep gets a `retry_at`, so it costs no lookup on the next passes. Do not add other
  per-settled-thread work to it.

## Runtimes and imports

- Browser entry: `app.tsx`. App code includes `src/*.tsx`, `src/components/**`,
  `src/lib/**`, `src/use*.ts`, and the browser modules listed below.
  React, DOM APIs, and SDK app APIs belong here. No imports of `server`,
  `server-*`, or `ports-host`, even for types or side effects. No value
  imports of Node built-ins with or without `node:`, or `better-sqlite3`, even
  dynamically. Type-only imports of other Node modules are allowed.
- Node server entry: `src/server.ts`. Node host entry: `src/ports-host.ts`.
  Flat `src/server-*.ts` modules share `ServerContext` explicitly.
  Their other supporting Node modules are `port-scan`, `auto-title`,
  `regenerate-title`, `port-discovery`, `thread-ports`,
  `thread-pull-requests`, and `thread-tasks`, all under `src/`.
  Node/SDK server or host APIs are allowed. These modules must not import React,
  TSX, browser `.ts` modules, `use*` hooks, `lib/**`, or `components/**`, even
  for types. Pure settings definitions and helpers live in shared
  `sidebar-settings-values.ts`.
- Browser `.ts` modules are `project-colors`, `title-generation-state`,
  `sidebar-settings`, `working-since`, `working-tree`, `drag-preview`,
  `drag-reorder`, `drag-reorder-geometry`, `drag-auto-scroll`,
  `settled-port-prompt`, and `bb-sdk`. `project-colors.ts` uses React's
  `CSSProperties` type and `title-generation-state.ts` uses
  `useSyncExternalStore` intentionally.
- Shared modules are all other top-level `src/*.ts`, excluding `server-*.ts`,
  `use*.ts`, `*.test.ts`, `*.d.ts`, and `test-*.ts`. They must not import
  React, React DOM, Node built-ins, Node entries, TSX, browser `.ts` modules,
  `use*` hooks, `lib/**`, or `components/**`, even for types, or value-import
  SQLite. This is a dependency boundary; these modules are not necessarily
  free of side effects or DOM access.
- Tests keep their runtime's boundaries; top-level `.ts` tests and test
  helpers may use Node test tooling.
- These classifications are the ordered overrides in `biome.json` (type
  imports, app, shared, Node). A new browser `.ts` or Node module goes in its
  override's `includes` and in the shared override's exclusions.

App experimental SDK hooks use stable names from `src/bb-sdk.ts`.

"Working" for display comes from bb's status resolver (`resolveThreadStatus`
in `src/bb-sdk.ts`) through `isThreadWorkingForDisplay` in
`src/working-tree.ts`, with each thread's own row status; the draft fold and
row-status precedence in `StatusSlot.tsx` read the same resolver. Guards and
shelf placement keep the shared lifecycle signals (`isThreadWorking`,
`sidebarThreadSignals`) that the server mirrors. Another plugin's running row
status blocks park, snooze and settle in the UI only (`useLifecycle.ts`).
Pin to the SDK the latest stable bb-app ships (the bump pull request below
does it); migrate experimental_* breaks through `src/bb-sdk.ts`. The minimum
host is `engines.bb` with `engines.bbPluginSdk`, now bb 0.49.0 with SDK 0.6.132.
Pull request data comes from the bundled GitHub PR Status plugin
(`src/github-pr-status.ts`): rows through `useEnvironmentPullRequest` in
`src/bb-sdk.ts`, and `plugins.callRpc` in `server-policy`. A failed or
`unavailable` lookup is `unknown` and never settles a thread. One exception:
an `unavailable` row whose message says the workspace has no Git remote
(`unavailableForNoGitRemote`) is `absent`, since no PR can exist there.

Keep the sidebar's own menus and named delete confirmation. Bound core actions
own unpin, read state, rename requests, split, copy link, and thread-tree
archive. Thread rows, child rows, and hover-card subthreads are links to
`thread.href`, so bb routes the click (Cmd/Ctrl opens a split);
`navigate.toThread` would also turn off the thread's saved Full Screen. Rows
still call `onNavigate`; only clicks that are not links use `useBbNavigate`.
Title saves use the optimistic SDK client.
Root pinning keeps the lifecycle RPC's parent lock and atomic shelf clearing.
Park and Snooze keep the native pin and its sort slot; Settle unpins. Only
`reclaimShelvedThread` (explicit Park/Snooze) may stop a pinned thread, and
only for a pin older than its shelf row; other cleanup keeps skipping pins.
Delete keeps `deleteThread` RPC after confirming the named tree. Parent, snooze,
park, settle, project, and clean stay plugin-owned. Title generation is bb's
(`threads.experimental_regenerateTitle`); the sidebar owns only the menu item and
automatic recovery of untitled threads. Do not add a sidebar title generator.
Do not adopt the SDK's thread menu components for this sidebar.

The sidebar RPC contract and its schemas live in shared `src/contract.ts` as
`bbSidebarRpcContract`. App code imports its types with `import type`. The
contract re-exports the realtime channels from `src/realtime-channels.ts`;
browser value imports use that pure module to avoid loading schemas. The host
port contract lives in `src/port-scan-contract.ts`.

Read the sidebar's own server data with `useSidebarRead(method)` from
`src/bb-sdk.ts` (bb's shared query cache), not `useRpc().call` with
`useRealtime` and a request counter. Add the read to `sidebarReads` there with
tags from shared `src/rpc-tags.ts`; the server code that changes the data
calls `ctx.bb.rpc.experimental_invalidate([tag])` after the write. bb keeps
one read in flight per method, rereads on invalidation and after a reconnect.
Reads shown before the first answer keep their saved copy:
`data ?? cachedValue` plus a write-through (`src/lib/cached-rpc-state.ts`).
Keep a `realtime.publish` only while some `useRealtime` still listens to it.
Wired tests deliver invalidations through `flush()`; app tests use
`experimental_invalidateRpc([tag])`.

## Server modules

- `server-context`: SDK/database context and handler types.
- `server-settings`: settings reads, writes, and legacy import.
- `server-lifecycle`: lifecycle rows, shelves, ancestor wakes, inbox order,
  thread loading, and locks for pin/parent changes.
- `server-project-icons`: icon resolution, caches, overrides, and uploads.
- `server-project-colors`: project color reads and writes.
- `server-project-management`: project names, paths, and removal.
- `server-settle-cleanup`: cleanup previews, cleanup, and runtime reclaim.
- `server-settle-actions`: tree settle, return to Active, and Undo snapshots.
- `server-policy`: automatic settle passes and settings revisions.
- `server-auto-archive`: archiving trees that stayed on Settled (off by default).
- `server-archive-release`: stopping idle runtimes the sidebar's Archive asked
  for, only after bb's `thread.archived` and a fresh read.
- `server-rate-limits`: provider-limit reads, bb's queued retries of failed turns,
  and scheduled Continue queue actions.
- `server-rate-limit-details`: failed-turn classification and provider reset times.
- `server-handlers`: RPC handlers assembled from the modules.
- `server-cli`: the `bb sidebar` agent command over those handlers. Keep it to
  a few subcommands; each one adds a line to the `plugin-commands` skill.
- `server.ts`: migrations, context, wiring, `auto-settle` schedule, HTTP, CLI,
  events.

Settings live in the single `sidebar_settings.settings_json` column, validated
with `sidebarSettingsSchema`; RPC input validation stays strict. Per-field
fallbacks come from `DEFAULT_SIDEBAR_SETTINGS`, except that installs marked in
`install_defaults` keep `autoSettleOnMerge` (`settle-finished-pull-requests`)
or `autoSettleInactive` (`settle-quiet-threads`) on until they save settings. The
old columns are unused: a compatibility row satisfies their NOT NULL
constraints, NULL JSON still permits the legacy SDK settings import, and
dropping them needs a table rebuild in a later major. The app reads server
settings or the existing cache. Do not load zod or contract schemas in browser
code; cache validation uses codecs in `src/lib/`.

## Browser persistence

Declare persisted browser keys once in `src/lib/storage-keys.ts`, with an
eviction priority. `src/lib/safe-storage.ts` derives quota recovery from it.
Use `src/lib/use-persisted-preference.ts` for UI preferences and
`src/lib/cached-rpc-state.ts` for caches keyed by RPC client. Both use codecs
and the read/write functions in `src/lib/storage-codec.ts`; other browser
state uses those functions directly. Keep DOM event names in
`src/lib/browser-events.ts`. Production key literals and direct localStorage
access are checked by `src/storage-keys.test.ts`.

## Size and style budgets

- Production files and `scripts/**/*.mjs`: at most 500 physical lines; tests
  get 1,000. `scripts/check-file-sizes.mjs` records a ceiling for one file,
  `src/ThreadCard.tsx`. Growth past it fails; shrinking never does. Remove
  the entry once the file is within 500.
- `SidebarSettings.tsx` renders section components; keep draft and save logic
  centralized there.
- Biome does not format Markdown or YAML. `useImportType` is an error.
  `jsxRuntime: reactClassic` affects linting only; TypeScript still compiles
  with `react-jsx`.
- Biome's `noRestrictedImports` enforces the import rules above that a
  specifier shows by its name: React, Node entries, `node:*` in shared code,
  `*.tsx`, `use*`, `lib`, and `components`. `scripts/check-import-boundaries.mjs`
  resolves each import in shared and Node modules and refuses any that reaches
  an app file, even for types; these appear in `npm run lint` and the commit
  hook, not as editor warnings. Biome lacks `allowTypeImports`, so the script
  also enforces the app's type-only, dynamic-import and Node built-in rules.
  It also requires named imports from `@get-bb/plugin-sdk/app` with
  `experimental_*` only in `src/bb-sdk.ts`, and bans `import()` type
  annotations except in `ports-host.test.ts` (Vitest's `importOriginal`;
  regular imports there still need type-only syntax when used only as types).

## Sidebar releases and What’s new

- Keep user-visible changes under `[Unreleased]` in `CHANGELOG.md`. At release
  time, use that section as the source for both the GitHub release and the
  in-app highlights. Check the final list of changes before tagging.
- For a release worth announcing, prepend one entry to `releaseHistory` in
  `src/lib/release-notes.ts` in the release commit. Use the stable tag without
  the leading `v` for `version`. Give each item in `changes` an existing icon,
  a short title and a sentence explaining what users can do or what changed.
  Keep the newest ten announcements in descending version order, dropping the
  oldest when adding a new one. The first entry sets the notice version.
- Leave the history unchanged for maintenance releases with nothing to announce.
  Sidebar bundles the highlights locally. Users who skip releases see one
  notice covering the retained entries newer than their last acknowledgement.
  Keep the existing device key and the pre-tracking baseline (0.3.24) intact.
- Before publishing, check a fresh profile (quiet), a one-release upgrade
  (flat list) and a skipped upgrade (combined count, newest group first).
  Opening the notice or choosing × acknowledges the whole batch across reloads.
  Verify **Settings → BB Sidebar → This device** still opens the full history.
  Check the GitHub link for the single tag and the releases page for a group.

## bb versions: daily check and bump pull request

bb ships a stable release about weekly and a nightly daily. Two scheduled
workflows follow it. Their logic is in `scripts/bb-compat/` (tested by
`npm run test:scripts`, part of `npm run check`); the YAML only calls it.

- `bb-compat.yml` installs each channel's bb-app with the SDK it ships, in one
  `npm install --no-save`. Floor is the minimum in `engines.bb`: tests, build,
  bundle guard and `e2e:smoke`, no typecheck (code compiles against the pinned
  SDK but must run on the floor). Stable (`bb-app@latest`) and nightly
  (`bb-app@nightly`) also typecheck. A floor or stable failure opens or
  updates one `bb-compat` issue; nightly only warns, in a `bb-compat-nightly`
  issue. A passing run closes them. The summary and issues carry the "what bb
  changed" report from `sdk-surface.mjs`; read its additions, since a
  typecheck cannot see a new status or a new required field.
- `bb-bump.yml` runs when `bb-app@latest` is newer than the pin: it sets the
  bb-app, SDK and shim pins on `bb-bump/bb-app-X.Y.Z`, updates the lockfile,
  runs `npm run check` and `e2e:smoke`, and opens or updates a pull request
  with the results, as a DO NOT MERGE draft if anything failed. `pins.mjs`
  fails the job unless only `devDependencies` in package.json and
  package-lock.json changed. It never merges, approves, or pushes to main.
  Manual runs of either workflow default to `dry_run`.
- Floor rule: the bot keeps the pins on the latest stable bb; `engines` moves
  only by a human decision. The floor channel keeps that minimum honest.
- New SDK features go through `src/bb-sdk.ts`. While the floor is older than
  the bb that added one, guard it with an existence check: a missing SDK
  export is `undefined` at runtime, not a load error. Say in a comment at
  which bb the fallback can be deleted, e.g. `// Fallback: delete when
  engines.bb reaches >=0.50.0.`

## Checks

A fresh checkout or worktree must run `npm ci` before its first commit: it
installs lefthook, and the pre-commit hook runs the local Biome binary.

Run `npm run check` before and after changes; once before a commit is enough.
CI runs it plus `npx --no-install bb plugin types --check`. `npm run format`
writes formatting; `npm run lint`, `npm run format:check`, and `npm run knip`
run individually.

`npm run test:stress` is manual only. Do not run it unless the user asks:
it pins every CPU core for minutes. The stress CI job also runs only when
triggered by hand.

Hooks (`lefthook.yml`) are installed into the common `.git/hooks` for every
worktree; branches without `lefthook.yml` skip them. They check without
applying fixes. Commit-msg runs `scripts/strip-ai-attribution.mjs`.

Knip: if it says unused and bb plugin types did not pin it, remove it.
`npm run knip` checks unused exports and exported types in every file, without
per-file or issue-type exceptions. `knip.ts` preserves only SDK peer
dependencies and the `tsc` binary ignore for the TypeScript alias.

### Tests

- Timeouts are centralized in `test-setup.ts` (Testing Library) and
  `vitest.config.ts` (Vitest). App tests retain file isolation.
- `test-app-setup.ts` resets state, and cleanup hooks register per file.
  New module-level mutable app state (`Map`/`Set`/`let`) needs a `*ForTests`
  reset wired into it. Existing resets: `resetProjectFaviconsForTests` in
  `ProjectFavicon.tsx`, `resetTitleGenerationForTests` in
  `title-generation-state.ts`, `resetWorkingEmptyLineForTests` in
  `working-empty-lines.ts`. State inside hooks or providers needs none.
- Vitest loads real icon data through `test-icon-data.ts` leaf exports. Keep
  them in sync with `components/Icon.tsx`; `hugeicons.test.ts` checks their SVG
  data against the package's full ESM entry.
- `src/test-wired.ts` wires real app/server SDK RPC; `flush()` sends realtime.
- `harness.lifecycle.reload(plugin)` rebuilds the host from the original
  `createFakePluginHost` options (stored data survives). Stubs added through
  `inspection.sdk.stub`, including `test-server.ts`'s default `threads.list`,
  are dropped, so reload tests pass `threads.list` in the options.
- Fixtures in `src/fixtures/` have hashes; release data comes from pinned tags.
  Generate with `npm run fixture:db -- <new-path> [git-ref]`. The default is
  v0.2.34. An explicit tag or commit SHA generates a new schema
  snapshot from a temporary git worktree using that checkout's `server.ts`.
  Future schema changes add versions; never edit or overwrite old fixtures.

### Browser e2e

Outside `npm run check`; see `e2e/README.md`. Full:
`env -i PATH="$PATH" HOME="$HOME" npm run e2e`; quick: `e2e:smoke`; `bb sidebar`
CLI against the scratch server: `e2e:cli`. Only drive/install/seed on the
runner's scratch server; never the live host. macOS snapshots:
`npm run e2e -- --update-snapshots` with the same clean environment; review
`e2e/__snapshots__/` diffs. Before releases on macOS: `npm run e2e`; CI:
`gh workflow run "Browser e2e"`.
