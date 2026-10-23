# Baaki

**बाकी** _(baaki)_: what's still owed. Split any bill with anyone and settle up over UPI in one tap. Every feature is free.

[![Live](https://img.shields.io/badge/live-baaki.live-0f766e)](https://baaki.live)
![Version](https://img.shields.io/badge/version-0.1.0-blue)
![Next.js](https://img.shields.io/badge/Next.js-16-black)

<!-- TODO: add a build badge once CI runs on GitHub (see Known issues). -->

## Overview

Baaki tracks shared expenses for trips, flats and friend groups. It is a Splitwise alternative that keeps
everything Splitwise charges for free, with no daily bill cap and no ads. It is built for India first:
debts settle over UPI with the payee, amount and note already filled in. It works with no account, and
groups live in your browser until you choose to share one.

## Demo

**Live:** [baaki.live](https://baaki.live)

![Baaki landing page](docs/screenshots/landing.png)

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/group.png" width="200" alt="A group: what you owe, and who to settle with"></td>
    <td align="center"><img src="docs/screenshots/why.png" width="200" alt="Why this payment: the debts a simplified payment replaced"></td>
    <td align="center"><img src="docs/screenshots/add-expense.png" width="200" alt="Adding a bill with 450+120*2 in the amount field"></td>
    <td align="center"><img src="docs/screenshots/settle.png" width="200" alt="Settling over UPI with the amount prefilled"></td>
  </tr>
  <tr>
    <td align="center">A group at a glance</td>
    <td align="center">Why this payment?</td>
    <td align="center">Maths in the amount field</td>
    <td align="center">Settle over UPI</td>
  </tr>
</table>

<!-- Screenshots use the in-app sample trip ("Try a sample trip" on /app). -->
<!-- TODO: optionally add a short GIF of the join-by-link flow on two phones. -->

## Features

- **Local first.** No account, no network needed. Groups are stored in the browser.
- **Share by link.** One invite link per group. Each person joins with their own name and UPI ID.
- **Settle over UPI.** Opens the UPI app chooser on Android, offers named apps on iOS and shows a QR code on desktop.
- **Two-sided payments.** The payer says they paid, the payee confirms, and only then do balances move.
- **Simplified debts that explain themselves.** Tap a payment to see which bills it replaced.
- **Flexible splits.** Equal, exact amounts, percentages, shares, or plus/minus adjustments. Supports several payers per bill.
- **Calculator in the amount field.** Type `450+120*2`.
- **Any currency.** Each bill keeps the exchange rate it was entered at.
- **Recurring bills, charts, search, CSV export and Splitwise import.**
- **Optional Google sign-in.** Your groups come back on a new device.
- **Installable** to the home screen (web app manifest).

## Getting Started

### Prerequisites

| Tool    | Version                              |
| ------- | ------------------------------------ |
| Node.js | 24 recommended (the version CI uses) |
| npm     | 10 or later                          |

For sync and accounts only (optional):

- A [Supabase](https://supabase.com) project (Postgres and Auth)
- An [Upstash](https://upstash.com) Redis database, for rate limiting

### Installation

```bash
git clone https://github.com/thedevkansal/baaki.git
cd baaki
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). With nothing configured, everything runs on
browser storage. Sharing and sign-in are switched off.

### Configuration

Copy the template, then fill in only what you need. Next.js reads env files from `apps/web`:

```bash
cp apps/web/.env.example apps/web/.env.local
```

Every variable is optional. Each one turns on a feature.

| Name                            | Description                                                                                          | Example                                                                                   |
| ------------------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `DATABASE_URL`                  | Postgres used at runtime. On Supabase, use the **transaction pooler** (port 6543). Turns on sharing. | `postgresql://postgres.<REF>:<PASSWORD>@aws-0-<REGION>.pooler.supabase.com:6543/postgres` |
| `MIGRATION_DATABASE_URL`        | Postgres used for migrations. Use the **session pooler** (port 5432).                                | `postgresql://postgres.<REF>:<PASSWORD>@aws-0-<REGION>.pooler.supabase.com:5432/postgres` |
| `NEXT_PUBLIC_SUPABASE_URL`      | Supabase project URL. Turns on Google sign-in.                                                       | `https://<REF>.supabase.co`                                                               |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon (publishable) key.                                                                     | `<YOUR_SUPABASE_ANON_KEY>`                                                                |
| `PAYMENT_ID_ENCRYPTION_KEY`     | 32 bytes of base64 that encrypt UPI IDs at rest. If unset, UPI IDs are not stored.                   | `<OUTPUT_OF_THE_COMMAND_BELOW>`                                                           |
| `UPSTASH_REDIS_REST_URL`        | Upstash Redis REST URL. Turns on rate limiting. `KV_REST_API_URL` also works.                        | `https://<NAME>.upstash.io`                                                               |
| `UPSTASH_REDIS_REST_TOKEN`      | Upstash Redis REST token. `KV_REST_API_TOKEN` also works.                                            | `<YOUR_UPSTASH_TOKEN>`                                                                    |
| `CRON_SECRET`                   | Bearer token that `/api/keepalive` requires.                                                         | `<RANDOM_SECRET>`                                                                         |
| `NEXT_PUBLIC_SITE_URL`          | Fallback origin for invite links. Leave unset on Vercel.                                             | `http://localhost:3000`                                                                   |
| `SUPABASE_SERVICE_ROLE_KEY`     | In the template, but nothing reads it yet.                                                           | n/a                                                                                       |
| `ANTHROPIC_API_KEY`             | Reserved for receipt scanning (not built yet).                                                       | n/a                                                                                       |

Generate `PAYMENT_ID_ENCRYPTION_KEY` and `CRON_SECRET` with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Then create the tables:

```bash
npm run db:migrate
```

> New Supabase projects have no IPv4 direct host, so `db.<REF>.supabase.co` will not resolve.
> Use the two pooler strings above.

For Google sign-in, enable the Google provider in Supabase (Authentication → Providers). Then add
`http://localhost:3000/auth/callback` to the allowed redirect URLs, plus your production URL's
`/auth/callback`.

## Usage

| Command               | What it does                                              |
| --------------------- | --------------------------------------------------------- |
| `npm run dev`         | Start the dev server on port 3000                         |
| `npm test`            | Run the unit, property and database tests                 |
| `npm run typecheck`   | Generate route types, then run `tsc --noEmit`             |
| `npm run lint`        | Run ESLint                                                |
| `npm run build`       | Build for production                                      |
| `npm run db:generate` | Write a new migration after you change `apps/web/src/db/schema.ts` |
| `npm run db:migrate`  | Apply pending migrations to `MIGRATION_DATABASE_URL`      |
| `npm run db:studio`   | Browse the database in Drizzle Studio                     |

Expected output of `npm test`:

```text
 Test Files  14 passed (14)
      Tests  176 passed (176)
```

The database tests need no container and no credentials. They run real Postgres in the test process
through [PGlite](https://pglite.dev), so the schema and its triggers are tested for real.

Expected output of `npm run db:migrate`:

```text
[✓] migrations applied successfully!
```

## Project Structure

Everything runs from the repo root: it is an npm workspace, and the root scripts call into
`apps/web`.

```text
.
├── apps/web/               # The Next.js site (everything below lives in here)
├── src/
│   ├── app/                # Next.js routes: /, /app, /app/g/[groupId], /join/[token], /auth/callback, /api/keepalive
│   ├── components/         # UI: app screens, sheets, the balance beam, shared primitives
│   ├── db/
│   │   ├── schema.ts       # Drizzle schema (source of truth for migrations)
│   │   └── client.ts       # Postgres connection, created on first use
│   ├── lib/
│   │   ├── money.ts        # bigint minor-unit money and the allocate() splitter
│   │   ├── ledger/         # Balances, pairwise debts, debt simplification
│   │   ├── store/          # Browser store (localStorage) and the sync outbox
│   │   ├── sync/           # Server actions (the permission layer), validation, sync hooks
│   │   ├── auth/           # Device cookie, Supabase session, UPI ID encryption
│   │   └── upi/            # UPI deep links and QR payloads
│   └── proxy.ts            # Refreshes the Supabase session on each request (Next 16 "proxy")
├── drizzle/                # SQL migrations
├── tests/                  # unit/, property/ (fast-check), db/ (PGlite)
├── vercel.json             # Region (bom1) and the daily keepalive cron
├── CLAUDE.md               # Architecture notes and the rules the code must keep
├── .env.example            # Every environment variable, with notes
└── PLAN.md                 # The Android app plan (apps/mobile, packages/core)
```

## Tech Stack

- **Framework:** Next.js 16 (App Router, Turbopack), React 19, TypeScript
- **Styling:** Tailwind CSS v4, Radix UI primitives, Motion
- **Data:** Postgres (Supabase) via Drizzle ORM and postgres-js
- **Auth:** Supabase Auth (Google), plus an anonymous device cookie
- **Validation and limits:** zod, Upstash Redis with `@upstash/ratelimit`
- **Testing:** Vitest, fast-check, PGlite
- **Hosting:** Vercel

## How It Works

- **Money is never a float.** Amounts are integer minor units (`bigint`). A deferred Postgres trigger
  rejects any bill whose payers and shares disagree.
- **The server decides who is asking.** Every action that reads or writes a shared group checks that the
  caller has a seat in it.
- **UPI IDs are encrypted at rest** with AES-256-GCM. A tampered value fails to decrypt instead of
  turning into a different, valid-looking UPI ID.
- **Settling is two-sided.** A UPI link cannot report back that money moved, so the payee confirms.

See [CLAUDE.md](CLAUDE.md) for the data flow and the full list of rules.

## Roadmap / Known Issues

**Not built yet:**

- Receipt scanning
- Personal (non-group) expenses
- Custom categories
- Web push notifications

**Known issues:**

- No CI runs on GitHub yet. Run `npm test`, `npm run typecheck` and `npm run lint` locally before you push.
- UPI settlement works in INR only. Record other currencies as cash or bank transfers.
- A Splitwise export with several currencies imports only the currency most bills use. The skipped bills
  are listed.

## Contributing

1. Fork the repo and create a branch from `main`.
2. Install and run it locally (see [Getting Started](#getting-started)). You don't need a database for
   most UI and ledger work.
3. Make your change. If you touch `apps/web/src/lib/sync/actions.ts`, add a case to `apps/web/tests/db/sync.test.ts`.
4. Run all three checks:

   ```bash
   npm test
   npm run typecheck
   npm run lint
   ```

5. If you changed `apps/web/src/db/schema.ts`, run `npm run db:generate` and commit the new file in `apps/web/drizzle/`.
6. Write a commit message such as `fix: a pull no longer throws away local work`: a type (`fix:`,
   `feat:`, `chore:` or `docs:`) plus a plain-English subject saying what is now true.
7. Open a pull request against `main`. Describe what changed and why.

## License

<!-- TODO: choose a license (e.g. MIT) and add a LICENSE file. -->

No license has been chosen yet. Until one is added, all rights are reserved by the author.

## Acknowledgements / Contact

- Built by [@thedevkansal](https://github.com/thedevkansal).
- Questions or bugs: [open an issue](https://github.com/thedevkansal/baaki/issues).
