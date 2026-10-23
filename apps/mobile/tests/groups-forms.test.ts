import { describe, expect, it } from 'vitest'
import { parseSplitwiseCsv } from '@baaki/core/import-splitwise'
import { money } from '@baaki/core/money'

import { billCount, groupNameFromFile, guessMe, importTotal } from '@/lib/groups/import'
import { addNames, currencyLabel, NAME_MAX } from '@/lib/groups/new-group'
import { profileForm } from '@/lib/groups/profile'

describe('adding people to a new group', () => {
  it('adds one name, trimmed', () => {
    expect(addNames([], '  Priya ')).toEqual(['Priya'])
  })

  it('takes a comma-separated list as several names', () => {
    expect(addNames(['Priya'], 'Rahul, Aman,, ')).toEqual(['Priya', 'Rahul', 'Aman'])
  })

  it('skips a name already on the list, ignoring case', () => {
    expect(addNames(['Priya'], 'priya, Rahul, RAHUL')).toEqual(['Priya', 'Rahul'])
  })

  it('adds nothing for blank input', () => {
    expect(addNames(['Priya'], '  , ')).toEqual(['Priya'])
  })

  it('cuts a name to the length the site accepts', () => {
    const [name] = addNames([], 'x'.repeat(200))
    expect(name).toHaveLength(NAME_MAX)
  })

  it('spells out rupees and leaves other codes alone', () => {
    expect(currencyLabel('INR')).toBe('INR, Indian rupee')
    expect(currencyLabel('USD')).toBe('USD')
  })
})

describe('importing from Splitwise', () => {
  const EXPORT = [
    'Date,Description,Category,Cost,Currency,Alice,Bob',
    '2026-08-01,Dinner,Food,900.00,INR,450.00,-450.00',
    '2026-08-02,Cab,Transportation,300.50,INR,-150.25,150.25',
    'Total balance,,,0.00,INR,299.75,-299.75',
  ].join('\n')

  it('names the group after the file', () => {
    expect(groupNameFromFile('goa_trip-2024.csv')).toBe('goa trip 2024')
    expect(groupNameFromFile('Flat.CSV')).toBe('Flat')
    expect(groupNameFromFile(undefined)).toBe('')
  })

  it('picks the person whose name matches, ignoring case and spaces', () => {
    expect(guessMe(['Alice', 'Bob'], ' bob ')).toBe('Bob')
  })

  it('falls back to the first person when nobody matches', () => {
    expect(guessMe(['Alice', 'Bob'], 'Dev')).toBe('Alice')
    expect(guessMe([], 'Dev')).toBe('')
  })

  it('adds up every bill exactly, in minor units', () => {
    expect(importTotal(parseSplitwiseCsv(EXPORT))).toEqual(money(120050n, 'INR'))
  })

  it('counts bills', () => {
    expect(billCount(1)).toBe('1 bill')
    expect(billCount(2)).toBe('2 bills')
  })
})

describe('the profile form', () => {
  it('shows what is stored until something is typed', () => {
    const form = profileForm(
      { name: 'Dev', vpa: 'dev@okhdfcbank' },
      { name: null, vpa: null },
    )
    expect(form).toMatchObject({ name: 'Dev', vpa: 'dev@okhdfcbank', dirty: false })
    expect(form.canSave).toBe(false)
  })

  it('shows an unset name as empty rather than as "You"', () => {
    expect(profileForm({ name: 'You' }, { name: null, vpa: null }).name).toBe('')
  })

  it('can save a changed name with no UPI ID', () => {
    const form = profileForm({ name: '' }, { name: 'Dev', vpa: null })
    expect(form.canSave).toBe(true)
  })

  it('refuses a UPI ID that does not look like one', () => {
    const form = profileForm({ name: 'Dev' }, { name: null, vpa: 'dev@' })
    expect(form.vpaLooksWrong).toBe(true)
    expect(form.canSave).toBe(false)
  })

  it('refuses to save without a name', () => {
    const form = profileForm({ name: 'Dev' }, { name: '  ', vpa: 'dev@okhdfcbank' })
    expect(form.canSave).toBe(false)
  })

  it('counts clearing a stored UPI ID as a change', () => {
    const form = profileForm(
      { name: 'Dev', vpa: 'dev@okhdfcbank' },
      { name: null, vpa: '' },
    )
    expect(form).toMatchObject({ dirty: true, vpaLooksWrong: false, canSave: true })
  })

  it('does not count surrounding spaces as a change', () => {
    expect(profileForm({ name: 'Dev' }, { name: ' Dev ', vpa: null }).dirty).toBe(false)
  })
})
