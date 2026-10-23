import { endpoint, inviteParams } from '@/server/api'
import { previewInvite } from '@/server/sync'

/** What an invite link shows before anyone commits to it. Claims nothing. */
export const GET = endpoint({ params: inviteParams }, ({ db, who, params }) =>
  previewInvite(db, who, params.token),
)
