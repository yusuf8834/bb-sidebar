# Working in bb-sidebar

Preserve behavior unless the task calls for a change. Keep test meaning intact.
Only credit people in contributor lists and commit trailers.

## Checks and pull requests

- Run `npm ci` before the first commit in a fresh checkout or worktree. It installs Lefthook.
- Run `npm run check` before and after changes. One final run before committing
  is enough. CI also runs `npx --no-install bb plugin types --check`.
- Only run `npm run test:stress` on explicit request. It saturates every CPU core.
- Use `.github/pull_request_template.md` even with `gh pr create`. Include
  before and after screenshots for any visible change.
- Only install, seed or drive browser tests on the runner’s scratch server.
  Run `env -i PATH="$PATH" HOME="$HOME" npm run e2e` on macOS before releases.
  See `e2e/README.md` for smoke tests, CLI checks and snapshot review.
- Keep production files and scripts within 500 lines and tests within 1,000.
  Respect the `ThreadCard.tsx` ceiling in `scripts/check-file-sizes.mjs` and
  remove its exception once it fits. Remove unused code unless the SDK requires it.

## Thread lifecycle

- **Skip Settled in all recurring work.** Snoozed, Parked and Inactive stay live.
  Wait until `useLiveThreads` returns a non-null `settled` set. Use `useOnDemandLookups` for
  settled threads on hover or open. On the server use `resolveRowShelf` or
  `resolveShelf` from `src/lifecycle.ts`.
- Poll ports only for workspaces with live threads, including shared workspaces.
  Pass 1–500 environment IDs per `getOpenPorts` request.
- Daily auto-archive is the sole exception. Keep it off by default and limit
  lookups to due trees. Preserve retries and safeguards for shared workspaces,
  dirty trees, extra folders and unreadable environments. Never add unrelated work.
- Use `isThreadWorkingForDisplay` with each row’s status for display. Guards and
  shelf placement use shared lifecycle signals. Other plugins’ running statuses
  block Park, Snooze and Settle in the UI only.
- Get PR data from GitHub PR Status via `useEnvironmentPullRequest` or
  `plugins.callRpc`. Failed or unavailable lookups are unknown and never justify
  settling. Only `unavailableForNoGitRemote` counts as absent. Preserve
  `server-policy` rechecks, retries and `cannotAutoSettle` wake rules.
- Route lifecycle row changes through `write` or `clear` so `server-shelf-guards`
  invalidates stale Undo actions and Woke dismissals.
- Root pinning locks the parent and clears shelves atomically. Park and Snooze
  preserve pin order. Settle unpins. Only explicit Park/Snooze via
  `reclaimShelvedThread` can stop a pinned thread whose pin predates its shelf row.
  Release archived sessions only after bb confirms archive and a fresh read.

## Sidebar actions

- Keep Sidebar’s own menus and named tree confirmation before `deleteThread`.
  Sidebar owns parent changes, Park, Snooze, Settle, project actions and Clean.
  Use bound core actions for unpin, read state, rename, split, copy link and tree archive.
- Link rows, children and hover-card threads to `thread.href` and call `onNavigate`
  to preserve split clicks and Full Screen. Reserve `useBbNavigate` for non-links.
- Save titles with the optimistic SDK client. bb generates titles. Sidebar owns
  the menu item and automatic recovery for untitled threads.

## Code boundaries and data

- Keep browser (`app.tsx`), Node (`src/server.ts`, `src/ports-host.ts`) and
  shared code separate. Classify new browser or Node modules in `biome.json`
  and exclude them from shared. See `scripts/check-import-boundaries.mjs` for
  exact rules. Pass `ServerContext` explicitly to server modules.
  Keep `server-cli` small since each subcommand expands the agent skill.
- Use named SDK app imports. Wrap experimental APIs in `src/bb-sdk.ts`.
  Pin the SDK shipped by stable bb. Only a human changes the minimum versions
  in `engines`. Guard newer exports and document when to remove the fallback.
  Review SDK additions in the bb compatibility workflow summary. See
  `scripts/bb-compat/` for checks, pin updates and dry runs.
- Keep RPC validation strict. Import types only from `src/contract.ts` in browser
  code and channel values from `src/realtime-channels.ts`. Keep Zod out of the app.
- Register Sidebar reads in `sidebarReads` with tags from `src/rpc-tags.ts`.
  Use `useSidebarRead` and invalidate tags after writes. Keep realtime publishing
  only for active listeners. Use `data ?? cachedValue` with write-through for cached reads.
- In `src/lib/`, register browser keys with eviction priorities in `storage-keys.ts`
  and events in `browser-events.ts`. Use `use-persisted-preference.ts` for UI
  preferences, `cached-rpc-state.ts` for RPC caches and `storage-codec.ts` otherwise.
- Centralize drafts and saves in `SidebarSettings.tsx`. Keep shared defaults in
  `sidebar-settings-values.ts`. Validate `sidebar_settings.settings_json` with
  `sidebarSettingsSchema`. Preserve install defaults, legacy imports and compatibility columns.

## Tests

- Keep app test isolation and centralized timeouts. Reset new mutable app globals
  in `src/test-app-setup.ts`. Sync icon exports in `src/test-icon-data.ts`.
- Deliver invalidations with `flush()` in wired tests or `experimental_invalidateRpc`
  in app tests. Reload drops stubs, so pass `threads.list` in fake host options.
- Never overwrite database fixtures. Add a new snapshot with
  `npm run fixture:db -- <new-path> <tag-or-commit>`.

## Releases and What’s new

- Record visible changes under `[Unreleased]` in `CHANGELOG.md`. Use those entries
  for GitHub and the in-app highlights. Check both against the release before tagging.
- In the release commit, prepend an announcement to `releaseHistory` in
  `src/lib/release-notes.ts`. Use the stable version without `v` and give each
  change an existing icon, short title and user-facing sentence. Keep the newest
  ten in descending order. Skip this edit for maintenance releases without news.
- Preserve the device key and 0.3.24 baseline. Check quiet fresh installs, a flat
  single update and grouped skipped updates with a combined count. Opening the notice
  or choosing × clears the batch across reloads. Check the full history under
  Settings → BB Sidebar → This device. Check the GitHub link for the single
  tag or the releases page for multiple announcements.
