import 'server-only'
import { and, eq } from 'drizzle-orm'
import type { Caller } from '@/lib/auth/identity'
import { nudges, participants } from '@/db/schema'
import { adminSeat, seatOf, serverGroup, type Answer, type Db } from './seats'

/**
 * Take somebody out of a shared group.
 *
 * The group's owner only. Everybody pushes the whole group, so without this
 * any member could quietly drop any other member, and the person who would
 * find out last is the one who was removed.
 */
export async function removeParticipant(
  db: Db,
  who: Caller,
  localGroupId: string,
  personLocalId: string,
): Promise<Answer> {
  const group = await serverGroup(db, localGroupId)
  if (!group) return { ok: false, message: 'That group is not shared.' }

  const seat = await adminSeat(db, group.id, who)
  if (!seat)
    return { ok: false, message: 'Only an admin of this group can remove someone.' }
  if (seat.localId === personLocalId) {
    return { ok: false, message: 'You cannot remove yourself from your own group.' }
  }

  /**
   * The foreign keys from expense rows are ON DELETE RESTRICT, so somebody who
   * is on a bill cannot be deleted and Postgres says so. That is the invariant
   * doing its job: removing them would leave a balance owed to nobody.
   */
  try {
    await db
      .delete(participants)
      .where(
        and(eq(participants.groupId, group.id), eq(participants.localId, personLocalId)),
      )
    return { ok: true }
  } catch {
    return { ok: false, message: 'They are on a bill in this group, so they have to stay.' }
  }
}

/**
 * Hand somebody else the keys.
 *
 * An admin can make another member an admin, and cannot demote anybody:
 * a group whose only admin lost their phone should be rescuable, and a group
 * where two admins can strip each other should not exist.
 */
export async function makeAdmin(
  db: Db,
  who: Caller,
  localGroupId: string,
  personLocalId: string,
): Promise<Answer> {
  const group = await serverGroup(db, localGroupId)
  if (!group) return { ok: false, message: 'That group is not shared.' }

  const seat = await adminSeat(db, group.id, who)
  if (!seat) return { ok: false, message: 'Only an admin can make somebody else one.' }

  const changed = await db
    .update(participants)
    .set({ role: 'admin' })
    .where(and(eq(participants.groupId, group.id), eq(participants.localId, personLocalId)))
    .returning({ id: participants.id })

  if (changed.length === 0) return { ok: false, message: 'They are not in this group.' }
  return { ok: true }
}

/**
 * Ask somebody in the group to add their UPI ID.
 *
 * The alternative was a sentence telling you to go and ask them yourself,
 * through some other app, which is the friction this product exists to remove.
 * Asking twice is the same ask: the unique index makes a second press a no-op
 * rather than a second thing in their list.
 */
export async function sendNudge(
  db: Db,
  who: Caller,
  localGroupId: string,
  toPersonLocalId: string,
): Promise<Answer> {
  const group = await serverGroup(db, localGroupId)
  if (!group) return { ok: false, message: 'That group is not shared.' }

  const from = await seatOf(db, group.id, who)
  if (!from) return { ok: false, message: 'This device is not in that group.' }

  const [to] = await db
    .select({ id: participants.id })
    .from(participants)
    .where(
      and(eq(participants.groupId, group.id), eq(participants.localId, toPersonLocalId)),
    )
    .limit(1)
  if (!to) return { ok: false, message: 'They are not in this group.' }

  await db
    .insert(nudges)
    .values({
      groupId: group.id,
      fromParticipantId: from.id,
      toParticipantId: to.id,
      kind: 'add-upi',
    })
    .onConflictDoNothing()

  return { ok: true }
}
