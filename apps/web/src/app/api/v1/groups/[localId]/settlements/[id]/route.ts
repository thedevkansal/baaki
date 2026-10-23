import { endpoint, itemParams } from '@/server/api'
import { removeSettlement } from '@/server/sync'

/** Withdraw a payment. Only the two people in it, or an admin. */
export const DELETE = endpoint({ params: itemParams }, ({ db, who, params }) =>
  removeSettlement(db, who, params.localId, params.id),
)
