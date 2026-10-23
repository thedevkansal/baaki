import { formatMoney } from '@baaki/core/format'
import type { Provenance, Transfer } from '@baaki/core/ledger/types'
import type { Money } from '@baaki/core/money'
import { personIdOf } from '@baaki/core/store/use-store'

export interface Explanation {
  /** How simplifying changed the group as a whole. */
  summary: string
  /** Debts you genuinely owed that this payment stands for. */
  replaces: { label: string; amount: Money }[]
  /** Debts owed to you that were netted off on the way. */
  offsets: { label: string; amount: Money }[]
  /** Whether the payment is a clean swap for those debts, or your net position. */
  closing: string
}

/**
 * "Why this?" for one transfer, in the site's words.
 *
 * Simplifying a group means you may pay somebody you never bought anything
 * with, which looks like a mistake unless the screen says what it replaced.
 */
export function explainTransfer(input: {
  transfer: Transfer
  provenance: Provenance
  transferCount: number
  pairwiseCount: number
  nameOf: (personId: string) => string
}): Explanation {
  const { transfer, provenance, transferCount, pairwiseCount, nameOf } = input
  return {
    summary:
      transferCount < pairwiseCount
        ? `Instead of ${pairwiseCount} separate payments across the group, everyone clears in ${transferCount}.`
        : 'Nothing to collapse here yet - this is money you owe directly.',
    replaces: provenance.replaces.map((debt) => ({
      label: `You owed ${nameOf(personIdOf(debt.to))}`,
      amount: debt.amount,
    })),
    offsets: provenance.offsets.map((debt) => ({
      label: `${nameOf(personIdOf(debt.from))} owed you`,
      amount: debt.amount,
    })),
    closing: provenance.exact
      ? `Paying ${nameOf(personIdOf(transfer.to))} ${formatMoney(transfer.amount)} settles exactly those debts.`
      : 'Because money is owed to you as well, this payment is your net position rather than a straight swap for any one debt.',
  }
}
