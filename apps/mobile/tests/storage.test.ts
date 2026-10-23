import { beforeEach, describe, expect, it, vi } from 'vitest'

/** An in-memory stand-in for one MMKV instance, with MMKV's `undefined` for "no value". */
function fakeMMKV() {
  const values = new Map<string, string>()
  return {
    values,
    getString: vi.fn((key: string) => values.get(key)),
    set: vi.fn((key: string, value: string) => {
      values.set(key, value)
    }),
    remove: vi.fn((key: string) => values.delete(key)),
  }
}

const opened = vi.hoisted(() => ({ ids: [] as string[] }))
const instance = vi.hoisted(() => ({ current: undefined as unknown }))

vi.mock('react-native-mmkv', () => ({
  createMMKV: vi.fn((config?: { id?: string }) => {
    opened.ids.push(config?.id ?? 'default')
    return instance.current
  }),
}))

const { mmkvStorage, storageOver } = await import('@/lib/storage')

describe('storageOver', () => {
  let kv: ReturnType<typeof fakeMMKV>
  beforeEach(() => {
    kv = fakeMMKV()
  })

  it('returns null, not undefined, for a missing key', () => {
    expect(storageOver(kv).getItem('nothing')).toBeNull()
  })

  it('round-trips a value', () => {
    const storage = storageOver(kv)
    storage.setItem('baaki-state-v1', '{"groups":[]}')
    expect(storage.getItem('baaki-state-v1')).toBe('{"groups":[]}')
    expect(kv.set).toHaveBeenCalledWith('baaki-state-v1', '{"groups":[]}')
  })

  it('removes a value', () => {
    const storage = storageOver(kv)
    storage.setItem('baaki-outbox-v1', '[]')
    storage.removeItem('baaki-outbox-v1')
    expect(storage.getItem('baaki-outbox-v1')).toBeNull()
    expect(kv.remove).toHaveBeenCalledWith('baaki-outbox-v1')
  })

  it('keeps an empty string as a value', () => {
    const storage = storageOver(kv)
    storage.setItem('k', '')
    expect(storage.getItem('k')).toBe('')
  })
})

describe('mmkvStorage', () => {
  it('opens one MMKV instance with id baaki and reuses it', () => {
    instance.current = fakeMMKV()
    const a = mmkvStorage()
    const b = mmkvStorage()
    expect(a).toBe(b)
    expect(opened.ids).toEqual(['baaki'])
    a.setItem('x', '1')
    expect(b.getItem('x')).toBe('1')
  })
})
