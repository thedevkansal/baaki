import 'server-only'
import { randomBytes } from 'node:crypto'
import { and, eq, isNull } from 'drizzle-orm'
import { decryptPaymentId } from '@/lib/auth/payment-id'
import { accountVpa, rememberAccountVpa, type Caller } from '@/lib/auth/identity'
import { groups, participants } from '@/db/schema'
import { allowed } from '@/lib/rate-limit'
import { isValidVpa } from '@baaki/core/upi/link'
import type { PullResult } from './pull'
import type { ShareResult } from './share'
import {
  adminSeat,
  newToken,
  readGroup,
  sealVpa,
  seatOf,
  serverGroup,
  type Db,
} from './seats'

/**
 * The invite link and who has turned up, without writing anything.
 *
 * Opening the invite screen used to push the whole group just to get the link
 * back, which is a write per look and a race with every other phone's push.
 */
export async function inviteLink(
  db: Db,
  who: Caller,
  origin: string,
  localGroupId: string,
): Promise<ShareResult> {
  const group = await serverGroup(db, localGroupId)
  if (!group) return { ok: false, message: 'That group is not shared.' }
  const seat = await seatOf(db, group.id, who)
  if (!seat) return { ok: false, message: 'This device is not in that group.' }

  const [row] = await db
    .select({ inviteToken: groups.inviteToken })
    .from(groups)
    .where(eq(groups.id, group.id))
    .limit(1)
  const people = await db
    .select({
      localId: participants.localId,
      displayName: participants.displayName,
      claimedAt: participants.claimedAt,
    })
    .from(participants)
    .where(eq(participants.groupId, group.id))

  return {
    ok: true,
    inviteUrl: `${origin}/join/${row?.inviteToken ?? ''}`,
    people: people.map((person) => ({
      personId: person.localId,
      name: person.displayName,
      claimed: Boolean(person.claimedAt),
    })),
  }
}

/**
 * Replace the group's link, so the old one stops working.
 *
 * For a link that went somewhere it should not have. Seats already taken stay
 * taken: this closes the door, it does not throw anybody out. Admins only,
 * since everybody else would have to be sent the new one.
 */
export async function resetInviteLink(
  db: Db,
  who: Caller,
  origin: string,
  localGroupId: string,
): Promise<ShareResult> {
  const group = await serverGroup(db, localGroupId)
  if (!group) return { ok: false, message: 'That group is not shared.' }
  const seat = await adminSeat(db, group.id, who)
  if (!seat) return { ok: false, message: 'Only an admin can change the link.' }

  await db.update(groups).set({ inviteToken: newToken() }).where(eq(groups.id, group.id))
  return inviteLink(db, who, origin, localGroupId)
}

export interface InvitePreview {
  ok: boolean
  message?: string
  groupName?: string
  /** Names already in the group that nobody has claimed yet. */
  freeSeats?: { personId: string; name: string }[]
  /** The name this device already goes by here, if it is already in. */
  alreadyIn?: string
  /** This account's UPI ID from another group, so it can be prefilled. */
  knownVpa?: string
}

/**
 * What an invite link shows before anyone commits to it.
 *
 * Nothing is claimed by loading the page: a link opened by a chat app fetching
 * a thumbnail, or by the wrong person by accident, must not take a seat.
 */
export async function previewInvite(
  db: Db,
  who: Caller,
  token: string,
): Promise<InvitePreview> {
  const me = who.deviceId
  // Tokens are 24 random bytes, so this is not what keeps them unguessable;
  // it keeps somebody from trying.
  if (!(await allowed(`invite:${me}`))) {
    return { ok: false, message: 'Too many links at once. Try again in a minute.' }
  }

  const [group] = await db
    .select({ id: groups.id, name: groups.name })
    .from(groups)
    .where(eq(groups.inviteToken, token))
    .limit(1)
  if (!group) return { ok: false, message: 'That link is not valid.' }

  const seats = await db
    .select({
      localId: participants.localId,
      displayName: participants.displayName,
      claimedAt: participants.claimedAt,
      deviceId: participants.deviceId,
    })
    .from(participants)
    .where(eq(participants.groupId, group.id))

  const mine = seats.find((seat) => seat.deviceId === me)

  /** Offered back so a signed-in person is not asked for it a second time. */
  const known = who.userId ? await accountVpa(db, who.userId) : null

  return {
    ok: true,
    groupName: group.name,
    alreadyIn: mine?.displayName,
    knownVpa: (known && decryptPaymentId(known)) || undefined,
    freeSeats: seats
      .filter((seat) => !seat.claimedAt)
      .map((seat) => ({ personId: seat.localId, name: seat.displayName })),
  }
}

/** Who somebody says they are when they join. */
export interface JoinInput {
  seatId?: string
  name: string
  vpa?: string
}

/**
 * The refusal for a join that says nothing usable, or null if it is fine.
 *
 * Separate from joinGroup so the server action can run it before it resolves
 * who is asking, as it always has.
 */
export function refuseJoin(input: JoinInput): PullResult | null {
  const name = input.name.trim()
  if (!name) return { ok: false, message: 'Give a name so people know who you are.' }
  if (name.length > 80) return { ok: false, message: 'That name is too long.' }
  if (!input.vpa?.trim()) {
    return { ok: false, message: 'A UPI ID is how people pay you back. Add yours.' }
  }
  // Checked here as well as on the form: the form is only one way to call this.
  if (!isValidVpa(input.vpa)) {
    return { ok: false, message: 'That does not look like a UPI ID.' }
  }
  return null
}

/**
 * Join a group through its invite link.
 *
 * You say who you are and give your own UPI ID. Nobody else can get either
 * right: the person who made the group does not know how you spell your name
 * or which VPA you actually use, and a wrong VPA sends money to a stranger.
 *
 * Either take a name already in the group, if whoever made it listed you, or
 * arrive as somebody new. Both bind the seat to this device from then on.
 */
export async function joinGroup(
  db: Db,
  who: Caller,
  token: string,
  input: JoinInput,
): Promise<PullResult> {
  const refused = refuseJoin(input)
  if (refused) return refused
  const name = input.name.trim()

  const me = who.deviceId
  if (!(await allowed(`write:${me}`))) {
    return { ok: false, message: 'Too many tries at once. Try again in a minute.' }
  }
  const vpa = input.vpa?.trim() || null

  const [group] = await db
    .select({ id: groups.id })
    .from(groups)
    .where(eq(groups.inviteToken, token))
    .limit(1)
  if (!group) return { ok: false, message: 'That link is not valid.' }

  const held = await seatOf(db, group.id, who)

  if (held) {
    // Already in. Let them correct their own name and VPA, nothing else.
    await db
      .update(participants)
      .set({ displayName: name, vpaEncrypted: sealVpa(vpa) })
      .where(eq(participants.id, held.id))
  } else if (input.seatId) {
    /**
     * Taking a name the group already listed. Conditional on the seat still
     * being free, so two people opening the same link at once cannot both
     * become Rahul: the second update matches nothing and is told so.
     */
    const taken = await db
      .update(participants)
      .set({
        displayName: name,
        vpaEncrypted: sealVpa(vpa),
        claimedAt: new Date(),
        deviceId: me,
        // Recorded now rather than at the next sign-in, so a seat taken while
        // already signed in belongs to the account from the moment it exists.
        userId: who.userId,
        // Somebody who left and came back through the link is back.
        leftAt: null,
      })
      .where(
        and(
          eq(participants.groupId, group.id),
          eq(participants.localId, input.seatId),
          isNull(participants.claimedAt),
        ),
      )
      .returning({ id: participants.id })

    if (taken.length === 0) {
      return { ok: false, message: 'Somebody just took that name. Pick another.' }
    }
  } else {
    await db.insert(participants).values({
      groupId: group.id,
      localId: `p_${randomBytes(6).toString('hex')}`,
      displayName: name,
      vpaEncrypted: sealVpa(vpa),
      claimedAt: new Date(),
      deviceId: me,
      userId: who.userId,
    })
  }

  /**
   * Kept against the account as well as the seat, so the next group does not
   * ask again. Someone signed in gives their UPI ID once, ever.
   */
  const sealed = sealVpa(vpa)
  if (who.userId && sealed) await rememberAccountVpa(db, who.userId, sealed)

  const seat = await seatOf(db, group.id, who)
  const payload = await readGroup(db, group.id, who)
  if (!payload || !seat) return { ok: false, message: 'That group could not be read.' }
  return { ok: true, payload, meId: seat.localId }
}
