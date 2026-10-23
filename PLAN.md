# Baaki for Android: plan

The working plan for turning baaki into an Android app alongside baaki.live. Keep it current:
tick boxes as work lands, and record any decision that changes below under **Decisions log**.

## Decisions

| Decision | Choice | Why |
|---|---|---|
| App technology | **Expo (React Native), TypeScript** | Reuses the tested money/ledger code as is; full native access (push, UPI intents, contacts) |
| Platforms | **Android first.** iOS later | India is ~93% Android |
| Store wrapper (TWA) first? | **No.** Straight to Expo | Owner's call |
| Repo | **This repo, as a monorepo** | One copy of the money code for web and app; one commit can change API and app together |
| Play account | **Personal**, being created by the owner | Personal accounts need a closed test with 12+ opted-in testers for 14 days before production |
| Web hosting | Unchanged: Vercel, Next.js, Supabase, Upstash | |

## Target layout

```text
baaki/
├── apps/
│   ├── web/              the Next.js site, moved from the repo root (was src/, drizzle/, tests/, configs)
│   └── mobile/           Expo app, Android first
├── packages/
│   └── core/             @baaki/core: money, ledger, split, fx, recurring, format, upi/link,
│                         import-splitwise, export, store types, sync payload + validate
├── package.json          npm workspaces: ["apps/*", "packages/*"]
├── CLAUDE.md             repo-wide rules (updated for the new paths)
└── PLAN.md               this file
```

- `@baaki/core` ships TypeScript source, no build step. Next consumes it with `transpilePackages`;
  Metro resolves it through the workspace.
- `core` must stay platform-free: no `next/*`, no `node:*`, no DOM, no React. Anything that touches
  storage takes an adapter.

## Phase 1 — groundwork (no app yet; the site keeps working)

Each line is roughly one commit. Run `npm test`, `npm run typecheck`, `npm run lint` before every
commit; all must pass, and the test count must not drop.

- [x] **1.1 Docs.** Add this PLAN.md and the mobile section in CLAUDE.md.
- [x] **1.2 Workspaces.** Move the Next.js app into `apps/web` with `git mv` (history kept). Root
      `package.json` becomes a workspace root; scripts proxy to `apps/web` (`npm test -w apps/web`
      etc.). Update CLAUDE.md and README paths in the same commit. Vercel's Root Directory must be
      changed to `apps/web` **at merge time, not before** (see "Release steps").
- [x] **1.3 `packages/core`.** Move the platform-free modules (list above) into `packages/core/src`,
      export them from `@baaki/core`, point web imports at it, move their tests into
      `packages/core/tests`. Behaviour unchanged.
- [x] **1.4 Store adapter.** `store.ts` takes a `StorageLike` (`getItem`/`setItem`/`removeItem`,
      synchronous) instead of reaching for `localStorage`. Web passes `localStorage`. The store and
      its outbox move to `core` (the React hooks can live in core too: React is a peer dependency of
      both apps, but keep `document`/`window` out). The store tests keep passing with the in-memory
      storage they already use.
- [x] **1.5 Server layer.** Move the logic out of `lib/sync/actions.ts` into plain server functions
      (`apps/web/src/server/sync/*`) that take the caller explicitly
      (`fn(db, caller, input)`). The `'use server'` file becomes thin wrappers that resolve the
      caller from cookies and call them. `tests/db/sync.test.ts` must pass unchanged in intent.
- [x] **1.6 Caller from headers.** `caller()` also accepts:
      - `X-Baaki-Device: <device secret>`: the app's device identity, 32 random bytes base64url,
        generated on first launch and kept in secure storage. Same role as the `baaki-device` cookie.
      - `Authorization: Bearer <Supabase access token>`: verified server-side with
        `supabase.auth.getUser(token)`; resolves to the same `users` row as web sign-in.
      Header auth is not a cookie, so it needs no CSRF handling. Reject a device value that is not
      the expected shape.
- [x] **1.7 `/api/v1`.** Route handlers over the server functions, JSON in and out, request bodies
      validated with the existing zod schemas, errors as `{ ok: false, message }`, same rate limits.
      Proposed routes (adjust if a better shape appears, and record it here):

      | Method | Path | Server function |
      |---|---|---|
      | `POST` | `/api/v1/groups/{localId}/push` | shareGroup |
      | `GET` | `/api/v1/groups/{localId}` | pullGroup |
      | `GET` | `/api/v1/groups/{localId}/invite` | inviteLink |
      | `POST` | `/api/v1/groups/{localId}/invite/reset` | resetInviteLink |
      | `POST` | `/api/v1/groups/{localId}/leave` | leaveGroup |
      | `DELETE` | `/api/v1/groups/{localId}` | deleteGroupForEveryone |
      | `DELETE` | `/api/v1/groups/{localId}/expenses/{id}` | removeExpense |
      | `DELETE` | `/api/v1/groups/{localId}/settlements/{id}` | removeSettlement |
      | `POST` | `/api/v1/groups/{localId}/settlements/{id}/answer` | answerSettlement |
      | `POST` | `/api/v1/groups/{localId}/settlements/{id}/repropose` | reproposeSettlement |
      | `DELETE` | `/api/v1/groups/{localId}/people/{id}` | removeParticipant |
      | `POST` | `/api/v1/groups/{localId}/people/{id}/admin` | makeAdmin |
      | `POST` | `/api/v1/groups/{localId}/people/{id}/nudge` | sendNudge |
      | `GET` | `/api/v1/invites/{token}` | previewInvite |
      | `POST` | `/api/v1/invites/{token}/join` | joinGroup |
      | `GET` | `/api/v1/me/groups` | accountGroups |

      Add `tests/db/api.test.ts` covering header auth and a few routes end to end against PGlite.
      Built as proposed, all sixteen. Bodies: push `{ payload, meLocalId }` (the payload's group
      id must match the path), answer `{ answer: 'confirmed' | 'disputed' }`, join
      `{ seatId?, name, vpa? }`; `GET /me/groups` answers `{ ok: true, groups: string[] }`.
- [x] **1.8 API client in core.** A small typed `fetch` client (`createApiClient({ baseUrl, headers })`)
      in `@baaki/core`, and a `SyncTransport` interface so `use-sync`'s drain/pull logic is shared:
      web keeps calling server actions through it, the app calls the HTTP client.

## Phase 2 — Expo app MVP (Android)

- [x] **2.1 Scaffold** `apps/mobile` with the current Expo SDK (56 or newer; check the changelog),
      Expo Router, TypeScript, New Architecture. Package/app id `live.baaki.app`. Runs in Expo Go or
      a dev build on an Android device or emulator.
- [x] **2.2 Hermes checks** (write tiny tests or a debug screen): `BigInt` arithmetic, `formatMoney`
      (it feeds a decimal string to `Intl.NumberFormat`; confirm Hermes formats it exactly, or add a
      core-side formatter), `crypto.randomUUID` (use `expo-crypto` if missing).
- [x] **2.3 Storage.** `react-native-mmkv` (synchronous, fits `StorageLike`) for state and outbox;
      `expo-secure-store` for the device secret and Supabase session.
- [x] **2.4 Design system.** NativeWind with the web's tokens (`src/styles/tokens.css`): paper, ink,
      teal (owed to you), plum (you owe). Fonts: Bricolage Grotesque, Schibsted Grotesk, IBM Plex
      Mono, Anek Devanagari via `expo-font`. Reanimated for motion.
- [x] **2.5 Screens**, matching the web flows:
      - Groups list (totals, sample trip, create group, import)
      - Group: balance beam, settle-with list, "Why this?", People / Activity / Charts tabs, search
      - Add/edit bill (calculator, currencies, all five split modes, several payers, repeats)
      - Settle: UPI intent (`upi://pay` via `Linking`), QR fallback, cash; two-sided confirm
      - Person sheet, group settings (rename, simplify, export, leave / delete for everyone)
      - Profile: name and UPI ID
      - Join by link
- [x] **2.6 Sync.** Outbox drain on change, app foreground and reconnect (`AppState`, NetInfo);
      pull every 20 s while foregrounded; account restore after sign-in.
- [ ] **2.7 Deep links.** Android App Links for `https://baaki.live/join/*`: intent filter in
      `app.json`, plus `apps/web/public/.well-known/assetlinks.json` with the signing cert SHA-256
      (from EAS / Play App Signing).
- [ ] **2.8 First internal build** with EAS Build (`preview` profile, APK). Hand to testers early:
      the 14-day closed-test clock can start before the app is finished.

## Phase 3 — native extras

- [ ] **3.1 Google sign-in**: native Google sign-in → `supabase.auth.signInWithIdToken`; send the
      access token as Bearer. Needs an Android OAuth client ID (SHA-1 of the signing key) and the web
      client ID in Supabase.
- [ ] **3.2 Push notifications**: `expo-notifications`; a `push_tokens` table (migration; generate
      it, do **not** apply to production from the branch); server sends via the Expo push service on:
      payment proposed (to payee), confirmed/disputed (to payer), nudge (to target). Optional: new
      bill in a group.
- [ ] **3.3 UPI result on Android**: read the status the UPI app returns (needs a native module /
      config plugin). Use it only to pre-fill "I paid"; never to confirm. Payee confirmation stays.
- [ ] **3.4 Contacts** picker for adding people; native share sheet for invites; document picker for
      Splitwise CSV import; share-file for CSV export.

## Phase 4 — release

- [ ] Play listing (name, icon, screenshots, privacy policy URL on baaki.live, data-safety form).
- [ ] Closed test with **12+ testers for 14 consecutive days** (personal account rule).
- [ ] Production rollout. EAS Update for JavaScript-only fixes.
- [ ] iOS: later, separately planned.

## Release steps for the monorepo move (do together, at merge)

1. Change the Vercel project's Root Directory to `apps/web` (dashboard or CLI) **in the same window**
   as merging, or the next production deploy builds the wrong folder.
2. ~~Move `vercel.json` into `apps/web`~~ (done on the branch in 1.2; crons and region went with it).
3. Any new migration is applied with `npm run db:migrate` **before** the merge deploys.
4. Watch the first production deploy and `/api/keepalive`.

## Needs the owner

- [ ] Google Play developer account (personal), $25. Identity verification can take days.
- [ ] 12+ testers who will really open the app, recruited before the first closed-test build.
- [ ] An Expo account for EAS builds.
- [ ] Android OAuth client in Google Cloud for native sign-in (phase 3).
- [ ] Approve the Vercel Root Directory switch at merge.

## Risks

- **UPI app behaviour** for person-to-person payments with a prefilled amount varies by app; re-test
  Google Pay, PhonePe, Paytm from inside the native app.
- **Hermes and `Intl`** formatting of exact decimal strings (2.2).
- **Moving users' local-only groups** from the browser to the app: only signed-in users get them back
  automatically. The app should prompt "sign in to bring your groups".
- **Play's tester rule** can add two weeks or more; start it early (2.8).

## Decisions log

- 2026-10-23: Expo, Android first, monorepo in this repo, no TWA, personal Play account.
- 2026-10-23 (1.2): `vercel.json` and `.env.example` moved into `apps/web` with the rest of the
  site, so release step 2 is already done on the branch. Local `.env.local` files must move to
  `apps/web/.env.local` too. `next.config.ts` pins `turbopack.root` and `outputFileTracingRoot` to
  the monorepo root, since a nested checkout (git worktree) has two lockfiles to guess between.
  Root `npm test` / `typecheck` / `lint` run every workspace (`--workspaces --if-present`), not
  only `apps/web`, so core and mobile are checked by the same three commands.
- 2026-10-23 (1.3): `@baaki/core` exports `{ ".": "./src/index.ts", "./*": "./src/*.ts" }` and
  ships source; web lists it in `transpilePackages`. Apps import by subpath
  (`@baaki/core/money`, `@baaki/core/ledger/balances`); the index re-exports only the pure
  money core (money, split, fx, format, ledger, upi/link, store types, payload types). Two names
  collide there: `Allocation` is the ledger's, the stored one is `StoredAllocation`. Core's
  eslint config bans `next`, `node:*`, `react-dom`, `react-native` imports and the DOM globals
  (`window`, `document`, `localStorage`, `sessionStorage`, `navigator`, `location`) in `src`;
  its tsconfig keeps the DOM lib only for `fetch`/`Headers` types. The money core's tests moved
  with it (core: 9 files, 109 tests; web keeps the store, payment-id and database tests).
- 2026-10-23 (1.4): the store and its hooks moved to `@baaki/core/store/{store,use-store}`.
  `store.ts` reads and writes only through a `StorageLike` (`store/storage.ts`, with
  `memoryStorage()`); until `setStorage` is called it uses memory, so SSR and tests import it
  safely, and `setStorage` drops the cached state and outbox and tells subscribers. Binding on
  the web: thin `'use client'` shims at `apps/web/src/lib/store/{store,use-store}.ts` call
  `setStorage(window.localStorage)` while the module is first evaluated, then `export *` from
  core; web eslint forbids importing the core store paths anywhere else, so nothing can read the
  store before it is bound. The store test moved to core and binds a `memoryStorage()` with
  `setStorage` instead of faking `globalThis.localStorage` (core: 10 files, 130 tests; web: 4
  files, 47 tests; one new case for re-binding storage).
- 2026-10-23 (1.5): the server functions live in `apps/web/src/server/sync/` (`share`, `invite`,
  `pull`, `groups`, `settlements`, `people`, with shared helpers in `seats`), each called as
  `fn(db, caller, ...args)`; invite-building ones also take `origin`, and `accountGroups` takes
  only the user id. `actions.ts` keeps its exports and signatures and resolves the caller from
  cookies. Argument-only checks (`refusePayload`, `refuseJoin`, the database check) still run
  before the caller is resolved; the group lookup in the other actions now runs after it, which
  changes no answer, only when a device cookie is first minted.
- 2026-10-23 (1.6): header identity is `callerFromRequest(db, request)` in
  `apps/web/src/server/caller.ts`. `X-Baaki-Device` must be exactly 43 base64url characters;
  route handlers never read cookies. A Bearer token that does not verify (or is sent where
  Supabase is not configured) is a 401, never a silent downgrade to anonymous; Supabase being
  unreachable, slow (5 s) or answering 5xx is a 503, so a paused project does not sign the app
  out. A verified token goes through the same `accountUserId` as web sign-in.
- 2026-10-23 (1.7): `/api/v1` status semantics. Any answer a server function gives, yes or no,
  is HTTP 200 with that `{ ok, message?, ... }` body, mirroring the server actions: "answered"
  means "drop it from the outbox". 400 `{ ok: false, message }` is a malformed path, JSON or body
  (including a push whose payload fails `checkPayload`, or whose group id is not the one in the
  path) and will never succeed as sent, so a client should drop it too. 401 is a missing or
  malformed device or a bearer token that does not verify (refresh the token and retry); 503 is
  no database or Supabase unreachable; 500 is unexpected, logged server-side, generic message.
  Only 401, 503, 500 and network failures are worth keeping queued. A join with a bad name or
  UPI ID stays a 200 `ok: false`, so the join screen can show the server's message. All routes
  require `X-Baaki-Device`, including `GET /me/groups` and invite preview. `proxy.ts` skips
  `/api/v1/`, since refreshing a cookie session there is pure cost.
- 2026-10-23 (1.8): `@baaki/core/sync/engine` (`createSyncEngine({ transport, isOnline })`) now
  holds the outbox drain, the guarded pull and account restore that were in the web's
  `use-sync.ts`; the web keeps only the React hooks and DOM events and passes its server actions
  as the `SyncTransport`. `@baaki/core/sync/api` (`createApiClient({ baseUrl, headers, fetch? })`)
  covers every `/api/v1` route and is itself a `SyncTransport`. `headers` is a function so a
  refreshed access token is picked up per request. The client resolves on 200 and on
  400/403/404/409/422 (answered: retrying cannot help) and throws `ApiError` on 401, 429, 5xx
  and network failures, so the engine keeps those queued. The answer types (`Answer`,
  `ShareResult`, `PullResult`, `InvitePreview`, `JoinInput`) moved to
  `@baaki/core/sync/results`; the server functions re-export them, so there is one definition.
- 2026-10-23 (2.1): Expo SDK 58 (`expo` 58.0.17, React Native 0.88.0, `expo-router` 58.0.25,
  New Architecture and Hermes by default). React Native 0.88 has a peer dependency on
  `react@^19.3.0` and the SDK bundles exactly 19.3.0, so the web moved from `react`/`react-dom`
  19.2.8 to **19.3.0** (exact, both apps) rather than nesting a second React; Next 16.3.4 accepts
  `^19.0.0`. One copy of `react` and `@types/react` (19.3.0) is hoisted, and the web's tests,
  typecheck and build pass on it. Keep the two apps' `react` pins identical on every upgrade:
  bump them together, to whatever the next SDK's `bundledNativeModules.json` lists.
- 2026-10-23 (2.1): No `metro.config.js`: `expo/metro-config`'s `getDefaultConfig` detects the
  npm workspace by itself (watch folders = the root `node_modules` plus each workspace;
  resolver paths = `apps/mobile/node_modules`, then the root). `npx expo export --platform android`
  bundles to Hermes bytecode with no device. Lint is `eslint-config-expo/flat` set up by hand in
  `apps/mobile/eslint.config.js` (each app lints only its own folder). The mobile app keeps
  TypeScript 6 (the SDK template's), nested in `apps/mobile/node_modules`; the web stays on 5.
  `react-native-gesture-handler`, `-reanimated` and `-worklets` are direct dependencies pinned to
  the SDK's versions, because `expo-router`'s drawer pulls them in anyway and npm would otherwise
  pick versions the SDK has not been tested with. No icon or splash yet; the default is used.
- 2026-10-23 (2.2): The engine checks live in `apps/mobile/src/lib/hermes-checks.ts` and run on
  the device from the dev-only debug screen (`/debug`, linked from home in development builds).
  They pass on Node, which only proves the expected values; **the real Hermes result has to be
  read off a device or emulator by the owner** (a dev build, then "Engine checks" on the home
  screen). They cover BigInt past 2^53, truncating division, negatives, parsing, `10n ** n` (the
  fx code uses it, and a Babel rewrite to `Math.pow` would throw), en-IN lakh grouping, and
  `Intl.NumberFormat` formatting an exact decimal string past 2^53. **If the exact-string check
  fails**, `formatMoney` must stop handing Intl a string: add an exact formatter in `@baaki/core`
  that groups the integer part itself (lakh/crore for en-IN, thousands otherwise) from the bigint
  and takes only the currency symbol and its position from `Intl.NumberFormat#formatToParts` on a
  small number. If only lakh grouping fails, Hermes lacks en-IN data and the same formatter fixes
  it. `crypto.randomUUID` is polyfilled from `expo-crypto` in `apps/mobile/index.ts` (the entry,
  ahead of `expo-router/entry`) only when the engine has none; the screen says which one is in use.
- 2026-10-23 (2.2): The mobile app's unit tests use Vitest (the web's runner, already hoisted), not
  jest-expo: they cover pure TypeScript under Node and mock the few native modules they touch, so
  they run in seconds from the root `npm test`. Revisit with jest-expo if component tests are
  wanted.
- 2026-10-23 (2.3): `react-native-mmkv` 4.3 (on `react-native-nitro-modules` 0.37) holds state and
  the outbox: `apps/mobile/src/lib/storage.ts` exports `mmkvStorage()`, a `StorageLike` over one
  MMKV instance with id `baaki`. MMKV 4 is a Nitro native module, so **the app needs a dev build
  (`expo-dev-client`, `npm run android -w apps/mobile` or an EAS development build); it no longer
  runs in Expo Go.** 2.1's "Expo Go or a dev build" is now "a dev build". MMKV 4.3.2 was tested
  upstream against RN 0.85 and Nitro 0.35; that it builds on RN 0.88 / Nitro 0.37 is only checked
  once the owner makes the first dev build (it bundles and autolinks here). `StorageLike` is
  declared locally with the same shape as `@baaki/core/store/storage`; replace it with the import
  once core is merged.
- 2026-10-23 (2.3): `expo-secure-store` holds the secrets (`apps/mobile/src/lib/secure.ts`). The
  device secret (`baaki.device`) is 32 bytes from `expo-crypto`, base64url without padding (43
  characters), generated once and replaced only if what is stored has the wrong shape. The
  Supabase session (`baaki.session`) is stored as **only `access_token`, `refresh_token` and
  `expires_at`** (enough for `auth.setSession`; the user object is fetched again), and a value
  over 1800 characters is split across `baaki.session.0..n-1` with a `chunks:n` head, because a
  Google user's access token carries metadata and can approach SecureStore's 2 KB guideline. When
  3.1 configures the Supabase client, give it a storage adapter over these functions rather than
  letting it write the whole session somewhere else. The debug screen also round-trips MMKV and
  reads the device secret (shape only, never the value) to prove both native modules are linked.
- 2026-10-23 (merge of phase 1 and 2.1-2.3): `apps/mobile` now depends on `@baaki/core`. Its
  local `StorageLike` copy is gone (re-exported from `@baaki/core/store/storage`), the entry
  point binds the shared store to MMKV (`src/lib/bind-store.ts`) right after the polyfills and
  before expo-router loads a screen, and `/debug` also runs `formatMoney` from core on bigint
  amounts (`coreChecks`). Core's `react` dev dependency moved to 19.3.0 with the apps, so there
  is still one React. `expo export --platform android` bundles core through Metro's package
  exports with no extra config.
- 2026-10-23 (2.4): **No NativeWind.** NativeWind 4 needs Tailwind 3 (the site is on Tailwind 4,
  so a second Tailwind would be nested) plus Babel and Metro wrappers; NativeWind 5, which
  speaks Tailwind 4, is still a release candidate. The system is small (six colours, four
  faces, one type scale), so it is a typed module instead: `apps/mobile/src/theme/tokens.ts`
  (light and dark palettes copied from `tokens.css`, fonts, spacing, radii, type scale), a
  `ThemeProvider` following the phone's light/dark setting, and primitives in
  `src/components/ui` (`Text`, `Amount` over core's `formatMoney`, `Button`, `Screen`, `Card`,
  `Field`, `Rule`, `Sheet`). A unit test reads `tokens.css` and fails if the colours drift.
  Fonts are the site's four via `@expo-google-fonts/*` and `useFonts`, one file per weight
  used (Android does not synthesise weights), with the splash screen held until they load.
  Reanimated is installed for motion; nothing animates yet.
- 2026-10-23 (2.4): native modules for the screens and phase 3 were added before the first
  development build (SVG, clipboard, sharing, haptics, NetInfo, document picker, file system,
  expo-font, splash screen), so the phone needs one dev build, not one per feature. The first
  build (queued before they were added) was cancelled and restarted. `eas init` linked the app
  to `@thedevkansal/baaki`; `eas.json` has development (dev client APK), preview (APK) and
  production profiles, versions kept remotely, Expo-managed keystore generated in the cloud.
- 2026-10-23 (2.4): the app's server is `EXPO_PUBLIC_API_URL`, default `https://baaki.live`.
  Production has no `/api/v1` until this branch is merged and deployed, so until then sync from
  the app needs a local site (`npm run dev` on the PC, phone pointed at `http://<pc-ip>:3000`).
  `src/lib/api.ts` holds the one API client and the one sync engine, with identity headers read
  from SecureStore per request.
- 2026-10-24 (2.5): every web flow has a phone screen, built by four parallel agents and merged:
  home (`index`), `new-group`, `import`, `profile`, group (`g/[groupId]`), `person/[personId]`,
  `settings`, `add` (`?expenseId=` edits), `settle` (`?with=`), `join/[token]`. Pure logic lives in
  `apps/mobile/src/lib/{groups,group,bill,settle}` with Vitest tests (163 mobile tests). Not yet run
  on a device. Deviations from the site, all deliberate:
  - Home shows one overall total per currency (the site only when every group is in rupees);
    UPI-ID asks open the profile; the profile has "Reset everything" (the site has none).
  - New group adds people one row at a time; currency and "which one is you" (import) are chips.
    Import picks a file (Android labels CSVs inconsistently, so several MIME types are accepted)
    or takes pasted text; if the phone has no name yet it takes the imported "you"'s name.
  - Bill amounts use a custom calculator keypad (phones have no × or ÷); it builds the same
    expression the site's field does, so core's `evaluateAmount` is still the only float. Dates
    are typed or stepped (no native date picker in the build) from the phone's local day, where
    the site uses the UTC date. Save says why it is disabled. Deleting a bill is behind a confirm.
  - Settle never gates on `Linking.canOpenURL` (Android 11+ hides UPI apps from it without a
    `<queries>` entry): it opens the `upi://pay` link and falls back to a QR (react-native-svg from
    `qrcode`'s matrix, ink and paper swapped in dark mode so scanners see dark on light). "Paid
    by bank transfer" records `bank`; "I paid" records `other` when there is no UPI route. In a
    group that lives only on this phone, your own pending payment can be marked received.
  - The group screen keeps the site's pending/disputed panels and also lists every payment in
    Activity with its status. Payee confirm lives on both the group and settle screens. Invite is
    the first section of settings. Currency stays read-only even before sharing.
  - Join matches "already in" by group and person name, since the preview carries no group id.
  - Local primitives were made per area (`ScreenHeader`, `Choices`/`Chip`, `Segmented`,
    `ConfirmRow`); promoting the duplicates into `components/ui` is a follow-up. The bill form
    derivation and date helpers should move into `@baaki/core` so the site shares them.
- 2026-10-24 (2.6): `apps/mobile/src/lib/use-sync.ts` (`useAppSync` at the root, `useGroupSync`
  on the group screen) wires the shared engine to AppState and NetInfo. Testing sync on a phone
  needs a server with `/api/v1` and a **separate test database**: the local `.env.local` points at
  production Supabase, so the phone must not be pointed at a local dev server using it.
