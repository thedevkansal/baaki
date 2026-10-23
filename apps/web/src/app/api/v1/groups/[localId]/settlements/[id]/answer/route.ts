import { z } from 'zod'
import { endpoint, itemParams } from '@/server/api'
import { answerSettlement } from '@/server/sync'

const body = z.object({ answer: z.enum(['confirmed', 'disputed']) })

/** Confirm or dispute a payment somebody says they made to you. The payee only. */
export const POST = endpoint({ params: itemParams, body }, ({ db, who, params, body }) =>
  answerSettlement(db, who, params.localId, params.id, body.answer),
)
