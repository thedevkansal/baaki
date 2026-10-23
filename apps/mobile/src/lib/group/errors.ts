import { ApiError } from '@baaki/core/sync/api'

/**
 * A thrown server call, said calmly.
 *
 * The client throws only when it never got an answer: no connection, a server
 * that is down, or (until this branch is deployed) a baaki.live with no
 * `/api/v1` at all. None of that is the person's fault and none of it loses
 * anything kept on the phone, so the message says what happened and to try
 * again, never a status code.
 */
export function calmError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === null)
      return 'Could not reach Baaki. Check your connection and try again.'
    if (error.status === 429)
      return 'That was a lot of tries at once. Wait a minute and try again.'
    if (error.status === 401)
      return 'This phone could not prove who it is. Try again in a moment.'
  }
  return 'Baaki could not do that just now. Nothing on this phone was lost; try again in a little while.'
}
