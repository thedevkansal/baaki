import 'server-only'
import { accountUserId, type Caller } from '@/lib/auth/identity'
import type { Db } from '@/db/queries'
import { checkAccessToken } from './access-token'

/** The header the app sends its device secret in. */
export const DEVICE_HEADER = 'x-baaki-device'

/**
 * The shape of an app device secret: 32 random bytes, base64url, no padding.
 *
 * Exactly 43 url-safe characters. The web's device cookie is a UUID, 36
 * characters with hyphens in fixed places, so the two can never name the same
 * device by accident, and anything that is neither is refused rather than
 * stored as somebody's identity.
 */
const DEVICE_SECRET = /^[A-Za-z0-9_-]{43}$/

/** Why a request could not say who it is from, and the status that goes with it. */
export interface CallerError {
  status: 401 | 503
  message: string
}

export function isCallerError(value: Caller | CallerError): value is CallerError {
  return 'status' in value
}

/**
 * Who is asking, for a request from the app rather than a browser.
 *
 * The same two identities as the web's `caller()`, carried in headers instead
 * of cookies: `X-Baaki-Device` plays the device cookie's part (and lands in the
 * same `participants.device_id` column), and an optional
 * `Authorization: Bearer <Supabase access token>` plays the session cookie's,
 * resolving to the same `users` row as signing in on the web.
 *
 * Route handlers take identity from here and never from cookies. A browser
 * attaches cookies to any request any site makes it send, which is what CSRF
 * is; it never attaches a custom header to a cross-site request without a
 * preflight this API does not grant. Headers are therefore safe without CSRF
 * tokens, and falling back to cookies would undo exactly that.
 *
 * A bearer token that is present but does not verify is refused rather than
 * ignored. Treating it as anonymous would answer with the device's seats only,
 * and an app that believes it is signed in would take that for the truth.
 */
export async function callerFromRequest(
  db: Db,
  request: Request,
): Promise<Caller | CallerError> {
  const device = request.headers.get(DEVICE_HEADER)
  if (!device || !DEVICE_SECRET.test(device)) {
    return { status: 401, message: 'This device did not say who it is.' }
  }

  const authorization = request.headers.get('authorization')
  if (authorization === null) return { deviceId: device, userId: null }

  const match = /^Bearer ([^\s]+)$/.exec(authorization)
  if (!match) return { status: 401, message: 'Sign in again.' }

  const checked = await checkAccessToken(match[1])
  if (checked.kind === 'unavailable') {
    return { status: 503, message: 'Sign-in could not be checked. Try again shortly.' }
  }
  if (checked.kind === 'invalid') return { status: 401, message: 'Sign in again.' }

  return { deviceId: device, userId: await accountUserId(db, checked.user) }
}
