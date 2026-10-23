import 'server-only'
import { and, eq, isNull, sql } from 'drizzle-orm'
import type { Caller } from '@/lib/auth/identity'
import {
  expensePayers,
  expenseShares,
  expenses,
  groups,
  participants,
  settlements,
} from '@/db/schema'
import { allowed } from '@/lib/rate-limit'
import type { GroupPayload, JoinLink } from '@baaki/core/sync/payload'
import { checkPayload } from '@baaki/core/sync/validate'
import { Refusal, newToken, sealVpa, seatOf, type Db } from './seats'

export interface ShareResult {
  ok: boolean
  message?: string
  /** The one link for the whole group. */
  inviteUrl?: string
  /** Everybody in the group and whether they have turned up yet. */
  people?: JoinLink[]
}

/**
 * The refusal for a push that is not a group, or null if it is one.
 *
 * Separate from shareGroup so the server action can run it before it resolves
 * who is asking, as it always has: a malformed push costs nothing, not a
 * cookie, a session check and a users row.
 */
export function refusePayload(payload: unknown): ShareResult | null {
  const checked = checkPayload(payload)
  if (checked.ok) return null
  console.error('shareGroup refused a payload', checked.issue)
  return {
    ok: false,
    message: 'This copy of the group has something the server cannot accept.',
  }
}

/**
 * Push a group to the server and mint one join link per person.
 *
 * Idempotent. Every row is keyed on the id it already had on the device that
 * made it, so sharing twice updates rather than duplicates and a link already
 * handed out keeps working.
 */
export async function shareGroup(
  db: Db,
  who: Caller,
  origin: string,
  payload: GroupPayload,
  meLocalId: string,
): Promise<ShareResult> {
  const refused = refusePayload(payload)
  if (refused) return refused

  const me = who.deviceId
  if (!(await allowed(`write:${me}`))) {
    return { ok: false, message: 'Too many changes at once. Try again in a minute.' }
  }
  const { group } = payload

  try {
    const seats = await db.transaction(async (tx) => {
      /**
       * Pushing to a group that already exists is something only somebody in
       * it may do. A group's local id is not a secret: it is in the address
       * bar of every member's phone. When this check was missing, knowing it
       * was enough to give yourself an admin seat, rewrite every bill and mark
       * any payment confirmed.
       */
      const [existing] = await tx
        .select({ id: groups.id })
        .from(groups)
        .where(eq(groups.localId, group.id))
        .limit(1)

      let serverGroupId: string
      const fresh = !existing
      if (existing) {
        serverGroupId = existing.id
        const held = await seatOf(tx, serverGroupId, who)
        if (!held) throw new Refusal('This device is not in that group.')

        // Currency is fixed once a group is shared: every amount in it is
        // denominated in it, and changing it would silently reprice them all.
        await tx
          .update(groups)
          .set({
            name: group.name,
            simplify: group.simplify,
            // Groups shared before links were per group have none yet.
            inviteToken: sql`coalesce(${groups.inviteToken}, ${newToken()})`,
          })
          .where(eq(groups.id, serverGroupId))
      } else {
        const [row] = await tx
          .insert(groups)
          .values({
            localId: group.id,
            name: group.name,
            currency: group.currency,
            simplify: group.simplify,
            ownerDeviceId: me,
            inviteToken: newToken(),
            createdBy: who.userId,
          })
          // Two first shares racing each other: the second one is refused
          // rather than merged into a group it has not been checked against.
          .onConflictDoNothing({ target: groups.localId })
          .returning({ id: groups.id })
        if (!row) throw new Refusal('That group was just shared. Try again.')
        serverGroupId = row.id

        if (!payload.people.some((person) => person.id === meLocalId)) {
          throw new Refusal('You are not one of the people in this group.')
        }
      }

      /**
       * A push may add people. It may not rewrite the ones already there.
       *
       * Everybody in a shared group pushes the whole group, so an unrestricted
       * upsert means the last person to add a bill silently overwrites
       * everyone's names and UPI IDs with whatever their own copy last saw.
       * A wrong VPA is money sent to a stranger, so this is not a merge
       * conflict to be resolved later, it is a thing that must not happen.
       *
       * Editing an existing row is done below, once, and only for rows this
       * device is allowed to touch.
       */
      for (const person of payload.people) {
        await tx
          .insert(participants)
          .values({
            groupId: serverGroupId,
            localId: person.id,
            displayName: person.name,
            vpaEncrypted: sealVpa(person.vpa),
            // Whoever shares a group first takes their own seat on the spot,
            // as its admin. Nobody else ever gets a seat from a push: they
            // arrive through the invite link, which binds the seat to them.
            ...(fresh && person.id === meLocalId
              ? {
                  claimedAt: new Date(),
                  deviceId: me,
                  userId: who.userId,
                  role: 'admin' as const,
                }
              : {}),
          })
          .onConflictDoNothing()
      }

      const seat = await seatOf(tx, serverGroupId, who)
      if (!seat) throw new Refusal('This device is not in that group.')

      /**
       * The owner may still fix a name nobody has claimed: "p1" was a
       * placeholder for a person who has not turned up, and correcting it to
       * "Priya" before she does is the point of listing people at all.
       */
      if (seat.role === 'admin') {
        for (const person of payload.people) {
          if (person.id === meLocalId) continue
          await tx
            .update(participants)
            .set({ displayName: person.name })
            .where(
              and(
                eq(participants.groupId, serverGroupId),
                eq(participants.localId, person.id),
                isNull(participants.claimedAt),
              ),
            )
        }
      }

      const rows = await tx
        .select({
          id: participants.id,
          localId: participants.localId,
          displayName: participants.displayName,
          claimedAt: participants.claimedAt,
        })
        .from(participants)
        .where(eq(participants.groupId, serverGroupId))

      const seatByLocal = new Map(rows.map((r) => [r.localId, r.id]))

      /**
       * Your own name and UPI ID, which are yours alone to set.
       *
       * Keyed on the seat this device actually holds, not on the one the client
       * says is its own. When those disagreed the update matched no rows, the
       * server kept whatever it had, and the next pull put it back: a rename
       * that saved locally and then silently reverted seconds later.
       */
      const mine = payload.people.find((person) => person.id === seat.localId)
      if (mine) {
        await tx
          .update(participants)
          .set({ displayName: mine.name, vpaEncrypted: sealVpa(mine.vpa) })
          .where(eq(participants.id, seat.id))
      }

      for (const expense of payload.expenses) {
        // Everything else the device knows about the bill. A pull replaces
        // the local copy, so a field left out here is a field lost there.
        const detail = {
          originalCurrency: expense.original?.currency ?? null,
          originalMinor: expense.original ? BigInt(expense.original.minor) : null,
          originalRate: expense.original?.rateToGroupCurrency ?? null,
          splitValues: expense.splitValues ?? null,
          repeat: expense.repeat ?? null,
          repeatOf: expense.repeatOf ?? null,
        }
        const [row] = await tx
          .insert(expenses)
          .values({
            groupId: serverGroupId,
            localId: expense.id,
            description: expense.description,
            category: expense.category,
            occurredOn: expense.occurredOn,
            splitMode: expense.splitMode,
            currency: group.currency,
            ...detail,
            createdBy: who.userId,
          })
          .onConflictDoUpdate({
            target: [expenses.groupId, expenses.localId],
            /**
             * deletedAt is deliberately not cleared. A device that has not
             * pulled since somebody deleted a bill still has it locally, and
             * clearing the tombstone on push would resurrect it on everyone's
             * phone. Deletes travel as their own operation.
             */
            set: {
              description: expense.description,
              category: expense.category,
              occurredOn: expense.occurredOn,
              splitMode: expense.splitMode,
              // An edited foreign bill carries its new amount and rate too,
              // or the server keeps showing what was first typed.
              ...detail,
            },
          })
          .returning({ id: expenses.id })

        const expenseId = row.id

        /**
         * Rewritten wholesale rather than diffed. The balance trigger fires at
         * commit, not per statement, so an expense may be momentarily
         * unbalanced inside this transaction and never once it lands.
         */
        await tx.delete(expensePayers).where(eq(expensePayers.expenseId, expenseId))
        await tx.delete(expenseShares).where(eq(expenseShares.expenseId, expenseId))

        const side = (list: { personId: string; minor: string }[], role: string) =>
          list.map((entry) => {
            const participantId = seatByLocal.get(entry.personId)
            if (!participantId) {
              throw new Refusal(
                `Somebody ${role} "${expense.description}" is not in the group.`,
              )
            }
            return { expenseId, participantId, amountMinor: BigInt(entry.minor) }
          })

        // One statement per side rather than one per person: a push runs once
        // per change on every phone, and round trips are what it costs.
        const payerRows = side(expense.payers, 'who paid for')
        const shareRows = side(expense.shares, 'sharing')
        if (payerRows.length > 0) await tx.insert(expensePayers).values(payerRows)
        if (shareRows.length > 0) await tx.insert(expenseShares).values(shareRows)
      }

      for (const s of payload.settlements) {
        const from = seatByLocal.get(s.fromId)
        const to = seatByLocal.get(s.toId)
        if (!from || !to) continue

        /**
         * A payment is the payer's to claim, and only the payee's to answer.
         *
         * The first share uploads one device's history as it stands, answers
         * included, because there was nobody else to give them. After that a
         * push only carries this seat's own claims, always as proposals: the
         * status moves through answerSettlement and nowhere else, or a payer
         * could push "confirmed" and skip the person who was meant to say so.
         */
        if (!fresh && from !== seat.id) continue

        await tx
          .insert(settlements)
          .values({
            groupId: serverGroupId,
            localId: s.id,
            fromParticipantId: from,
            toParticipantId: to,
            amountMinor: BigInt(s.minor),
            currency: group.currency,
            method: s.method,
            status: fresh ? s.status : 'proposed',
            initiatedBy: who.userId,
          })
          .onConflictDoUpdate({
            target: [settlements.groupId, settlements.localId],
            /**
             * Only a proposal can still change. Once the payee has confirmed or
             * disputed, that is the answer, and neither its amount nor its
             * status moves on a push. This is the one race in the sync loop
             * that would move money, so it is closed in SQL rather than by
             * hoping the client pulls first.
             */
            set: { amountMinor: BigInt(s.minor), method: s.method },
            setWhere: and(
              eq(settlements.status, 'proposed'),
              eq(settlements.fromParticipantId, seat.id),
            ),
          })
      }

      const [withToken] = await tx
        .select({ inviteToken: groups.inviteToken })
        .from(groups)
        .where(eq(groups.id, serverGroupId))
        .limit(1)

      return { rows, inviteToken: withToken?.inviteToken ?? '' }
    })

    return {
      ok: true,
      inviteUrl: `${origin}/join/${seats.inviteToken}`,
      people: seats.rows.map((seat) => ({
        personId: seat.localId,
        name: seat.displayName,
        claimed: Boolean(seat.claimedAt),
      })),
    }
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, message: error.message }
    console.error('shareGroup failed', error)
    return { ok: false, message: 'The group could not be shared.' }
  }
}
