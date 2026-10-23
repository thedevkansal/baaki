import type { RandomUUIDSource } from './hermes-checks'

/** The part of the global object this module touches. */
export interface CryptoHost {
  crypto?: { randomUUID?: () => string }
}

/**
 * Make sure `host.crypto.randomUUID` exists, filling it from `fallback` when the engine has
 * none. The shared store's `newId` reads `crypto.randomUUID` and otherwise drops to
 * Math.random, which is fine for ids but worth avoiding, so the app installs a real one.
 *
 * Never replaces a native implementation. Returns where the function now comes from, for
 * the debug screen.
 */
export function installRandomUUID(
  host: CryptoHost,
  fallback: () => string,
): RandomUUIDSource {
  if (typeof host.crypto?.randomUUID === 'function') return 'native'
  try {
    if (host.crypto) {
      host.crypto.randomUUID = fallback
    } else {
      host.crypto = { randomUUID: fallback }
    }
  } catch {
    // A frozen or getter-only `crypto` cannot take the polyfill; the store's fallback
    // applies.
    return 'missing'
  }
  return typeof host.crypto?.randomUUID === 'function' ? 'polyfill' : 'missing'
}
