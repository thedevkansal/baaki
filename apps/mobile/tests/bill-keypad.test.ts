import { describe, expect, it } from 'vitest'
import { evaluateAmount } from '@baaki/core/split'
import {
  KEYPAD_ROWS,
  KEY_LABELS,
  MAX_EXPRESSION_LENGTH,
  displayExpression,
  pressKey,
  type Key,
} from '@/lib/bill/keypad'

/** Press a run of keys from an empty field, the way a thumb would. */
function type(keys: Key[], currency = 'INR', from = ''): string {
  return keys.reduce((expression, key) => pressKey(expression, key, currency), from)
}

const chars = (text: string) => [...text] as Key[]

describe('pressKey', () => {
  it('builds the site’s example and the calculator reads it', () => {
    const expression = type(chars('450+120*2'))
    expect(expression).toBe('450+120*2')
    expect(evaluateAmount(expression, 'INR')?.minor).toBe(69000n)
  })

  it('refuses an operator with nothing before it, the amount can never be negative', () => {
    expect(type(['+'])).toBe('')
    expect(type(['-'])).toBe('')
    expect(type(['*', '5'])).toBe('5')
  })

  it('replaces one operator with the next, like a pocket calculator', () => {
    expect(type(chars('5+-*'))).toBe('5*')
    expect(type(chars('5/+3'))).toBe('5+3')
  })

  it('allows one decimal point per number, and starts a bare point with 0', () => {
    expect(type(chars('1.2.3'))).toBe('1.23')
    expect(type(chars('.5'))).toBe('0.5')
    expect(type(chars('2+.5'))).toBe('2+0.5')
    expect(type(chars('1.5+2.5'))).toBe('1.5+2.5')
  })

  it('swaps a dangling point for the operator that follows it', () => {
    expect(type(chars('3.+4'))).toBe('3+4')
  })

  it('opens brackets only where a number could start, and closes only what is open', () => {
    expect(type(chars('2('))).toBe('2')
    expect(type(chars(')'))).toBe('')
    expect(type(chars('(2+'))).toBe('(2+')
    expect(type(chars('(2+)'))).toBe('(2+')
    expect(type(chars('(2+3))'))).toBe('(2+3)')
    expect(type(chars('(2+3)4'))).toBe('(2+3)')
    expect(type(chars('(2+3)*4'))).toBe('(2+3)*4')
    expect(evaluateAmount(type(chars('(2+3)*4')), 'INR')?.minor).toBe(2000n)
  })

  it('lets a bracket start with a minus sign, and keeps that sign from being swapped', () => {
    expect(type(chars('10+(-2)'))).toBe('10+(-2)')
    expect(type(chars('(+'))).toBe('(')
    expect(type(chars('(-+'))).toBe('(-')
    expect(evaluateAmount('10+(-2)', 'INR')?.minor).toBe(800n)
  })

  it('deletes one character, and clears everything', () => {
    expect(type(['1', '2', 'back'])).toBe('1')
    expect(type(['back'])).toBe('')
    expect(type(['1', '+', '2', 'clear'])).toBe('')
  })

  it('collapses the expression into its value on =, rounded to the currency', () => {
    expect(type([...chars('450+120*2'), '='])).toBe('690.00')
    expect(type([...chars('10/3'), '='])).toBe('3.33')
    expect(type([...chars('1000/3'), '='], 'JPY')).toBe('333')
  })

  it('leaves an unfinished expression alone on =', () => {
    expect(type([...chars('450+'), '='])).toBe('450+')
    expect(type(['='])).toBe('')
  })

  it('stops growing at the length limit', () => {
    const long = type(Array.from({ length: MAX_EXPRESSION_LENGTH + 10 }, () => '9' as Key))
    expect(long).toHaveLength(MAX_EXPRESSION_LENGTH)
    expect(pressKey(long, 'back', 'INR')).toHaveLength(MAX_EXPRESSION_LENGTH - 1)
  })

  it('carries on from an amount reopened from a saved bill', () => {
    expect(type(chars('+50'), 'INR', '450.00')).toBe('450.00+50')
    expect(evaluateAmount('450.00+50', 'INR')?.minor).toBe(50000n)
  })
})

describe('keypad layout', () => {
  it('has every key it labels, each exactly once', () => {
    const flat = KEYPAD_ROWS.flat()
    expect(new Set(flat).size).toBe(flat.length)
    expect(new Set(flat)).toEqual(new Set(Object.keys(KEY_LABELS)))
  })

  it('shows real operator signs while the expression keeps ASCII', () => {
    expect(displayExpression('10-2*3/4+1')).toBe('10−2×3÷4+1')
  })
})
