import 'server-only'
import { Ratelimit } from '@upstash/ratelimit'
import { Redis } from '@upstash/redis'

/**
 * A ceiling on how often one device may hit the endpoints that write.
 *
 * Server actions are public URLs, so "only our own screens call this" is not a
 * limit. Upstash because it is HTTP and needs no connection to keep warm on a
 * serverless function; the Vercel marketplace names its variables KV_REST_*,
 * a console-made database UPSTASH_REDIS_REST_*, and either works.
 *
 * Unconfigured, nothing is limited. That is the same promise as the rest of the
 * app: it runs with nothing set up, and each service adds what it adds.
 */
let limiter: Ratelimit | null | undefined

function get(): Ratelimit | null {
  if (limiter !== undefined) return limiter

  const url = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL
  const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN
  limiter =
    url && token
      ? new Ratelimit({
          redis: new Redis({ url, token }),
          // Generous for a person, since every change on a shared group is a
          // push, and nowhere near enough to fill a table.
          limiter: Ratelimit.slidingWindow(120, '1 m'),
          prefix: 'baaki',
        })
      : null
  return limiter
}

/**
 * Whether this caller may go ahead.
 *
 * Fails open: a Redis outage should cost the limit, not the app. The limit is
 * there to stop a flood, and a flood during an outage is a smaller problem than
 * nobody being able to add a bill.
 */
export async function allowed(key: string): Promise<boolean> {
  const active = get()
  if (!active) return true
  try {
    const { success } = await active.limit(key)
    return success
  } catch (error) {
    console.error('rate limit check failed', error)
    return true
  }
}
