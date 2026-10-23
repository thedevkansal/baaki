import 'server-only'
import {
  createClient,
  isAuthRetryableFetchError,
  type SupabaseClient,
  type User,
} from '@supabase/supabase-js'

/** What checking a bearer token found. */
export type AccessTokenCheck =
  | { kind: 'user'; user: User }
  /** Expired, forged, revoked, or there is no Supabase to have issued it. */
  | { kind: 'invalid' }
  /** Supabase could not be asked. Says nothing about the token. */
  | { kind: 'unavailable' }

/**
 * How long a token check may take before the request gives up on it.
 *
 * A paused Supabase project does not refuse connections, it hangs them, and an
 * API call that hangs until the platform kills it is worse than a quick "try
 * again" the app can act on.
 */
const VERIFY_TIMEOUT_MS = 5000

let client: SupabaseClient | null = null

/**
 * A Supabase client that holds no session of its own.
 *
 * It only ever verifies tokens other people present, so it must not persist,
 * refresh or remember any of them between requests.
 */
function verifier(url: string, key: string): SupabaseClient {
  client ??= createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  return client
}

/**
 * Verify a Supabase access token with Supabase itself.
 *
 * `getUser(token)` asks the auth server rather than only checking the
 * signature, so a token for a deleted or signed-out account stops working when
 * the account does. A deployment with no Supabase cannot have issued the token,
 * so it is invalid there rather than ignored: quietly treating a signed-in app
 * as anonymous would hide its groups from it with no error to explain why.
 */
export async function checkAccessToken(token: string): Promise<AccessTokenCheck> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) return { kind: 'invalid' }

  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), VERIFY_TIMEOUT_MS)
  })
  try {
    const answer = await Promise.race([verifier(url, key).auth.getUser(token), timeout])
    if (answer === 'timeout') return { kind: 'unavailable' }
    const { data, error } = answer
    // A server-side failure says nothing about whether the token is good, so
    // it must not sign the app out; only an answer about the token does.
    if (error && (isAuthRetryableFetchError(error) || (error.status ?? 0) >= 500)) {
      return { kind: 'unavailable' }
    }
    if (error || !data.user) return { kind: 'invalid' }
    return { kind: 'user', user: data.user }
  } catch (error) {
    console.error('access token check failed', error)
    return { kind: 'unavailable' }
  } finally {
    clearTimeout(timer)
  }
}
