# Baaki

Splitwise-style bill splitting at baaki.live. Local-first: every group lives in the browser
with no account; sharing mirrors a group to Postgres so others can join by link. Google sign-in
is optional and lets an account's groups come back on another device.

## Commands

```bash
npm run dev          # works with nothing configured (browser storage only)
npm test             # unit, property (fast-check) and database tests (PGlite, no container)
npm run typecheck    # next typegen && tsc; typegen is what defines PageProps/LayoutProps
npm run lint
npm run db:generate  # after editing src/db/schema.ts
npm run db:migrate   # against MIGRATION_DATABASE_URL (session pooler, 5432)
```

Run all three of test, typecheck and lint before committing. Prettier is configured
(`.prettierrc`: no semicolons, single quotes, width 92) but the tree is not uniformly
formatted, so format the files you touch, not the whole repo.

## Layout

npm workspaces: the site is `apps/web` and every path below is relative to it, except
`PLAN.md`, `CLAUDE.md`, `README.md` and `.github/` at the root. Root scripts call into the
workspaces (`npm test` runs every workspace's tests). Env files live in `apps/web`.

- `src/app` – routes. `/` marketing, `/app` groups, `/app/g/[groupId]` a group, `/join/[token]`
  invite, `/auth/callback` OAuth return, `/api/keepalive` cron ping, `/specimen` design page
  (noindex). `/api/v1/*` is the Android app's JSON API: each route is a few lines over
  `src/server/api.ts` (`endpoint()`: zod-checked params and body, header identity, status
  mapping) calling the same `src/server/sync` functions as the server actions. Any answer from
  a server function is a 200; 400/401/503/500 mean it never got one (see PLAN.md decisions). `error.tsx` is the error boundary (Next 16 passes `retry`, not `reset`).
- `src/proxy.ts` – Next 16's name for middleware. Refreshes the Supabase session, gives up after
  3s so a paused database cannot take pages down. Skips `/api/v1/`, which never uses cookies.
- `packages/core` (root-relative; `@baaki/core`) – the money core, shared by web and app:
  `money.ts`, `split.ts`, `fx.ts`, `ledger/*` (pure, heavily tested), plus `format`,
  `recurring`, `upi/link`, CSV `export` / `import-splitwise`, the store (`store/*`) and
  `sync/payload` + `sync/validate` (the zod schema for pushes). TypeScript source, no build
  step; import by subpath (`@baaki/core/money`). Platform-free, enforced by its eslint config.
  Its tests are in `packages/core/tests/{unit,property}`.
- `packages/core/src/store/*` – the store (`baaki-state-v1`) and the sync outbox
  (`baaki-outbox-v1`), kept in a synchronous `StorageLike` bound with `setStorage` (in memory
  until then). The UI reads it with `useSyncExternalStore` (`use-store.ts`).
- `src/lib/store/store.ts`, `use-store.ts` – the web's shims: bind `localStorage`, then
  re-export core's store and hooks. Web code imports the store only through these; lint
  refuses `@baaki/core/store/store` and `@baaki/core/store/use-store` anywhere else.
- `src/server/sync/*` – every read and write of shared data as plain server functions,
  `fn(db, caller, ...args)`. **This is the whole permission layer.** They never read cookies or
  headers; whoever calls them says who is asking.
- `src/lib/sync/actions.ts` – the web's server actions: thin wrappers that resolve the caller
  from cookies and call `src/server/sync`.
- `packages/core/src/sync/*` (root-relative) – `engine.ts` is the outbox drain, guarded pull and
  account restore, shared by web and app through a `SyncTransport` (`transport.ts`); `api.ts` is
  the app's typed `/api/v1` client (also a `SyncTransport`); `results.ts` holds the answer types
  the server functions return.
- `src/lib/sync/use-sync.ts` – the web's React side of the engine: polling, focus, online
  events, with the server actions as transport. Mounted once by
  `components/app/sync-runner.tsx` in the `/app` layout.
- `src/lib/auth/*` – device cookie, Supabase session, identity, AES-256-GCM for UPI IDs.
- `src/server/caller.ts` – the app's identity from headers (`X-Baaki-Device`, optional
  `Authorization: Bearer`); `access-token.ts` verifies the token with Supabase. Route handlers
  use only this, never cookies, which is why they need no CSRF handling.
- `src/db/schema.ts` – Drizzle schema. `queries.ts` is a plain ledger round trip used by the
  tests (and the place to start for any server-side feature that needs balances); the app's
  own access goes through `src/server/sync`.
- `drizzle/` – SQL migrations. Hand-annotated after generating; 0001 installs the deferred
  trigger that refuses unbalanced bills, 0013 locks the Supabase Data API out.
- `tests/unit`, `tests/property`, `tests/db` – `tests/db/sync.test.ts` runs the real server
  actions against PGlite with only "who is asking" mocked; extend it for any change to
  `src/server/sync` or `actions.ts`. `tests/db/api.test.ts` does the same for the `/api/v1`
  routes (only Supabase's token verdict is mocked) and `caller.test.ts` for header identity;
  extend them for any route or identity change. `tests/db/pglite.ts` loads the migrations.

## How data moves

1. A screen calls a store mutation (`addExpense`, `proposeSettlement`, …). It commits to
   localStorage synchronously.
2. For a shared group, `synced()` appends an event to the outbox (one waiting `changed` covers
   later ones) and wakes the drain.
3. The drain sends events in order: `changed` pushes the whole group (`shareGroup`); deletes,
   removals, leave and delete-for-everyone are their own actions. A thrown request is a
   network failure and stays queued; an answered one (yes or no) is dropped.
4. `useGroupSync` pulls every 20s while visible. A pull **replaces** the group's local copy, so
   it first drains the outbox and discards its answer if anything is still queued or a write
   happened while it was in flight (`writesTo`). Any field the server does not store is lost
   on pull: add new expense fields to the schema, `shareGroup` and `readGroup` together.

## Rules that must hold

- **Money is bigint minor units.** Never a float, never `Number` for an amount. JSON carries
  decimal strings. Splits use `allocate` (largest remainder, rotating tiebreak). The only float
  is the amount calculator, snapped to minor units immediately.
- **Every expense conserves money.** Payers total = shares total, enforced by the ledger
  (`assertBalanced`) and by the deferred trigger at commit.
- **The server decides who is asking** (`caller()` = device cookie + optional Supabase user,
  or `callerFromRequest()` = device header + optional bearer token; `seatMatches`). Every action that reads or writes a group checks for a seat first. A group's
  local id is not a secret: it is in every member's URL.
- **Payments are two-sided.** A push only carries the caller's own claims, always as
  `proposed`; only `answerSettlement` (payee) moves status; an answered payment's amount never
  changes. Undo is for the two parties or an admin.
- **UPI IDs:** encrypted at rest; with no `PAYMENT_ID_ENCRYPTION_KEY` they are not stored at
  all, never stored plain. Only the owner sets their own once they have joined; one typed for
  somebody who has not joined is flagged on the settle screen.
- **Roles:** the first sharer is admin; admins can make admins, never demote. Leaving hands
  the role on if needed; the last person out deletes the group. Deleting for everyone is a
  separate, admin-only action.
- Shared group currency never changes after sharing.

## Deployment

- Vercel Hobby, region bom1. Pushing to `main` deploys.
- Supabase Postgres via Drizzle + postgres-js over the transaction pooler (`prepare: false`).
  Migrations go through the session pooler. **Apply new migrations before deploying code that
  uses them.**
- Keepalive: `/api/keepalive` (guarded by `CRON_SECRET`) is hit daily by the Vercel cron in
  `vercel.json` and every 6h by `.github/workflows/keepalive.yml`, because Supabase pauses idle
  free projects.
- `vercel.json` lives in `apps/web`; the Vercel project's Root Directory must be `apps/web`
  (switched at merge, see PLAN.md "Release steps").
- `.git/info/exclude` ignores `.github/workflows/`. `keepalive.yml` was force-added; `ci.yml`
  exists locally but is not tracked, so there is no CI on GitHub unless it is added.
- Env vars: see `.env.example`. Everything is optional; each service adds what it adds.
  Upstash (`UPSTASH_REDIS_REST_*` or `KV_REST_API_*`) turns on rate limits, fail-open.

## Installed but not used yet (planned, keep)

- `@anthropic-ai/sdk` – receipt scanning (`ANTHROPIC_API_KEY` in `.env.example`, marked P2).
- `dexie` – likely IndexedDB for the store once localStorage is too small.
- `date-fns`, Radix `avatar` / `dropdown-menu` / `popover` / `tabs` / `visually-hidden`.
- Columns: `users.default_currency`, `groups.archived_at`, `payment_ids.label`.
  `participants.claim_token` is legacy (per-seat links) and intentionally left in place.

## Android app (in progress)

An Expo (React Native) Android app is being built in this repo. **PLAN.md is the source of truth**
for scope, order and status; update its checkboxes and decisions log as work lands.

- Work happens on a branch, never on `main`, until the owner merges. Commit in small steps, each
  passing `npm test`, `npm run typecheck`, `npm run lint`.
- Target layout: `apps/web` (this Next.js site), `apps/mobile` (Expo), `packages/core`
  (`@baaki/core`, platform-free TypeScript shared by both). Paths in this
  file are relative to `apps/web` unless they say otherwise.
- `@baaki/core` must not import `next/*`, `node:*`, DOM globals or React Native. Storage goes
  through a `StorageLike` adapter; network goes through a transport interface.
- The app talks to the server over `/api/v1/*` route handlers, which call the same server functions
  as the web's server actions. Permission checks live in those server functions, never in a route
  handler or a client.
- App identity: `X-Baaki-Device` header (device secret in secure storage) and an optional
  `Authorization: Bearer <Supabase access token>`. Both resolve through `callerFromRequest()`.
- Android first; package id `live.baaki.app`. Builds go through EAS, not Vercel.
- Never apply a migration to production from the branch; generate it and leave applying to the
  merge (see PLAN.md, "Release steps").
- Vercel's Root Directory switches to `apps/web` only at merge time.

`apps/mobile` (`@baaki/mobile`): Expo SDK 58, Expo Router (routes in `apps/mobile/src/app`),
TypeScript strict. Native `android/` and `ios/` are generated by prebuild and never committed.

```bash
npm run start -w apps/mobile            # Metro, for a dev build already on the device
npm run android -w apps/mobile          # expo run:android: build and install on a device/emulator
npm run export:android -w apps/mobile   # bundle only, no device (delete apps/mobile/dist after)
```

- `react` is pinned to the same exact version in both apps (one hoisted copy). Upgrade the SDK
  and the web's `react`/`react-dom` together, or one of the apps gets two Reacts.
- No `metro.config.js`: Expo's default config finds the workspaces.
- Needs a dev build, not Expo Go: MMKV (state and outbox, `apps/mobile/src/lib/storage.ts`) is
  a native module. Secrets (device secret, Supabase tokens) go in SecureStore through
  `apps/mobile/src/lib/secure.ts`.
- Screens are in `apps/mobile/src/app` (one route per web flow); their pure logic in
  `src/lib/{groups,group,bill,settle}`, theme in `src/theme`, primitives in `src/components/ui`.
  `src/lib/api.ts` holds the one API client and sync engine; `src/lib/use-sync.ts` wires it to
  AppState/NetInfo. Never point the app at a dev server using the production database.
- `npm test` runs the app's Vitest unit tests under Node (pure TypeScript; native modules are
  mocked). What Hermes really does is read on a device from the dev-only `/debug` screen.

## Conventions

- Comments explain why, in full sentences, as doc comments above the thing. Match that.
- `'use server'` files may only export async functions; keep classes and helpers unexported.
- Commits: `fix:` / `feat:` / `chore:` / `docs:` with a plain-English subject saying what is
  now true ("a pull no longer throws away local work"), a body explaining why.
- Windows checkout: `.gitattributes` normalises to LF; CRLF warnings on commit are expected.
