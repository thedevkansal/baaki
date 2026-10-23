import { endpoint, itemParams } from '@/server/api'
import { reproposeSettlement } from '@/server/sync'

/** Put a disputed payment back to the payee. The payer only. */
export const POST = endpoint({ params: itemParams }, ({ db, who, params }) =>
  reproposeSettlement(db, who, params.localId, params.id),
)
