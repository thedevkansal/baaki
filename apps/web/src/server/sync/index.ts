/**
 * Every read and write of a shared group, as plain server functions.
 *
 * This is the permission layer. Each function is told who is asking rather than
 * working it out, so the same checks serve the web's server actions (a cookie)
 * and the app's `/api/v1` routes (headers) without either being able to skip
 * them. Nothing in here reads cookies or headers; the callers do that.
 */
export { shareGroup, refusePayload, type ShareResult } from './share'
export {
  inviteLink,
  resetInviteLink,
  previewInvite,
  joinGroup,
  refuseJoin,
  type InvitePreview,
  type JoinInput,
} from './invite'
export { pullGroup, accountGroups, type PullResult } from './pull'
export { removeExpense, leaveGroup, deleteGroupForEveryone } from './groups'
export { removeSettlement, answerSettlement, reproposeSettlement } from './settlements'
export { removeParticipant, makeAdmin, sendNudge } from './people'
export type { Answer } from './seats'
