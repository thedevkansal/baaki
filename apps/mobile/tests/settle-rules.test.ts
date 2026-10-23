import { describe, expect, it } from 'vitest'
import { money } from '@baaki/core/money'
import type { Transfer } from '@baaki/core/ledger/types'
import type { Settlement } from '@baaki/core/store/types'
import {
  canUndo,
  leftToPay,
  methodFor,
  owedTo,
  parseAmount,
  payeeVpa,
  settlementsAtHand,
} from '@/lib/settle/rules'

const settlement = (patch: Partial<Settlement>): Settlement => ({
  id: 's1',
  groupId: 'g1',
  fromId: 'me',
  toId: 'priya',
  minor: '50000',
  method: 'upi',
  status: 'proposed',
  createdAt: '2026-10-01T10:00:00.000Z',
  ...patch,
})

describe('payeeVpa', () => {
  it('lets a group only on this device type their UPI ID', () => {
    expect(payeeVpa({ shared: false, joined: false, vpa: undefined })).toEqual({
      kind: 'typable',
    })
    expect(payeeVpa({ shared: false, joined: false, vpa: 'priya@okaxis' })).toEqual({
      kind: 'typable',
    })
  })

  it('trusts a UPI ID in a shared group only when its owner has joined', () => {
    expect(payeeVpa({ shared: true, joined: true, vpa: ' priya@okaxis ' })).toEqual({
      kind: 'own',
      vpa: 'priya@okaxis',
    })
    expect(payeeVpa({ shared: true, joined: false, vpa: 'priya@okaxis' })).toEqual({
      kind: 'unverified',
      vpa: 'priya@okaxis',
    })
  })

  it('asks somebody who joined, and invites somebody who has not, when there is none', () => {
    expect(payeeVpa({ shared: true, joined: true, vpa: undefined })).toEqual({
      kind: 'ask',
    })
    expect(payeeVpa({ shared: true, joined: true, vpa: 'not a vpa' })).toEqual({
      kind: 'ask',
    })
    expect(payeeVpa({ shared: true, joined: false, vpa: '' })).toEqual({ kind: 'invite' })
  })
})

describe('canUndo', () => {
  const between = { fromId: 'a', toId: 'b' }
  it('offers undo to the two people in a payment and to admins', () => {
    expect(canUndo(between, { shared: true, myId: 'a', admin: false })).toBe(true)
    expect(canUndo(between, { shared: true, myId: 'b', admin: false })).toBe(true)
    expect(canUndo(between, { shared: true, myId: 'c', admin: true })).toBe(true)
  })

  it('offers nobody else undo in a shared group', () => {
    expect(canUndo(between, { shared: true, myId: 'c', admin: false })).toBe(false)
  })

  it('offers it to anybody in a group only on this device', () => {
    expect(canUndo(between, { shared: false, myId: 'c', admin: false })).toBe(true)
  })
})

describe('settlementsAtHand', () => {
  const all = [
    settlement({ id: 'mine', fromId: 'me', toId: 'priya' }),
    settlement({ id: 'theirs', fromId: 'priya', toId: 'me' }),
    settlement({ id: 'rahul', fromId: 'rahul', toId: 'me' }),
    settlement({ id: 'others', fromId: 'rahul', toId: 'priya' }),
    settlement({ id: 'no', status: 'disputed', fromId: 'me', toId: 'priya' }),
    settlement({ id: 'their-no', status: 'disputed', fromId: 'priya', toId: 'me' }),
    settlement({
      id: 'old',
      status: 'confirmed',
      createdAt: '2026-09-01T00:00:00.000Z',
    }),
    settlement({
      id: 'new',
      status: 'confirmed',
      fromId: 'priya',
      toId: 'me',
      createdAt: '2026-10-02T00:00:00.000Z',
    }),
  ]

  it('keeps to the two of you when there is a person', () => {
    const at = settlementsAtHand(all, 'me', 'priya')
    expect(at.waitingForYou.map((s) => s.id)).toEqual(['theirs'])
    expect(at.yourProposals.map((s) => s.id)).toEqual(['mine'])
    expect(at.turnedDown.map((s) => s.id)).toEqual(['no'])
    expect(at.settled.map((s) => s.id)).toEqual(['new', 'old'])
  })

  it('shows everything waiting on you when there is not', () => {
    const at = settlementsAtHand(all, 'me')
    expect(at.waitingForYou.map((s) => s.id).sort()).toEqual(['rahul', 'theirs'])
    expect(at.settled).toEqual([])
  })

  it('never offers you somebody else’s payment to answer', () => {
    const at = settlementsAtHand(all, 'me')
    const ids = [...at.waitingForYou, ...at.yourProposals, ...at.turnedDown].map(
      (s) => s.id,
    )
    expect(ids).not.toContain('others')
    expect(ids).not.toContain('their-no')
  })
})

describe('owedTo', () => {
  const inr = (minor: bigint) => money(minor, 'INR')
  const transfers: Transfer[] = [
    { from: 'user:me', to: 'user:priya', amount: inr(120000n) },
    { from: 'user:rahul', to: 'user:me', amount: inr(5000n) },
  ]

  it('prefers the simplified transfer', () => {
    const yourSplit = [{ person: { id: 'priya' }, amount: inr(-90000n) }]
    expect(owedTo({ transfers, yourSplit, myId: 'me', withId: 'priya' })).toEqual(
      inr(120000n),
    )
  })

  it('falls back to your direct debt when simplification routes it elsewhere', () => {
    const yourSplit = [{ person: { id: 'asha' }, amount: inr(-30000n) }]
    expect(owedTo({ transfers, yourSplit, myId: 'me', withId: 'asha' })).toEqual(
      inr(30000n),
    )
  })

  it('is null when they owe you, or nothing is owed', () => {
    const yourSplit = [{ person: { id: 'rahul' }, amount: inr(5000n) }]
    expect(owedTo({ transfers, yourSplit, myId: 'me', withId: 'rahul' })).toBeNull()
    expect(owedTo({ transfers, yourSplit: [], myId: 'me', withId: 'nobody' })).toBeNull()
  })
})

describe('leftToPay', () => {
  it('takes off what you have already recorded, and never goes below zero', () => {
    const owed = money(100000n, 'INR')
    expect(leftToPay(owed, [])).toEqual(owed)
    expect(leftToPay(owed, [{ minor: '40000' }])).toEqual(money(60000n, 'INR'))
    expect(leftToPay(owed, [{ minor: '40000' }, { minor: '90000' }])).toEqual(
      money(0n, 'INR'),
    )
  })
})

describe('parseAmount', () => {
  it('reads exact minor units, past what a float can hold', () => {
    expect(parseAmount('1,234.50', 'INR')).toEqual({
      ok: true,
      amount: money(123450n, 'INR'),
    })
    expect(parseAmount('90071992547409.93', 'INR')).toEqual({
      ok: true,
      amount: money(9007199254740993n, 'INR'),
    })
    expect(parseAmount('500', 'JPY')).toEqual({ ok: true, amount: money(500n, 'JPY') })
  })

  it('says what is wrong in words', () => {
    expect(parseAmount('  ', 'INR')).toEqual({ ok: false, message: 'Enter an amount.' })
    expect(parseAmount('abc', 'INR')).toEqual({
      ok: false,
      message: 'That is not an amount.',
    })
    expect(parseAmount('0', 'INR')).toEqual({
      ok: false,
      message: 'The amount has to be more than zero.',
    })
    expect(parseAmount('-5', 'INR')).toEqual({
      ok: false,
      message: 'The amount has to be more than zero.',
    })
    expect(parseAmount('1.234', 'INR')).toEqual({
      ok: false,
      message: 'INR has at most 2 decimal places.',
    })
    expect(parseAmount('1.5', 'JPY')).toEqual({
      ok: false,
      message: 'JPY has no decimal places.',
    })
  })
})

describe('methodFor', () => {
  it('records UPI only when a UPI payment was offered', () => {
    expect(methodFor(true)).toBe('upi')
    expect(methodFor(false)).toBe('other')
  })
})
