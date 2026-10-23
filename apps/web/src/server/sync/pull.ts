import 'server-only'
import { eq } from 'drizzle-orm'
import type { Caller } from '@/lib/auth/identity'
import { groups, participants } from '@/db/schema'
import type { GroupPayload } from '@baaki/core/sync/payload'
import { readGroup, seatOf, type Db } from './seats'

export interface PullResult {
  ok: boolean
  message?: string
  payload?: GroupPayload
  /** The local id of the person this device is in that group. */
  meId?: string
}

/** Pull the current server copy of a group this device already belongs to. */
export async function pullGroup(
  db: Db,
  who: Caller,
  localGroupId: string,
): Promise<PullResult> {
  const [group] = await db
    .select({ id: groups.id })
    .from(groups)
    .where(eq(groups.localId, localGroupId))
    .limit(1)
  if (!group) return { ok: false, message: 'That group is not shared.' }

  // A group's ledger, names and UPI IDs are for the people in it. The local id
  // alone is not a credential: it sits in every member's address bar.
  const seat = await seatOf(db, group.id, who)
  if (!seat) return { ok: false, message: 'This device is not in that group.' }

  const payload = await readGroup(db, group.id, who)
  if (!payload) return { ok: false, message: 'That group could not be read.' }
  return { ok: true, payload, meId: seat.localId }
}

/**
 * The groups this account has a seat in, by local id.
 *
 * What makes signing in worth it: on a new phone, or after clearing the
 * browser, these are pulled back down. Without it an account remembered which
 * groups were yours and had no way to give them back.
 *
 * Takes only the account, not a whole caller: a device that has never signed
 * in has no groups to be given back, whatever seats it holds.
 */
export async function accountGroups(db: Db, userId: string | null): Promise<string[]> {
  if (!userId) return []

  const rows = await db
    .selectDistinct({ localId: groups.localId })
    .from(participants)
    .innerJoin(groups, eq(groups.id, participants.groupId))
    .where(eq(participants.userId, userId))
  return rows.map((row) => row.localId)
}
