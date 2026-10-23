import 'server-only'
import { randomBytes } from 'node:crypto'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import type { Db } from '@/db/queries'
import {
  canEncryptPaymentIds,
  decryptPaymentId,
  encryptPaymentId,
} from '@/lib/auth/payment-id'
import { seatMatches, type Caller } from '@/lib/auth/identity'
import {
  expensePayers,
  expenseShares,
  expenses,
  groups,
  nudges,
  participants,
  settlements,
} from '@/db/schema'
import type { GroupPayload, Nudge } from '@baaki/core/sync/payload'
import type { Answer } from '@baaki/core/sync/results'

/** The answers' shapes live in core, so the app's client is typed against the same ones. */
export type { Answer }

export type { Db }
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/**
 * A "no" meant for the person asking, as opposed to a failure.
 *
 * Its message is shown as is. Anything else that goes wrong is logged and
 * reported generically, because a database error names tables and constraints
 * that are nobody's business outside the server.
 */
export class Refusal extends Error {}

/**
 * A UPI ID on its way into the database.
 *
 * Encryption is not optional in the sense of "store it plain if the key is
 * missing": a deployment without a key stores no UPI IDs at all, because
 * silently downgrading to plaintext is how a security property gets lost
 * without anybody deciding to lose it.
 */
export function sealVpa(value: string | null | undefined): string | null {
  const trimmed = value?.trim()
  if (!trimmed) return null
  if (!canEncryptPaymentIds()) return null
  return encryptPaymentId(trimmed)
}

/** 24 bytes, url-safe. Long enough that guessing one is not a strategy. */
export const newToken = () => randomBytes(24).toString('base64url')

/** The seat this device holds in a group, or null if it holds none. */
export async function seatOf(db: Db | Tx, serverGroupId: string, who: Caller) {
  const [seat] = await db
    .select({ id: participants.id, localId: participants.localId, role: participants.role })
    .from(participants)
    .where(and(eq(participants.groupId, serverGroupId), seatMatches(who)))
    .limit(1)
  return seat ?? null
}

/** This device's seat in a group, but only if it is an admin one. */
export async function adminSeat(db: Db, serverGroupId: string, who: Caller) {
  const [seat] = await db
    .select({ id: participants.id, localId: participants.localId })
    .from(participants)
    .where(
      and(
        eq(participants.groupId, serverGroupId),
        seatMatches(who),
        eq(participants.role, 'admin'),
      ),
    )
    .limit(1)
  return seat ?? null
}

export async function serverGroup(db: Db, localGroupId: string) {
  const [group] = await db
    .select({ id: groups.id })
    .from(groups)
    .where(eq(groups.localId, localGroupId))
    .limit(1)
  return group ?? null
}

/** Read a whole group back out, in the shape the device stores it in. */
export async function readGroup(
  db: Db,
  serverGroupId: string,
  who?: Caller,
): Promise<GroupPayload | null> {
  const [group] = await db
    .select()
    .from(groups)
    .where(eq(groups.id, serverGroupId))
    .limit(1)
  if (!group) return null

  const seats = await db
    .select()
    .from(participants)
    .where(eq(participants.groupId, serverGroupId))
  const seatLocal = new Map(seats.map((s) => [s.id, s.localId]))

  const bills = (
    await db.select().from(expenses).where(eq(expenses.groupId, serverGroupId))
  ).filter((b) => !b.deletedAt)
  const ids = bills.map((b) => b.id)

  const payers = ids.length
    ? await db.select().from(expensePayers).where(inArray(expensePayers.expenseId, ids))
    : []
  const shares = ids.length
    ? await db.select().from(expenseShares).where(inArray(expenseShares.expenseId, ids))
    : []
  const paid = await db
    .select()
    .from(settlements)
    .where(and(eq(settlements.groupId, serverGroupId), isNull(settlements.deletedAt)))

  const isMine = (seat: { deviceId: string | null; userId: string | null }) =>
    Boolean(who) &&
    (seat.deviceId === who!.deviceId ||
      (who!.userId !== null && seat.userId === who!.userId))

  const asks: Nudge[] = []
  if (who) {
    const mySeat = seats.find(isMine)
    if (mySeat) {
      const rows = await db
        .select({
          id: nudges.id,
          kind: nudges.kind,
          fromParticipantId: nudges.fromParticipantId,
        })
        .from(nudges)
        .where(eq(nudges.toParticipantId, mySeat.id))

      for (const row of rows) {
        /**
         * A nudge resolves by being answered, not by being dismissed. Asking
         * somebody to add a UPI ID stops being a thing to do the moment they
         * have one, so it is filtered here rather than deleted on a write that
         * might never happen.
         */
        if (row.kind === 'add-upi' && mySeat.vpaEncrypted) continue
        asks.push({
          id: row.id,
          groupId: group.localId,
          groupName: group.name,
          fromName:
            seats.find((s) => s.id === row.fromParticipantId)?.displayName ?? 'Somebody',
          kind: row.kind,
        })
      }
    }
  }

  return {
    nudges: asks,
    group: {
      id: group.localId,
      name: group.name,
      currency: group.currency,
      simplify: group.simplify,
      memberIds: seats.map((s) => s.localId),
      createdAt: group.createdAt.toISOString(),
      owner: seats.some((s) => isMine(s) && s.role === 'admin'),
      claimed: seats.filter((s) => s.claimedAt).map((s) => s.localId),
      admins: seats.filter((s) => s.role === 'admin').map((s) => s.localId),
    },
    people: seats.map((seat) => {
      /**
       * A UPI ID that fails its authentication tag is not a UPI ID to pay: the
       * settle screen then says there is none and offers to ask for it, which
       * is the same safe path as never having had one.
       */
      const vpa = seat.vpaEncrypted ? decryptPaymentId(seat.vpaEncrypted) : null
      return { id: seat.localId, name: seat.displayName, ...(vpa ? { vpa } : {}) }
    }),
    expenses: bills.map((bill) => ({
      id: bill.localId,
      groupId: group.localId,
      description: bill.description,
      category: bill.category,
      occurredOn: bill.occurredOn,
      splitMode: bill.splitMode as GroupPayload['expenses'][number]['splitMode'],
      ...(bill.splitValues ? { splitValues: bill.splitValues } : {}),
      ...(bill.repeat ? { repeat: bill.repeat } : {}),
      ...(bill.repeatOf ? { repeatOf: bill.repeatOf } : {}),
      ...(bill.originalCurrency && bill.originalMinor !== null && bill.originalRate
        ? {
            original: {
              currency: bill.originalCurrency,
              minor: bill.originalMinor.toString(),
              rateToGroupCurrency: bill.originalRate,
            },
          }
        : {}),
      payers: payers
        .filter((p) => p.expenseId === bill.id)
        .map((p) => ({
          personId: seatLocal.get(p.participantId) ?? '',
          minor: p.amountMinor.toString(),
        })),
      shares: shares
        .filter((s) => s.expenseId === bill.id)
        .map((s) => ({
          personId: seatLocal.get(s.participantId) ?? '',
          minor: s.amountMinor.toString(),
        })),
      createdAt: bill.createdAt.toISOString(),
    })),
    settlements: paid.map((s) => ({
      id: s.localId,
      groupId: group.localId,
      fromId: seatLocal.get(s.fromParticipantId) ?? '',
      toId: seatLocal.get(s.toParticipantId) ?? '',
      minor: s.amountMinor.toString(),
      method: s.method,
      status: s.status,
      createdAt: s.createdAt.toISOString(),
    })),
  }
}
