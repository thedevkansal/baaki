import type { Expense, Group, Person, Settlement } from '@baaki/core/store/types'

/**
 * What this device may do about one person in one group.
 *
 * Your own name and UPI ID are yours. Everyone else's are theirs the moment
 * they have a phone of their own in the group: nobody else can spell their name
 * for them, and a UPI ID typed by somebody else sends money to a stranger.
 * Until they turn up, their name is a placeholder an admin can still fix.
 * Removing anybody is an admin's alone; in a group only on this device, this
 * device is the admin.
 */
export interface PersonPermissions {
  isMe: boolean
  /** Shared, and they have opened the invite and taken their seat. */
  joined: boolean
  isAdmin: boolean
  /** Whether this device holds an admin seat (always, for a local group). */
  iAmAdmin: boolean
  canRename: boolean
  canEditVpa: boolean
  canRemove: boolean
  /** Admins can make admins and never demote, so this is only offered upwards. */
  canMakeAdmin: boolean
  /** Ask them inside Baaki to add their UPI ID: joined, with none set. */
  canNudge: boolean
  /** They have not joined a shared group: send them the group instead. */
  shouldInvite: boolean
}

export function personPermissions(
  person: Person,
  group: Group,
  myId: string,
): PersonPermissions {
  const isMe = person.id === myId
  const shared = Boolean(group.shared)
  const joined = shared && (group.claimed ?? []).includes(person.id)
  const iAmAdmin = shared ? group.owner === true : true
  const isAdmin = (group.admins ?? []).includes(person.id)
  const hasVpa = Boolean(person.vpa?.trim())
  return {
    isMe,
    joined,
    isAdmin,
    iAmAdmin,
    canRename: isMe || (iAmAdmin && !joined),
    canEditVpa: isMe,
    canRemove: !isMe && iAmAdmin,
    canMakeAdmin: shared && !isMe && iAmAdmin && !isAdmin,
    canNudge: shared && !isMe && joined && !hasVpa,
    shouldInvite: shared && !isMe && !joined,
  }
}

/**
 * How much to trust a UPI ID shown for somebody: one they set themselves, or one
 * somebody else typed for a person who has not joined, which has to be checked
 * with them before anybody pays it. `null` when there is nothing to say.
 */
export function vpaProvenance(
  person: Person,
  group: Group,
  myId: string,
): 'theirs' | 'typed-by-someone' | null {
  if (!person.vpa || person.id === myId || !group.shared) return null
  return (group.claimed ?? []).includes(person.id) ? 'theirs' : 'typed-by-someone'
}

export interface PersonSummary {
  /** Bills they paid for or have a share in. */
  bills: Expense[]
  /** Minor units they put down across those bills. */
  putIn: bigint
  /** Minor units of shares they used. */
  used: bigint
  /**
   * On a bill or a payment, which is what stops them being removed: their
   * share would be owed by nobody.
   */
  onSomething: boolean
}

export function personSummary(
  personId: string,
  expenses: Expense[],
  settlements: Settlement[],
): PersonSummary {
  const bills = expenses.filter(
    (expense) =>
      expense.shares.some((s) => s.personId === personId && BigInt(s.minor) !== 0n) ||
      expense.payers.some((p) => p.personId === personId),
  )
  const sumFor = (rows: { personId: string; minor: string }[]) =>
    rows.reduce((acc, r) => (r.personId === personId ? acc + BigInt(r.minor) : acc), 0n)
  return {
    bills,
    putIn: bills.reduce((acc, e) => acc + sumFor(e.payers), 0n),
    used: bills.reduce((acc, e) => acc + sumFor(e.shares), 0n),
    onSomething:
      bills.length > 0 ||
      settlements.some((s) => s.fromId === personId || s.toId === personId),
  }
}
