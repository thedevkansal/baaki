import { z } from 'zod'
import { endpoint, failure, groupParams, pathId } from '@/server/api'
import { originFrom } from '@/server/origin'
import { refusePayload, shareGroup } from '@/server/sync'
import type { GroupPayload } from '@baaki/core/sync/payload'

const body = z.object({ payload: z.unknown(), meLocalId: pathId })

/**
 * Push a whole group, sharing it the first time.
 *
 * A payload that fails the schema is a 400, not an answer: it can never
 * succeed as sent. The group in the body must also be the one in the path, so
 * a request cannot name one group in its address and write another.
 */
export const POST = endpoint(
  { params: groupParams, body },
  async ({ db, who, params, body, request }) => {
    const refused = refusePayload(body.payload)
    if (refused) return failure(400, refused.message!)
    const payload = body.payload as GroupPayload
    if (payload.group.id !== params.localId) {
      return failure(400, 'That group is not the one in the address.')
    }
    return shareGroup(db, who, originFrom(request.headers), payload, body.meLocalId)
  },
)
