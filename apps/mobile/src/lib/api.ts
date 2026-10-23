import { createApiClient } from '@baaki/core/sync/api'
import { createSyncEngine } from '@baaki/core/sync/engine'
import NetInfo from '@react-native-community/netinfo'
import { getDeviceSecret, getSession } from './secure'

/**
 * Where the server is. baaki.live by default; set `EXPO_PUBLIC_API_URL` (for
 * example to `http://192.168.1.20:3000`, the PC running `npm run dev`) to work
 * against a local site before `/api/v1` is deployed.
 */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'https://baaki.live').replace(
  /\/$/,
  '',
)

/**
 * Who this phone is, on every request: the device secret always, the
 * Supabase access token once signed in. Read fresh each time, so a refreshed
 * token is used on the very next call.
 */
async function identity(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'X-Baaki-Device': await getDeviceSecret() }
  const session = await getSession()
  if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`
  return headers
}

/** The one `/api/v1` client in the app. */
export const api = createApiClient({ baseUrl: API_URL, headers: identity })

let online = true
NetInfo.addEventListener((state) => {
  online = state.isConnected !== false
})

/**
 * The one sync engine in the app: the same drain, pull and restore rules as
 * the site, carried over HTTP instead of server actions.
 */
export const sync = createSyncEngine({ transport: api, isOnline: () => online })
