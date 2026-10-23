import { randomBytes } from 'node:crypto'
import type { PGlite } from '@electric-sql/pglite'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '@/db/schema'
import type { Db } from '@/db/queries'
import type { AccessTokenCheck } from '@/server/access-token'
import { migratedDb } from './pglite'

/**
 * The app's identity comes from headers. Only Supabase's answer about a token
 * is stubbed, since that is a network call; everything after it, down to the
 * users row, is real.
 */
let client: PGlite
let db: Db

let tokenAnswer: AccessTokenCheck = { kind: 'invalid' }
vi.mock('@/server/access-token', () => ({
  checkAccessToken: async () => tokenAnswer,
}))

const { callerFromRequest, isCallerError } = await import('@/server/caller')

beforeAll(async () => {
  ;({ client, db } = await migratedDb())
}, 60_000)

afterAll(async () => {
  await client.close()
})

beforeEach(() => {
  tokenAnswer = { kind: 'invalid' }
})

const secret = () => randomBytes(32).toString('base64url')

const request = (headers: Record<string, string>) =>
  new Request('http://localhost:3000/api/v1/me/groups', { headers })

describe('callerFromRequest', () => {
  it('takes a well-formed device secret as the device', async () => {
    const device = secret()
    expect(device).toHaveLength(43)
    const who = await callerFromRequest(db, request({ 'X-Baaki-Device': device }))
    expect(who).toEqual({ deviceId: device, userId: null })
  })

  it('refuses a missing device, and anything not shaped like a secret', async () => {
    for (const headers of [
      {} as Record<string, string>,
      { 'X-Baaki-Device': '' },
      { 'X-Baaki-Device': '0b6f2a52-4b7e-4f0e-9d56-6f1f8c0e2a11' },
      { 'X-Baaki-Device': secret().slice(1) },
      { 'X-Baaki-Device': `${secret()}A` },
      { 'X-Baaki-Device': `${secret().slice(1)}=` },
    ]) {
      const who = await callerFromRequest(db, request(headers))
      expect(isCallerError(who) && who.status).toBe(401)
    }
  })

  it('refuses a bearer token that does not verify, rather than going anonymous', async () => {
    const headers = { 'X-Baaki-Device': secret(), Authorization: 'Bearer nope' }
    const who = await callerFromRequest(db, request(headers))
    expect(isCallerError(who) && who.status).toBe(401)

    const odd = await callerFromRequest(
      db,
      request({ 'X-Baaki-Device': secret(), Authorization: 'Basic abc' }),
    )
    expect(isCallerError(odd) && odd.status).toBe(401)
  })

  it('says try again when Supabase cannot be asked', async () => {
    tokenAnswer = { kind: 'unavailable' }
    const headers = { 'X-Baaki-Device': secret(), Authorization: 'Bearer token' }
    const who = await callerFromRequest(db, request(headers))
    expect(isCallerError(who) && who.status).toBe(503)
  })

  it('resolves a verified token to the same users row web sign-in would', async () => {
    const id = '00000000-0000-4000-8000-0000000000c1'
    tokenAnswer = {
      kind: 'user',
      user: {
        id,
        email: 'asha@example.com',
        user_metadata: { full_name: 'Asha' },
      } as unknown as Extract<AccessTokenCheck, { kind: 'user' }>['user'],
    }
    const device = secret()
    const who = await callerFromRequest(
      db,
      request({ 'X-Baaki-Device': device, Authorization: 'Bearer good' }),
    )
    expect(who).toEqual({ deviceId: device, userId: id })

    const [row] = await db.select().from(schema.users).where(eq(schema.users.id, id))
    expect(row.displayName).toBe('Asha')
  })
})

describe('checkAccessToken', () => {
  it('calls every token invalid where there is no Supabase to have issued it', async () => {
    const actual =
      await vi.importActual<typeof import('@/server/access-token')>('@/server/access-token')
    const saved = process.env.NEXT_PUBLIC_SUPABASE_URL
    delete process.env.NEXT_PUBLIC_SUPABASE_URL
    try {
      expect(await actual.checkAccessToken('anything')).toEqual({ kind: 'invalid' })
    } finally {
      if (saved !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = saved
    }
  })
})
