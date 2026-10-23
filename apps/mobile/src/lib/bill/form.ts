import { formatMoney } from '@baaki/core/format'
import { FALLBACK_RATES_TO_INR, convertMoney } from '@baaki/core/fx'
import { fromMajor, money, sum, toMajorString, type Money } from '@baaki/core/money'
import type { Repeat } from '@baaki/core/recurring'
import {
  buildShares,
  evaluateAmount,
  type SplitMode,
  type SplitResult,
} from '@baaki/core/split'
import type { ExpenseDraft } from '@baaki/core/store/store'
import type { Expense } from '@baaki/core/store/types'
import { isIsoDate } from './dates'

/**
 * The add/edit bill screen's logic, kept out of the component so it can be tested.
 *
 * This is the site's `add-expense-sheet.tsx` taken apart: the same state, the same
 * derivations (calculator, conversion, `buildShares`, payers) and the same messages, in pure
 * functions. The component only holds a `BillForm` in state and draws what `deriveBill`
 * returns.
 */

/** Everything the person has typed or picked, as typed. Amounts stay strings until derived. */
export interface BillForm {
  description: string
  /** The calculator expression, in ASCII operators (`450+120*2`), in `spentCurrency`. */
  amountText: string
  /** The currency the bill was paid in; the group's own unless it was abroad. */
  spentCurrency: string
  /** 1 `spentCurrency` in the group's currency, as a decimal string. */
  rate: string
  category: string
  occurredOn: string
  repeat: Repeat | 'none'
  multiPayer: boolean
  /** The payer when one person paid. */
  payerId: string
  /** What each person paid, in the group's currency, when several did. */
  payerAmounts: Record<string, string>
  mode: SplitMode
  included: Record<string, boolean>
  /** What was typed per person for the split: amounts, percentages, shares, adjustments. */
  splitValues: Record<string, string>
}

/** What the screen knows about the group the bill belongs to. */
export interface BillContext {
  groupId: string
  /** The group's currency: every balance, payer and share is in it. */
  currency: string
  /** The group's members, in the order the screen lists them. */
  memberIds: string[]
  /**
   * Rotates which person absorbs the odd paisa. The site passes the group's expense count,
   * so the preview stays put while you type instead of reshuffling.
   */
  splitSeed: number
}

/** A new bill: everyone in, split equally, paid by `payerId`, dated `today`. */
export function emptyBill(ctx: BillContext, payerId: string, today: string): BillForm {
  return {
    description: '',
    amountText: '',
    spentCurrency: ctx.currency,
    rate: '1',
    category: 'General',
    occurredOn: today,
    repeat: 'none',
    multiPayer: false,
    payerId,
    payerAmounts: {},
    mode: 'equal',
    included: Object.fromEntries(ctx.memberIds.map((id) => [id, true])),
    splitValues: {},
  }
}

/**
 * The form for reopening a saved bill, so it shows the way it was entered: the amount in the
 * currency it was paid in, the payers, who was in, and the split values as typed (kept in
 * `splitValues` for exactly this, rather than worked back from the amounts).
 */
export function billFromExpense(
  expense: Expense,
  ctx: BillContext,
  fallbackPayerId: string,
): BillForm {
  const total = money(
    expense.shares.reduce((acc, s) => acc + BigInt(s.minor), 0n),
    ctx.currency,
  )
  return {
    description: expense.description,
    amountText: expense.original
      ? toMajorString(money(BigInt(expense.original.minor), expense.original.currency))
      : toMajorString(total),
    spentCurrency: expense.original?.currency ?? ctx.currency,
    rate: expense.original?.rateToGroupCurrency ?? '1',
    category: expense.category,
    occurredOn: expense.occurredOn,
    repeat: expense.repeat ?? 'none',
    multiPayer: expense.payers.length > 1,
    payerId: expense.payers[0]?.personId ?? fallbackPayerId,
    payerAmounts: Object.fromEntries(
      expense.payers.map((p) => [
        p.personId,
        toMajorString(money(BigInt(p.minor), ctx.currency)),
      ]),
    ),
    mode: expense.splitMode,
    included: Object.fromEntries(
      ctx.memberIds.map((id) => [
        id,
        expense.shares.some((s) => s.personId === id && BigInt(s.minor) !== 0n),
      ]),
    ),
    splitValues: { ...(expense.splitValues ?? {}) },
  }
}

/**
 * The rate to start from when the currency changes. Only meaningful when the group is in
 * rupees, because the indicative rates are to INR; otherwise the person types it.
 */
export function rateGuess(spentCurrency: string, groupCurrency: string): string {
  if (spentCurrency === groupCurrency) return '1'
  return groupCurrency === 'INR' ? (FALLBACK_RATES_TO_INR[spentCurrency] ?? '') : ''
}

/** Pick the currency the bill was paid in, and reset the rate to match. */
export function withSpentCurrency(
  form: BillForm,
  code: string,
  groupCurrency: string,
): BillForm {
  return { ...form, spentCurrency: code, rate: rateGuess(code, groupCurrency) }
}

/**
 * Switch between one payer and several.
 *
 * Going to several, the one payer so far is filled in with the whole amount, so the list
 * starts balanced and the person only moves money between rows. The site starts the rows
 * empty; this saves typing the total again on a phone.
 */
export function withMultiPayer(form: BillForm, on: boolean, total: Money | null): BillForm {
  if (!on) return { ...form, multiPayer: false }
  const untouched = Object.values(form.payerAmounts).every((v) => v.trim() === '')
  const payerAmounts =
    untouched && total && form.payerId
      ? { [form.payerId]: toMajorString(total) }
      : form.payerAmounts
  return { ...form, multiPayer: true, payerAmounts }
}

export interface BillView {
  /** The calculator's answer, in the currency spent. */
  spent: Money | null
  isForeign: boolean
  /** The bill in the group's currency: what is split and paid. */
  total: Money | null
  /** Under the amount: what the maths came to, or how to use it. */
  amountHint: string
  amountError?: string
  /** Under the rate, when the bill was paid in another currency. */
  rateHint?: string
  rateError?: string
  dateError?: string
  split: SplitResult | null
  /** Who paid what, in the group's currency, as it will be saved. */
  payers: { personId: string; minor: bigint }[]
  payerError?: string
  /** "adds up to …" under the split, once it is valid. */
  sharesTotal: Money | null
  /** Why Save is off, in words, or undefined when it is on. */
  blockReason?: string
  canSave: boolean
}

/** Everything the screen shows that is worked out from the form rather than typed. */
export function deriveBill(form: BillForm, ctx: BillContext): BillView {
  const { currency } = ctx
  const spent = evaluateAmount(form.amountText, form.spentCurrency)
  const isForeign = form.spentCurrency !== currency

  let total: Money | null = null
  if (spent) {
    if (!isForeign) total = spent
    else {
      try {
        total = convertMoney(spent, currency, form.rate)
      } catch {
        total = null
      }
    }
  }

  const typed = form.amountText.trim()
  const amountHint =
    spent && typed !== toMajorString(spent)
      ? `= ${formatMoney(spent)}`
      : 'Type the maths if you like. 450+120*2 works.'
  const amountError = typed !== '' && !spent ? 'That is not an amount.' : undefined

  const rateHint = isForeign
    ? total && spent
      ? `${formatMoney(spent)} becomes ${formatMoney(total)} in this group.`
      : 'Enter the rate you actually got. It is saved with the expense and never re-applied later.'
    : undefined
  const rateError = isForeign && !total && spent ? 'That rate is not a number.' : undefined

  const dateError = isIsoDate(form.occurredOn) ? undefined : 'That is not a date.'

  const split = total
    ? buildShares(
        total,
        form.mode,
        ctx.memberIds.map((id) => ({
          ref: id,
          selected: form.included[id] ?? false,
          value: form.splitValues[id],
        })),
        ctx.splitSeed,
      )
    : null

  let payers: { personId: string; minor: bigint }[] = []
  if (total) {
    if (!form.multiPayer) {
      payers = ctx.memberIds.includes(form.payerId)
        ? [{ personId: form.payerId, minor: total.minor }]
        : []
    } else {
      payers = ctx.memberIds
        .map((id) => {
          const raw = form.payerAmounts[id]?.trim()
          if (!raw) return null
          try {
            return { personId: id, minor: fromMajor(raw, currency).minor }
          } catch {
            return null
          }
        })
        .filter((p): p is { personId: string; minor: bigint } => p !== null && p.minor > 0n)
    }
  }

  const paidTotal = payers.reduce((acc, p) => acc + p.minor, 0n)
  const payerError =
    total && form.multiPayer && paidTotal !== total.minor
      ? `Payers add up to ${formatMoney(money(paidTotal, currency))}, not ${formatMoney(total)}.`
      : undefined

  const sharesTotal =
    total && split && !split.error
      ? sum(
          split.shares.map((s) => s.amount),
          currency,
        )
      : null

  const blockReason = (() => {
    if (typed === '') return 'Enter the amount first.'
    if (amountError) return amountError
    if (spent && spent.minor <= 0n) return 'The amount has to be more than zero.'
    if (rateError) return rateError
    if (!total) return 'Enter the rate you actually got.'
    if (total.minor <= 0n) return 'That comes to nothing in this group’s currency.'
    if (dateError) return dateError
    if (split?.error) return split.error
    if (payerError) return payerError
    if (payers.length === 0) return 'Pick who paid.'
    // The ledger and the database both refuse a bill that does not balance; this says so
    // before either has to.
    if (sharesTotal?.minor !== total.minor || paidTotal !== total.minor) {
      return 'The payers and the split do not add up to the same amount.'
    }
    return undefined
  })()

  return {
    spent,
    isForeign,
    total,
    amountHint,
    amountError,
    rateHint,
    rateError,
    dateError,
    split,
    payers,
    payerError,
    sharesTotal,
    blockReason,
    canSave: blockReason === undefined,
  }
}

/**
 * The draft `addExpense` / `updateExpense` take, or why there is none.
 *
 * Built from the same `deriveBill` the screen draws, so what is saved is exactly what was
 * shown. `splitValues` is kept for every mode but equal (as the site does) so reopening the
 * bill restores the inputs; `repeatOf` is carried over from the bill being edited so a
 * repeat stays in its series.
 */
export function buildDraft(
  form: BillForm,
  ctx: BillContext,
  existing?: Pick<Expense, 'repeatOf'>,
): { ok: true; draft: ExpenseDraft } | { ok: false; reason: string } {
  const view = deriveBill(form, ctx)
  if (!view.canSave || !view.total || !view.split || view.split.error) {
    return { ok: false, reason: view.blockReason ?? 'This bill cannot be saved yet.' }
  }
  const shares = view.split.shares.map((s) => ({ personId: s.ref, minor: s.amount.minor }))
  // Only what was typed for people still in the split, so a value left behind on someone
  // taken out does not come back when the bill is reopened.
  const splitValues =
    form.mode === 'equal'
      ? undefined
      : Object.fromEntries(
          Object.entries(form.splitValues).filter(
            ([id, value]) =>
              form.included[id] && ctx.memberIds.includes(id) && value !== '',
          ),
        )

  return {
    ok: true,
    draft: {
      groupId: ctx.groupId,
      description: form.description,
      category: form.category,
      occurredOn: form.occurredOn,
      splitMode: form.mode,
      payers: view.payers,
      shares,
      splitValues,
      repeat: form.repeat === 'none' ? undefined : form.repeat,
      repeatOf: existing?.repeatOf,
      original:
        view.isForeign && view.spent
          ? {
              currency: form.spentCurrency,
              minor: view.spent.minor,
              rateToGroupCurrency: form.rate.trim(),
            }
          : undefined,
    },
  }
}

/** The Save button's words, as the site's: the amount once there is one. */
export function saveLabel(editing: boolean, total: Money | null): string {
  if (editing) return total ? `Save ${formatMoney(total)}` : 'Save changes'
  return total ? `Add ${formatMoney(total)}` : 'Add expense'
}
