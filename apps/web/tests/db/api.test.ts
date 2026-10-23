import { randomBytes } from 'node:crypto'
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Db } from '@/db/queries'
import type { GroupPayload } from '@baaki/core/sync/payload'
import type { AccessTokenCheck } from '@/server/access-token'
import { migratedDb } from './pglite'

/**
 * The `/api/v1` routes, called the way Next calls them: a Request and a params
 * promise. The database is real and so is every permission check. Only
 * Supabase's verdict on a bearer token is stubbed, as a map from token to user.
 */
let client: PGlite
let db: Db
const state = { configured: true, broken: false }
const tokens = new Map<string, string>()

vi.mock('@/db/client', () => ({
  getDb: () => {
    if (state.broken) throw new Error('relation "groups" does not exist')
    return db
  },
  isDatabaseConfigured: () => state.configured,
}))
vi.mock('@/server/access-token', () => ({
  checkAccessToken: async (token: string): Promise<AccessTokenCheck> => {
    const id = tokens.get(token)
    return id
      ? { kind: 'user', user: { id, email: null, user_metadata: {} } as never }
      : { kind: 'invalid' }
  },
}))

process.env.PAYMENT_ID_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64')

const group = await import('@/app/api/v1/groups/[localId]/route')
const push = await import('@/app/api/v1/groups/[localId]/push/route')
const invite = await import('@/app/api/v1/groups/[localId]/invite/route')
const answer = await import('@/app/api/v1/groups/[localId]/settlements/[id]/answer/route')
const preview = await import('@/app/api/v1/invites/[token]/route')
const join = await import('@/app/api/v1/invites/[token]/join/route')
const mine = await import('@/app/api/v1/me/groups/route')

beforeAll(async () => {
  ;({ client, db } = await migratedDb())
}, 60_000)

afterAll(async () => {
  await client.close()
})

beforeEach(() => {
  state.configured = true
  state.broken = false
})

const device = () => randomBytes(32).toString('base64url')

let counter = 0
const fresh = (prefix: string) =>
  `${prefix}_api${(counter += 1).toString().padStart(5, '0')}`

interface Who {
  device?: string
  bearer?: string
  headers?: Record<string, string>
}

/** Call a route handler as Next would, and read back status and JSON. */
async function call(
  handler: (request: Request, context: { params: Promise<unknown> }) => Promise<Response>,
  method: string,
  path: string,
  params: Record<string, string>,
  who: Who,
  body?: unknown,
) {
  const headers: Record<string, string> = { host: 'baaki.test', ...who.headers }
  if (who.device) headers['X-Baaki-Device'] = who.device
  if (who.bearer) headers.Authorization = `Bearer ${who.bearer}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const request = new Request(`https://baaki.test/api/v1${path}`, {
    method,
    headers,
    body:
      body === undefined
        ? undefined
        : typeof body === 'string'
          ? body
          : JSON.stringify(body),
  })
  const response = await handler(request, { params: Promise.resolve(params) })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { status: response.status, json: (await response.json()) as any }
}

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

const pushAs = (who: Who, payload: GroupPayload, meLocalId: string) =>
  call(
    push.POST,
    'POST',
    `/groups/${payload.group.id}/push`,
    { localId: payload.group.id },
    who,
    {
      payload,
      meLocalId,
    },
  )

const pullAs = (who: Who, localId: string) =>
  call(group.GET, 'GET', `/groups/${localId}`, { localId }, who)

describe('who is asking', () => {
  it('refuses a request with no device, or one not shaped like a device secret', async () => {
    for (const who of [{}, { device: 'not-a-secret' }, { device: crypto.randomUUID() }]) {
      const { status, json } = await call(mine.GET, 'GET', '/me/groups', {}, who)
      expect(status).toBe(401)
      expect(json.ok).toBe(false)
    }
  })

  it('refuses a bearer token that does not verify', async () => {
    const { status } = await call(
      mine.GET,
      'GET',
      '/me/groups',
      {},
      {
        device: device(),
        bearer: 'forged',
      },
    )
    expect(status).toBe(401)
  })

  it('never takes identity from a cookie', async () => {
    const { status } = await call(
      mine.GET,
      'GET',
      '/me/groups',
      {},
      {
        headers: { cookie: `baaki-device=${crypto.randomUUID()}` },
      },
    )
    expect(status).toBe(401)
  })
})

describe('sharing and pulling', () => {
  it('shares through a push and gives the group back to the same device', async () => {
    const owner = { device: device() }
    const payload = trip()
    const shared = await pushAs(owner, payload, payload.ownerId)
    expect(shared.status).toBe(200)
    expect(shared.json.ok).toBe(true)
    expect(shared.json.inviteUrl).toMatch(/^https:\/\/baaki\.test\/join\//)

    const pulled = await pullAs(owner, payload.group.id)
    expect(pulled.status).toBe(200)
    expect(pulled.json.ok).toBe(true)
    expect(pulled.json.meId).toBe(payload.ownerId)
    expect(pulled.json.payload.expenses[0].payers[0].minor).toBe('100000')

    const link = await call(
      invite.GET,
      'GET',
      `/groups/${payload.group.id}/invite`,
      { localId: payload.group.id },
      owner,
    )
    expect(link.json.inviteUrl).toBe(shared.json.inviteUrl)
  })

  it('answers a second device with a no until it joins through the link', async () => {
    const owner = { device: device() }
    const friend = { device: device() }
    const payload = trip()
    const shared = await pushAs(owner, payload, payload.ownerId)
    const token = shared.json.inviteUrl.split('/join/')[1]

    const refused = await pullAs(friend, payload.group.id)
    // A refusal is an answer, so it is a 200 the outbox can drop.
    expect(refused.status).toBe(200)
    expect(refused.json.ok).toBe(false)
    expect(refused.json.payload).toBeUndefined()

    const seen = await call(preview.GET, 'GET', `/invites/${token}`, { token }, friend)
    expect(seen.json.freeSeats).toEqual([{ personId: payload.friendId, name: 'Priya' }])

    const joined = await call(
      join.POST,
      'POST',
      `/invites/${token}/join`,
      { token },
      friend,
      {
        seatId: payload.friendId,
        name: 'Priya',
        vpa: 'priya@okaxis',
      },
    )
    expect(joined.status).toBe(200)
    expect(joined.json.ok).toBe(true)
    expect(joined.json.meId).toBe(payload.friendId)

    const pulled = await pullAs(friend, payload.group.id)
    expect(pulled.json.ok).toBe(true)
  })

  it('lets only the payee answer a payment', async () => {
    const owner = { device: device() }
    const friend = { device: device() }
    const payload = trip()
    const shared = await pushAs(owner, payload, payload.ownerId)
    const token = shared.json.inviteUrl.split('/join/')[1]
    await call(join.POST, 'POST', `/invites/${token}/join`, { token }, friend, {
      seatId: payload.friendId,
      name: 'Priya',
      vpa: 'priya@okaxis',
    })

    const settlementId = fresh('s')
    await pushAs(
      friend,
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

    const params = { localId: payload.group.id, id: settlementId }
    const path = `/groups/${payload.group.id}/settlements/${settlementId}/answer`
    const byPayer = await call(answer.POST, 'POST', path, params, friend, {
      answer: 'confirmed',
    })
    expect(byPayer.status).toBe(200)
    expect(byPayer.json.ok).toBe(false)

    const byPayee = await call(answer.POST, 'POST', path, params, owner, {
      answer: 'confirmed',
    })
    expect(byPayee.json).toEqual({ ok: true })
  })
})

describe('an account', () => {
  it('finds its seat from a different device with the same bearer token', async () => {
    const userId = '00000000-0000-4000-8000-0000000000a1'
    tokens.set('token-a1', userId)
    const payload = trip()
    await pushAs({ device: device(), bearer: 'token-a1' }, payload, payload.ownerId)

    const newPhone = { device: device(), bearer: 'token-a1' }
    const restored = await call(mine.GET, 'GET', '/me/groups', {}, newPhone)
    expect(restored.status).toBe(200)
    expect(restored.json.ok).toBe(true)
    expect(restored.json.groups).toContain(payload.group.id)

    const pulled = await pullAs(newPhone, payload.group.id)
    expect(pulled.json.ok).toBe(true)
    expect(pulled.json.meId).toBe(payload.ownerId)

    // Without the token the new phone is just a device, with nothing to restore.
    const anonymous = await call(
      mine.GET,
      'GET',
      '/me/groups',
      {},
      { device: newPhone.device },
    )
    expect(anonymous.json).toEqual({ ok: true, groups: [] })
  })
})

describe('malformed requests', () => {
  it('are a 400, not an answer', async () => {
    const who = { device: device() }
    const payload = trip()
    const at = { localId: payload.group.id }
    const path = `/groups/${payload.group.id}/push`

    expect((await call(push.POST, 'POST', path, at, who, '{not json')).status).toBe(400)
    expect((await call(push.POST, 'POST', path, at, who, { payload })).status).toBe(400)

    const bad = trip()
    bad.expenses[0].payers[0].minor = '1000.5'
    const badPush = await call(
      push.POST,
      'POST',
      `/groups/${bad.group.id}/push`,
      {
        localId: bad.group.id,
      },
      who,
      { payload: bad, meLocalId: bad.ownerId },
    )
    expect(badPush.status).toBe(400)
    expect(badPush.json.ok).toBe(false)

    const elsewhere = await call(
      push.POST,
      'POST',
      '/groups/g_other/push',
      {
        localId: 'g_other',
      },
      who,
      { payload, meLocalId: payload.ownerId },
    )
    expect(elsewhere.status).toBe(400)

    const badAnswer = await call(
      answer.POST,
      'POST',
      '/groups/g/settlements/s/answer',
      {
        localId: 'g',
        id: 's',
      },
      who,
      { answer: 'yes please' },
    )
    expect(badAnswer.status).toBe(400)

    const badPath = await pullAs(who, 'no spaces or dots.')
    expect(badPath.status).toBe(400)
  })

  it('give a join form error back as an answer the screen can show', async () => {
    const owner = { device: device() }
    const payload = trip()
    const shared = await pushAs(owner, payload, payload.ownerId)
    const token = shared.json.inviteUrl.split('/join/')[1]
    const joined = await call(
      join.POST,
      'POST',
      `/invites/${token}/join`,
      { token },
      {
        device: device(),
      },
      { name: 'Aman', vpa: 'not a vpa' },
    )
    expect(joined.status).toBe(200)
    expect(joined.json).toEqual({ ok: false, message: 'That does not look like a UPI ID.' })
  })
})

describe('when the server cannot answer', () => {
  it('is a 503 with no database', async () => {
    state.configured = false
    const { status } = await call(mine.GET, 'GET', '/me/groups', {}, { device: device() })
    expect(status).toBe(503)
  })

  it('is a 500 that names nothing internal', async () => {
    state.broken = true
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { status, json } = await call(
      mine.GET,
      'GET',
      '/me/groups',
      {},
      { device: device() },
    )
    errors.mockRestore()
    expect(status).toBe(500)
    expect(JSON.stringify(json)).not.toContain('relation')
  })
})
