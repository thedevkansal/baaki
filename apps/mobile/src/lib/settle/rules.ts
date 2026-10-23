import { exponentOf, fromMajor, money, type Money } from '@baaki/core/money'
import type { Transfer } from '@baaki/core/ledger/types'
import type { Settlement } from '@baaki/core/store/types'
import { isValidVpa } from '@baaki/core/upi/link'

/**
 * The settle screen's rules, kept free of React Native so they can be tested
 * under Node. They mirror the site's settle sheet and group page
 * (`apps/web/src/components/app/settle-sheet.tsx`, `app/app/g/[groupId]/page.tsx`).
 */

/** A ledger participant reference for a person, as `useGroupLedger` builds them. */
const refOf = (personId: string) => `user:${personId}`

/**
 * What can be said about the payee's UPI ID, which decides what the screen
 * offers.
 *
 * In a shared group a UPI ID is its owner's to set and nobody else's: one typed
 * by anybody else is a payment to a stranger waiting to happen, and Baaki
 * cannot see the payment to catch it. So it is never typable there, and one
 * that is present on somebody who has not joined was typed by whoever set the
 * group up, and is flagged. A group still only on this device has no "them" to
 * have set it, so it stays typable.
 */
export type PayeeVpa =
  /** A group only on this device: this phone keeps their details. */
  | { kind: 'typable' }
  /** Shared, and they set it themselves. */
  | { kind: 'own'; vpa: string }
  /** Shared, but they have not joined, so somebody else typed it. */
  | { kind: 'unverified'; vpa: string }
  /** Shared, joined, and no UPI ID: only they can add it, so ask them. */
  | { kind: 'ask' }
  /** Shared, not joined, no UPI ID: send them the group. */
  | { kind: 'invite' }

export function payeeVpa(input: {
  shared: boolean
  joined: boolean
  vpa: string | undefined
}): PayeeVpa {
  if (!input.shared) return { kind: 'typable' }
  const vpa = (input.vpa ?? '').trim()
  if (isValidVpa(vpa))
    return input.joined ? { kind: 'own', vpa } : { kind: 'unverified', vpa }
  return input.joined ? { kind: 'ask' } : { kind: 'invite' }
}

/**
 * Whether this device may offer to undo a payment.
 *
 * The server lets only the two people in a payment, or an admin, undo it, so
 * nobody else is offered the button. A group only on this device has nobody
 * else to ask.
 */
export function canUndo(
  settlement: Pick<Settlement, 'fromId' | 'toId'>,
  who: { shared: boolean; myId: string; admin: boolean },
): boolean {
  return (
    !who.shared ||
    settlement.fromId === who.myId ||
    settlement.toId === who.myId ||
    who.admin
  )
}

/**
 * The payments that concern this screen, sorted into what each side can do.
 *
 * With `withId`, only the ones between you and that person; without it, every
 * one that waits on you.
 */
export interface SettlementsAtHand {
  /** Somebody says they paid you: yours alone to confirm or turn down. */
  waitingForYou: Settlement[]
  /** You said you paid: waiting for them, and yours to undo. */
  yourProposals: Settlement[]
  /** They said your payment did not arrive: yours to ask again or clear. */
  turnedDown: Settlement[]
  /** Confirmed payments between the two of you, newest first. */
  settled: Settlement[]
}

export function settlementsAtHand(
  settlements: readonly Settlement[],
  myId: string,
  withId?: string,
): SettlementsAtHand {
  const between = (s: Settlement) =>
    withId === undefined ||
    (s.fromId === myId && s.toId === withId) ||
    (s.fromId === withId && s.toId === myId)
  const relevant = settlements.filter(between)
  const newestFirst = (a: Settlement, b: Settlement) =>
    b.createdAt.localeCompare(a.createdAt)

  return {
    waitingForYou: relevant
      .filter((s) => s.status === 'proposed' && s.toId === myId)
      .sort(newestFirst),
    yourProposals: relevant
      .filter((s) => s.status === 'proposed' && s.fromId === myId)
      .sort(newestFirst),
    turnedDown: relevant
      .filter((s) => s.status === 'disputed' && s.fromId === myId)
      .sort(newestFirst),
    settled: withId
      ? relevant.filter((s) => s.status === 'confirmed').sort(newestFirst)
      : [],
  }
}

/**
 * What you owe somebody, as the group screen suggests it.
 *
 * The simplified transfer first, because that is the payment the group screen
 * offers. Failing that, your direct debt to them (the person screen's "Settle
 * with"), which is what is left when simplification routes your debt to
 * somebody else or is switched off. Null when you owe them nothing.
 */
export function owedTo(input: {
  transfers: readonly Transfer[]
  yourSplit: readonly { person: { id: string }; amount: Money }[]
  myId: string
  withId: string
}): Money | null {
  const transfer = input.transfers.find(
    (t) => t.from === refOf(input.myId) && t.to === refOf(input.withId),
  )
  if (transfer && transfer.amount.minor > 0n) return transfer.amount
  const direct = input.yourSplit.find((s) => s.person.id === input.withId)
  if (direct && direct.amount.minor < 0n)
    return money(-direct.amount.minor, direct.amount.currency)
  return null
}

/**
 * What is still to pay once the payments you have already recorded are taken
 * off.
 *
 * A recorded payment does not move a balance until the payee confirms it, so
 * without this the screen would keep saying "you owe" straight after "I paid"
 * and invite paying twice.
 */
export function leftToPay(
  owed: Money,
  yourProposals: readonly Pick<Settlement, 'minor'>[],
): Money {
  const recorded = yourProposals.reduce((total, s) => total + BigInt(s.minor), 0n)
  const left = owed.minor - recorded
  return money(left > 0n ? left : 0n, owed.currency)
}

export type ParsedAmount = { ok: true; amount: Money } | { ok: false; message: string }

/**
 * Read a typed amount as exact minor units.
 *
 * Goes through core's `fromMajor`, which never touches a float, so what is
 * recorded is exactly what was typed.
 */
export function parseAmount(text: string, currency: string): ParsedAmount {
  if (text.trim() === '') return { ok: false, message: 'Enter an amount.' }
  let amount: Money
  try {
    amount = fromMajor(text, currency)
  } catch {
    const places = exponentOf(currency)
    return /\.\d*$/.test(text.trim()) && /^[\d,\s]*\.\d+$/.test(text.trim())
      ? {
          ok: false,
          message:
            places === 0
              ? `${currency} has no decimal places.`
              : `${currency} has at most ${places} decimal place${places === 1 ? '' : 's'}.`,
        }
      : { ok: false, message: 'That is not an amount.' }
  }
  if (amount.minor <= 0n)
    return { ok: false, message: 'The amount has to be more than zero.' }
  return { ok: true, amount }
}

/** Which method "I paid" records: UPI when the screen offered a UPI payment. */
export function methodFor(upiOffered: boolean): Settlement['method'] {
  return upiOffered ? 'upi' : 'other'
}
