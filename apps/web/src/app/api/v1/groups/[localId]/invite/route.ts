import { endpoint, groupParams } from '@/server/api'
import { originFrom } from '@/server/origin'
import { inviteLink } from '@/server/sync'

/** The group's invite link and who has turned up, without writing anything. */
export const GET = endpoint({ params: groupParams }, ({ db, who, params, request }) =>
  inviteLink(db, who, originFrom(request.headers), params.localId),
)
