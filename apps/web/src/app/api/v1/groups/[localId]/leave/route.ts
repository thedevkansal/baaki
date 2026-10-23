import { endpoint, groupParams } from '@/server/api'
import { leaveGroup } from '@/server/sync'

/** Leave a shared group. Everybody else keeps it. */
export const POST = endpoint({ params: groupParams }, ({ db, who, params }) =>
  leaveGroup(db, who, params.localId),
)
