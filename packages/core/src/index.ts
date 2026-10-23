/**
 * The pure money core, in one import.
 *
 * Everything here is also reachable by its own subpath (`@baaki/core/money`,
 * `@baaki/core/ledger/balances`, …), which is what the apps mostly use. The
 * store, its React hooks, the CSV import and export, recurring bills and the
 * push schema, the sync engine and the API client are subpath only: they either
 * hold state, pull in React or zod, or are needed by one screen, and a barrel
 * should not drag them along. Their answer types are here, though.
 *
 * Two names exist twice in the source, so the index picks: `Allocation` is the
 * ledger's (a participant and a bigint amount), and the stored shape (a person
 * id and a decimal string) is re-exported as `StoredAllocation`. `Nudge` is the
 * same shape in the store and the sync payload, and comes from the store.
 */
export * from './money'
export * from './split'
export * from './fx'
export * from './format'
export * from './ledger/types'
export * from './ledger/balances'
export * from './ledger/simplify'
export * from './upi/link'
export {
  CATEGORIES,
  type AppState,
  type Allocation as StoredAllocation,
  type Expense,
  type Group,
  type Nudge,
  type Person,
  type Settlement,
} from './store/types'
export type { GroupPayload, JoinLink } from './sync/payload'
export type {
  Answer,
  InvitePreview,
  JoinInput,
  PullResult,
  ShareResult,
} from './sync/results'
export type { SyncTransport } from './sync/transport'
