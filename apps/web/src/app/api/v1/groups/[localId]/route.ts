import { endpoint, groupParams } from '@/server/api'
import { deleteGroupForEveryone, pullGroup } from '@/server/sync'

/** The server's copy of a group this device is in. */
export const GET = endpoint({ params: groupParams }, ({ db, who, params }) =>
  pullGroup(db, who, params.localId),
)

/** Delete a shared group for every member. Admins only. */
export const DELETE = endpoint({ params: groupParams }, ({ db, who, params }) =>
  deleteGroupForEveryone(db, who, params.localId),
)
