import { describe, expect, it } from 'vitest'
import { ApiError } from '@baaki/core/sync/api'
import { money } from '@baaki/core/money'
import type { Expense, Group, Person, Settlement } from '@baaki/core/store/types'
import {
  buildActivity,
  canUndoSettlement,
  dueSeries,
  expenseTotal,
  filterActivity,
  myTransfers,
  settlementTitle,
  shareOf,
} from '@/lib/group/activity'
import { MIN_FRACTION, REACH, beamLayout, netCaption } from '@/lib/group/beam'
import { chartData, fractionOf, percentOf } from '@/lib/group/charts'
import { calmError } from '@/lib/group/errors'
import { personPermissions, personSummary, vpaProvenance } from '@/lib/group/person'
import { explainTransfer } from '@/lib/group/why'

const names: Record<string, string> = { me: 'Dev', priya: 'Priya', rahul: 'Rahul' }
const nameOf = (id: string) => names[id] ?? 'Someone'

function bill(id: string, patch: Partial<Expense> = {}): Expense {
  return {
    id,
    groupId: 'g1',
    description: `Bill ${id}`,
    category: 'Food',
    occurredOn: '2026-10-01',
    splitMode: 'equal',
    payers: [{ personId: 'me', minor: '300' }],
    shares: [
      { personId: 'me', minor: '100' },
      { personId: 'priya', minor: '100' },
      { personId: 'rahul', minor: '100' },
    ],
    createdAt: '2026-10-01T00:00:00.000Z',
    ...patch,
  }
}

function payment(id: string, patch: Partial<Settlement> = {}): Settlement {
  return {
    id,
    groupId: 'g1',
    fromId: 'priya',
    toId: 'me',
    minor: '100',
    method: 'upi',
    status: 'confirmed',
    createdAt: '2026-10-05T09:00:00.000Z',
    ...patch,
  }
}

const localGroup: Group = {
  id: 'g1',
  name: 'Flat',
  currency: 'INR',
  memberIds: ['me', 'priya', 'rahul'],
  createdAt: '2026-10-01T00:00:00.000Z',
  simplify: true,
}

const sharedGroup: Group = {
  ...localGroup,
  shared: {},
  owner: false,
  admins: ['priya'],
  claimed: ['me', 'priya'],
}

describe('beamLayout', () => {
  it('puts what you owe left and what you are owed right, heaviest side at full reach', () => {
    const layout = beamLayout([
      { id: 'a', label: 'A', amount: money(-200n, 'INR') },
      { id: 'b', label: 'B', amount: money(100n, 'INR') },
      { id: 'c', label: 'C', amount: money(300n, 'INR') },
    ])
    expect(layout.owe.map((b) => b.segment.id)).toEqual(['a'])
    expect(layout.owed.map((b) => b.segment.id)).toEqual(['b', 'c'])
    expect(layout.owed[1].fraction).toBeCloseTo(0.75 * REACH)
    expect(layout.owe[0].fraction).toBeCloseTo(0.5 * REACH)
    expect(layout.settled).toBe(false)
  })

  it('keeps a tiny balance visible and keeps proportion past 2^53', () => {
    const huge = 2n ** 60n
    const layout = beamLayout([
      { id: 'big', label: 'Big', amount: money(huge, 'INR') },
      { id: 'tiny', label: 'Tiny', amount: money(1n, 'INR') },
      { id: 'half', label: 'Half', amount: money(-(huge / 2n), 'INR') },
    ])
    expect(layout.owed[1].fraction).toBe(MIN_FRACTION)
    expect(layout.owe[0].fraction).toBeCloseTo(0.5 * REACH)
  })

  it('reads as settled when nobody owes anything', () => {
    expect(beamLayout([]).settled).toBe(true)
    expect(beamLayout([{ id: 'a', label: 'A', amount: money(0n, 'INR') }]).settled).toBe(
      true,
    )
  })

  it('captions the net as the site does', () => {
    expect(netCaption(money(0n, 'INR'), 0)).toBe('nothing added yet')
    expect(netCaption(money(-1n, 'INR'), 2)).toBe('is what you owe in this group')
    expect(netCaption(money(1n, 'INR'), 2)).toBe('is what this group owes you')
    expect(netCaption(money(0n, 'INR'), 2)).toBe('you are square with everyone')
  })
})

describe('activity', () => {
  const expenses = [
    bill('e1', { occurredOn: '2026-10-01' }),
    bill('e2', {
      occurredOn: '2026-10-09',
      description: 'Dinner',
      payers: [{ personId: 'rahul', minor: '300' }],
    }),
  ]
  const settlements = [
    payment('s1'),
    payment('s2', { status: 'proposed', createdAt: '2026-10-10T00:00:00.000Z' }),
  ]

  it('lists bills and every payment newest first', () => {
    const items = buildActivity(expenses, settlements)
    expect(
      items.map((i) => (i.kind === 'expense' ? i.expense.id : i.settlement.id)),
    ).toEqual(['s2', 'e2', 's1', 'e1'])
  })

  it('finds bills by payer and payments by the words people type', () => {
    const items = buildActivity(expenses, settlements)
    const ids = (query: string) =>
      filterActivity(items, query, nameOf).map((i) =>
        i.kind === 'expense' ? i.expense.id : i.settlement.id,
      )
    expect(ids('rahul')).toEqual(['e2'])
    expect(ids('  DINNER ')).toEqual(['e2'])
    expect(ids('settled')).toEqual(['s2', 's1'])
    expect(ids('proposed')).toEqual(['s2'])
    expect(ids('')).toHaveLength(4)
  })

  it('words a payment from the reader’s side', () => {
    expect(
      settlementTitle(payment('a', { fromId: 'me', toId: 'priya' }), 'me', nameOf),
    ).toBe('You paid Priya')
    expect(settlementTitle(payment('a'), 'me', nameOf)).toBe('Priya paid you')
    expect(settlementTitle(payment('a', { toId: 'rahul' }), 'me', nameOf)).toBe(
      'Priya paid Rahul',
    )
  })

  it('offers undo only to the two people, an admin, or a local group', () => {
    const between = payment('a', { fromId: 'priya', toId: 'rahul' })
    expect(canUndoSettlement(between, localGroup, 'me')).toBe(true)
    expect(canUndoSettlement(between, sharedGroup, 'me')).toBe(false)
    expect(canUndoSettlement(between, { ...sharedGroup, owner: true }, 'me')).toBe(true)
    expect(canUndoSettlement(payment('b'), sharedGroup, 'me')).toBe(true)
  })

  it('picks out the transfers that are yours with their ledger index', () => {
    const transfers = [
      { from: 'user:priya', to: 'user:me', amount: money(5n, 'INR') },
      { from: 'user:me', to: 'user:rahul', amount: money(7n, 'INR') },
    ] as const
    const idOf = (ref: string) => ref.slice(ref.indexOf(':') + 1)
    expect(myTransfers([...transfers], 'me', idOf).map((t) => t.index)).toEqual([1])
  })

  it('offers repeats that came due and have not been entered', () => {
    const rent = bill('r', { occurredOn: '2026-07-01', repeat: 'monthly' })
    const entered = bill('r2', { occurredOn: '2026-08-01', repeatOf: 'r' })
    const due = dueSeries([rent, entered], '2026-10-15')
    expect(due).toHaveLength(1)
    expect(due[0].due).toEqual(['2026-09-01', '2026-10-01'])
  })

  it('totals a bill and reads a share in bigint', () => {
    expect(expenseTotal(bill('x'))).toBe(300n)
    expect(shareOf(bill('x'), 'priya')).toBe(100n)
    expect(shareOf(bill('x'), 'nobody')).toBe(0n)
  })
})

describe('charts', () => {
  const people: Person[] = [
    { id: 'me', name: 'Dev' },
    { id: 'priya', name: 'Priya' },
  ]

  it('sums by category, largest first, and paid against used per person', () => {
    const data = chartData(
      [
        bill('a', {
          category: 'Stay',
          shares: [
            { personId: 'me', minor: '50' },
            { personId: 'priya', minor: '50' },
          ],
          payers: [{ personId: 'priya', minor: '100' }],
        }),
        bill('b', {
          category: 'Food',
          shares: [{ personId: 'me', minor: '300' }],
          payers: [{ personId: 'me', minor: '300' }],
        }),
      ],
      people,
    )
    expect(data.total).toBe(400n)
    expect(data.byCategory).toEqual([
      { label: 'Food', value: 300n },
      { label: 'Stay', value: 100n },
    ])
    expect(data.byPerson).toEqual([
      { person: people[0], paid: 300n, consumed: 350n },
      { person: people[1], paid: 100n, consumed: 50n },
    ])
    expect(data.personMax).toBe(350n)
  })

  it('turns bigints into bar lengths and percentages without floats on the way', () => {
    expect(fractionOf(1n, 4n)).toBe(0.25)
    expect(fractionOf(5n, 0n)).toBe(0)
    expect(fractionOf(2n ** 62n, 2n ** 63n)).toBe(0.5)
    expect(percentOf(1n, 3n)).toBe(33)
    expect(percentOf(2n, 3n)).toBe(67)
    expect(percentOf(1n, 0n)).toBe(0)
  })
})

describe('person', () => {
  it('lets a local group’s device rename and remove anybody, but edit only its own UPI ID', () => {
    const can = personPermissions({ id: 'priya', name: 'Priya' }, localGroup, 'me')
    expect(can).toMatchObject({
      canRename: true,
      canEditVpa: false,
      canRemove: true,
      canMakeAdmin: false,
      canNudge: false,
      shouldInvite: false,
    })
    expect(personPermissions({ id: 'me', name: 'Dev' }, localGroup, 'me')).toMatchObject({
      canRename: true,
      canEditVpa: true,
      canRemove: false,
    })
  })

  it('in a shared group leaves a joined person’s name to them and admin to admins', () => {
    const notAdmin = personPermissions({ id: 'priya', name: 'Priya' }, sharedGroup, 'me')
    expect(notAdmin).toMatchObject({
      canRename: false,
      canRemove: false,
      canMakeAdmin: false,
    })
    expect(notAdmin.canNudge).toBe(true)

    const admin = { ...sharedGroup, owner: true, admins: ['me'] }
    expect(personPermissions({ id: 'priya', name: 'Priya' }, admin, 'me')).toMatchObject({
      canRename: false,
      canRemove: true,
      canMakeAdmin: true,
    })
    // Never demote: an admin is not offered "make admin" again.
    expect(
      personPermissions(
        { id: 'priya', name: 'Priya' },
        { ...admin, admins: ['me', 'priya'] },
        'me',
      ).canMakeAdmin,
    ).toBe(false)
    // Somebody who has not joined is a placeholder: renamable, and sent the group.
    expect(personPermissions({ id: 'rahul', name: 'Rahul' }, admin, 'me')).toMatchObject({
      canRename: true,
      shouldInvite: true,
      canNudge: false,
    })
  })

  it('does not ask somebody for a UPI ID they already have', () => {
    expect(
      personPermissions(
        { id: 'priya', name: 'Priya', vpa: 'priya@okaxis' },
        sharedGroup,
        'me',
      ).canNudge,
    ).toBe(false)
  })

  it('flags a UPI ID typed for somebody who has not joined', () => {
    expect(
      vpaProvenance({ id: 'rahul', name: 'Rahul', vpa: 'r@ok' }, sharedGroup, 'me'),
    ).toBe('typed-by-someone')
    expect(
      vpaProvenance({ id: 'priya', name: 'Priya', vpa: 'p@ok' }, sharedGroup, 'me'),
    ).toBe('theirs')
    expect(
      vpaProvenance({ id: 'rahul', name: 'Rahul', vpa: 'r@ok' }, localGroup, 'me'),
    ).toBe(null)
  })

  it('sums what somebody put in and used, and counts payments as being on something', () => {
    const summary = personSummary('priya', [bill('a'), bill('b')], [])
    expect(summary).toMatchObject({ putIn: 0n, used: 200n, onSomething: true })
    expect(personSummary('ghost', [bill('a')], []).onSomething).toBe(false)
    expect(
      personSummary('ghost', [], [payment('p', { fromId: 'ghost' })]).onSomething,
    ).toBe(true)
  })
})

describe('explainTransfer', () => {
  it('says what a simplified payment replaced and netted off', () => {
    const transfer = {
      from: 'user:me',
      to: 'user:rahul',
      amount: money(5000n, 'INR'),
    } as const
    const out = explainTransfer({
      transfer,
      provenance: {
        replaces: [{ from: 'user:me', to: 'user:priya', amount: money(7000n, 'INR') }],
        offsets: [{ from: 'user:rahul', to: 'user:me', amount: money(2000n, 'INR') }],
        exact: false,
      },
      transferCount: 2,
      pairwiseCount: 3,
      nameOf,
    })
    expect(out.summary).toBe(
      'Instead of 3 separate payments across the group, everyone clears in 2.',
    )
    expect(out.replaces.map((r) => r.label)).toEqual(['You owed Priya'])
    expect(out.offsets.map((r) => r.label)).toEqual(['Rahul owed you'])
    expect(out.closing).toMatch(/net position/)
  })

  it('says an exact payment settles those debts', () => {
    const transfer = {
      from: 'user:me',
      to: 'user:priya',
      amount: money(5000n, 'INR'),
    } as const
    const out = explainTransfer({
      transfer,
      provenance: { replaces: [transfer], offsets: [], exact: true },
      transferCount: 1,
      pairwiseCount: 1,
      nameOf,
    })
    expect(out.summary).toMatch(/Nothing to collapse/)
    expect(out.closing).toMatch(/^Paying Priya .*50\.00 settles exactly those debts\.$/)
  })
})

describe('calmError', () => {
  it('never shows a status code', () => {
    expect(calmError(new ApiError('offline', null))).toMatch(/Could not reach Baaki/)
    expect(calmError(new ApiError('busy', 429))).toMatch(/Wait a minute/)
    expect(calmError(new ApiError('down', 503))).not.toMatch(/503/)
    expect(calmError(new Error('weird'))).toMatch(/try again/)
  })
})
