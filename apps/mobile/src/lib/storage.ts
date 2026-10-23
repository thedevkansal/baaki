import { createMMKV, type MMKV } from 'react-native-mmkv'

/**
 * Synchronous key-value storage, the shape the shared store reads and writes through.
 *
 * Mirrors `StorageLike` from `@baaki/core/store/storage`, which does not exist on this
 * branch yet. Once core lands, delete this and import the type from there; the two are
 * structurally identical, so nothing else changes.
 */
export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/** The three MMKV calls the adapter needs, so tests can hand it a fake. */
export type StringStore = Pick<MMKV, 'getString' | 'set' | 'remove'>

/**
 * Wrap an MMKV instance as `StorageLike`. MMKV says "no value" with `undefined`; the store
 * (written against localStorage) expects `null`.
 */
export function storageOver(kv: StringStore): StorageLike {
  return {
    getItem: (key) => kv.getString(key) ?? null,
    setItem: (key, value) => kv.set(key, value),
    removeItem: (key) => {
      kv.remove(key)
    },
  }
}

let shared: StorageLike | undefined

/**
 * The app's storage for state and the sync outbox: one MMKV instance with id `baaki`,
 * opened on first use. MMKV is synchronous, which is what lets the store keep its
 * localStorage semantics (a mutation is on disk before the call returns). It is a native
 * module, so this needs a dev build, not Expo Go.
 */
export function mmkvStorage(): StorageLike {
  shared ??= storageOver(createMMKV({ id: 'baaki' }))
  return shared
}
