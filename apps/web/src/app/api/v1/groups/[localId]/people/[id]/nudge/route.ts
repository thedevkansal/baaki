import { endpoint, itemParams } from '@/server/api'
import { sendNudge } from '@/server/sync'

/** Ask somebody in the group to add their UPI ID. */
export const POST = endpoint({ params: itemParams }, ({ db, who, params }) =>
  sendNudge(db, who, params.localId, params.id),
)
