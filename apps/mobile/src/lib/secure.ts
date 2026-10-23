import { getRandomBytesAsync } from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'

import { base64url } from './base64url'

/**
 * Secrets the app keeps in the platform keystore (Android Keystore, iOS Keychain) through
 * expo-secure-store: the device secret and the Supabase session. Everything else lives in
 * MMKV (`storage.ts`).
 */

/** The subset of expo-secure-store used here, so tests can pass an in-memory one. */
export interface SecretStore {
  getItemAsync(key: string): Promise<string | null>
  setItemAsync(key: string, value: string): Promise<void>
  deleteItemAsync(key: string): Promise<void>
}

export const DEVICE_KEY = 'baaki.device'
export const SESSION_KEY = 'baaki.session'

/** What the server accepts in `X-Baaki-Device`: 32 random bytes, base64url, no padding. */
export const DEVICE_SECRET = /^[A-Za-z0-9_-]{43}$/

/**
 * The part of a Supabase session the app keeps. The full session also carries the user
 * object (metadata, identities), which can push it past SecureStore's ~2 KB guideline and
 * is fetched again anyway; the tokens are enough to restore it with `auth.setSession`.
 */
export interface StoredSession {
  access_token: string
  refresh_token: string
  /** Seconds since the epoch, as Supabase reports it. */
  expires_at?: number
}

/**
 * Values longer than this are split across several keys. SecureStore's guideline is 2048
 * bytes; tokens are ASCII, so characters and bytes agree, and the margin covers the marker.
 */
export const CHUNK = 1800

/** Prefix of a head value that says "the real value is in N numbered parts". */
const CHUNKED = 'chunks:'

/**
 * Build the secret functions over a store and a byte source. The app uses `secrets` below;
 * the factory is what the tests drive.
 */
export function createSecrets(
  store: SecretStore,
  randomBytes: (count: number) => Promise<Uint8Array>,
) {
  /** Parts written for `key` last time, so a shorter value can delete the leftovers. */
  async function partCount(key: string): Promise<number> {
    const head = await store.getItemAsync(key)
    if (!head?.startsWith(CHUNKED)) return 0
    const n = Number(head.slice(CHUNKED.length))
    return Number.isInteger(n) && n > 0 ? n : 0
  }

  async function writeLarge(key: string, value: string): Promise<void> {
    const before = await partCount(key)
    let written = 0
    if (value.length <= CHUNK && !value.startsWith(CHUNKED)) {
      await store.setItemAsync(key, value)
    } else {
      const parts: string[] = []
      for (let i = 0; i < value.length; i += CHUNK) parts.push(value.slice(i, i + CHUNK))
      // Parts first, head last, so the head never points at parts that are not written yet.
      for (let i = 0; i < parts.length; i++)
        await store.setItemAsync(`${key}.${i}`, parts[i])
      await store.setItemAsync(key, `${CHUNKED}${parts.length}`)
      written = parts.length
    }
    for (let i = written; i < before; i++) await store.deleteItemAsync(`${key}.${i}`)
  }

  async function readLarge(key: string): Promise<string | null> {
    const head = await store.getItemAsync(key)
    if (head === null || !head.startsWith(CHUNKED)) return head
    const n = await partCount(key)
    let value = ''
    for (let i = 0; i < n; i++) {
      const part = await store.getItemAsync(`${key}.${i}`)
      if (part === null) return null
      value += part
    }
    return value
  }

  async function removeLarge(key: string): Promise<void> {
    const n = await partCount(key)
    await store.deleteItemAsync(key)
    for (let i = 0; i < n; i++) await store.deleteItemAsync(`${key}.${i}`)
  }

  let pendingDevice: Promise<string> | undefined

  /**
   * This install's device secret, created on first call. It plays the part of the web's
   * `baaki-device` cookie, so losing it loses the seats it held: it is generated once and
   * only replaced if what is stored is not the expected shape. Concurrent first calls share
   * one generation instead of racing to write two secrets.
   */
  function getDeviceSecret(): Promise<string> {
    pendingDevice ??= (async () => {
      const stored = await store.getItemAsync(DEVICE_KEY)
      if (stored !== null && DEVICE_SECRET.test(stored)) return stored
      const fresh = base64url(await randomBytes(32))
      await store.setItemAsync(DEVICE_KEY, fresh)
      return fresh
    })().catch((error: unknown) => {
      pendingDevice = undefined
      throw error
    })
    return pendingDevice
  }

  /** The stored session, or null when signed out or when what is stored is unreadable. */
  async function getSession(): Promise<StoredSession | null> {
    const raw = await readLarge(SESSION_KEY)
    if (raw === null) return null
    try {
      const parsed: unknown = JSON.parse(raw)
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        typeof (parsed as StoredSession).access_token === 'string' &&
        typeof (parsed as StoredSession).refresh_token === 'string'
      ) {
        return parsed as StoredSession
      }
    } catch {
      // Unreadable is the same as signed out; the next sign-in overwrites it.
    }
    return null
  }

  /** Keep a session's tokens. Accepts a full Supabase session and drops everything else. */
  async function setSession(session: StoredSession): Promise<void> {
    const kept: StoredSession = {
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      ...(session.expires_at === undefined ? {} : { expires_at: session.expires_at }),
    }
    await writeLarge(SESSION_KEY, JSON.stringify(kept))
  }

  async function clearSession(): Promise<void> {
    await removeLarge(SESSION_KEY)
  }

  return { getDeviceSecret, getSession, setSession, clearSession }
}

/**
 * `AFTER_FIRST_UNLOCK` (iOS only) so a background sync can read the device secret while the
 * phone is locked. Android's keystore has no equivalent setting.
 */
const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
}

const secrets = createSecrets(
  {
    getItemAsync: (key) => SecureStore.getItemAsync(key, options),
    setItemAsync: (key, value) => SecureStore.setItemAsync(key, value, options),
    deleteItemAsync: (key) => SecureStore.deleteItemAsync(key, options),
  },
  getRandomBytesAsync,
)

export const { getDeviceSecret, getSession, setSession, clearSession } = secrets
