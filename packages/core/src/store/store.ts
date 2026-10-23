import type { SplitMode } from '../split'
import type { Repeat } from '../recurring'
import { memoryStorage, type StorageLike } from './storage'
import type { AppState, Expense, Group, Nudge, Person, Settlement } from './types'

const STORAGE_KEY = 'baaki-state-v1'

/**
 * A single client-side store, kept in whatever storage the app binds with
 * `setStorage` (localStorage on the web, MMKV on Android).
 *
 * Every group lives here first, with no account and no network. A shared group
 * is the same data mirrored to Postgres: writes land here, are queued in the
 * outbox below, and reach the server through lib/sync; the server's copy comes
 * back by replacing this one. The shape of the data is the shape of the
 * schema, so the UI never has to know which kind of group it is drawing.
 */

function emptyState(): AppState {
  const meId = newId('p')
  return {
    version: 1,
    meId,
    /**
     * No name until somebody gives one. "You" is what the screen calls the
     * person holding it, not a name: stored as one it reaches everybody else's
     * phone as a person actually called You, which is what "Settle with You"
     * was.
     */
    people: [{ id: meId, name: '' }],
    groups: [],
    expenses: [],
    settlements: [],
  }
}

/**
 * Read through `globalThis` with a narrow type rather than the DOM's `crypto`,
 * because core also runs on Hermes, where it may not exist at all.
 */
export function newId(prefix: string): string {
  const { crypto } = globalThis as { crypto?: { randomUUID?: () => string } }
  const random = crypto?.randomUUID
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
    : Math.random().toString(36).slice(2, 14)
  return `${prefix}_${random}`
}

/**
 * Until an app binds real storage, writes last only as long as the process.
 * That is what server rendering and tests want: importing the store must never
 * crash just because there is no browser.
 */
let storage: StorageLike = memoryStorage()

let state: AppState | null = null
const listeners = new Set<() => void>()

function load(): AppState {
  if (state) return state
  try {
    const raw = storage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as AppState
      if (parsed?.version === 1 && Array.isArray(parsed.people)) {
        state = parsed
        return state
      }
    }
  } catch {
    // Corrupt or unreadable storage. Starting fresh beats crashing on boot.
  }
  state = emptyState()
  return state
}

function commit(next: AppState) {
  state = next
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // Out of quota or private mode: the session still works, it just won't last.
  }
  listeners.forEach((fn) => fn())
}

/**
 * What a shared group does after a local write.
 *
 * The store stays synchronous and offline-first; anything to do with the
 * network is registered from outside and is free to fail. A write always lands
 * locally first, so a push that never happens costs a sync, not the data.
 */
export type SyncEvent =
  | { kind: 'changed'; groupId: string }
  | { kind: 'expense-deleted'; groupId: string; id: string }
  | { kind: 'settlement-deleted'; groupId: string; id: string }
  | { kind: 'person-removed'; groupId: string; id: string }
  | { kind: 'group-left'; groupId: string; id: string }
  | { kind: 'group-deleted'; groupId: string; id: string }

let syncHandler: ((event: SyncEvent) => void) | null = null

export function setSyncHandler(fn: ((event: SyncEvent) => void) | null) {
  syncHandler = fn
}

/**
 * Writes to shared groups that the server has not acknowledged yet.
 *
 * Kept in storage beside the state rather than in memory, because a pull
 * replaces a shared group with the server's copy: a change that was only ever
 * in a lost request would be thrown away by the next poll, or by the next
 * visit if the tab was closed offline. The sync layer drains this in order and
 * the pull refuses to overwrite a group with anything still waiting in it.
 */
const OUTBOX_KEY = 'baaki-outbox-v1'
let outbox: SyncEvent[] | null = null

function loadOutbox(): SyncEvent[] {
  if (outbox) return outbox
  try {
    const raw = storage.getItem(OUTBOX_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    outbox = Array.isArray(parsed) ? (parsed as SyncEvent[]) : []
  } catch {
    outbox = []
  }
  return outbox
}

function saveOutbox(next: SyncEvent[]) {
  outbox = next
  try {
    storage.setItem(OUTBOX_KEY, JSON.stringify(next))
  } catch {
    // Same as the state: the queue still works for this session.
  }
}

/**
 * Tell the store where it lives. Each app calls this once, before anything
 * reads the store; on the web that is `localStorage`.
 *
 * The state and the outbox are cached after the first read, so binding drops
 * both and the next read comes from the new storage. Anything already
 * subscribed is told, so a screen drawn from the old storage redraws.
 */
export function setStorage(next: StorageLike): void {
  storage = next
  state = null
  outbox = null
  listeners.forEach((fn) => fn())
}

/** What is still waiting to reach the server, oldest first. */
export function pendingSync(): readonly SyncEvent[] {
  return loadOutbox()
}

/** Drop one event from the queue once the server has answered it. */
export function settleSync(event: SyncEvent) {
  const queue = loadOutbox()
  const index = queue.findIndex(
    (e) =>
      e.kind === event.kind &&
      e.groupId === event.groupId &&
      ('id' in e ? e.id : null) === ('id' in event ? event.id : null),
  )
  if (index >= 0) saveOutbox([...queue.slice(0, index), ...queue.slice(index + 1)])
}

/**
 * How many writes each shared group has seen in this session.
 *
 * A pull that started before a write and lands after it carries a server copy
 * that has never heard of that write. Comparing this count across the request
 * is how the pull knows to throw its answer away instead of the write.
 */
const writeCounts = new Map<string, number>()

export function writesTo(groupId: string): number {
  return writeCounts.get(groupId) ?? 0
}

function synced(event: SyncEvent) {
  const group = load().groups.find((g) => g.id === event.groupId)
  if (!group?.shared) return

  writeCounts.set(event.groupId, writesTo(event.groupId) + 1)
  const queue = loadOutbox()
  // A push sends the whole group as it is when it goes, so one waiting push
  // already covers every later change to the same group.
  const covered =
    event.kind === 'changed' &&
    queue.some((e) => e.kind === 'changed' && e.groupId === event.groupId)
  if (!covered) saveOutbox([...queue, event])
  syncHandler?.(event)
}

/**
 * A person is not owned by one group, so a change to their name or UPI ID has
 * to reach every shared group they are in. Missing this is why renaming
 * yourself on your own phone never left the device.
 */
function syncedPerson(personId: string) {
  for (const group of load().groups) {
    if (group.shared && group.memberIds.includes(personId)) {
      synced({ kind: 'changed', groupId: group.id })
    }
  }
}

export function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function getState(): AppState {
  return load()
}

/** The server has no device storage, so it renders the empty shape. */
let serverState: AppState | null = null
export function getServerState(): AppState {
  serverState ??= {
    version: 1,
    meId: '',
    people: [],
    groups: [],
    expenses: [],
    settlements: [],
  }
  return serverState
}

// ---------------------------------------------------------------- mutations

export function setMyName(name: string) {
  const current = load()
  commit({
    ...current,
    people: current.people.map((p) =>
      p.id === current.meId ? { ...p, name: name.trim() } : p,
    ),
  })
  syncedPerson(current.meId)
}

export function setPersonVpa(personId: string, vpa: string) {
  const current = load()
  commit({
    ...current,
    people: current.people.map((p) =>
      p.id === personId ? { ...p, vpa: vpa.trim() || undefined } : p,
    ),
  })
  syncedPerson(personId)
}

/**
 * Change your own name and UPI ID everywhere you appear.
 *
 * Identity is per group, so "you" is the device's own person plus whichever
 * seat you took in each group you joined. Editing only the device's person
 * left a UPI ID that updated on this screen and nowhere else, because the seat
 * you actually hold in a joined group is a different row.
 */
export function updateMyProfile(patch: { name?: string; vpa?: string }) {
  const current = load()
  const name = patch.name?.trim()
  const vpa = patch.vpa?.trim()

  const mine = new Set<string>([current.meId])
  for (const group of current.groups) if (group.meId) mine.add(group.meId)

  commit({
    ...current,
    people: current.people.map((person) =>
      mine.has(person.id)
        ? {
            ...person,
            ...(name !== undefined ? { name } : {}),
            ...(vpa !== undefined ? { vpa: vpa || undefined } : {}),
          }
        : person,
    ),
  })

  for (const group of load().groups) {
    if (group.shared) synced({ kind: 'changed', groupId: group.id })
  }
}

export function addPerson(name: string, groupId?: string): Person {
  const current = load()
  const person: Person = { id: newId('p'), name: name.trim() }
  const next: AppState = { ...current, people: [...current.people, person] }
  if (groupId) {
    next.groups = next.groups.map((g) =>
      g.id === groupId ? { ...g, memberIds: [...g.memberIds, person.id] } : g,
    )
  }
  commit(next)
  if (groupId) synced({ kind: 'changed', groupId })
  return person
}

/**
 * Take somebody out of a group.
 *
 * Refused once they appear on a bill or a payment: removing them then would
 * either delete history or leave a balance owed to nobody. Names can be fixed
 * by renaming instead, which is why this is only for the ones added by mistake.
 */
export function removePersonFromGroup(
  groupId: string,
  personId: string,
): { removed: boolean; reason?: string } {
  const current = load()
  const involved =
    current.expenses.some(
      (e) =>
        e.groupId === groupId &&
        (e.payers.some((p) => p.personId === personId) ||
          e.shares.some((s) => s.personId === personId && BigInt(s.minor) !== 0n)),
    ) ||
    current.settlements.some(
      (s) => s.groupId === groupId && (s.fromId === personId || s.toId === personId),
    )

  if (involved) {
    return { removed: false, reason: 'They are on a bill or a payment in this group.' }
  }
  if (personId === current.meId) {
    return { removed: false, reason: 'You cannot remove yourself from your own group.' }
  }

  commit({
    ...current,
    groups: current.groups.map((g) =>
      g.id === groupId
        ? { ...g, memberIds: g.memberIds.filter((id) => id !== personId) }
        : g,
    ),
  })
  synced({ kind: 'person-removed', groupId, id: personId })
  return { removed: true }
}

/** Rename anybody, including yourself. */
export function renamePerson(personId: string, name: string) {
  const current = load()
  const trimmed = name.trim()
  if (!trimmed) return
  commit({
    ...current,
    people: current.people.map((p) => (p.id === personId ? { ...p, name: trimmed } : p)),
  })
  syncedPerson(personId)
}

export function createGroup(name: string, currency: string, memberIds: string[]): Group {
  const current = load()
  const group: Group = {
    id: newId('g'),
    name: name.trim() || 'New group',
    currency,
    memberIds,
    createdAt: new Date().toISOString(),
    simplify: true,
  }
  commit({ ...current, groups: [...current.groups, group] })
  return group
}

export function updateGroup(groupId: string, patch: Partial<Omit<Group, 'id'>>) {
  const current = load()
  commit({
    ...current,
    groups: current.groups.map((g) => (g.id === groupId ? { ...g, ...patch } : g)),
  })
  synced({ kind: 'changed', groupId })
}

/**
 * Take a group off this device. For a shared group, `forEveryone` also deletes
 * it on the server for every member, which only an admin may do; without it
 * this device simply leaves and everybody else keeps the group.
 */
export function deleteGroup(groupId: string, options: { forEveryone?: boolean } = {}) {
  const current = load()
  /**
   * Told to the server before it goes, since after the commit there is nothing
   * left here that knows the group was ever shared. Without this a group
   * deleted on a phone lived on in Postgres with its seats still attached to
   * whoever deleted it, which is why an account could claim more groups than
   * its owner could see.
   */
  synced({
    kind: options.forEveryone ? 'group-deleted' : 'group-left',
    groupId,
    id: groupId,
  })
  commit({
    ...current,
    groups: current.groups.filter((g) => g.id !== groupId),
    expenses: current.expenses.filter((e) => e.groupId !== groupId),
    settlements: current.settlements.filter((s) => s.groupId !== groupId),
  })
}

export interface ExpenseDraft {
  groupId: string
  description: string
  category: string
  occurredOn: string
  splitMode: SplitMode
  payers: { personId: string; minor: bigint }[]
  shares: { personId: string; minor: bigint }[]
  splitValues?: Record<string, string>
  repeat?: Repeat
  repeatOf?: string
  original?: { currency: string; minor: bigint; rateToGroupCurrency: string }
}

export function addExpense(draft: ExpenseDraft): Expense {
  const current = load()
  const expense: Expense = {
    id: newId('e'),
    groupId: draft.groupId,
    description: draft.description.trim() || 'Expense',
    category: draft.category,
    occurredOn: draft.occurredOn,
    splitMode: draft.splitMode,
    payers: draft.payers.map((p) => ({ personId: p.personId, minor: p.minor.toString() })),
    shares: draft.shares.map((s) => ({ personId: s.personId, minor: s.minor.toString() })),
    splitValues: draft.splitValues,
    repeat: draft.repeat,
    repeatOf: draft.repeatOf,
    original: draft.original && {
      currency: draft.original.currency,
      minor: draft.original.minor.toString(),
      rateToGroupCurrency: draft.original.rateToGroupCurrency,
    },
    createdAt: new Date().toISOString(),
  }
  commit({ ...current, expenses: [expense, ...current.expenses] })
  synced({ kind: 'changed', groupId: draft.groupId })
  return expense
}

/** Replaces a bill in place, keeping its id and its position in the list. */
export function updateExpense(expenseId: string, draft: ExpenseDraft) {
  const current = load()
  commit({
    ...current,
    expenses: current.expenses.map((expense) =>
      expense.id === expenseId
        ? {
            ...expense,
            description: draft.description.trim() || 'Expense',
            category: draft.category,
            occurredOn: draft.occurredOn,
            splitMode: draft.splitMode,
            payers: draft.payers.map((p) => ({
              personId: p.personId,
              minor: p.minor.toString(),
            })),
            shares: draft.shares.map((s) => ({
              personId: s.personId,
              minor: s.minor.toString(),
            })),
            splitValues: draft.splitValues,
            repeat: draft.repeat,
            repeatOf: draft.repeatOf,
            original: draft.original && {
              currency: draft.original.currency,
              minor: draft.original.minor.toString(),
              rateToGroupCurrency: draft.original.rateToGroupCurrency,
            },
          }
        : expense,
    ),
  })
  synced({ kind: 'changed', groupId: draft.groupId })
}

export function deleteExpense(expenseId: string) {
  const current = load()
  const doomed = current.expenses.find((e) => e.id === expenseId)
  commit({ ...current, expenses: current.expenses.filter((e) => e.id !== expenseId) })
  if (doomed) {
    synced({ kind: 'expense-deleted', groupId: doomed.groupId, id: expenseId })
  }
}

export function proposeSettlement(input: {
  groupId: string
  fromId: string
  toId: string
  minor: bigint
  method: Settlement['method']
}): Settlement {
  const current = load()
  const settlement: Settlement = {
    id: newId('s'),
    groupId: input.groupId,
    fromId: input.fromId,
    toId: input.toId,
    minor: input.minor.toString(),
    method: input.method,
    status: 'proposed',
    createdAt: new Date().toISOString(),
  }
  commit({ ...current, settlements: [settlement, ...current.settlements] })
  synced({ kind: 'changed', groupId: input.groupId })
  return settlement
}

export function setSettlementStatus(settlementId: string, status: Settlement['status']) {
  const current = load()
  const target = current.settlements.find((s) => s.id === settlementId)
  commit({
    ...current,
    settlements: current.settlements.map((s) =>
      s.id === settlementId ? { ...s, status } : s,
    ),
  })
  if (target) synced({ kind: 'changed', groupId: target.groupId })
}

export function deleteSettlement(settlementId: string) {
  const current = load()
  const doomed = current.settlements.find((s) => s.id === settlementId)
  commit({
    ...current,
    settlements: current.settlements.filter((s) => s.id !== settlementId),
  })
  if (doomed) {
    synced({ kind: 'settlement-deleted', groupId: doomed.groupId, id: settlementId })
  }
}

/**
 * Bring a group over from a Splitwise export.
 *
 * `meName` says which of the exported people is the person doing the import,
 * so their existing identity is reused rather than a duplicate of themselves
 * being created alongside it.
 */
export function importGroup(input: {
  name: string
  currency: string
  people: string[]
  meName: string
  rows: {
    date: string
    description: string
    category: string
    payers: { name: string; minor: bigint }[]
    shares: { name: string; minor: bigint }[]
  }[]
}): Group {
  const current = load()

  const idByName = new Map<string, string>()
  const created: Person[] = []
  for (const name of input.people) {
    if (name === input.meName) {
      idByName.set(name, current.meId)
      continue
    }
    const person = { id: newId('p'), name }
    created.push(person)
    idByName.set(name, person.id)
  }

  const group: Group = {
    id: newId('g'),
    name: input.name.trim() || 'Imported group',
    currency: input.currency,
    memberIds: input.people.map((name) => idByName.get(name)!),
    createdAt: new Date().toISOString(),
    simplify: true,
  }

  const expenses: Expense[] = input.rows.map((row) => ({
    id: newId('e'),
    groupId: group.id,
    description: row.description,
    category: row.category,
    occurredOn: row.date,
    splitMode: 'equal',
    payers: row.payers.map((p) => ({
      personId: idByName.get(p.name)!,
      minor: p.minor.toString(),
    })),
    shares: row.shares.map((s) => ({
      personId: idByName.get(s.name)!,
      minor: s.minor.toString(),
    })),
    createdAt: new Date().toISOString(),
  }))

  commit({
    ...current,
    people: [...current.people, ...created],
    groups: [...current.groups, group],
    expenses: [...expenses.reverse(), ...current.expenses],
  })

  return group
}

/**
 * Replace this device's copy of one group with the server's.
 *
 * The server is authoritative for a shared group, so this is a replace rather
 * than a merge: anything local that the server does not have for this group is
 * dropped. Nothing outside the group is touched, and people are merged by id
 * rather than replaced, so somebody who is also in a local-only group keeps
 * their name there.
 */
export function applyPulledGroup(
  payload: {
    group: Group
    people: Person[]
    expenses: Expense[]
    settlements: Settlement[]
    nudges?: Nudge[]
  },
  meId?: string,
) {
  const current = load()
  const groupId = payload.group.id

  /**
   * A pull never empties a group.
   *
   * The server is authoritative, but "the server returned nothing" is far more
   * often a bug on our side than a group somebody actually cleared: a bad id,
   * a half written row, a request that resolved against the wrong thing. This
   * exact shape once wiped a real ledger, so an empty answer about a group
   * that has bills locally is now refused rather than believed. Emptying a
   * group is what deleting it is for.
   */
  const localBills = current.expenses.filter((e) => e.groupId === groupId).length
  if (localBills > 0 && payload.expenses.length === 0 && payload.people.length === 0) {
    return
  }

  const peopleById = new Map(current.people.map((p) => [p.id, p]))
  for (const person of payload.people) {
    peopleById.set(person.id, { ...peopleById.get(person.id), ...person })
  }

  const others = current.groups.filter((g) => g.id !== groupId)
  const existing = current.groups.find((g) => g.id === groupId)
  const pulled: Group = {
    ...payload.group,
    shared: { lastPulledAt: new Date().toISOString() },
    meId: meId ?? existing?.meId,
  }

  commit({
    ...current,
    people: [...peopleById.values()],
    groups: [...others, pulled],
    expenses: [
      ...current.expenses.filter((e) => e.groupId !== groupId),
      ...payload.expenses,
    ],
    settlements: [
      ...current.settlements.filter((s) => s.groupId !== groupId),
      ...payload.settlements,
    ],
    /**
     * Replaced for this group rather than appended, so an ask that has been
     * answered disappears on the next pull without anybody dismissing it.
     */
    nudges: [
      ...(current.nudges ?? []).filter((n) => n.groupId !== groupId),
      ...(payload.nudges ?? []),
    ],
  })
}

/** Note that a group now lives on the server too. */
export function markShared(groupId: string) {
  const current = load()
  commit({
    ...current,
    groups: current.groups.map((g) =>
      g.id === groupId ? { ...g, shared: { lastPulledAt: new Date().toISOString() } } : g,
    ),
  })
}

/**
 * A worked example, so an empty app can be judged on something.
 *
 * Real amounts, an uneven split, a bill somebody else paid and one in another
 * currency: enough that the balances, the charts and the settle flow all have
 * something to show without anyone having to type for five minutes first.
 */
export function seedSampleGroup(): Group {
  const current = load()
  const priya = { id: newId('p'), name: 'Priya' }
  const rahul = { id: newId('p'), name: 'Rahul' }
  const aman = { id: newId('p'), name: 'Aman' }
  const me = current.meId

  const group: Group = {
    id: newId('g'),
    name: 'Goa trip',
    currency: 'INR',
    memberIds: [me, priya.id, rahul.id, aman.id],
    createdAt: new Date().toISOString(),
    simplify: true,
  }

  const day = (back: number) =>
    new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10)

  const split = (total: bigint, ids: string[]) => {
    const each = total / BigInt(ids.length)
    const remainder = total - each * BigInt(ids.length)
    return ids.map((personId, i) => ({
      personId,
      minor: (each + (BigInt(i) < remainder ? 1n : 0n)).toString(),
    }))
  }

  const everyone = group.memberIds
  const expenses: Expense[] = [
    {
      id: newId('e'),
      groupId: group.id,
      description: 'Beach house, three nights',
      category: 'Stay',
      occurredOn: day(6),
      splitMode: 'equal',
      payers: [{ personId: priya.id, minor: '1240000' }],
      shares: split(1240000n, everyone),
      createdAt: new Date().toISOString(),
    },
    {
      id: newId('e'),
      groupId: group.id,
      description: 'Scooter rental',
      category: 'Travel',
      occurredOn: day(5),
      splitMode: 'equal',
      payers: [{ personId: me, minor: '240000' }],
      shares: split(240000n, [me, rahul.id, aman.id]),
      createdAt: new Date().toISOString(),
    },
    {
      id: newId('e'),
      groupId: group.id,
      description: 'Dinner at Gunpowder',
      category: 'Food',
      occurredOn: day(4),
      splitMode: 'equal',
      payers: [
        { personId: aman.id, minor: '320000' },
        { personId: me, minor: '150000' },
      ],
      shares: split(470000n, everyone),
      createdAt: new Date().toISOString(),
    },
    {
      id: newId('e'),
      groupId: group.id,
      description: 'Scuba diving',
      category: 'Entertainment',
      occurredOn: day(3),
      splitMode: 'equal',
      payers: [{ personId: rahul.id, minor: '880000' }],
      shares: split(880000n, [me, rahul.id]),
      original: { currency: 'USD', minor: '10000', rateToGroupCurrency: '88' },
      createdAt: new Date().toISOString(),
    },
    {
      id: newId('e'),
      groupId: group.id,
      description: 'Airport cab',
      category: 'Travel',
      occurredOn: day(1),
      splitMode: 'equal',
      payers: [{ personId: priya.id, minor: '89000' }],
      shares: split(89000n, everyone),
      createdAt: new Date().toISOString(),
    },
  ]

  commit({
    ...current,
    people: [...current.people, priya, rahul, aman],
    groups: [...current.groups, group],
    expenses: [...expenses.reverse(), ...current.expenses],
  })

  return group
}

/**
 * Enter a repeat that has come due, copying the original bill onto a new date.
 *
 * Deliberately a copy rather than a reference: rent changes, and last March
 * should still read as what was actually paid in March.
 */
export function addDueOccurrences(seriesId: string, dates: string[]): number {
  const current = load()
  const template = current.expenses.find((e) => e.id === seriesId)
  if (!template || dates.length === 0) return 0

  const created: Expense[] = dates.map((occurredOn) => ({
    ...template,
    id: newId('e'),
    occurredOn,
    repeat: undefined,
    repeatOf: seriesId,
    createdAt: new Date().toISOString(),
  }))

  commit({ ...current, expenses: [...created, ...current.expenses] })
  synced({ kind: 'changed', groupId: template.groupId })
  return created.length
}

/** Wipe everything. Offered in settings, never automatic. */
export function resetEverything() {
  commit(emptyState())
  saveOutbox([])
}
