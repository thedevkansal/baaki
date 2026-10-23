import {
  applyPulledGroup,
  getState,
  pendingSync,
  settleSync,
  writesTo,
  type SyncEvent,
} from '../store/store'
import { payloadFor } from './payload'
import type { Answer } from './results'
import type { SyncTransport } from './transport'

/**
 * Failures per queued event while the device says it is online. A server that
 * keeps erroring on one event must not hold every later write hostage.
 */
const GIVE_UP_AFTER = 5

export interface SyncEngine {
  /** Send whatever is waiting, oldest first. Never rejects. */
  flush(): Promise<void>
  /**
   * Drain, then replace one shared group with the server's copy, unless a
   * local write makes the answer stale, or `wanted` says the screen asking has
   * gone. Rejects only when the request itself fails.
   */
  pull(groupId: string, wanted?: () => boolean): Promise<void>
  /** Bring back the groups a signed-in account holds that this device does not. */
  restoreAccountGroups(): Promise<void>
}

/**
 * The outbox drain and the guarded pull, shared by the web and the app.
 *
 * Everything that decides whether local work is safe lives here, once: the
 * order events are sent in, when one is given up on, and when a pull's answer
 * is thrown away. Only the transport and "are we online" differ by platform,
 * so a fix to the rules is a fix on both.
 */
export function createSyncEngine(options: {
  transport: SyncTransport
  /** Whether the device believes it has a network. A failure while offline is retried forever. */
  isOnline: () => boolean
}): SyncEngine {
  const { transport, isOnline } = options

  /**
   * Send this device's copy of a group up.
   *
   * Upserts only. It never deletes and never moves a payment's status, so a
   * device that has not pulled in a while cannot undo somebody else's work by
   * pushing; deletions travel as their own operations instead.
   */
  async function pushGroup(groupId: string): Promise<Answer> {
    const state = getState()
    const group = state.groups.find((g) => g.id === groupId)
    // Gone or never shared: there is nothing left to send.
    if (!group?.shared) return { ok: true }

    const payload = payloadFor(state, groupId)
    if (!payload) return { ok: true }
    return transport.shareGroup(payload, group.meId ?? state.meId)
  }

  function send(event: SyncEvent): Promise<Answer> {
    switch (event.kind) {
      case 'expense-deleted':
        return transport.removeExpense(event.groupId, event.id)
      case 'settlement-deleted':
        return transport.removeSettlement(event.groupId, event.id)
      case 'person-removed':
        return transport.removeParticipant(event.groupId, event.id)
      case 'group-left':
        return transport.leaveGroup(event.groupId)
      case 'group-deleted':
        return transport.deleteGroupForEveryone(event.groupId)
      case 'changed':
        return pushGroup(event.groupId)
    }
  }

  let draining: Promise<void> | null = null
  const failures = new Map<string, number>()

  /**
   * In order because a delete and a push about the same group are not
   * independent. A request that throws is a network failure and stops the
   * drain with the event still queued, to be retried on the next pull, focus
   * or reconnect. A request the server answers, yes or no, is done: a refusal
   * will not become a yes by asking again, and the next pull shows the truth.
   */
  function flush(): Promise<void> {
    draining ??= (async () => {
      try {
        for (;;) {
          const [next] = pendingSync()
          if (!next) return
          try {
            await send(next)
          } catch (error) {
            if (!isOnline()) throw error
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

  const hasPending = (groupId: string) =>
    pendingSync().some((event) => event.groupId === groupId)

  /**
   * Pull is a replace, because for a shared group the server is the authority.
   * That is only safe when nothing local is still on its way up, so a pull
   * first drains the outbox, and is thrown away if anything for this group is
   * still waiting or if a write landed while it was in flight.
   */
  async function pull(groupId: string, wanted: () => boolean = () => true): Promise<void> {
    await flush()
    if (hasPending(groupId)) return

    const before = writesTo(groupId)
    const result = await transport.pullGroup(groupId)
    if (!wanted() || writesTo(groupId) !== before || hasPending(groupId)) return
    if (result.ok && result.payload) applyPulledGroup(result.payload, result.meId)
  }

  let restored = false

  /**
   * Once per launch: a new phone, or a browser whose storage was cleared, signs
   * in and finds its groups where it left them. A group this device left on
   * purpose is not in the list, because leaving unbinds the account too.
   */
  async function restoreAccountGroups(): Promise<void> {
    if (restored) return
    restored = true
    try {
      const known = new Set(getState().groups.map((group) => group.id))
      for (const localId of await transport.accountGroups()) {
        if (known.has(localId)) continue
        const result = await transport.pullGroup(localId)
        if (result.ok && result.payload) applyPulledGroup(result.payload, result.meId)
      }
    } catch {
      // Offline. The next launch tries again.
      restored = false
    }
  }

  return { flush, pull, restoreAccountGroups }
}
