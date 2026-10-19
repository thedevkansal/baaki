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

- `src/app` – routes. `/` marketing, `/app` groups, `/app/g/[groupId]` a group, `/join/[token]`
  invite, `/auth/callback` OAuth return, `/api/keepalive` cron ping, `/specimen` design page
  (noindex). `error.tsx` is the error boundary (Next 16 passes `retry`, not `reset`).
- `src/proxy.ts` – Next 16's name for middleware. Refreshes the Supabase session, gives up after
  3s so a paused database cannot take pages down.
- `src/lib/money.ts`, `split.ts`, `fx.ts`, `ledger/*` – the money core. Pure, heavily tested.
- `src/lib/store/*` – the localStorage store (`baaki-state-v1`) and the sync outbox
  (`baaki-outbox-v1`). The UI reads it with `useSyncExternalStore`.
- `src/lib/sync/actions.ts` – every server action that touches shared data. **This file is the
  whole permission layer.** `validate.ts` is the zod schema for pushes.
- `src/lib/sync/use-sync.ts` – outbox drain, polling pull, account restore. Mounted once by
  `components/app/sync-runner.tsx` in the `/app` layout.
- `src/lib/auth/*` – device cookie, Supabase session, identity, AES-256-GCM for UPI IDs.
- `src/db/schema.ts` – Drizzle schema. `queries.ts` is a plain ledger round trip used by the
  tests (and the place to start for any server-side feature that needs balances); the app's
  own access goes through `sync/actions.ts`.
- `drizzle/` – SQL migrations. Hand-annotated after generating; 0001 installs the deferred
  trigger that refuses unbalanced bills, 0013 locks the Supabase Data API out.
- `tests/unit`, `tests/property`, `tests/db` – `tests/db/sync.test.ts` runs the real server
  actions against PGlite with only "who is asking" mocked; extend it for any change to
  `actions.ts`.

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
- **The server decides who is asking** (`caller()` = device cookie + optional Supabase user;
  `seatMatches`). Every action that reads or writes a group checks for a seat first. A group's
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

## Conventions

- Comments explain why, in full sentences, as doc comments above the thing. Match that.
- `'use server'` files may only export async functions; keep classes and helpers unexported.
- Commits: `fix:` / `feat:` / `chore:` / `docs:` with a plain-English subject saying what is
  now true ("a pull no longer throws away local work"), a body explaining why.
- Windows checkout: `.gitattributes` normalises to LF; CRLF warnings on commit are expected.
