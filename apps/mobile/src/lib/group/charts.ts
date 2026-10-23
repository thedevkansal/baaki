import type { Expense, Person } from '@baaki/core/store/types'

export interface CategoryRow {
  label: string
  /** Minor units spent in this category. */
  value: bigint
}

export interface PersonRow {
  person: Person
  /** Minor units this person put down. */
  paid: bigint
  /** Minor units of shares this person used. */
  consumed: bigint
}

export interface ChartData {
  total: bigint
  byCategory: CategoryRow[]
  byPerson: PersonRow[]
  categoryMax: bigint
  personMax: bigint
}

/**
 * The two questions a group asks of its charts, as on the site: where did the
 * money go, and who has been carrying it. All sums stay in bigint minor units.
 */
export function chartData(expenses: Expense[], members: Person[]): ChartData {
  const categories = new Map<string, bigint>()
  const paid = new Map<string, bigint>()
  const consumed = new Map<string, bigint>()
  let total = 0n

  for (const expense of expenses) {
    const amount = expense.shares.reduce((acc, s) => acc + BigInt(s.minor), 0n)
    total += amount
    categories.set(expense.category, (categories.get(expense.category) ?? 0n) + amount)
    for (const p of expense.payers) {
      paid.set(p.personId, (paid.get(p.personId) ?? 0n) + BigInt(p.minor))
    }
    for (const s of expense.shares) {
      consumed.set(s.personId, (consumed.get(s.personId) ?? 0n) + BigInt(s.minor))
    }
  }

  const byCategory = [...categories.entries()]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => (b.value > a.value ? 1 : b.value < a.value ? -1 : 0))
  const byPerson = members.map((person) => ({
    person,
    paid: paid.get(person.id) ?? 0n,
    consumed: consumed.get(person.id) ?? 0n,
  }))

  const max = (values: bigint[]) => values.reduce((acc, v) => (v > acc ? v : acc), 0n)

  return {
    total,
    byCategory,
    byPerson,
    categoryMax: max(byCategory.map((r) => r.value)),
    personMax: max(byPerson.flatMap((r) => [r.paid, r.consumed])),
  }
}

/**
 * A bar's length as a share of the longest, from bigints by integer division,
 * so huge totals keep their proportion. A drawing, never an amount.
 */
export function fractionOf(value: bigint, max: bigint): number {
  if (max <= 0n || value <= 0n) return 0
  return Number((value * 10000n) / max) / 10000
}

/** A whole percentage of the total, for the category rows. */
export function percentOf(value: bigint, total: bigint): number {
  if (total <= 0n) return 0
  return Number((value * 100n + total / 2n) / total)
}
