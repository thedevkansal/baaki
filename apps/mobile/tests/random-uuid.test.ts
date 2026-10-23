import { describe, expect, it } from 'vitest'

import { installRandomUUID, type CryptoHost } from '@/lib/random-uuid'

const fallback = () => '00000000-0000-4000-8000-000000000000'

describe('installRandomUUID', () => {
  it('leaves a native randomUUID alone', () => {
    const native = () => 'native'
    const host: CryptoHost = { crypto: { randomUUID: native } }
    expect(installRandomUUID(host, fallback)).toBe('native')
    expect(host.crypto?.randomUUID).toBe(native)
  })

  it('adds randomUUID to an existing crypto object', () => {
    const host: CryptoHost = { crypto: {} }
    expect(installRandomUUID(host, fallback)).toBe('polyfill')
    expect(host.crypto?.randomUUID?.()).toBe(fallback())
  })

  it('creates crypto when the engine has none', () => {
    const host: CryptoHost = {}
    expect(installRandomUUID(host, fallback)).toBe('polyfill')
    expect(host.crypto?.randomUUID).toBe(fallback)
  })

  it('reports missing when crypto cannot be changed', () => {
    const host = Object.freeze({ crypto: Object.freeze({}) }) as CryptoHost
    expect(installRandomUUID(host, fallback)).toBe('missing')
  })
})
