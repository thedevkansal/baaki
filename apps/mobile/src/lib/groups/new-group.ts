/** The longest name the site's inputs accept, kept the same so a name survives a sync. */
export const NAME_MAX = 80

/**
 * Add whatever was typed to the list of people for a new group.
 *
 * The site takes one comma-separated field; on a phone each name becomes a row you can take
 * back out, but commas still work, so pasting "Priya, Rahul, Aman" adds all three. A name
 * already on the list (ignoring case) is skipped, because on a touch keyboard a second tap
 * on Add is far more likely than two different people with the same name.
 */
export function addNames(list: readonly string[], typed: string): string[] {
  const seen = new Set(list.map((name) => name.toLowerCase()))
  const next = [...list]
  for (const raw of typed.split(/[,\n]/)) {
    const name = raw.trim().slice(0, NAME_MAX).trim()
    if (!name || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    next.push(name)
  }
  return next
}

/** How a currency reads in the picker: the code, with rupees spelled out as on the site. */
export function currencyLabel(code: string): string {
  return code === 'INR' ? 'INR, Indian rupee' : code
}
