'use client'

import { useEffect, useRef } from 'react'
import { createSyncEngine } from '@baaki/core/sync/engine'
import type { SyncTransport } from '@baaki/core/sync/transport'
import { setSyncHandler } from '../store/store'
import {
  accountGroups,
  deleteGroupForEveryone,
  leaveGroup,
  pullGroup,
  removeExpense,
  removeParticipant,
  removeSettlement,
  shareGroup,
} from './actions'

/** How often a visible shared group checks for other people's changes. */
const POLL_MS = 20_000

/**
 * The site's way to the server: its own server actions, which answer to the
 * device cookie and the Supabase session. The app reaches the same server
 * functions over `/api/v1` instead; the engine cannot tell the difference.
 */
const serverActions: SyncTransport = {
  shareGroup,
  pullGroup,
  removeExpense,
  removeSettlement,
  removeParticipant,
  leaveGroup,
  deleteGroupForEveryone,
  accountGroups,
}

/**
 * One engine for the page, so there is one drain and one failure count no
 * matter how many screens ask for a flush. The rules it follows (send in
 * order, keep what failed, throw away a stale pull) live in core and are
 * shared with the app.
 */
const engine = createSyncEngine({
  transport: serverActions,
  isOnline: () => navigator.onLine,
})

/**
 * Keep one shared group in step with the server.
 *
 * Pull on open, on regaining focus, and on a slow poll while the tab is
 * actually visible. Deliberately not a websocket: people open this app, look,
 * and put the phone away, so a poll costs almost nothing and needs no new
 * infrastructure. A hidden tab polls not at all.
 */
export function useGroupSync(groupId: string, shared: boolean) {
  const busy = useRef(false)

  useEffect(() => {
    if (!shared) return

    let live = true

    const pull = async () => {
      if (busy.current || document.visibilityState !== 'visible') return
      busy.current = true
      try {
        await engine.pull(groupId, () => live)
      } catch {
        // Offline. The next poll tries again, and nothing local was touched.
      } finally {
        busy.current = false
      }
    }

    void pull()
    const timer = setInterval(() => void pull(), POLL_MS)
    const onVisible = () => void pull()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)

    return () => {
      live = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [groupId, shared])
}

/**
 * Send local writes up as they happen, from any screen.
 *
 * Mounted once around the app rather than per group, so a rename made on the
 * groups page reaches every shared group it touches, and so a queue left by a
 * closed tab is drained the next time the app opens. Once per page load it
 * also brings back the groups a signed-in account holds that this browser
 * does not.
 */
export function useSyncHandler() {
  useEffect(() => {
    setSyncHandler(() => void engine.flush())
    const online = () => void engine.flush()
    window.addEventListener('online', online)
    void engine.flush().then(engine.restoreAccountGroups)
    return () => {
      setSyncHandler(null)
      window.removeEventListener('online', online)
    }
  }, [])
}
