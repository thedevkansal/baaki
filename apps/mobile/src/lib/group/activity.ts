import type { Transfer } from '@baaki/core/ledger/types'
import { dueOccurrences } from '@baaki/core/recurring'
import type { Expense, Group, Settlement } from '@baaki/core/store/types'

/** One line in a group's activity: a bill or a payment. */
export type ActivityItem =
  | { kind: 'expense'; at: string; expense: Expense }
  | { kind: 'settlement'; at: string; settlement: Settlement }

/**
 * Bills and payments in one list, newest first.
 *
 * The site lists confirmed payments only, with the waiting and disputed ones in
 * their own panel above. The app lists every payment here as well, with its
 * status, so "did I already pay Priya?" has one place to look whatever the
 * answer is. Ties keep bills before payments and otherwise the stored order.
 */
export function buildActivity(
  expenses: Expense[],
  settlements: Settlement[],
): ActivityItem[] {
  const items: ActivityItem[] = [
    ...expenses.map((expense) => ({
      kind: 'expense' as const,
      at: expense.occurredOn,
      expense,
    })),
    ...settlements.map((settlement) => ({
      kind: 'settlement' as const,
      at: settlement.createdAt.slice(0, 10),
      settlement,
    })),
  ]
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => b.item.at.localeCompare(a.item.at) || a.index - b.index)
    .map(({ item }) => item)
}

/**
 * The words an item can be found by: a bill's description, category and payers;
 * a payment's two people, method, and the words people actually type when
 * hunting for one.
 */
export function searchText(item: ActivityItem, nameOf: (id: string) => string): string {
  const parts =
    item.kind === 'expense'
      ? [
          item.expense.description,
          item.expense.category,
          ...item.expense.payers.map((p) => nameOf(p.personId)),
        ]
      : [
          'settlement payment paid settled',
          nameOf(item.settlement.fromId),
          nameOf(item.settlement.toId),
          item.settlement.method,
          item.settlement.status,
        ]
  return parts.join(' ').toLowerCase()
}

/** Activity narrowed to what matches the search box. An empty box matches all. */
export function filterActivity(
  items: ActivityItem[],
  query: string,
  nameOf: (id: string) => string,
): ActivityItem[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return items
  return items.filter((item) => searchText(item, nameOf).includes(needle))
}

/** How a payment's status reads in the activity list. */
export function settlementStatusLabel(status: Settlement['status']): string {
  return {
    confirmed: 'Settled',
    proposed: 'Waiting to be confirmed',
    disputed: 'Not arrived',
  }[status]
}

/**
 * "You paid Priya", "Priya paid you", "Priya paid Rahul": a payment from the
 * reader's side.
 */
export function settlementTitle(
  settlement: Settlement,
  myId: string,
  nameOf: (id: string) => string,
): string {
  if (settlement.fromId === myId) return `You paid ${nameOf(settlement.toId)}`
  const to = settlement.toId === myId ? 'you' : nameOf(settlement.toId)
  return `${nameOf(settlement.fromId)} paid ${to}`
}

/**
 * Whether this device may undo a payment. The server lets only the two people
 * in it, or an admin, take one back, so nobody else is offered it. A group only
 * on this device has nobody else to ask.
 */
export function canUndoSettlement(
  settlement: Settlement,
  group: Group,
  myId: string,
): boolean {
  return (
    !group.shared ||
    settlement.fromId === myId ||
    settlement.toId === myId ||
    group.owner === true
  )
}

/**
 * The transfers that are yours to make, with their index into the ledger's
 * transfers, which is also the index of their provenance ("Why this?").
 */
export function myTransfers(
  transfers: Transfer[],
  myId: string,
  personIdOf: (ref: Transfer['from']) => string,
): { transfer: Transfer; index: number }[] {
  return transfers
    .map((transfer, index) => ({ transfer, index }))
    .filter(({ transfer }) => personIdOf(transfer.from) === myId)
}

/**
 * Repeats that have come due but have not been entered.
 *
 * Nothing is created automatically: a bill appearing without you putting it
 * there is a bill you then have to check, so the screen offers and waits.
 */
export function dueSeries(
  expenses: Expense[],
  today: string,
): { template: Expense; due: string[] }[] {
  return expenses
    .filter((expense) => expense.repeat)
    .map((template) => {
      const entered = expenses
        .filter((e) => e.id === template.id || e.repeatOf === template.id)
        .map((e) => e.occurredOn)
      return {
        template,
        due: dueOccurrences(template.occurredOn, template.repeat!, entered, today),
      }
    })
    .filter((series) => series.due.length > 0)
}

/** A bill's total, which is what its shares add up to. */
export function expenseTotal(expense: Expense): bigint {
  return expense.shares.reduce((acc, s) => acc + BigInt(s.minor), 0n)
}

/** Somebody's share of a bill, zero when they are not on it. */
export function shareOf(expense: Expense, personId: string): bigint {
  return BigInt(expense.shares.find((s) => s.personId === personId)?.minor ?? '0')
}
