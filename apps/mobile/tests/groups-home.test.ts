import { describe, expect, it } from 'vitest'
import { money } from '@baaki/core/money'

import {
  groupMeta,
  isUnnamed,
  overallPhrase,
  overallPositions,
  rowPhrase,
} from '@/lib/groups/home'

const inr = (minor: bigint) => ({ yourNet: money(minor, 'INR') })
const usd = (minor: bigint) => ({ yourNet: money(minor, 'USD') })

describe('the overall position', () => {
  it('adds every group in one currency into one total', () => {
    const { square, totals } = overallPositions([inr(5000n), inr(-2000n), inr(0n)])
    expect(square).toBe(false)
    expect(totals).toEqual([money(3000n, 'INR')])
  })

  it('keeps currencies apart instead of adding dollars to rupees', () => {
    const { totals } = overallPositions([inr(5000n), usd(-700n), inr(1000n)])
    expect(totals).toEqual([money(6000n, 'INR'), money(-700n, 'USD')])
  })

  it('leaves out a currency that is settled while another is not', () => {
    const { totals } = overallPositions([inr(500n), inr(-500n), usd(-700n)])
    expect(totals).toEqual([money(-700n, 'USD')])
  })

  it('is square with one zero to show when nothing is owed anywhere', () => {
    expect(overallPositions([usd(0n), inr(100n), inr(-100n)])).toEqual({
      square: true,
      totals: [money(0n, 'USD')],
    })
  })

  it('is square with nothing to show when there are no groups', () => {
    expect(overallPositions([])).toEqual({ square: true, totals: [] })
  })
})

describe('wording', () => {
  it('says which way the overall total runs', () => {
    expect(overallPhrase(money(1n, 'INR'))).toBe('owed to you, across every group')
    expect(overallPhrase(money(-1n, 'INR'))).toBe('you owe, across every group')
    expect(overallPhrase(money(0n, 'INR'))).toBe('everything is square')
  })

  it('labels a group row by its sign', () => {
    expect(rowPhrase(money(1n, 'INR'))).toBe('you get')
    expect(rowPhrase(money(-1n, 'INR'))).toBe('you owe')
    expect(rowPhrase(money(0n, 'INR'))).toBe('settled')
  })

  it('pluralises people and expenses', () => {
    expect(groupMeta(1, 1)).toBe('1 person · 1 expense')
    expect(groupMeta(4, 0)).toBe('4 people · 0 expenses')
  })
})

describe('an unnamed device', () => {
  it('counts no name, an empty name and the old "You" placeholder as unset', () => {
    expect(isUnnamed(undefined)).toBe(true)
    expect(isUnnamed({ name: '' })).toBe(true)
    expect(isUnnamed({ name: 'You' })).toBe(true)
    expect(isUnnamed({ name: 'Dev' })).toBe(false)
  })
})
