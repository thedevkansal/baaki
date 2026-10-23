import { endpoint, groupParams } from '@/server/api'
import { originFrom } from '@/server/origin'
import { resetInviteLink } from '@/server/sync'

/** Replace the group's link so the old one stops working. Admins only. */
export const POST = endpoint({ params: groupParams }, ({ db, who, params, request }) =>
  resetInviteLink(db, who, originFrom(request.headers), params.localId),
)
