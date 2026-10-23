import { describe, expect, it } from 'vitest'
import type { AppState, Group } from '@baaki/core/store/types'
import { canJoin, localCopyOf, vpaProblem } from '@/lib/settle/join'

describe('vpaProblem', () => {
  it('says nothing until something is typed, or when it is valid', () => {
    expect(vpaProblem('')).toBeNull()
    expect(vpaProblem('   ')).toBeNull()
    expect(vpaProblem(' rahul@okhdfcbank ')).toBeNull()
  })

  it('gives an example when it is wrong', () => {
    expect(vpaProblem('rahul')).toBe(
      'That does not look like a UPI ID. Example: rahul@okhdfcbank',
    )
  })
})

describe('canJoin', () => {
  it('needs a name and a valid UPI ID', () => {
    expect(canJoin({ name: 'Rahul', vpa: 'rahul@okhdfcbank' })).toBe(true)
    expect(canJoin({ name: '  ', vpa: 'rahul@okhdfcbank' })).toBe(false)
    expect(canJoin({ name: 'Rahul', vpa: '' })).toBe(false)
    expect(canJoin({ name: 'Rahul', vpa: 'rahul@' })).toBe(false)
  })
})

describe('localCopyOf', () => {
  const group = (patch: Partial<Group>): Group => ({
    id: 'g1',
    name: 'Goa Trip',
    currency: 'INR',
    memberIds: [],
    createdAt: '2026-10-01',
    simplify: true,
    shared: {},
    meId: 'p_me',
    ...patch,
  })
  const state = (groups: Group[]): Pick<AppState, 'groups' | 'people' | 'meId'> => ({
    meId: 'device',
    people: [
      { id: 'p_me', name: 'Rahul' },
      { id: 'device', name: 'Rahul' },
      { id: 'p_other', name: 'Asha' },
    ],
    groups,
  })
  const preview = { groupName: 'Goa Trip', alreadyIn: 'Rahul' }

  it('finds the one shared group of that name where this device has that name', () => {
    expect(localCopyOf(state([group({})]), preview)).toBe('g1')
    // Falls back to the device's own person for groups made here.
    expect(localCopyOf(state([group({ meId: undefined })]), preview)).toBe('g1')
  })

  it('does not guess', () => {
    expect(localCopyOf(state([group({}), group({ id: 'g2' })]), preview)).toBeNull()
    expect(localCopyOf(state([group({ shared: undefined })]), preview)).toBeNull()
    expect(localCopyOf(state([group({ meId: 'p_other' })]), preview)).toBeNull()
    expect(localCopyOf(state([group({ name: 'Flat' })]), preview)).toBeNull()
    expect(localCopyOf(state([group({})]), { groupName: 'Goa Trip' })).toBeNull()
  })
})
