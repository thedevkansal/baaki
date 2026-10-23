import type { StorageLike } from '@baaki/core/store/storage'
import { createMMKV, type MMKV } from 'react-native-mmkv'

export type { StorageLike }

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
