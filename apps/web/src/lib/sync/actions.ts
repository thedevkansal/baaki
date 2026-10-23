'use server'

import { headers } from 'next/headers'
import { getDb, isDatabaseConfigured } from '@/db/client'
import { deviceId } from '@/lib/auth/device'
import { callerUserId, type Caller } from '@/lib/auth/identity'
import { originFrom } from '@/server/origin'
import * as sync from '@/server/sync'
import type { InvitePreview, PullResult, ShareResult } from '@/server/sync'
import type { GroupPayload } from '@baaki/core/sync/payload'

/**
 * The web's door to the sync layer.
 *
 * Every function here does the same two things: works out who is asking from
 * the browser's cookies, then hands that to the server function in
 * `src/server/sync`, which is where every permission check lives. The app's
 * `/api/v1` routes reach the same functions with an identity taken from
 * headers instead, so there is one set of rules and two ways in.
 *
 * Checks that need nothing but the arguments still run before the caller is
 * resolved, as they did when this file held the logic: a malformed request
 * should cost nothing, not a cookie, a session check and a users row.
 */

export type { InvitePreview, PullResult, ShareResult }

/**
 * Who is asking, in both forms at once.
 *
 * Resolved per request rather than per call site, so every check asks the same
 * question. A seat answers to the device that claimed it and, once it has been
 * adopted, to the account that owns it from any device.
 */
async function caller(db: ReturnType<typeof getDb>): Promise<Caller> {
  return { deviceId: await deviceId(), userId: await callerUserId(db) }
}

async function origin(): Promise<string> {
  return originFrom(await headers())
}

/**
 * Push a group to the server and mint one join link per person.
 *
 * Idempotent. Every row is keyed on the id it already had on the device that
 * made it, so sharing twice updates rather than duplicates and a link already
 * handed out keeps working.
 */
export async function shareGroup(
  payload: GroupPayload,
  meLocalId: string,
): Promise<ShareResult> {
  if (!isDatabaseConfigured()) {
    return { ok: false, message: 'No database is configured for this deployment.' }
  }
  const refused = sync.refusePayload(payload)
  if (refused) return refused

  const db = getDb()
  const who = await caller(db)
  return sync.shareGroup(db, who, await origin(), payload, meLocalId)
}

/** The invite link and who has turned up, without writing anything. */
export async function inviteLink(localGroupId: string): Promise<ShareResult> {
  if (!isDatabaseConfigured()) return { ok: false, message: 'No database is configured.' }
  const db = getDb()
  return sync.inviteLink(db, await caller(db), await origin(), localGroupId)
}

/** Replace the group's link, so the old one stops working. Admins only. */
export async function resetInviteLink(localGroupId: string): Promise<ShareResult> {
  if (!isDatabaseConfigured()) return { ok: false, message: 'No database is configured.' }
  const db = getDb()
  return sync.resetInviteLink(db, await caller(db), await origin(), localGroupId)
}

/** What an invite link shows before anyone commits to it. */
export async function previewInvite(token: string): Promise<InvitePreview> {
  if (!isDatabaseConfigured()) return { ok: false, message: 'No database is configured.' }
  const db = getDb()
  return sync.previewInvite(db, await caller(db), token)
}

/** Join a group through its invite link, as a listed name or somebody new. */
export async function joinGroup(
  token: string,
  who: { seatId?: string; name: string; vpa?: string },
): Promise<PullResult> {
  if (!isDatabaseConfigured()) return { ok: false, message: 'No database is configured.' }
  const refused = sync.refuseJoin(who)
  if (refused) return refused

  const db = getDb()
  return sync.joinGroup(db, await caller(db), token, who)
}

/** Pull the current server copy of a group this device already belongs to. */
export async function pullGroup(localGroupId: string): Promise<PullResult> {
  if (!isDatabaseConfigured()) return { ok: false, message: 'No database is configured.' }
  const db = getDb()
  return sync.pullGroup(db, await caller(db), localGroupId)
}

/**
 * The groups this account has a seat in, by local id.
 *
 * Only the account is resolved, never the device: listing groups must not
 * mint a device cookie for a browser that has not shared or joined anything.
 */
export async function accountGroups(): Promise<string[]> {
  if (!isDatabaseConfigured()) return []
  const db = getDb()
  return sync.accountGroups(db, await callerUserId(db))
}

/** Mark a bill deleted for everyone. Anybody in the group may. */
export async function removeExpense(
  localGroupId: string,
  expenseLocalId: string,
): Promise<{ ok: boolean; message?: string }> {
  if (!isDatabaseConfigured()) return { ok: false }
  const db = getDb()
  return sync.removeExpense(db, await caller(db), localGroupId, expenseLocalId)
}

/** Withdraw a payment. Only the two people in it, or an admin. */
export async function removeSettlement(
  localGroupId: string,
  settlementLocalId: string,
): Promise<{ ok: boolean; message?: string }> {
  if (!isDatabaseConfigured()) return { ok: false }
  const db = getDb()
  return sync.removeSettlement(db, await caller(db), localGroupId, settlementLocalId)
}

/** Answer a payment somebody says they made to you. The payee only. */
export async function answerSettlement(
  localGroupId: string,
  settlementLocalId: string,
  answer: 'confirmed' | 'disputed',
): Promise<{ ok: boolean; message?: string }> {
  if (!isDatabaseConfigured()) return { ok: false, message: 'No database is configured.' }
  const db = getDb()
  return sync.answerSettlement(
    db,
    await caller(db),
    localGroupId,
    settlementLocalId,
    answer,
  )
}

/** Put a disputed payment back to the payee. The payer only. */
export async function reproposeSettlement(
  localGroupId: string,
  settlementLocalId: string,
): Promise<{ ok: boolean; message?: string }> {
  if (!isDatabaseConfigured()) return { ok: false, message: 'No database is configured.' }
  const db = getDb()
  return sync.reproposeSettlement(db, await caller(db), localGroupId, settlementLocalId)
}

/** Take somebody out of a shared group. Admins only. */
export async function removeParticipant(
  localGroupId: string,
  personLocalId: string,
): Promise<{ ok: boolean; message?: string }> {
  if (!isDatabaseConfigured()) return { ok: false, message: 'No database is configured.' }
  const db = getDb()
  return sync.removeParticipant(db, await caller(db), localGroupId, personLocalId)
}

/** Make another member an admin. Admins only, and nobody is ever demoted. */
export async function makeAdmin(
  localGroupId: string,
  personLocalId: string,
): Promise<{ ok: boolean; message?: string }> {
  if (!isDatabaseConfigured()) return { ok: false, message: 'No database is configured.' }
  const db = getDb()
  return sync.makeAdmin(db, await caller(db), localGroupId, personLocalId)
}

/** Ask somebody in the group to add their UPI ID. */
export async function sendNudge(
  localGroupId: string,
  toPersonLocalId: string,
): Promise<{ ok: boolean; message?: string }> {
  if (!isDatabaseConfigured()) return { ok: false, message: 'No database is configured.' }
  const db = getDb()
  return sync.sendNudge(db, await caller(db), localGroupId, toPersonLocalId)
}

/** Leave a shared group. Everybody else keeps it. */
export async function leaveGroup(
  localGroupId: string,
): Promise<{ ok: boolean; message?: string }> {
  if (!isDatabaseConfigured()) return { ok: false }
  const db = getDb()
  return sync.leaveGroup(db, await caller(db), localGroupId)
}

/** Delete a shared group for every member, bills and all. Admins only. */
export async function deleteGroupForEveryone(
  localGroupId: string,
): Promise<{ ok: boolean; message?: string }> {
  if (!isDatabaseConfigured()) return { ok: false }
  const db = getDb()
  return sync.deleteGroupForEveryone(db, await caller(db), localGroupId)
}
