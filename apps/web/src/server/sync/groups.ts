import 'server-only'
import { and, asc, eq, exists, isNotNull, ne, or } from 'drizzle-orm'
import type { Caller } from '@/lib/auth/identity'
import {
  expensePayers,
  expenseShares,
  expenses,
  groups,
  participants,
  settlements,
} from '@/db/schema'
import { adminSeat, seatOf, serverGroup, type Answer, type Db } from './seats'

/**
 * Mark a bill deleted for everyone. Tombstoned, never removed, so a peer that
 * has not pulled cannot bring it back.
 *
 * Anybody in the group may, as anybody in it may edit a bill: a shared ledger
 * where only the person who typed a bill can fix it is one people stop using.
 * Somebody outside it may not, which this used to allow.
 */
export async function removeExpense(
  db: Db,
  who: Caller,
  localGroupId: string,
  expenseLocalId: string,
): Promise<Answer> {
  const group = await serverGroup(db, localGroupId)
  if (!group) return { ok: false, message: 'That group is not shared.' }

  const seat = await seatOf(db, group.id, who)
  if (!seat) return { ok: false, message: 'This device is not in that group.' }

  await db
    .update(expenses)
    .set({ deletedAt: new Date() })
    .where(and(eq(expenses.groupId, group.id), eq(expenses.localId, expenseLocalId)))
  return { ok: true }
}

/**
 * Leave a shared group. Everybody else keeps it.
 *
 * Deleting a group on one device used to be silent: the rows stayed in
 * Postgres with the seat still attached, so an account went on collecting
 * groups its owner could no longer see. It then went the other way, and any
 * admin deleting their own copy deleted everyone's. Leaving and deleting for
 * everyone are now two different things, asked for in two different places.
 *
 * Leaving never strands the group. An admin who leaves hands the role to the
 * longest-standing member if nobody else has it, and the last person to leave
 * takes the group with them, since nobody is left to see it.
 */
export async function leaveGroup(
  db: Db,
  who: Caller,
  localGroupId: string,
): Promise<Answer> {
  const group = await serverGroup(db, localGroupId)
  if (!group) return { ok: true }

  const seat = await seatOf(db, group.id, who)
  if (!seat) return { ok: true }

  await db.transaction(async (tx) => {
    const others = await tx
      .select({ id: participants.id, role: participants.role })
      .from(participants)
      .where(
        and(
          eq(participants.groupId, group.id),
          isNotNull(participants.claimedAt),
          ne(participants.id, seat.id),
        ),
      )
      .orderBy(asc(participants.claimedAt))

    if (others.length === 0) {
      await tx.delete(groups).where(eq(groups.id, group.id))
      return
    }

    if (seat.role === 'admin' && !others.some((other) => other.role === 'admin')) {
      await tx
        .update(participants)
        .set({ role: 'admin' })
        .where(eq(participants.id, others[0].id))
    }

    /**
     * A seat that is on a bill or a payment cannot be deleted, and should not
     * be: their share would be owed by nobody. It is unbound instead, and
     * marked as left, so the ledger still adds up and the name is free for
     * them to take back through the link.
     */
    const [onSomething] = await tx
      .select({ id: participants.id })
      .from(participants)
      .where(
        and(
          eq(participants.id, seat.id),
          or(
            exists(
              tx
                .select()
                .from(expensePayers)
                .where(eq(expensePayers.participantId, seat.id)),
            ),
            exists(
              tx
                .select()
                .from(expenseShares)
                .where(eq(expenseShares.participantId, seat.id)),
            ),
            exists(
              tx
                .select()
                .from(settlements)
                .where(
                  or(
                    eq(settlements.fromParticipantId, seat.id),
                    eq(settlements.toParticipantId, seat.id),
                  ),
                ),
            ),
          ),
        ),
      )
      .limit(1)

    if (onSomething) {
      await tx
        .update(participants)
        .set({
          deviceId: null,
          userId: null,
          claimedAt: null,
          role: 'member',
          leftAt: new Date(),
        })
        .where(eq(participants.id, seat.id))
    } else {
      await tx.delete(participants).where(eq(participants.id, seat.id))
    }
  })
  return { ok: true }
}

/**
 * Delete a shared group for every member, bills and all.
 *
 * Admins only, and asked for explicitly: this is the one action here that
 * takes data off other people's phones, so it is never a side effect of
 * tidying up your own list.
 */
export async function deleteGroupForEveryone(
  db: Db,
  who: Caller,
  localGroupId: string,
): Promise<Answer> {
  const group = await serverGroup(db, localGroupId)
  if (!group) return { ok: true }

  const seat = await adminSeat(db, group.id, who)
  if (!seat) return { ok: false, message: 'Only an admin can delete a group for everyone.' }

  await db.delete(groups).where(eq(groups.id, group.id))
  return { ok: true }
}
