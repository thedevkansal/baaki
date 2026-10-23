import { endpoint, itemParams } from '@/server/api'
import { makeAdmin } from '@/server/sync'

/** Make another member an admin. Admins only. */
export const POST = endpoint({ params: itemParams }, ({ db, who, params }) =>
  makeAdmin(db, who, params.localId, params.id),
)
