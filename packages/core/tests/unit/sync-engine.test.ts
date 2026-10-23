import { beforeEach, describe, expect, it } from 'vitest'
import { memoryStorage } from '@baaki/core/store/storage'
import {
  addExpense,
  addPerson,
  createGroup,
  deleteExpense,
  getState,
  markShared,
  pendingSync,
  setStorage,
} from '@baaki/core/store/store'
import { createSyncEngine } from '@baaki/core/sync/engine'
import type { GroupPayload } from '@baaki/core/sync/payload'
import type { Answer, PullResult } from '@baaki/core/sync/results'
import type { SyncTransport } from '@baaki/core/sync/transport'

/** A transport that records calls and answers yes, unless told otherwise. */
function fakeTransport(overrides: Partial<SyncTransport> = {}) {
  const calls: string[] = []
  const yes = async (): Promise<Answer> => ({ ok: true })
  const transport: SyncTransport = {
    shareGroup: async (payload) => {
      calls.push(`push ${payload.group.id}`)
      return { ok: true }
    },
    pullGroup: async (id) => {
      calls.push(`pull ${id}`)
      return { ok: false }
    },
    removeExpense: async (g, id) => {
      calls.push(`remove-expense ${g} ${id}`)
      return yes()
    },
    removeSettlement: yes,
    removeParticipant: yes,
    leaveGroup: yes,
    deleteGroupForEveryone: yes,
    accountGroups: async () => [],
    ...overrides,
  }
  return { transport, calls }
}

/** A shared group of two with nothing queued yet. */
function sharedGroup() {
  const friend = addPerson('Priya')
  const group = createGroup('Goa', 'INR', [getState().meId, friend.id])
  markShared(group.id)
  return { group, friend }
}

function bill(groupId: string, friendId: string) {
  const me = getState().meId
  return addExpense({
    groupId,
    description: 'Dinner',
    category: 'Food',
    occurredOn: '2026-10-23',
    splitMode: 'equal',
    payers: [{ personId: me, minor: 1000n }],
    shares: [
      { personId: me, minor: 500n },
      { personId: friendId, minor: 500n },
    ],
  })
}

beforeEach(() => {
  setStorage(memoryStorage())
})

describe('createSyncEngine', () => {
  it('drains the outbox in order and empties it on answers', async () => {
    const { group, friend } = sharedGroup()
    const expense = bill(group.id, friend.id)
    deleteExpense(expense.id)
    expect(pendingSync().map((e) => e.kind)).toEqual(['changed', 'expense-deleted'])

    const { transport, calls } = fakeTransport()
    await createSyncEngine({ transport, isOnline: () => true }).flush()

    expect(calls).toEqual([`push ${group.id}`, `remove-expense ${group.id} ${expense.id}`])
    expect(pendingSync()).toEqual([])
  })

  it('drops a refused event: a no will not become a yes by asking again', async () => {
    const { group, friend } = sharedGroup()
    bill(group.id, friend.id)
    const { transport } = fakeTransport({
      shareGroup: async () => ({ ok: false, message: 'Not in that group.' }),
    })
    await createSyncEngine({ transport, isOnline: () => true }).flush()
    expect(pendingSync()).toEqual([])
  })

  it('keeps an event queued while offline, however often it fails', async () => {
    const { group, friend } = sharedGroup()
    bill(group.id, friend.id)
    const { transport } = fakeTransport({
      shareGroup: async () => {
        throw new Error('offline')
      },
    })
    const engine = createSyncEngine({ transport, isOnline: () => false })
    for (let i = 0; i < 10; i++) await engine.flush()
    expect(pendingSync()).toHaveLength(1)
  })

  it('gives up on an event that keeps failing while online', async () => {
    const { group, friend } = sharedGroup()
    bill(group.id, friend.id)
    const { transport } = fakeTransport({
      shareGroup: async () => {
        throw new Error('500')
      },
    })
    const engine = createSyncEngine({ transport, isOnline: () => true })
    for (let i = 0; i < 4; i++) await engine.flush()
    expect(pendingSync()).toHaveLength(1)
    await engine.flush()
    expect(pendingSync()).toEqual([])
  })

  it('throws a pull away when a write lands while it is in flight', async () => {
    const { group, friend } = sharedGroup()
    const server: GroupPayload = {
      group: { ...group, name: 'From the server' },
      people: getState().people.filter((p) => group.memberIds.includes(p.id)),
      expenses: [],
      settlements: [],
    }
    const { transport } = fakeTransport({
      pullGroup: async (): Promise<PullResult> => {
        // Somebody adds a bill on this phone while the request is out.
        bill(group.id, friend.id)
        return { ok: true, payload: server }
      },
    })
    await createSyncEngine({ transport, isOnline: () => true }).pull(group.id)

    expect(getState().groups.find((g) => g.id === group.id)?.name).toBe('Goa')
    expect(getState().expenses.filter((e) => e.groupId === group.id)).toHaveLength(1)
  })

  it('applies a pull when nothing local is waiting', async () => {
    const { group } = sharedGroup()
    const server: GroupPayload = {
      group: { ...group, name: 'Renamed elsewhere' },
      people: getState().people.filter((p) => group.memberIds.includes(p.id)),
      expenses: [],
      settlements: [],
    }
    const { transport } = fakeTransport({
      pullGroup: async () => ({ ok: true, payload: server }),
    })
    await createSyncEngine({ transport, isOnline: () => true }).pull(group.id)
    expect(getState().groups.find((g) => g.id === group.id)?.name).toBe('Renamed elsewhere')
  })

  it('ignores a pull nobody wants any more', async () => {
    const { group } = sharedGroup()
    const server: GroupPayload = {
      group: { ...group, name: 'Too late' },
      people: [],
      expenses: [],
      settlements: [],
    }
    const { transport } = fakeTransport({
      pullGroup: async () => ({ ok: true, payload: server }),
    })
    await createSyncEngine({ transport, isOnline: () => true }).pull(group.id, () => false)
    expect(getState().groups.find((g) => g.id === group.id)?.name).toBe('Goa')
  })

  it('restores account groups this device does not have, once', async () => {
    const remote: GroupPayload = {
      group: {
        id: 'g_remote',
        name: 'Flat',
        currency: 'INR',
        memberIds: ['p_remote'],
        createdAt: '2026-10-01T00:00:00Z',
        simplify: true,
      },
      people: [{ id: 'p_remote', name: 'Dev' }],
      expenses: [],
      settlements: [],
    }
    const { transport, calls } = fakeTransport({
      accountGroups: async () => ['g_remote'],
      pullGroup: async (id) => {
        calls.push(`pull ${id}`)
        return { ok: true, payload: remote, meId: 'p_remote' }
      },
    })
    const engine = createSyncEngine({ transport, isOnline: () => true })
    await engine.restoreAccountGroups()
    await engine.restoreAccountGroups()

    expect(calls).toEqual(['pull g_remote'])
    const restored = getState().groups.find((g) => g.id === 'g_remote')
    expect(restored?.meId).toBe('p_remote')
    expect(restored?.shared).toBeTruthy()
  })
})
