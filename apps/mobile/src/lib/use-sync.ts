import { setSyncHandler } from '@baaki/core/store/store'
import NetInfo from '@react-native-community/netinfo'
import { useEffect, useRef } from 'react'
import { AppState } from 'react-native'
import { sync } from './api'

/** How often an open shared group checks for other people's changes. Same as the site. */
const POLL_MS = 20_000

/**
 * Send local writes up as they happen, from any screen.
 *
 * Mounted once at the root. The phone's version of the site's `useSyncHandler`:
 * a write wakes the drain, so does coming back to the foreground and getting
 * a network back, and once per launch the groups a signed-in account holds
 * are brought back. The rules about what is safe to send or replace live in
 * the shared engine; this only decides when to ask.
 */
export function useAppSync() {
  useEffect(() => {
    setSyncHandler(() => void sync.flush())
    void sync.flush().then(sync.restoreAccountGroups)

    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') void sync.flush()
    })

    let wasOnline = true
    const network = NetInfo.addEventListener((state) => {
      const online = state.isConnected !== false
      if (online && !wasOnline) void sync.flush()
      wasOnline = online
    })

    return () => {
      setSyncHandler(null)
      foreground.remove()
      network()
    }
  }, [])
}

/**
 * Keep one shared group in step with the server while it is on screen.
 *
 * Pull on open, on coming back to the foreground, and every 20 seconds while
 * the app is in front. A backgrounded app polls not at all, which is the
 * phone's equivalent of the site's hidden tab.
 */
export function useGroupSync(groupId: string, shared: boolean) {
  const busy = useRef(false)

  useEffect(() => {
    if (!shared) return
    let live = true

    const pull = async () => {
      if (busy.current || AppState.currentState !== 'active') return
      busy.current = true
      try {
        await sync.pull(groupId, () => live)
      } catch {
        // Offline or unreachable. The next poll tries again, and nothing local was touched.
      } finally {
        busy.current = false
      }
    }

    void pull()
    const timer = setInterval(() => void pull(), POLL_MS)
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') void pull()
    })

    return () => {
      live = false
      clearInterval(timer)
      foreground.remove()
    }
  }, [groupId, shared])
}
