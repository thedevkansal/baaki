import { beforeEach, describe, expect, it } from 'vitest'
import { array, assert, bigInt, boolean, constantFrom, integer, property } from 'fast-check'
import { memoryStorage } from '@baaki/core/store/storage'
import {
  addExpense,
  createGroup,
  getState,
  resetEverything,
  setStorage,
  updateExpense,
} from '@baaki/core/store/store'
import type { Expense } from '@baaki/core/store/types'
import {
  billFromExpense,
  buildDraft,
  deriveBill,
  emptyBill,
  rateGuess,
  saveLabel,
  withMultiPayer,
  withSpentCurrency,
  type BillContext,
  type BillForm,
} from '@/lib/bill/form'

const ctx: BillContext = {
  groupId: 'g1',
  currency: 'INR',
  memberIds: ['a', 'b', 'c'],
  splitSeed: 0,
}

/** A new bill from `a`, dated a fixed day, with the given changes. */
function bill(patch: Partial<BillForm> = {}, context = ctx): BillForm {
  return { ...emptyBill(context, 'a', '2026-10-23'), ...patch }
}

const sharesOf = (form: BillForm, context = ctx) =>
  Object.fromEntries(
    deriveBill(form, context).split?.shares.map((s) => [s.ref, s.amount.minor]) ?? [],
  )

describe('a new bill', () => {
  it('starts empty, everyone in, split equally, paid by the default payer', () => {
    const form = bill()
    expect(form).toMatchObject({
      amountText: '',
      spentCurrency: 'INR',
      rate: '1',
      category: 'General',
      occurredOn: '2026-10-23',
      repeat: 'none',
      multiPayer: false,
      payerId: 'a',
      mode: 'equal',
      included: { a: true, b: true, c: true },
    })
    const view = deriveBill(form, ctx)
    expect(view.canSave).toBe(false)
    expect(view.blockReason).toBe('Enter the amount first.')
    expect(view.amountHint).toBe('Type the maths if you like. 450+120*2 works.')
  })
})

describe('the amount', () => {
  it('parses a plain amount to exact minor units', () => {
    expect(deriveBill(bill({ amountText: '1234.56' }), ctx).total?.minor).toBe(123456n)
    expect(deriveBill(bill({ amountText: '1,234.5' }), ctx).total?.minor).toBe(123450n)
  })

  it('runs the calculator and says what it came to', () => {
    const view = deriveBill(bill({ amountText: '450+120*2' }), ctx)
    expect(view.total?.minor).toBe(69000n)
    expect(view.amountHint).toBe('= ₹690.00')
  })

  it('snaps the calculator’s float to minor units straight away', () => {
    // 0.1 + 0.2 is 0.30000000000000004 in floating point.
    expect(deriveBill(bill({ amountText: '0.1+0.2' }), ctx).total?.minor).toBe(30n)
    expect(deriveBill(bill({ amountText: '100/3' }), ctx).total?.minor).toBe(3333n)
  })

  it('says when it is not an amount, and Save says why it is off', () => {
    const view = deriveBill(bill({ amountText: '450+' }), ctx)
    expect(view.amountError).toBe('That is not an amount.')
    expect(view.blockReason).toBe('That is not an amount.')
    expect(view.canSave).toBe(false)
  })

  it('refuses zero', () => {
    expect(deriveBill(bill({ amountText: '5-5' }), ctx).blockReason).toBe(
      'The amount has to be more than zero.',
    )
  })

  it('refuses an impossible date', () => {
    const view = deriveBill(bill({ amountText: '100', occurredOn: '2026-02-30' }), ctx)
    expect(view.dateError).toBe('That is not a date.')
    expect(view.canSave).toBe(false)
  })
})

describe('the five split modes', () => {
  it('equally, with the odd paisa going to one person and nothing lost', () => {
    const shares = sharesOf(bill({ amountText: '100' }))
    expect(shares.a + shares.b + shares.c).toBe(10000n)
    expect(Object.values(shares).sort()).toEqual([3333n, 3333n, 3334n])
  })

  it('equally, between only the people still in', () => {
    const shares = sharesOf(
      bill({ amountText: '90', included: { a: true, b: false, c: true } }),
    )
    expect(shares).toEqual({ a: 4500n, b: 0n, c: 4500n })
  })

  it('refuses a split with nobody in it', () => {
    const view = deriveBill(
      bill({ amountText: '90', included: { a: false, b: false, c: false } }),
      ctx,
    )
    expect(view.blockReason).toBe('Pick at least one person to split between.')
  })

  it('exact amounts, which must add up to the bill', () => {
    const form = bill({
      amountText: '100',
      mode: 'exact',
      splitValues: { a: '50', b: '30', c: '20' },
    })
    expect(sharesOf(form)).toEqual({ a: 5000n, b: 3000n, c: 2000n })
    expect(deriveBill(form, ctx).canSave).toBe(true)

    const short = deriveBill({ ...form, splitValues: { a: '50', b: '30', c: '10' } }, ctx)
    expect(short.blockReason).toBe('10.00 left to assign.')
    const over = deriveBill({ ...form, splitValues: { a: '50', b: '30', c: '30' } }, ctx)
    expect(over.blockReason).toBe('10.00 over.')
  })

  it('percentages, which must add up to 100', () => {
    const form = bill({
      amountText: '200',
      mode: 'percent',
      splitValues: { a: '50', b: '25', c: '25' },
    })
    expect(sharesOf(form)).toEqual({ a: 10000n, b: 5000n, c: 5000n })
    const off = deriveBill({ ...form, splitValues: { a: '50', b: '25', c: '20' } }, ctx)
    expect(off.blockReason).toBe('Percentages add up to 95.00%, not 100%.')
  })

  it('shares, where an empty box counts as one', () => {
    const form = bill({ amountText: '300', mode: 'shares', splitValues: { a: '2' } })
    expect(sharesOf(form)).toEqual({ a: 15000n, b: 7500n, c: 7500n })
    const bad = deriveBill({ ...form, splitValues: { a: '1.5' } }, ctx)
    expect(bad.blockReason).toBe('Shares must be whole numbers.')
  })

  it('plus or minus: split evenly, then adjust', () => {
    const form = bill({
      amountText: '300',
      mode: 'adjustment',
      splitValues: { a: '30', b: '-30' },
    })
    expect(sharesOf(form)).toEqual({ a: 13000n, b: 7000n, c: 10000n })
    const toomuch = deriveBill({ ...form, splitValues: { a: '400' } }, ctx)
    expect(toomuch.blockReason).toBe('The adjustments add up to more than the bill.')
  })

  it('says what a valid split adds up to', () => {
    const view = deriveBill(bill({ amountText: '100' }), ctx)
    expect(view.sharesTotal?.minor).toBe(10000n)
  })
})

describe('payers', () => {
  it('one payer pays the whole bill', () => {
    const view = deriveBill(bill({ amountText: '100', payerId: 'b' }), ctx)
    expect(view.payers).toEqual([{ personId: 'b', minor: 10000n }])
  })

  it('several payers must add up to the bill, in the site’s words', () => {
    const form = bill({
      amountText: '100',
      multiPayer: true,
      payerAmounts: { a: '60', b: '30' },
    })
    const view = deriveBill(form, ctx)
    expect(view.payerError).toBe('Payers add up to ₹90.00, not ₹100.00.')
    expect(view.blockReason).toBe(view.payerError)

    const fixed = deriveBill({ ...form, payerAmounts: { a: '60', b: '40' } }, ctx)
    expect(fixed.payerError).toBeUndefined()
    expect(fixed.payers).toEqual([
      { personId: 'a', minor: 6000n },
      { personId: 'b', minor: 4000n },
    ])
    expect(fixed.canSave).toBe(true)
  })

  it('drops blank, zero and unreadable payer rows rather than saving them', () => {
    const view = deriveBill(
      bill({
        amountText: '100',
        multiPayer: true,
        payerAmounts: { a: '100', b: '0', c: 'x' },
      }),
      ctx,
    )
    expect(view.payers).toEqual([{ personId: 'a', minor: 10000n }])
    expect(view.canSave).toBe(true)
  })

  it('starts several payers from the one payer holding the whole amount', () => {
    const form = bill({ amountText: '100', payerId: 'b' })
    const total = deriveBill(form, ctx).total
    const multi = withMultiPayer(form, true, total)
    expect(multi.payerAmounts).toEqual({ b: '100.00' })
    expect(deriveBill(multi, ctx).canSave).toBe(true)
    // What was already typed is never overwritten.
    const typed = withMultiPayer({ ...form, payerAmounts: { a: '5' } }, true, total)
    expect(typed.payerAmounts).toEqual({ a: '5' })
    expect(withMultiPayer(multi, false, total).multiPayer).toBe(false)
  })

  it('needs a payer who is in the group', () => {
    const view = deriveBill(bill({ amountText: '100', payerId: '' }), ctx)
    expect(view.blockReason).toBe('Pick who paid.')
  })
})

describe('another currency', () => {
  it('guesses the rate to rupees, and leaves it to the person for other groups', () => {
    expect(rateGuess('USD', 'INR')).toBe('88')
    expect(rateGuess('INR', 'INR')).toBe('1')
    expect(rateGuess('USD', 'EUR')).toBe('')
    expect(withSpentCurrency(bill(), 'EUR', 'INR')).toMatchObject({
      spentCurrency: 'EUR',
      rate: '95',
    })
    expect(withSpentCurrency(bill({ rate: '95' }), 'INR', 'INR').rate).toBe('1')
  })

  it('converts at the typed rate, exactly, and says so', () => {
    const view = deriveBill(
      bill({ amountText: '12.50', spentCurrency: 'USD', rate: '83.42' }),
      ctx,
    )
    expect(view.isForeign).toBe(true)
    expect(view.spent?.minor).toBe(1250n)
    // 12.50 × 83.42 = 1042.75
    expect(view.total?.minor).toBe(104275n)
    expect(view.rateHint).toBe('$12.50 becomes ₹1,042.75 in this group.')
  })

  it('reads the amount in the currency spent, so yen have no decimals', () => {
    const view = deriveBill(
      bill({ amountText: '1000', spentCurrency: 'JPY', rate: '0.56' }),
      ctx,
    )
    expect(view.spent?.minor).toBe(1000n)
    expect(view.total?.minor).toBe(56000n)
  })

  it('says when the rate is not a number', () => {
    const view = deriveBill(
      bill({ amountText: '10', spentCurrency: 'USD', rate: 'abc' }),
      ctx,
    )
    expect(view.rateError).toBe('That rate is not a number.')
    expect(view.blockReason).toBe('That rate is not a number.')
    const empty = deriveBill(
      bill({ amountText: '10', spentCurrency: 'USD', rate: '' }),
      ctx,
    )
    expect(empty.canSave).toBe(false)
  })

  it('stores what was spent next to the converted shares', () => {
    const result = buildDraft(
      bill({ amountText: '10', spentCurrency: 'USD', rate: '88' }),
      ctx,
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.draft.original).toEqual({
      currency: 'USD',
      minor: 1000n,
      rateToGroupCurrency: '88',
    })
    expect(result.draft.shares.reduce((acc, s) => acc + s.minor, 0n)).toBe(88000n)
  })
})

describe('buildDraft', () => {
  it('refuses a bill that cannot be saved, with the reason', () => {
    expect(buildDraft(bill({ amountText: '' }), ctx)).toEqual({
      ok: false,
      reason: 'Enter the amount first.',
    })
  })

  it('carries everything the store keeps', () => {
    const result = buildDraft(
      bill({
        description: 'Rent',
        amountText: '30000',
        category: 'Rent',
        repeat: 'monthly',
        mode: 'percent',
        splitValues: { a: '50', b: '25', c: '25' },
      }),
      ctx,
      { repeatOf: 'e-first' },
    )
    expect(result).toEqual({
      ok: true,
      draft: {
        groupId: 'g1',
        description: 'Rent',
        category: 'Rent',
        occurredOn: '2026-10-23',
        splitMode: 'percent',
        payers: [{ personId: 'a', minor: 3000000n }],
        shares: [
          { personId: 'a', minor: 1500000n },
          { personId: 'b', minor: 750000n },
          { personId: 'c', minor: 750000n },
        ],
        splitValues: { a: '50', b: '25', c: '25' },
        repeat: 'monthly',
        repeatOf: 'e-first',
        original: undefined,
      },
    })
  })

  it('keeps no split values for an equal split, and none for people taken out', () => {
    const equal = buildDraft(bill({ amountText: '30', splitValues: { a: '9' } }), ctx)
    expect(equal.ok && equal.draft.splitValues).toBeUndefined()
    const exact = buildDraft(
      bill({
        amountText: '30',
        mode: 'exact',
        included: { a: true, b: true, c: false },
        splitValues: { a: '10', b: '20', c: '99' },
      }),
      ctx,
    )
    expect(exact.ok && exact.draft.splitValues).toEqual({ a: '10', b: '20' })
  })

  it('always conserves money: payers total = shares total = the bill', () => {
    const modes = ['equal', 'shares', 'adjustment'] as const
    assert(
      property(
        bigInt({ min: 1n, max: 10_000_000_00n }),
        constantFrom(...modes),
        array(boolean(), { minLength: 3, maxLength: 3 }),
        array(integer({ min: 0, max: 5 }), { minLength: 3, maxLength: 3 }),
        integer({ min: 0, max: 50 }),
        (minor, mode, picked, weights, seed) => {
          const amountText = `${minor / 100n}.${String(minor % 100n).padStart(2, '0')}`
          const included = { a: picked[0], b: picked[1], c: picked[2] }
          const splitValues: Record<string, string> =
            mode === 'shares'
              ? { a: String(weights[0]), b: String(weights[1]), c: String(weights[2]) }
              : mode === 'adjustment'
                ? { a: '0.01', b: '0', c: '' }
                : {}
          const result = buildDraft(bill({ amountText, mode, included, splitValues }), {
            ...ctx,
            splitSeed: seed,
          })
          if (!result.ok) return
          const paid = result.draft.payers.reduce((acc, p) => acc + p.minor, 0n)
          const owed = result.draft.shares.reduce((acc, s) => acc + s.minor, 0n)
          expect(paid).toBe(minor)
          expect(owed).toBe(minor)
        },
      ),
    )
  })
})

describe('saveLabel', () => {
  it('reads as the site’s button', () => {
    expect(saveLabel(false, null)).toBe('Add expense')
    expect(saveLabel(true, null)).toBe('Save changes')
    const total = deriveBill(bill({ amountText: '690' }), ctx).total
    expect(saveLabel(false, total)).toBe('Add ₹690.00')
    expect(saveLabel(true, total)).toBe('Save ₹690.00')
  })
})

describe('editing a saved bill', () => {
  beforeEach(() => {
    setStorage(memoryStorage())
    resetEverything()
  })

  /** Save `form` through the real store and read the bill back as stored. */
  function saveAndRead(form: BillForm, context: BillContext): Expense {
    const result = buildDraft(form, context)
    if (!result.ok) throw new Error(result.reason)
    const saved = addExpense(result.draft)
    const stored = getState().expenses.find((e) => e.id === saved.id)
    if (!stored) throw new Error('not stored')
    return stored
  }

  /** A real group in the store, so the store's own rules apply. */
  function realContext(): BillContext {
    const me = getState().meId
    const group = createGroup('Flat', 'INR', [me, 'b', 'c'])
    return { groupId: group.id, currency: 'INR', memberIds: group.memberIds, splitSeed: 0 }
  }

  it('reopens every kind of bill exactly as it was entered', () => {
    const context = realContext()
    const [a, b, c] = context.memberIds
    const forms: BillForm[] = [
      {
        ...emptyBill(context, a, '2026-10-01'),
        description: 'Dinner',
        amountText: '450+120*2',
      },
      {
        ...emptyBill(context, b, '2026-10-02'),
        description: 'Hotel',
        amountText: '120',
        spentCurrency: 'USD',
        rate: '88.5',
        mode: 'exact',
        splitValues: { [a]: '5000', [b]: '3000', [c]: '2620' },
      },
      {
        ...emptyBill(context, a, '2026-10-03'),
        description: 'Rent',
        amountText: '30000',
        category: 'Rent',
        repeat: 'monthly',
        mode: 'percent',
        included: { [a]: true, [b]: true, [c]: false },
        splitValues: { [a]: '60', [b]: '40' },
      },
      {
        ...emptyBill(context, a, '2026-10-04'),
        description: 'Cab',
        amountText: '900',
        multiPayer: true,
        payerAmounts: { [a]: '500', [c]: '400' },
        mode: 'shares',
        splitValues: { [a]: '2', [b]: '1', [c]: '3' },
      },
      {
        ...emptyBill(context, c, '2026-10-05'),
        description: 'Groceries',
        amountText: '1000',
        category: 'Groceries',
        mode: 'adjustment',
        splitValues: { [a]: '100', [b]: '-50' },
      },
    ]

    for (const form of forms) {
      const stored = saveAndRead(form, context)
      const reopened = billFromExpense(stored, context, a)
      const first = buildDraft(form, context)
      const again = buildDraft(reopened, context)
      expect(again).toEqual(first)
      expect(deriveBill(reopened, context).canSave).toBe(true)
    }
  })

  it('shows a foreign bill in the currency it was paid in', () => {
    const context = realContext()
    const [a] = context.memberIds
    const stored = saveAndRead(
      {
        ...emptyBill(context, a, '2026-10-01'),
        amountText: '12.5',
        spentCurrency: 'USD',
        rate: '83.42',
      },
      context,
    )
    const reopened = billFromExpense(stored, context, a)
    expect(reopened).toMatchObject({
      amountText: '12.50',
      spentCurrency: 'USD',
      rate: '83.42',
    })
  })

  it('saves an edit in place and keeps the bill in its repeat series', () => {
    const context = realContext()
    const [a, b] = context.memberIds
    const stored = saveAndRead(
      {
        ...emptyBill(context, a, '2026-10-01'),
        description: 'Rent',
        amountText: '100',
        repeat: 'monthly',
      },
      context,
    )
    const first = buildDraft(billFromExpense(stored, context, a), context)
    if (!first.ok) throw new Error(first.reason)
    const repeat = addExpense({
      ...first.draft,
      occurredOn: '2026-11-01',
      repeat: undefined,
      repeatOf: stored.id,
    })

    const edited = { ...billFromExpense(repeat, context, a), amountText: '120', payerId: b }
    const result = buildDraft(edited, context, repeat)
    if (!result.ok) throw new Error(result.reason)
    updateExpense(repeat.id, result.draft)

    const after = getState().expenses.find((e) => e.id === repeat.id)
    expect(after?.repeatOf).toBe(stored.id)
    expect(after?.payers).toEqual([{ personId: b, minor: '12000' }])
    expect(getState().expenses).toHaveLength(2)
  })
})
