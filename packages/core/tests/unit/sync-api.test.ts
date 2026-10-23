import { describe, expect, it } from 'vitest'
import { ApiError, createApiClient } from '@baaki/core/sync/api'

/** A fetch that records what it was asked and answers from a table. */
function fakeFetch(status = 200, body: unknown = { ok: true }) {
  const calls: { url: string; init: RequestInit }[] = []
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as unknown as typeof globalThis.fetch
  return { fetch, calls }
}

const identity = { 'X-Baaki-Device': 'a'.repeat(43) }

describe('createApiClient', () => {
  it('sends identity headers and a JSON body to the push route', async () => {
    const { fetch, calls } = fakeFetch(200, { ok: true, inviteUrl: 'https://x/join/t' })
    const api = createApiClient({
      baseUrl: 'https://baaki.live/',
      headers: () => identity,
      fetch,
    })
    const payload = {
      group: {
        id: 'g_1',
        name: 'Goa',
        currency: 'INR',
        memberIds: [],
        createdAt: '2026-10-23T00:00:00Z',
        simplify: true,
      },
      people: [],
      expenses: [],
      settlements: [],
    }

    const result = await api.shareGroup(payload, 'p_1')

    expect(result.inviteUrl).toBe('https://x/join/t')
    expect(calls[0].url).toBe('https://baaki.live/api/v1/groups/g_1/push')
    expect(calls[0].init.method).toBe('POST')
    const headers = calls[0].init.headers as Record<string, string>
    expect(headers['X-Baaki-Device']).toBe(identity['X-Baaki-Device'])
    expect(headers['Content-Type']).toBe('application/json')
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ payload, meLocalId: 'p_1' })
  })

  it('picks up fresh headers on every request', async () => {
    const { fetch, calls } = fakeFetch()
    let token = 'one'
    const api = createApiClient({
      baseUrl: 'https://baaki.live',
      headers: async () => ({ ...identity, Authorization: `Bearer ${token}` }),
      fetch,
    })
    await api.leaveGroup('g_1')
    token = 'two'
    await api.leaveGroup('g_1')
    const auth = calls.map((c) => (c.init.headers as Record<string, string>).Authorization)
    expect(auth).toEqual(['Bearer one', 'Bearer two'])
  })

  it('escapes path segments', async () => {
    const { fetch, calls } = fakeFetch()
    const api = createApiClient({
      baseUrl: 'https://baaki.live',
      headers: () => identity,
      fetch,
    })
    await api.removeExpense('g_1', 'e/../x')
    expect(calls[0].url).toBe('https://baaki.live/api/v1/groups/g_1/expenses/e%2F..%2Fx')
    expect(calls[0].init.method).toBe('DELETE')
  })

  it('returns a refusal as an answer, not an error', async () => {
    const { fetch } = fakeFetch(200, { ok: false, message: 'Only the payee can answer.' })
    const api = createApiClient({
      baseUrl: 'https://baaki.live',
      headers: () => identity,
      fetch,
    })
    await expect(api.answerSettlement('g_1', 's_1', 'confirmed')).resolves.toEqual({
      ok: false,
      message: 'Only the payee can answer.',
    })
  })

  it('treats a malformed request as answered, since repeating it cannot help', async () => {
    const { fetch } = fakeFetch(400, { ok: false, message: 'Bad request.' })
    const api = createApiClient({
      baseUrl: 'https://baaki.live',
      headers: () => identity,
      fetch,
    })
    await expect(api.pullGroup('g_1')).resolves.toMatchObject({ ok: false })
  })

  it.each([401, 429, 500, 503])(
    'throws on %i so the sync engine retries',
    async (status) => {
      const { fetch } = fakeFetch(status, { ok: false, message: 'no' })
      const api = createApiClient({
        baseUrl: 'https://baaki.live',
        headers: () => identity,
        fetch,
      })
      await expect(api.pullGroup('g_1')).rejects.toBeInstanceOf(ApiError)
    },
  )

  it('throws on a network failure', async () => {
    const fetch = (async () => {
      throw new TypeError('Network request failed')
    }) as unknown as typeof globalThis.fetch
    const api = createApiClient({
      baseUrl: 'https://baaki.live',
      headers: () => identity,
      fetch,
    })
    await expect(api.pullGroup('g_1')).rejects.toMatchObject({ status: null })
  })

  it('unwraps the account groups list', async () => {
    const { fetch, calls } = fakeFetch(200, { ok: true, groups: ['g_1', 'g_2'] })
    const api = createApiClient({
      baseUrl: 'https://baaki.live',
      headers: () => identity,
      fetch,
    })
    expect(await api.accountGroups()).toEqual(['g_1', 'g_2'])
    expect(calls[0].url).toBe('https://baaki.live/api/v1/me/groups')
  })
})
