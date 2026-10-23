import { add, zero, type Money } from '@baaki/core/money'
import type { Person } from '@baaki/core/store/types'

/**
 * Where you stand across every group, one total per currency.
 *
 * The site shows a single total only when every group is in rupees, because adding a dollar
 * balance to a rupee one is not a number. A phone has room for a short list instead, so a
 * dollar trip gets its own line rather than hiding the whole position. Currencies come out
 * in the order their first group appears, so the list does not reshuffle as balances move.
 *
 * `square` is true when nothing is owed either way; `totals` then holds one zero (in the
 * first group's currency) so the screen still has a figure to draw. Otherwise it holds only
 * the currencies that are not settled.
 */
export function overallPositions(summaries: readonly { yourNet: Money }[]): {
  square: boolean
  totals: Money[]
} {
  const byCurrency = new Map<string, Money>()
  for (const { yourNet } of summaries) {
    const sofar = byCurrency.get(yourNet.currency) ?? zero(yourNet.currency)
    byCurrency.set(yourNet.currency, add(sofar, yourNet))
  }
  const all = [...byCurrency.values()]
  const open = all.filter((total) => total.minor !== 0n)
  if (open.length === 0) return { square: true, totals: all.slice(0, 1) }
  return { square: false, totals: open }
}

/** The line under an overall total, as the site words it. */
export function overallPhrase(total: Money): string {
  if (total.minor < 0n) return 'you owe, across every group'
  if (total.minor > 0n) return 'owed to you, across every group'
  return 'everything is square'
}

/** The small label under a group's balance in the list. */
export function rowPhrase(net: Money): string {
  if (net.minor < 0n) return 'you owe'
  if (net.minor > 0n) return 'you get'
  return 'settled'
}

/** "3 people · 1 expense", pluralised the way the site does it. */
export function groupMeta(people: number, expenses: number): string {
  return `${people} ${people === 1 ? 'person' : 'people'} · ${expenses} ${
    expenses === 1 ? 'expense' : 'expenses'
  }`
}

/**
 * Whether the person holding the phone has given a name yet.
 *
 * "You" is what a screen calls them, not a name they chose; older devices stored it as one,
 * so it counts as unset too. Anything that puts a name in front of other people asks for a
 * real one first.
 */
export function isUnnamed(me: Pick<Person, 'name'> | undefined): boolean {
  return !me?.name || me.name === 'You'
}
