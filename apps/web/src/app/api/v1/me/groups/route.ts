import { z } from 'zod'
import { endpoint } from '@/server/api'
import { accountGroups } from '@/server/sync'

/**
 * The groups the signed-in account has seats in, by local id, so a new phone
 * can pull them back down. Empty without a bearer token: a device alone has
 * nothing to restore.
 */
export const GET = endpoint({ params: z.object({}) }, async ({ db, who }) => ({
  ok: true,
  groups: await accountGroups(db, who.userId),
}))
