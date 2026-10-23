import { z } from 'zod'
import { endpoint, inviteParams, pathId } from '@/server/api'
import { joinGroup } from '@/server/sync'

/**
 * Who somebody says they are. Loose on purpose: the server function checks the
 * name and UPI ID itself and answers with a message the join screen can show,
 * which a 400 here would lose.
 */
const body = z.object({
  seatId: pathId.optional(),
  name: z.string().max(1000),
  vpa: z.string().max(320).optional(),
})

/** Join a group through its invite link, as a listed name or somebody new. */
export const POST = endpoint({ params: inviteParams, body }, ({ db, who, params, body }) =>
  joinGroup(db, who, params.token, body),
)
