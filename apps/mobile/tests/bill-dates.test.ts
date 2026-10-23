import { describe, expect, it } from 'vitest'
import { isIsoDate, localToday, shiftDay } from '@/lib/bill/dates'

describe('localToday', () => {
  it('is the phone’s calendar day, not the UTC one', () => {
    // 2 a.m. local on 1 March: in any timezone east of UTC, toISOString says February.
    expect(localToday(new Date(2026, 2, 1, 2, 0))).toBe('2026-03-01')
    expect(localToday(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31')
  })
})

describe('isIsoDate', () => {
  it('accepts real days', () => {
    expect(isIsoDate('2026-10-23')).toBe(true)
    expect(isIsoDate('2028-02-29')).toBe(true)
  })

  it('refuses days that do not exist and anything not YYYY-MM-DD', () => {
    expect(isIsoDate('2026-02-29')).toBe(false)
    expect(isIsoDate('2026-02-30')).toBe(false)
    expect(isIsoDate('2026-13-01')).toBe(false)
    expect(isIsoDate('2026-00-10')).toBe(false)
    expect(isIsoDate('2026-1-5')).toBe(false)
    expect(isIsoDate('23/10/2026')).toBe(false)
    expect(isIsoDate('')).toBe(false)
  })
})

describe('shiftDay', () => {
  it('steps across months and years', () => {
    expect(shiftDay('2026-10-23', -1)).toBe('2026-10-22')
    expect(shiftDay('2026-03-01', -1)).toBe('2026-02-28')
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01')
    expect(shiftDay('2028-02-28', 1)).toBe('2028-02-29')
  })

  it('leaves an unreadable date as it is', () => {
    expect(shiftDay('soon', 1)).toBe('soon')
  })
})
