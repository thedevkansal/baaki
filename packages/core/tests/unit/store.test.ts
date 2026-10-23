import { beforeEach, describe, expect, it } from 'vitest'

import { netBalances } from '@baaki/core/ledger/balances'
import { fromMajor, money } from '@baaki/core/money'
import { buildShares } from '@baaki/core/split'
import { memoryStorage } from '@baaki/core/store/storage'
import {
  addDueOccurrences,
  applyPulledGroup,
  setPersonVpa,
  setStorage,
  setSyncHandler,
  subscribe,
  pendingSync,
  settleSync,
  writesTo,
  addExpense,
  addPerson,
  createGroup,
  deleteExpense,
  getState,
  proposeSettlement,
  removePersonFromGroup,
  renamePerson,
  resetEverything,
  seedSampleGroup,
  setSettlementStatus,
  updateExpense,
} from '@baaki/core/store/store'
import { refOf } from '@baaki/core/store/use-store'

/** The store's storage for these tests, so they can look at what was written. */
const storage = memoryStorage()
setStorage(storage)

const INR = 'INR'

/** Balances, computed the way the app computes them. */
function balancesFor(groupId: string) {
  const state = getState()
  const currency = state.groups.find((g) => g.id === groupId)!.currency
  return netBalances(
    state.expenses
      .filter((e) => e.groupId === groupId)
      .map((e) => ({
        id: e.id,
        payers: e.payers.map((p) => ({
          ref: refOf(p.personId),
          amount: money(BigInt(p.minor), currency),
        })),
        shares: e.shares.map((s) => ({
          ref: refOf(s.personId),
          amount: money(BigInt(s.minor), currency),
        })),
      })),
    state.settlements
      .filter((s) => s.groupId === groupId)
      .map((s) => ({
        id: s.id,
        from: refOf(s.fromId),
        to: refOf(s.toId),
        amount: money(BigInt(s.minor), currency),
        status: s.status,
      })),
    currency,
  )
}

const netOf = (groupId: string, personId: string) =>
  balancesFor(groupId).get(refOf(personId))?.minor ?? 0n

function sumsToZero(groupId: string) {
  return [...balancesFor(groupId).values()].reduce((a, m) => a + m.minor, 0n)
}

/** Split a total equally and hand it to the store the way the sheet does. */
function equalBill(
  groupId: string,
  description: string,
  payerId: string,
  total: string,
  among: string[],
  seed = 0,
) {
  const split = buildShares(
    fromMajor(total, INR),
    'equal',
    among.map((ref) => ({ ref, selected: true })),
    seed,
  )
  return addExpense({
    groupId,
    description,
    category: 'General',
    occurredOn: '2026-09-01',
    splitMode: 'equal',
    payers: [{ personId: payerId, minor: fromMajor(total, INR).minor }],
    shares: split.shares.map((s) => ({ personId: s.ref, minor: s.amount.minor })),
  })
}

beforeEach(() => {
  resetEverything()
})

describe('a group from scratch', () => {
  it('walks the whole journey and stays balanced at every step', () => {
    const me = getState().meId
    const priya = addPerson('Priya').id
    const rahul = addPerson('Rahul').id
    const group = createGroup('Goa trip', INR, [me, priya, rahul])

    // Priya pays for the house.
    equalBill(group.id, 'Beach house', priya, '9000', [me, priya, rahul])
    expect(netOf(group.id, me)).toBe(-300000n)
    expect(netOf(group.id, priya)).toBe(600000n)
    expect(sumsToZero(group.id)).toBe(0n)

    // You pay for dinner.
    equalBill(group.id, 'Dinner', me, '1500', [me, priya, rahul], 1)
    expect(netOf(group.id, me)).toBe(-200000n)
    expect(sumsToZero(group.id)).toBe(0n)

    // You settle with Priya, which does nothing until she confirms.
    const settlement = proposeSettlement({
      groupId: group.id,
      fromId: me,
      toId: priya,
      minor: 200000n,
      method: 'upi',
    })
    expect(netOf(group.id, me)).toBe(-200000n)

    setSettlementStatus(settlement.id, 'confirmed')
    expect(netOf(group.id, me)).toBe(0n)
    expect(sumsToZero(group.id)).toBe(0n)
  })

  it('leaves the ledger balanced after an edit', () => {
    const me = getState().meId
    const priya = addPerson('Priya').id
    const group = createGroup('Flat', INR, [me, priya])
    const bill = equalBill(group.id, 'Wifi', me, '1000', [me, priya])

    expect(netOf(group.id, me)).toBe(50000n)

    const split = buildShares(
      fromMajor('1600', INR),
      'equal',
      [me, priya].map((ref) => ({ ref, selected: true })),
    )
    updateExpense(bill.id, {
      groupId: group.id,
      description: 'Wifi',
      category: 'Utilities',
      occurredOn: '2026-09-01',
      splitMode: 'equal',
      payers: [{ personId: me, minor: fromMajor('1600', INR).minor }],
      shares: split.shares.map((s) => ({ personId: s.ref, minor: s.amount.minor })),
    })

    expect(getState().expenses).toHaveLength(1)
    expect(netOf(group.id, me)).toBe(80000n)
    expect(sumsToZero(group.id)).toBe(0n)
  })

  it('returns to zero when the only bill is deleted', () => {
    const me = getState().meId
    const priya = addPerson('Priya').id
    const group = createGroup('Flat', INR, [me, priya])
    const bill = equalBill(group.id, 'Wifi', me, '1000', [me, priya])

    deleteExpense(bill.id)
    expect(netOf(group.id, me)).toBe(0n)
    expect(sumsToZero(group.id)).toBe(0n)
  })

  it('keeps a disputed payment out of the balances', () => {
    const me = getState().meId
    const priya = addPerson('Priya').id
    const group = createGroup('Flat', INR, [me, priya])
    equalBill(group.id, 'Wifi', priya, '1000', [me, priya])

    const settlement = proposeSettlement({
      groupId: group.id,
      fromId: me,
      toId: priya,
      minor: 50000n,
      method: 'cash',
    })
    setSettlementStatus(settlement.id, 'disputed')
    expect(netOf(group.id, me)).toBe(-50000n)
  })
})

describe('repeats', () => {
  it('copies a bill onto each due date without touching the balance rule', () => {
    const me = getState().meId
    const priya = addPerson('Priya').id
    const group = createGroup('Flat', INR, [me, priya])

    const split = buildShares(fromMajor('5000', INR), 'equal', [
      { ref: me, selected: true },
      { ref: priya, selected: true },
    ])
    const rent = addExpense({
      groupId: group.id,
      description: 'Rent',
      category: 'Rent',
      occurredOn: '2026-06-01',
      splitMode: 'equal',
      payers: [{ personId: me, minor: fromMajor('5000', INR).minor }],
      shares: split.shares.map((s) => ({ personId: s.ref, minor: s.amount.minor })),
      repeat: 'monthly',
    })

    const added = addDueOccurrences(rent.id, ['2026-07-01', '2026-08-01'])
    expect(added).toBe(2)
    expect(getState().expenses).toHaveLength(3)

    // Three months of rent, half of each owed to you.
    expect(netOf(group.id, me)).toBe(750000n)
    expect(sumsToZero(group.id)).toBe(0n)

    // Copies point back at the original and do not repeat themselves.
    const copies = getState().expenses.filter((e) => e.repeatOf === rent.id)
    expect(copies).toHaveLength(2)
    expect(copies.every((c) => c.repeat === undefined)).toBe(true)
  })

  it('does nothing for a series that no longer exists', () => {
    expect(addDueOccurrences('gone', ['2026-07-01'])).toBe(0)
  })
})

describe('people in a group', () => {
  it('removes somebody added by mistake', () => {
    const me = getState().meId
    const typo = addPerson('Priyaa').id
    const group = createGroup('Flat', INR, [me, typo])

    expect(removePersonFromGroup(group.id, typo)).toEqual({ removed: true })
    expect(getState().groups[0].memberIds).toEqual([me])
  })

  it('refuses once they are on a bill, rather than orphaning a balance', () => {
    const me = getState().meId
    const priya = addPerson('Priya').id
    const group = createGroup('Flat', INR, [me, priya])
    equalBill(group.id, 'Wifi', me, '1000', [me, priya])

    const result = removePersonFromGroup(group.id, priya)
    expect(result.removed).toBe(false)
    expect(result.reason).toMatch(/on a bill/)
    expect(getState().groups[0].memberIds).toContain(priya)
  })

  it('refuses to remove you from your own group', () => {
    const me = getState().meId
    const group = createGroup('Flat', INR, [me])
    expect(removePersonFromGroup(group.id, me).removed).toBe(false)
  })

  it('renames without touching any history', () => {
    const me = getState().meId
    const priya = addPerson('Priya').id
    const group = createGroup('Flat', INR, [me, priya])
    equalBill(group.id, 'Wifi', me, '1000', [me, priya])

    renamePerson(priya, 'Priya S')
    expect(getState().people.find((p) => p.id === priya)?.name).toBe('Priya S')
    expect(netOf(group.id, me)).toBe(50000n)
    expect(sumsToZero(group.id)).toBe(0n)
  })
})

describe('the sample trip', () => {
  it('is a balanced ledger, not a picture of one', () => {
    const group = seedSampleGroup()
    expect(sumsToZero(group.id)).toBe(0n)
    expect(getState().expenses.filter((e) => e.groupId === group.id)).toHaveLength(5)
    // Somebody has to be owed something, or there is nothing to demonstrate.
    expect([...balancesFor(group.id).values()].some((m) => m.minor !== 0n)).toBe(true)
  })
})

describe('what reaches the server', () => {
  /** Everything the sync layer would have been told about. */
  function recordEvents() {
    const seen: { kind: string; groupId: string }[] = []
    setSyncHandler((event) => seen.push({ kind: event.kind, groupId: event.groupId }))
    return seen
  }

  it('pushes a rename and a UPI change, not only bills', () => {
    const me = getState().meId
    const priya = addPerson('Priya').id
    const group = createGroup('Flat', INR, [me, priya])
    // Shared, the way a pull leaves it.
    applyPulledGroup({
      group: { ...group, shared: {} },
      people: [
        { id: me, name: 'You' },
        { id: priya, name: 'Priya' },
      ],
      expenses: [],
      settlements: [],
    })

    const seen = recordEvents()
    renamePerson(me, 'Dev')
    setPersonVpa(me, 'dev@okaxis')
    equalBill(group.id, 'Wifi', me, '1000', [me, priya])

    setSyncHandler(null)
    expect(seen.filter((e) => e.groupId === group.id)).toHaveLength(3)
  })

  it('says nothing about a group that is not shared', () => {
    const me = getState().meId
    createGroup('Flat', INR, [me])
    const seen = recordEvents()
    renamePerson(me, 'Dev')
    setSyncHandler(null)
    expect(seen).toHaveLength(0)
  })
})

describe('the outbox', () => {
  /** A group of two, shared the way a pull leaves it. */
  function sharedFlat() {
    const me = getState().meId
    const priya = addPerson('Priya').id
    const group = createGroup('Flat', INR, [me, priya])
    applyPulledGroup({
      group: { ...group, shared: {} },
      people: [
        { id: me, name: 'You' },
        { id: priya, name: 'Priya' },
      ],
      expenses: [],
      settlements: [],
    })
    return { me, priya, group }
  }

  it('keeps writes to a shared group, in storage, until they are settled', () => {
    const { me, priya, group } = sharedFlat()
    equalBill(group.id, 'Wifi', me, '1000', [me, priya])

    const raw = JSON.parse(storage.getItem('baaki-outbox-v1')!)
    expect(raw).toEqual([{ kind: 'changed', groupId: group.id }])

    settleSync(pendingSync()[0])
    expect(pendingSync()).toHaveLength(0)
  })

  it('needs one push however many changes are waiting', () => {
    const { me, priya, group } = sharedFlat()
    equalBill(group.id, 'Wifi', me, '1000', [me, priya])
    equalBill(group.id, 'Power', priya, '2000', [me, priya])
    renamePerson(me, 'Dev')
    expect(pendingSync()).toHaveLength(1)
    expect(writesTo(group.id)).toBe(3)
  })

  it('keeps a delete and the push around it in order', () => {
    const { me, priya, group } = sharedFlat()
    const bill = equalBill(group.id, 'Wifi', me, '1000', [me, priya])
    deleteExpense(bill.id)
    expect(pendingSync().map((e) => e.kind)).toEqual(['changed', 'expense-deleted'])
  })

  it('sends repeats of a shared bill when they are added', () => {
    const { me, priya, group } = sharedFlat()
    const rent = equalBill(group.id, 'Rent', me, '1000', [me, priya])
    settleSync(pendingSync()[0])

    addDueOccurrences(rent.id, ['2026-10-01'])
    expect(pendingSync()).toEqual([{ kind: 'changed', groupId: group.id }])
  })
})

describe('pulling a shared group', () => {
  it('refuses an empty answer about a group that has bills', () => {
    const me = getState().meId
    const priya = addPerson('Priya').id
    const group = createGroup('Goa trip', INR, [me, priya])
    equalBill(group.id, 'Beach house', priya, '9000', [me, priya])

    // What a pull looked like when it resolved against the wrong row.
    applyPulledGroup({
      group: { ...group, memberIds: [] },
      people: [],
      expenses: [],
      settlements: [],
    })

    expect(getState().expenses).toHaveLength(1)
    expect(getState().groups[0].memberIds).toEqual([me, priya])
    expect(netOf(group.id, me)).toBe(-450000n)
  })

  it('still applies a real change from the server', () => {
    const me = getState().meId
    const priya = addPerson('Priya').id
    const group = createGroup('Goa trip', INR, [me, priya])
    equalBill(group.id, 'Beach house', priya, '9000', [me, priya])

    applyPulledGroup({
      group: { ...group, name: 'Goa trip 2026' },
      people: [
        { id: me, name: 'You' },
        { id: priya, name: 'Priya' },
      ],
      expenses: [],
      settlements: [],
    })

    // People arrived, so this is an answer about a group somebody emptied.
    expect(getState().groups[0].name).toBe('Goa trip 2026')
    expect(getState().expenses).toHaveLength(0)
  })
})

describe('persistence', () => {
  it('writes through to storage so a reload keeps the group', () => {
    const me = getState().meId
    const group = createGroup('Flat', INR, [me])
    const raw = storage.getItem('baaki-state-v1')
    expect(raw).toBeTruthy()
    const parsed = JSON.parse(raw!)
    expect(parsed.groups.map((g: { id: string }) => g.id)).toContain(group.id)
  })

  it('reads state and outbox again from storage bound later', () => {
    const me = getState().meId
    createGroup('Flat', INR, [me])
    const other = memoryStorage()
    other.setItem(
      'baaki-state-v1',
      JSON.stringify({
        version: 1,
        meId: 'p_other',
        people: [{ id: 'p_other', name: 'Asha' }],
        groups: [],
        expenses: [],
        settlements: [],
      }),
    )
    other.setItem('baaki-outbox-v1', JSON.stringify([{ kind: 'changed', groupId: 'g_x' }]))

    let told = 0
    const unsubscribe = subscribe(() => told++)
    try {
      setStorage(other)
      expect(told).toBe(1)
      expect(getState().meId).toBe('p_other')
      expect(getState().groups).toHaveLength(0)
      expect(pendingSync()).toEqual([{ kind: 'changed', groupId: 'g_x' }])
    } finally {
      unsubscribe()
      setStorage(storage)
    }
    expect(getState().meId).toBe(me)
  })
})
