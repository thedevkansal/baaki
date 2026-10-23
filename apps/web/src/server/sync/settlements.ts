import 'server-only'
import { and, eq, or } from 'drizzle-orm'
import type { Caller } from '@/lib/auth/identity'
import { settlements } from '@/db/schema'
import { seatOf, serverGroup, type Answer, type Db } from './seats'

/**
 * Withdraw a payment. Tombstoned, never removed, so a peer that has not pulled
 * cannot bring it back.
 *
 * Only the two people in it, or an admin. Undoing a confirmed payment moves a
 * balance back, so it belongs to whoever it moves money between.
 */
export async function removeSettlement(
  db: Db,
  who: Caller,
  localGroupId: string,
  settlementLocalId: string,
): Promise<Answer> {
  const group = await serverGroup(db, localGroupId)
  if (!group) return { ok: false, message: 'That group is not shared.' }

  const seat = await seatOf(db, group.id, who)
  if (!seat) return { ok: false, message: 'This device is not in that group.' }

  const removed = await db
    .update(settlements)
    .set({ deletedAt: new Date() })
    .where(
      and(
        eq(settlements.groupId, group.id),
        eq(settlements.localId, settlementLocalId),
        seat.role === 'admin'
          ? undefined
          : or(
              eq(settlements.fromParticipantId, seat.id),
              eq(settlements.toParticipantId, seat.id),
            ),
      ),
    )
    .returning({ id: settlements.id })

  if (removed.length === 0) {
    return { ok: false, message: 'Only the two people in a payment can undo it.' }
  }
  return { ok: true }
}

/**
 * Answer a payment somebody says they made to you.
 *
 * The server checks who is asking rather than trusting the client to only
 * offer the button to the right person. Confirming a payment is the act that
 * moves a balance, so it is the one place where "this device is that seat" has
 * to be proven on the server or it means nothing.
 */
export async function answerSettlement(
  db: Db,
  who: Caller,
  localGroupId: string,
  settlementLocalId: string,
  answer: 'confirmed' | 'disputed',
): Promise<Answer> {
  const group = await serverGroup(db, localGroupId)
  if (!group) return { ok: false, message: 'That group is not shared.' }

  const seat = await seatOf(db, group.id, who)
  if (!seat) return { ok: false, message: 'This device is not in that group.' }

  const [row] = await db
    .select({
      id: settlements.id,
      toParticipantId: settlements.toParticipantId,
      status: settlements.status,
    })
    .from(settlements)
    .where(
      and(eq(settlements.groupId, group.id), eq(settlements.localId, settlementLocalId)),
    )
    .limit(1)

  if (!row) return { ok: false, message: 'That payment is not on the server yet.' }
  if (row.toParticipantId !== seat.id) {
    return { ok: false, message: 'Only the person who was paid can answer this.' }
  }
  if (row.status !== 'proposed') {
    return { ok: false, message: 'That payment has already been answered.' }
  }

  // Still conditional on being a proposal, so two answers racing each other
  // cannot both land: the second one matches nothing and is told so.
  const answered = await db
    .update(settlements)
    .set({ status: answer, confirmedAt: new Date(), confirmedBy: who.userId })
    .where(and(eq(settlements.id, row.id), eq(settlements.status, 'proposed')))
    .returning({ id: settlements.id })
  if (answered.length === 0) {
    return { ok: false, message: 'That payment has already been answered.' }
  }
  return { ok: true }
}

/**
 * Put a disputed payment back to the payee.
 *
 * Only the person who said they paid may do this, and only to something that
 * was actually disputed: it is the answer to "it has not arrived", not a way to
 * keep asking somebody to confirm a payment they already refused once.
 */
export async function reproposeSettlement(
  db: Db,
  who: Caller,
  localGroupId: string,
  settlementLocalId: string,
): Promise<Answer> {
  const group = await serverGroup(db, localGroupId)
  if (!group) return { ok: false, message: 'That group is not shared.' }

  const seat = await seatOf(db, group.id, who)
  if (!seat) return { ok: false, message: 'This device is not in that group.' }

  const [row] = await db
    .select({
      id: settlements.id,
      fromParticipantId: settlements.fromParticipantId,
      status: settlements.status,
    })
    .from(settlements)
    .where(
      and(eq(settlements.groupId, group.id), eq(settlements.localId, settlementLocalId)),
    )
    .limit(1)

  if (!row) return { ok: false, message: 'That payment is not on the server.' }
  if (row.fromParticipantId !== seat.id) {
    return { ok: false, message: 'Only the person who paid can ask again.' }
  }
  if (row.status !== 'disputed') {
    return { ok: false, message: 'That payment is not disputed.' }
  }

  await db
    .update(settlements)
    .set({ status: 'proposed', confirmedAt: null, confirmedBy: null })
    .where(and(eq(settlements.id, row.id), eq(settlements.status, 'disputed')))
  return { ok: true }
}
