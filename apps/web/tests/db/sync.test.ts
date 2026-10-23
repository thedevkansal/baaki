import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import type { Db } from '@/db/queries'
import type { GroupPayload } from '@baaki/core/sync/payload'

/**
 * The sync actions are the only thing standing between a browser and the
 * ledger, so they are run for real: real Postgres, real transactions, real
 * triggers. Only "who is asking" is stubbed, because that is a cookie and a
 * Supabase session, and the point is to ask as different people.
 */
let client: PGlite
let db: Db

const as = { device: 'device-owner', user: null as string | null }

vi.mock('@/db/client', () => ({
  getDb: () => db,
  isDatabaseConfigured: () => true,
}))
vi.mock('@/lib/auth/device', () => ({
  deviceId: async () => as.device,
  existingDeviceId: async () => as.device,
}))
vi.mock('@/lib/auth/server', () => ({
  currentAuthUser: async () =>
    as.user ? { id: as.user, email: null, user_metadata: {} } : null,
}))
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'localhost:3000' }),
}))

process.env.PAYMENT_ID_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64')

const actions = await import('@/lib/sync/actions')

beforeAll(async () => {
  client = new PGlite()
  const dir = path.join(process.cwd(), 'drizzle')
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()
  for (const file of files) {
    const sql = await readFile(path.join(dir, file), 'utf8')
    for (const statement of sql.split('--> statement-breakpoint')) {
      const trimmed = statement.trim()
      if (trimmed) await client.exec(trimmed)
    }
  }
  db = drizzle(client, { schema }) as unknown as Db
}, 60_000)

afterAll(async () => {
  await client.close()
})

beforeEach(() => {
  as.device = 'device-owner'
  as.user = null
})

let counter = 0
const fresh = (prefix: string) => `${prefix}_${(counter += 1).toString().padStart(6, '0')}`

/** A group of two with one bill, as the owner's phone holds it. */
function trip(): GroupPayload & { ownerId: string; friendId: string } {
  const groupId = fresh('g')
  const ownerId = fresh('p')
  const friendId = fresh('p')
  return {
    ownerId,
    friendId,
    group: {
      id: groupId,
      name: 'Goa',
      currency: 'INR',
      memberIds: [ownerId, friendId],
      createdAt: new Date().toISOString(),
      simplify: true,
    },
    people: [
      { id: ownerId, name: 'Dev', vpa: 'dev@okhdfcbank' },
      { id: friendId, name: 'Priya' },
    ],
    expenses: [
      {
        id: fresh('e'),
        groupId,
        description: 'Dinner',
        category: 'Food',
        occurredOn: '2026-10-01',
        splitMode: 'equal',
        payers: [{ personId: ownerId, minor: '100000' }],
        shares: [
          { personId: ownerId, minor: '50000' },
          { personId: friendId, minor: '50000' },
        ],
        createdAt: new Date().toISOString(),
      },
    ],
    settlements: [],
  }
}

/** Share as the owner, then join as the friend's device through the link. */
async function sharedTrip() {
  const payload = trip()
  const shared = await actions.shareGroup(payload, payload.ownerId)
  expect(shared.ok).toBe(true)
  const token = shared.inviteUrl!.split('/join/')[1]

  as.device = 'device-friend'
  const joined = await actions.joinGroup(token, {
    seatId: payload.friendId,
    name: 'Priya',
    vpa: 'priya@okaxis',
  })
  expect(joined.ok).toBe(true)
  as.device = 'device-owner'
  return { payload, token }
}

describe('shareGroup', () => {
  it('makes whoever shares first the admin', async () => {
    const payload = trip()
    const result = await actions.shareGroup(payload, payload.ownerId)
    expect(result.ok).toBe(true)

    const seats = await db
      .select()
      .from(schema.participants)
      .where(eq(schema.participants.localId, payload.ownerId))
    expect(seats[0].role).toBe('admin')
    expect(seats[0].deviceId).toBe('device-owner')
  })

  it('refuses a push from somebody who is not in the group', async () => {
    const { payload } = await sharedTrip()
    as.device = 'device-stranger'
    const stranger = fresh('p')
    const result = await actions.shareGroup(
      {
        ...payload,
        people: [...payload.people, { id: stranger, name: 'Mallory' }],
        group: { ...payload.group, name: 'Pwned' },
      },
      stranger,
    )
    expect(result.ok).toBe(false)

    const [group] = await db
      .select()
      .from(schema.groups)
      .where(eq(schema.groups.localId, payload.group.id))
    expect(group.name).toBe('Goa')
  })

  it('never gives a member a second, admin seat', async () => {
    const { payload } = await sharedTrip()
    as.device = 'device-friend'
    const extra = fresh('p')
    const result = await actions.shareGroup(
      { ...payload, people: [...payload.people, { id: extra, name: 'Me again' }] },
      extra,
    )
    expect(result.ok).toBe(true)

    const [row] = await db
      .select()
      .from(schema.participants)
      .where(eq(schema.participants.localId, extra))
    expect(row.role).toBe('member')
    expect(row.deviceId).toBeNull()
  })

  it('will not let a payer confirm their own payment by pushing it', async () => {
    const { payload } = await sharedTrip()
    as.device = 'device-friend'
    const settlementId = fresh('s')
    await actions.shareGroup(
      {
        ...payload,
        settlements: [
          {
            id: settlementId,
            groupId: payload.group.id,
            fromId: payload.friendId,
            toId: payload.ownerId,
            minor: '50000',
            method: 'upi',
            status: 'confirmed',
            createdAt: new Date().toISOString(),
          },
        ],
      },
      payload.friendId,
    )

    const [row] = await db
      .select()
      .from(schema.settlements)
      .where(eq(schema.settlements.localId, settlementId))
    expect(row.status).toBe('proposed')
  })

  it('does not change the amount of a payment once it is answered', async () => {
    const { payload } = await sharedTrip()
    const settlementId = fresh('s')
    const claim = (minor: string) => ({
      ...payload,
      settlements: [
        {
          id: settlementId,
          groupId: payload.group.id,
          fromId: payload.friendId,
          toId: payload.ownerId,
          minor,
          method: 'upi' as const,
          status: 'proposed' as const,
          createdAt: new Date().toISOString(),
        },
      ],
    })

    as.device = 'device-friend'
    await actions.shareGroup(claim('50000'), payload.friendId)

    as.device = 'device-owner'
    const answered = await actions.answerSettlement(
      payload.group.id,
      settlementId,
      'confirmed',
    )
    expect(answered.ok).toBe(true)

    as.device = 'device-friend'
    await actions.shareGroup(claim('5000000'), payload.friendId)

    const [row] = await db
      .select()
      .from(schema.settlements)
      .where(eq(schema.settlements.localId, settlementId))
    expect(row.status).toBe('confirmed')
    expect(row.amountMinor).toBe(50000n)
  })

  it('ignores claims a member pushes on somebody else’s behalf', async () => {
    const { payload } = await sharedTrip()
    const settlementId = fresh('s')
    as.device = 'device-friend'
    await actions.shareGroup(
      {
        ...payload,
        settlements: [
          {
            id: settlementId,
            groupId: payload.group.id,
            fromId: payload.ownerId,
            toId: payload.friendId,
            minor: '1000',
            method: 'cash',
            status: 'proposed',
            createdAt: new Date().toISOString(),
          },
        ],
      },
      payload.friendId,
    )
    const rows = await db
      .select()
      .from(schema.settlements)
      .where(eq(schema.settlements.localId, settlementId))
    expect(rows).toHaveLength(0)
  })
})

describe('reading and deleting', () => {
  it('will not hand a group to somebody who is not in it', async () => {
    const { payload } = await sharedTrip()
    as.device = 'device-stranger'
    const result = await actions.pullGroup(payload.group.id)
    expect(result.ok).toBe(false)
    expect(result.payload).toBeUndefined()
  })

  it('gives a member the group, with UPI IDs decrypted', async () => {
    const { payload } = await sharedTrip()
    as.device = 'device-friend'
    const result = await actions.pullGroup(payload.group.id)
    expect(result.ok).toBe(true)
    expect(result.meId).toBe(payload.friendId)
    expect(result.payload!.people.find((p) => p.id === payload.ownerId)?.vpa).toBe(
      'dev@okhdfcbank',
    )
  })

  it('does not let a stranger delete a bill', async () => {
    const { payload } = await sharedTrip()
    as.device = 'device-stranger'
    const result = await actions.removeExpense(payload.group.id, payload.expenses[0].id)
    expect(result.ok).toBe(false)

    const [row] = await db
      .select()
      .from(schema.expenses)
      .where(eq(schema.expenses.localId, payload.expenses[0].id))
    expect(row.deletedAt).toBeNull()
  })

  it('lets only the two people in a payment undo it', async () => {
    const { payload, token } = await sharedTrip()
    as.device = 'device-third'
    await actions.joinGroup(token, { name: 'Aman', vpa: 'aman@okicici' })

    const settlementId = fresh('s')
    as.device = 'device-friend'
    await actions.shareGroup(
      {
        ...payload,
        settlements: [
          {
            id: settlementId,
            groupId: payload.group.id,
            fromId: payload.friendId,
            toId: payload.ownerId,
            minor: '50000',
            method: 'upi',
            status: 'proposed',
            createdAt: new Date().toISOString(),
          },
        ],
      },
      payload.friendId,
    )

    as.device = 'device-third'
    expect((await actions.removeSettlement(payload.group.id, settlementId)).ok).toBe(false)

    as.device = 'device-owner'
    expect((await actions.removeSettlement(payload.group.id, settlementId)).ok).toBe(true)
  })

  it('lets only the payee answer, and only once', async () => {
    const { payload } = await sharedTrip()
    const settlementId = fresh('s')
    as.device = 'device-friend'
    await actions.shareGroup(
      {
        ...payload,
        settlements: [
          {
            id: settlementId,
            groupId: payload.group.id,
            fromId: payload.friendId,
            toId: payload.ownerId,
            minor: '50000',
            method: 'upi',
            status: 'proposed',
            createdAt: new Date().toISOString(),
          },
        ],
      },
      payload.friendId,
    )

    // The payer cannot answer their own claim.
    expect(
      (await actions.answerSettlement(payload.group.id, settlementId, 'confirmed')).ok,
    ).toBe(false)

    as.device = 'device-owner'
    expect(
      (await actions.answerSettlement(payload.group.id, settlementId, 'confirmed')).ok,
    ).toBe(true)
    expect(
      (await actions.answerSettlement(payload.group.id, settlementId, 'disputed')).ok,
    ).toBe(false)
  })
})

describe('what the server accepts', () => {
  it('refuses a payload with amounts that are not whole minor units', async () => {
    const payload = trip()
    payload.expenses[0].payers[0].minor = '1000.5'
    const result = await actions.shareGroup(payload, payload.ownerId)
    expect(result.ok).toBe(false)
  })

  it('refuses a UPI ID that is not one, even past the form', async () => {
    const { token } = await sharedTrip()
    as.device = 'device-joiner'
    const result = await actions.joinGroup(token, { name: 'Aman', vpa: 'not a vpa' })
    expect(result.ok).toBe(false)
  })

  it('refuses a first share from somebody who is not in the group they share', async () => {
    const payload = trip()
    const result = await actions.shareGroup(payload, fresh('p'))
    expect(result.ok).toBe(false)
  })
})

describe('the invite link', () => {
  it('can be replaced by an admin, and the old one stops working', async () => {
    const { payload, token } = await sharedTrip()

    as.device = 'device-friend'
    expect((await actions.resetInviteLink(payload.group.id)).ok).toBe(false)

    as.device = 'device-owner'
    const reset = await actions.resetInviteLink(payload.group.id)
    expect(reset.ok).toBe(true)
    const next = reset.inviteUrl!.split('/join/')[1]
    expect(next).not.toBe(token)

    expect((await actions.previewInvite(token)).ok).toBe(false)
    expect((await actions.previewInvite(next)).ok).toBe(true)
  })

  it('is read without writing anything, and only by members', async () => {
    const { payload, token } = await sharedTrip()
    const link = await actions.inviteLink(payload.group.id)
    expect(link.inviteUrl).toContain(token)
    expect(link.people?.map((p) => p.claimed)).toEqual([true, true])

    as.device = 'device-stranger'
    expect((await actions.inviteLink(payload.group.id)).ok).toBe(false)
  })
})

describe('a pull gives back everything a push sent', () => {
  it('keeps the foreign amount, the typed split and the repeat', async () => {
    const payload = trip()
    const bill = payload.expenses[0]
    bill.splitMode = 'percent'
    bill.splitValues = { [payload.ownerId]: '50', [payload.friendId]: '50' }
    bill.repeat = 'monthly'
    bill.original = { currency: 'USD', minor: '1136', rateToGroupCurrency: '88' }
    await actions.shareGroup(payload, payload.ownerId)

    const pulled = await actions.pullGroup(payload.group.id)
    const back = pulled.payload!.expenses[0]
    expect(back.splitValues).toEqual(bill.splitValues)
    expect(back.repeat).toBe('monthly')
    expect(back.original).toEqual(bill.original)

    // And an edit to the foreign amount lands, rather than the first one typed.
    bill.original = { currency: 'USD', minor: '2000', rateToGroupCurrency: '50' }
    await actions.shareGroup(payload, payload.ownerId)
    const again = await actions.pullGroup(payload.group.id)
    expect(again.payload!.expenses[0].original?.minor).toBe('2000')
  })
})

describe('leaving and deleting', () => {
  it('lets an admin leave without deleting the group for anyone else', async () => {
    const { payload } = await sharedTrip()
    expect((await actions.leaveGroup(payload.group.id)).ok).toBe(true)

    as.device = 'device-friend'
    const pulled = await actions.pullGroup(payload.group.id)
    expect(pulled.ok).toBe(true)
    // The owner was on a bill, so their seat stays, unbound and marked as left.
    const owner = await db
      .select()
      .from(schema.participants)
      .where(eq(schema.participants.localId, payload.ownerId))
    expect(owner[0].deviceId).toBeNull()
    expect(owner[0].leftAt).not.toBeNull()
    // And the group still has an admin.
    expect(pulled.payload!.group.owner).toBe(true)
  })

  it('takes the group with the last person to leave', async () => {
    const payload = trip()
    await actions.shareGroup(payload, payload.ownerId)
    await actions.leaveGroup(payload.group.id)
    const rows = await db
      .select()
      .from(schema.groups)
      .where(eq(schema.groups.localId, payload.group.id))
    expect(rows).toHaveLength(0)
  })

  it('deletes for everyone only when an admin asks', async () => {
    const { payload } = await sharedTrip()
    as.device = 'device-friend'
    expect((await actions.deleteGroupForEveryone(payload.group.id)).ok).toBe(false)

    as.device = 'device-owner'
    expect((await actions.deleteGroupForEveryone(payload.group.id)).ok).toBe(true)
    as.device = 'device-friend'
    expect((await actions.pullGroup(payload.group.id)).ok).toBe(false)
  })
})

describe('an account', () => {
  it('lists the groups it holds seats in, from any device', async () => {
    as.user = '00000000-0000-4000-8000-000000000001'
    const payload = trip()
    await actions.shareGroup(payload, payload.ownerId)

    as.device = 'a-brand-new-phone'
    expect(await actions.accountGroups()).toContain(payload.group.id)
    expect((await actions.pullGroup(payload.group.id)).ok).toBe(true)

    as.user = null
    expect(await actions.accountGroups()).toEqual([])
  })
})
