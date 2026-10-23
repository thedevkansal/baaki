/**
 * Where the store keeps its state and outbox between visits.
 *
 * Synchronous on purpose: the store commits every write before it returns, so
 * a screen never has to wait for its own change. The browser's `localStorage`
 * already has this shape, and on Android MMKV does too, so each app passes its
 * own rather than core reaching for a global that only one of them has.
 */
export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/**
 * A storage that lasts as long as the page or process does.
 *
 * The store falls back to this until an app binds a real one, so server
 * rendering and tests can import it without crashing; it is also what tests
 * pass to start from a clean slate.
 */
export function memoryStorage(): StorageLike {
  const data = new Map<string, string>()
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value)
    },
    removeItem: (key) => {
      data.delete(key)
    },
  }
}
