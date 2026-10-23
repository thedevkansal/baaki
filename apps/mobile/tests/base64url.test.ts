/// <reference types="node" />
// Node types for Buffer only: the app's tsconfig keeps them out of app code (TS 6 loads none
// by default).
import { assert, property, uint8Array } from 'fast-check'
import { describe, expect, it } from 'vitest'

import { base64url } from '@/lib/base64url'

describe('base64url', () => {
  it('turns 32 bytes into exactly 43 url-safe characters', () => {
    assert(
      property(uint8Array({ minLength: 32, maxLength: 32 }), (bytes) => {
        expect(base64url(bytes)).toMatch(/^[A-Za-z0-9_-]{43}$/)
      }),
    )
  })

  it("agrees with Node's encoder for every length", () => {
    assert(
      property(uint8Array({ maxLength: 70 }), (bytes) => {
        expect(base64url(bytes)).toBe(Buffer.from(bytes).toString('base64url'))
      }),
    )
  })

  it('uses - and _ where base64 has + and /', () => {
    expect(base64url(new Uint8Array([0xfb, 0xff, 0xbf]))).toBe('-_-_')
    expect(base64url(new Uint8Array([]))).toBe('')
    expect(base64url(new Uint8Array([0]))).toBe('AA')
  })
})
