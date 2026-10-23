'use client'

import { useEffect, useRef } from 'react'
import {
  applyPulledGroup,
  getState,
  pendingSync,
  setSyncHandler,
  settleSync,
  writesTo,
  type SyncEvent,
} from '../store/store'
import { payloadFor } from '@baaki/core/sync/payload'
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
 * Keep one shared group in step with the server.
 *
 * Pull on open, on regaining focus, and on a slow poll while the tab is
 * actually visible. Deliberately not a websocket: people open this app, look,
 * and put the phone away, so a poll costs almost nothing and needs no new
 * infrastructure. A hidden tab polls not at all.
 *
 * Pull is a replace, because for a shared group the server is the authority.
 * That is only safe when nothing local is still on its way up, so a pull first
 * drains the outbox, and is thrown away if anything for this group is still
 * waiting or if a write landed while it was in flight.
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
        await flush()
        if (hasPending(groupId)) return

        const before = writesTo(groupId)
        const result = await pullGroup(groupId)
        if (!live || writesTo(groupId) !== before || hasPending(groupId)) return
        if (result.ok && result.payload) applyPulledGroup(result.payload, result.meId)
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

function hasPending(groupId: string): boolean {
  return pendingSync().some((event) => event.groupId === groupId)
}

/**
 * Send this device's copy of a group up.
 *
 * Upserts only. It never deletes and never moves a payment's status, so a
 * device that has not pulled in a while cannot undo somebody else's work by
 * pushing; deletions travel as their own operations instead.
 */
async function pushGroup(groupId: string): Promise<{ ok: boolean }> {
  const state = getState()
  const group = state.groups.find((g) => g.id === groupId)
  // Gone or never shared: there is nothing left to send.
  if (!group?.shared) return { ok: true }

  const payload = payloadFor(state, groupId)
  if (!payload) return { ok: true }
  return shareGroup(payload, group.meId ?? state.meId)
}

function send(event: SyncEvent): Promise<{ ok: boolean }> {
  switch (event.kind) {
    case 'expense-deleted':
      return removeExpense(event.groupId, event.id)
    case 'settlement-deleted':
      return removeSettlement(event.groupId, event.id)
    case 'person-removed':
      return removeParticipant(event.groupId, event.id)
    case 'group-left':
      return leaveGroup(event.groupId)
    case 'group-deleted':
      return deleteGroupForEveryone(event.groupId)
    case 'changed':
      return pushGroup(event.groupId)
  }
}

let draining: Promise<void> | null = null

/**
 * Failures per queued event while the browser says it is online. A server
 * that keeps erroring on one event must not hold every later write hostage.
 */
const failures = new Map<string, number>()
const GIVE_UP_AFTER = 5

/**
 * Send whatever is waiting, oldest first, one at a time.
 *
 * In order because a delete and a push about the same group are not
 * independent. A request that throws is a network failure and stops the
 * drain with the event still queued, to be retried on the next pull, focus
 * or reconnect. A request the server answers, yes or no, is done: a refusal
 * will not become a yes by asking again, and the next pull shows the truth.
 */
export function flush(): Promise<void> {
  draining ??= (async () => {
    try {
      for (;;) {
        const [next] = pendingSync()
        if (!next) return
        try {
          await send(next)
        } catch (error) {
          if (!navigator.onLine) throw error
          const key = JSON.stringify(next)
          const count = (failures.get(key) ?? 0) + 1
          failures.set(key, count)
          if (count < GIVE_UP_AFTER) throw error
          failures.delete(key)
        }
        settleSync(next)
      }
    } catch {
      // Offline, or a failure worth one more try. Left queued.
    } finally {
      draining = null
    }
  })()
  return draining
}

/**
 * Send local writes up as they happen, from any screen.
 *
 * Mounted once around the app rather than per group, so a rename made on the
 * groups page reaches every shared group it touches, and so a queue left by a
 * closed tab is drained the next time the app opens.
 */
export function useSyncHandler() {
  useEffect(() => {
    setSyncHandler(() => void flush())
    const online = () => void flush()
    window.addEventListener('online', online)
    void flush().then(restoreAccountGroups)
    return () => {
      setSyncHandler(null)
      window.removeEventListener('online', online)
    }
  }, [])
}

let restored = false

/**
 * Bring back the groups a signed-in account holds that this browser does not.
 *
 * Once per page load: a new phone, or a browser whose storage was cleared,
 * signs in and finds its groups where it left them. A group this device left
 * on purpose is not in the list, because leaving unbinds the account too.
 */
async function restoreAccountGroups() {
  if (restored) return
  restored = true
  try {
    const known = new Set(getState().groups.map((group) => group.id))
    for (const localId of await accountGroups()) {
      if (known.has(localId)) continue
      const result = await pullGroup(localId)
      if (result.ok && result.payload) applyPulledGroup(result.payload, result.meId)
    }
  } catch {
    // Offline. The next load tries again.
    restored = false
  }
}
