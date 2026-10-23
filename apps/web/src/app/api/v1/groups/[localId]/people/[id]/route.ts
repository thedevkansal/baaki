import { endpoint, itemParams } from '@/server/api'
import { removeParticipant } from '@/server/sync'

/** Take somebody out of a shared group. Admins only. */
export const DELETE = endpoint({ params: itemParams }, ({ db, who, params }) =>
  removeParticipant(db, who, params.localId, params.id),
)
