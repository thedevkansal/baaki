import { endpoint, itemParams } from '@/server/api'
import { removeExpense } from '@/server/sync'

/** Mark a bill deleted for everyone. Anybody in the group may. */
export const DELETE = endpoint({ params: itemParams }, ({ db, who, params }) =>
  removeExpense(db, who, params.localId, params.id),
)
