import { z } from 'zod'
import { isValidVpa } from '../upi/link'
import type { GroupPayload } from './payload'

/**
 * What a push is allowed to look like.
 *
 * Server actions are public endpoints: anybody can post anything to them, not
 * only the screens in this app. TypeScript says nothing at that boundary, so
 * the shape, the sizes and the money are checked here, once, before a byte of
 * it reaches a transaction.
 */

/** Ids are minted on devices as `p_xxxxxxxxxxxx`; old rows may be uuids. */
const localId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
/** A count of minor units, as the decimal string JSON carries it. */
const minor = z.string().regex(/^\d{1,18}$/)
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const currency = z.string().regex(/^[A-Z]{3}$/)
const name = z.string().max(80)

export const LIMITS = {
  people: 200,
  expenses: 5_000,
  settlements: 5_000,
  /** Payers or sharers on a single bill. */
  side: 200,
} as const

const allocation = z.object({ personId: localId, minor })

const groupPayload = z.object({
  group: z.object({
    id: localId,
    name: name.min(1),
    currency,
    memberIds: z.array(localId).max(LIMITS.people),
    createdAt: z.string().max(40),
    simplify: z.boolean(),
  }),
  people: z
    .array(
      z.object({
        id: localId,
        name,
        vpa: z
          .string()
          .max(320)
          .optional()
          .refine((value) => !value?.trim() || isValidVpa(value), 'not a UPI ID'),
      }),
    )
    .max(LIMITS.people),
  expenses: z
    .array(
      z.object({
        id: localId,
        description: z.string().max(200),
        category: z.string().max(40),
        occurredOn: day,
        splitMode: z.enum(['equal', 'exact', 'percent', 'shares', 'adjustment']),
        payers: z.array(allocation).max(LIMITS.side),
        shares: z.array(allocation).max(LIMITS.side),
        splitValues: z.record(localId, z.string().max(32)).optional(),
        repeat: z.enum(['weekly', 'monthly']).optional(),
        repeatOf: localId.optional(),
        original: z
          .object({
            currency,
            minor,
            rateToGroupCurrency: z.string().regex(/^\d{1,12}(?:\.\d{1,12})?$/),
          })
          .optional(),
      }),
    )
    .max(LIMITS.expenses),
  settlements: z
    .array(
      z.object({
        id: localId,
        fromId: localId,
        toId: localId,
        minor,
        method: z.enum(['upi', 'cash', 'bank', 'other']),
        status: z.enum(['proposed', 'confirmed', 'disputed']),
      }),
    )
    .max(LIMITS.settlements),
})

/**
 * Checks a pushed group. The reason it failed, if it did, is for the server
 * log: whoever hits this is either running a damaged copy or poking at the
 * endpoint, and neither is helped by a zod path.
 */
export function checkPayload(
  payload: unknown,
): { ok: true; payload: GroupPayload } | { ok: false; issue: string } {
  const result = groupPayload.safeParse(payload)
  if (result.success) return { ok: true, payload: payload as GroupPayload }
  const first = result.error.issues[0]
  return { ok: false, issue: `${first.path.join('.')}: ${first.message}` }
}
