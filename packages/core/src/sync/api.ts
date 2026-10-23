import type { GroupPayload } from './payload'
import type { Answer, InvitePreview, JoinInput, PullResult, ShareResult } from './results'
import type { SyncTransport } from './transport'

/**
 * A request that did not get an answer: no network, a server error, or an
 * identity the server would not accept. The sync engine keeps the event queued
 * on any of these, because asking again later can succeed.
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

type Headers = Record<string, string>

export interface ApiClientOptions {
  /** Where the site lives, e.g. `https://baaki.live`. */
  baseUrl: string
  /**
   * Identity for each request: `X-Baaki-Device` always, `Authorization` when
   * signed in. A function, so a refreshed access token is picked up without
   * rebuilding the client.
   */
  headers: () => Headers | Promise<Headers>
  /** Injected for tests; the platform's own `fetch` otherwise. */
  fetch?: typeof fetch
}

export interface ApiClient extends SyncTransport {
  inviteLink(localGroupId: string): Promise<ShareResult>
  resetInviteLink(localGroupId: string): Promise<ShareResult>
  answerSettlement(
    localGroupId: string,
    settlementLocalId: string,
    answer: 'confirmed' | 'disputed',
  ): Promise<Answer>
  reproposeSettlement(localGroupId: string, settlementLocalId: string): Promise<Answer>
  makeAdmin(localGroupId: string, personLocalId: string): Promise<Answer>
  sendNudge(localGroupId: string, toPersonLocalId: string): Promise<Answer>
  previewInvite(token: string): Promise<InvitePreview>
  joinGroup(token: string, who: JoinInput): Promise<PullResult>
}

/**
 * Statuses that are an answer rather than a failure to get one.
 *
 * The server answers every decision with 200, refusals included, exactly as a
 * server action resolves with `{ ok: false }`. A 400 or 404 is also final: the
 * same request will be just as malformed next time. Everything else (401, 429,
 * 5xx, no response at all) is worth retrying, so it throws.
 */
const ANSWERED = new Set([200, 400, 403, 404, 409, 422])

/**
 * The app's way in to `/api/v1`, typed to the same results the web's server
 * actions return. Doubles as a `SyncTransport`, so the shared sync engine can
 * drive it directly.
 */
export function createApiClient(options: ApiClientOptions): ApiClient {
  const base = options.baseUrl.replace(/\/$/, '')
  const doFetch = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args))
  const seg = encodeURIComponent

  async function call<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown) {
    const headers: Headers = { Accept: 'application/json', ...(await options.headers()) }
    if (body !== undefined) headers['Content-Type'] = 'application/json'

    let response: Response
    try {
      response = await doFetch(`${base}/api/v1${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    } catch (error) {
      throw new ApiError(error instanceof Error ? error.message : 'Network error', null)
    }

    if (!ANSWERED.has(response.status)) {
      throw new ApiError(
        `${method} ${path} failed with ${response.status}`,
        response.status,
      )
    }
    try {
      return (await response.json()) as T
    } catch {
      throw new ApiError(
        `${method} ${path} answered with something that is not JSON`,
        response.status,
      )
    }
  }

  const group = (localGroupId: string) => `/groups/${seg(localGroupId)}`

  return {
    shareGroup: (payload: GroupPayload, meLocalId: string) =>
      call<ShareResult>('POST', `${group(payload.group.id)}/push`, { payload, meLocalId }),
    pullGroup: (localGroupId) => call<PullResult>('GET', group(localGroupId)),
    inviteLink: (localGroupId) => call<ShareResult>('GET', `${group(localGroupId)}/invite`),
    resetInviteLink: (localGroupId) =>
      call<ShareResult>('POST', `${group(localGroupId)}/invite/reset`),
    leaveGroup: (localGroupId) => call<Answer>('POST', `${group(localGroupId)}/leave`),
    deleteGroupForEveryone: (localGroupId) => call<Answer>('DELETE', group(localGroupId)),
    removeExpense: (localGroupId, id) =>
      call<Answer>('DELETE', `${group(localGroupId)}/expenses/${seg(id)}`),
    removeSettlement: (localGroupId, id) =>
      call<Answer>('DELETE', `${group(localGroupId)}/settlements/${seg(id)}`),
    answerSettlement: (localGroupId, id, answer) =>
      call<Answer>('POST', `${group(localGroupId)}/settlements/${seg(id)}/answer`, {
        answer,
      }),
    reproposeSettlement: (localGroupId, id) =>
      call<Answer>('POST', `${group(localGroupId)}/settlements/${seg(id)}/repropose`),
    removeParticipant: (localGroupId, id) =>
      call<Answer>('DELETE', `${group(localGroupId)}/people/${seg(id)}`),
    makeAdmin: (localGroupId, id) =>
      call<Answer>('POST', `${group(localGroupId)}/people/${seg(id)}/admin`),
    sendNudge: (localGroupId, id) =>
      call<Answer>('POST', `${group(localGroupId)}/people/${seg(id)}/nudge`),
    previewInvite: (token) => call<InvitePreview>('GET', `/invites/${seg(token)}`),
    joinGroup: (token, who) => call<PullResult>('POST', `/invites/${seg(token)}/join`, who),
    accountGroups: async () => {
      const result = await call<Answer & { groups?: string[] }>('GET', '/me/groups')
      return result.ok ? (result.groups ?? []) : []
    },
  }
}
