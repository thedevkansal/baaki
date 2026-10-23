/**
 * A bill's date, as the plain `YYYY-MM-DD` string core keeps everywhere (see
 * `@baaki/core/recurring`): a bill belongs to a calendar day, not an instant.
 *
 * The app has no native date picker (adding a native module needs a new dev build), so the
 * date is typed or stepped a day at a time, and these keep that honest.
 */

const pad = (value: number, width = 2) => String(value).padStart(width, '0')

/**
 * Today on the phone's own calendar.
 *
 * The site starts from `toISOString()`, which is today in UTC: before 5:30 in the morning in
 * India that is still yesterday. The phone knows its own day, so the app uses it.
 */
export function localToday(now: Date = new Date()): string {
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** True for a real calendar day written as `YYYY-MM-DD` (so not 2026-02-30). */
export function isIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false
  const [year, month, day] = match.slice(1).map(Number)
  if (month < 1 || month > 12 || day < 1) return false
  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/**
 * The day `days` away from `date`. Done in UTC on a date with no time, so no timezone or
 * daylight-saving change can move it. An unreadable date is returned unchanged.
 */
export function shiftDay(date: string, days: number): string {
  if (!isIsoDate(date)) return date
  const [year, month, day] = date.split('-').map(Number)
  const stepped = new Date(Date.UTC(year, month - 1, day + days))
  return `${pad(stepped.getUTCFullYear(), 4)}-${pad(stepped.getUTCMonth() + 1)}-${pad(stepped.getUTCDate())}`
}
