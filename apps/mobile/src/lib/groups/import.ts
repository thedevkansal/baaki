import { money, type Money } from '@baaki/core/money'
import type { ImportResult } from '@baaki/core/import-splitwise'

/**
 * A group name from the exported file's name: "goa_trip-2024.csv" reads "goa trip 2024".
 * Splitwise names the file after the group, so this is usually right first time.
 */
export function groupNameFromFile(fileName: string | undefined): string {
  if (!fileName) return ''
  return fileName
    .replace(/\.csv$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim()
}

/**
 * Which of the exported people is the one importing. Splitwise writes first names, so an
 * exact match (ignoring case) on the name used here is taken; otherwise the first person,
 * for them to change.
 */
export function guessMe(people: readonly string[], myName: string): string {
  const mine = people.find((name) => name.toLowerCase() === myName.trim().toLowerCase())
  return mine ?? people[0] ?? ''
}

/** What every bill in the file adds up to, for the "Found" line. */
export function importTotal(parsed: Pick<ImportResult, 'rows' | 'currency'>): Money {
  return money(
    parsed.rows.reduce((acc, row) => acc + row.cost.minor, 0n),
    parsed.currency,
  )
}

/** "1 bill" / "3 bills". */
export function billCount(count: number): string {
  return `${count} ${count === 1 ? 'bill' : 'bills'}`
}
