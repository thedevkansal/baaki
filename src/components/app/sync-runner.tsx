'use client'

import { useSyncHandler } from '@/lib/sync/use-sync'

/**
 * Drains the sync outbox on every screen under /app.
 *
 * Rendered by the layout rather than the group page, which used to be the only
 * place it ran: a change made anywhere else, a rename on the groups page say,
 * went nowhere.
 */
export function SyncRunner() {
  useSyncHandler()
  return null
}
