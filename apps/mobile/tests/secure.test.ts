/// <reference types="node" />
// Node types for node:crypto only: the app's tsconfig keeps them out of app code.
import { randomBytes } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// secure.ts binds the real native modules at import; the tests drive `createSecrets`
// instead.
vi.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK: 0,
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}))
vi.mock('expo-crypto', () => ({ getRandomBytesAsync: vi.fn() }))

const { CHUNK, DEVICE_KEY, SESSION_KEY, createSecrets } = await import('@/lib/secure')

/** An in-memory secure store that records every key written. */
function memoryStore() {
  const values = new Map<string, string>()
  return {
    values,
    getItemAsync: vi.fn(async (key: string) => values.get(key) ?? null),
    setItemAsync: vi.fn(async (key: string, value: string) => {
      values.set(key, value)
    }),
    deleteItemAsync: vi.fn(async (key: string) => {
      values.delete(key)
    }),
  }
}

const nodeBytes = vi.fn(async (n: number) => new Uint8Array(randomBytes(n)))

describe('getDeviceSecret', () => {
  let store: ReturnType<typeof memoryStore>
  beforeEach(() => {
    store = memoryStore()
    nodeBytes.mockClear()
  })

  it('creates a 43-character base64url secret from 32 bytes and keeps it', async () => {
    const { getDeviceSecret } = createSecrets(store, nodeBytes)
    const secret = await getDeviceSecret()
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(nodeBytes).toHaveBeenCalledWith(32)
    expect(store.values.get(DEVICE_KEY)).toBe(secret)
  })

  it('returns the stored secret on later calls and after a restart', async () => {
    const first = await createSecrets(store, nodeBytes).getDeviceSecret()
    const again = await createSecrets(store, nodeBytes).getDeviceSecret()
    expect(again).toBe(first)
    expect(nodeBytes).toHaveBeenCalledTimes(1)
  })

  it('generates once when called concurrently', async () => {
    const { getDeviceSecret } = createSecrets(store, nodeBytes)
    const [a, b, c] = await Promise.all([
      getDeviceSecret(),
      getDeviceSecret(),
      getDeviceSecret(),
    ])
    expect(new Set([a, b, c]).size).toBe(1)
    expect(store.setItemAsync).toHaveBeenCalledTimes(1)
  })

  it('replaces a stored value that is not the expected shape', async () => {
    store.values.set(DEVICE_KEY, 'not-a-secret')
    const secret = await createSecrets(store, nodeBytes).getDeviceSecret()
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(store.values.get(DEVICE_KEY)).toBe(secret)
  })

  it('tries again after a failure instead of caching it', async () => {
    const flaky = vi
      .fn<(n: number) => Promise<Uint8Array>>()
      .mockRejectedValueOnce(new Error('keystore busy'))
      .mockImplementation(nodeBytes)
    const { getDeviceSecret } = createSecrets(store, flaky)
    await expect(getDeviceSecret()).rejects.toThrow('keystore busy')
    await expect(getDeviceSecret()).resolves.toMatch(/^[A-Za-z0-9_-]{43}$/)
  })
})

describe('session', () => {
  let store: ReturnType<typeof memoryStore>
  beforeEach(() => {
    store = memoryStore()
  })

  const session = { access_token: 'a.b.c', refresh_token: 'r1', expires_at: 1790000000 }

  it('is null when nothing is stored', async () => {
    expect(await createSecrets(store, nodeBytes).getSession()).toBeNull()
  })

  it('keeps only the tokens and expiry of a full session', async () => {
    const s = createSecrets(store, nodeBytes)
    await s.setSession({ ...session, user: { id: 'u1' }, token_type: 'bearer' } as never)
    expect(await s.getSession()).toEqual(session)
    expect(JSON.parse(store.values.get(SESSION_KEY)!)).toEqual(session)
  })

  it('splits a session too large for one key and reads it back', async () => {
    const s = createSecrets(store, nodeBytes)
    const big = { ...session, access_token: 'x'.repeat(CHUNK * 2 + 10) }
    await s.setSession(big)
    expect(store.values.get(SESSION_KEY)).toBe('chunks:3')
    for (const [key, value] of store.values) {
      if (key !== SESSION_KEY) expect(value.length).toBeLessThanOrEqual(CHUNK)
    }
    expect(await s.getSession()).toEqual(big)
  })

  it('deletes leftover parts when a smaller session replaces a larger one', async () => {
    const s = createSecrets(store, nodeBytes)
    await s.setSession({ ...session, access_token: 'x'.repeat(CHUNK * 3) })
    await s.setSession(session)
    expect([...store.values.keys()]).toEqual([SESSION_KEY])
    expect(await s.getSession()).toEqual(session)
  })

  it('clears every key it wrote', async () => {
    const s = createSecrets(store, nodeBytes)
    await s.setSession({ ...session, access_token: 'x'.repeat(CHUNK * 2) })
    await s.clearSession()
    expect(store.values.size).toBe(0)
    expect(await s.getSession()).toBeNull()
  })

  it('treats an unreadable value as signed out', async () => {
    store.values.set(SESSION_KEY, '{oops')
    expect(await createSecrets(store, nodeBytes).getSession()).toBeNull()
    store.values.set(SESSION_KEY, '{"access_token":1}')
    expect(await createSecrets(store, nodeBytes).getSession()).toBeNull()
  })

  it('treats a missing part as signed out', async () => {
    const s = createSecrets(store, nodeBytes)
    await s.setSession({ ...session, access_token: 'x'.repeat(CHUNK * 2) })
    store.values.delete(`${SESSION_KEY}.1`)
    expect(await s.getSession()).toBeNull()
  })
})
