import { describe, expect, it } from 'vitest'

import {
  bigintChecks,
  cryptoChecks,
  intlChecks,
  runHermesChecks,
  type CheckResult,
} from '@/lib/hermes-checks'

const failures = (results: CheckResult[]) => results.filter((r) => !r.ok)

describe('hermes checks on Node', () => {
  it('all pass on V8, which proves the expected values are right', () => {
    const results = runHermesChecks({ randomUUIDSource: 'native' })
    expect(failures(results)).toEqual([])
    expect(results.length).toBeGreaterThanOrEqual(11)
  })

  it('every result names itself and says what it saw', () => {
    for (const r of runHermesChecks()) {
      expect(r.name).not.toBe('')
      expect(r.detail).not.toBe('')
    }
  })

  it('bigint checks cover parsing a large string', () => {
    const parse = bigintChecks().find((r) => r.name === 'BigInt from string')
    expect(parse).toEqual({
      name: 'BigInt from string',
      ok: true,
      detail: '123456789012345678',
    })
  })
})

describe('intl checks catch an engine that goes through a double', () => {
  it('fails the exact-string check when the string is coerced to a number', () => {
    const viaDouble = new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
    const results = intlChecks({ formatRupees: (s) => viaDouble.format(Number(s)) })
    const failed = failures(results).map((r) => r.name)
    expect(failed).toEqual(['Intl formats an exact decimal string'])
    expect(failures(results)[0].detail).toContain('568.00')
  })

  it('fails the grouping check without en-IN data', () => {
    const western = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
    const results = intlChecks({ formatRupees: (s) => western.format(s as `${number}`) })
    expect(failures(results).map((r) => r.name)).toContain('Intl en-IN groups in lakhs')
  })

  it('reports a throwing formatter as a failure instead of throwing', () => {
    const results = intlChecks({
      formatRupees: () => {
        throw new RangeError('unsupported')
      },
    })
    expect(failures(results)).toHaveLength(results.length)
    expect(results[0].detail).toBe('threw RangeError: unsupported')
  })
})

describe('crypto check', () => {
  it('fails when randomUUID is missing', () => {
    const [result] = cryptoChecks({ crypto: undefined })
    expect(result.ok).toBe(false)
    expect(result.detail).toBe('crypto.randomUUID is missing')
  })

  it('fails on something that is not a v4 UUID', () => {
    const [result] = cryptoChecks({ crypto: { randomUUID: () => 'not-a-uuid' } })
    expect(result.ok).toBe(false)
  })

  it('says where a working randomUUID came from', () => {
    const [result] = cryptoChecks({
      crypto: { randomUUID: () => globalThis.crypto.randomUUID() },
      randomUUIDSource: 'polyfill',
    })
    expect(result.ok).toBe(true)
    expect(result.detail).toMatch(/\(polyfill\)$/)
  })
})
