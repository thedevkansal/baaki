import 'server-only'
import { z } from 'zod'
import { getDb, isDatabaseConfigured } from '@/db/client'
import type { Db } from '@/db/queries'
import type { Caller } from '@/lib/auth/identity'
import { callerFromRequest, isCallerError } from './caller'

/** Every id in a path: group, bill, payment, person and invite token alike. */
export const pathId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)

/** What a route handler is handed once the request has been checked. */
export interface Checked<P, B> {
  db: Db
  who: Caller
  params: P
  body: B
  request: Request
}

/** The second argument Next passes a route handler. */
interface RouteContext {
  params: Promise<unknown>
}

const noStore = { 'Cache-Control': 'no-store' }

/** A refusal about the request itself, in the same shape as every other answer. */
export function failure(status: number, message: string): Response {
  return Response.json({ ok: false, message }, { status, headers: noStore })
}

/**
 * One `/api/v1` route: checks the request, says who is asking, runs the server
 * function, and turns whatever happened into a status the app can act on.
 *
 * Any answer a server function gives, yes or no, is a 200 carrying that
 * answer. That is the server actions' contract too, and the sync outbox
 * depends on it: an answered request is dropped, and only a request that never
 * got an answer stays queued. The other statuses are for requests that never
 * reached a server function:
 *
 * - 400: the path or body is malformed and will never work as sent.
 * - 401: no usable device, or a bearer token that does not verify.
 * - 503: no database, or sign-in could not be checked. Worth retrying.
 * - 500: something broke. Logged here; the app is told nothing more, since a
 *   database error names tables and constraints that are nobody's business.
 *
 * There are no permission checks here and there must never be: they live in
 * the server functions, so the web and the app cannot drift apart.
 */
export function endpoint<P, B = undefined>(
  spec: { params: z.ZodType<P>; body?: z.ZodType<B> },
  run: (input: Checked<P, B>) => Promise<unknown>,
): (request: Request, context: RouteContext) => Promise<Response> {
  return async (request, context) => {
    try {
      if (!isDatabaseConfigured()) {
        return failure(503, 'No database is configured for this deployment.')
      }

      const params = spec.params.safeParse(await context.params)
      if (!params.success) return failure(400, 'That address is not one this server knows.')

      let body = undefined as B
      if (spec.body) {
        let raw: unknown
        try {
          raw = await request.json()
        } catch {
          return failure(400, 'That request is not JSON.')
        }
        const parsed = spec.body.safeParse(raw)
        if (!parsed.success) return failure(400, 'That request is missing something.')
        body = parsed.data
      }

      // Checked after the request's own shape, so a malformed request costs
      // nothing: not a token check against Supabase, not a users row.
      const db = getDb()
      const who = await callerFromRequest(db, request)
      if (isCallerError(who)) return failure(who.status, who.message)

      const answer = await run({ db, who, params: params.data, body, request })
      if (answer instanceof Response) return answer
      return Response.json(answer, { status: 200, headers: noStore })
    } catch (error) {
      console.error(
        'api request failed',
        request.method,
        new URL(request.url).pathname,
        error,
      )
      return failure(500, 'Something went wrong on the server.')
    }
  }
}

/** Path parameters for a group. */
export const groupParams = z.object({ localId: pathId })
/** Path parameters for one thing inside a group. */
export const itemParams = z.object({ localId: pathId, id: pathId })
/** Path parameters for an invite. */
export const inviteParams = z.object({ token: pathId })
