import type { GroupPayload } from './payload'
import type { Answer, PullResult, ShareResult } from './results'

/**
 * The calls the sync engine makes, whatever carries them.
 *
 * The web carries them as server actions, authenticated by its cookies; the app
 * carries them over `/api/v1`, authenticated by headers. Both end in the same
 * server functions, so the engine only needs one contract: a promise that
 * rejects is a network failure and the event stays queued, and one that
 * resolves, yes or no, is an answer and the event is done.
 */
export interface SyncTransport {
  shareGroup(payload: GroupPayload, meLocalId: string): Promise<ShareResult>
  pullGroup(localGroupId: string): Promise<PullResult>
  removeExpense(localGroupId: string, expenseLocalId: string): Promise<Answer>
  removeSettlement(localGroupId: string, settlementLocalId: string): Promise<Answer>
  removeParticipant(localGroupId: string, personLocalId: string): Promise<Answer>
  leaveGroup(localGroupId: string): Promise<Answer>
  deleteGroupForEveryone(localGroupId: string): Promise<Answer>
  /** The groups the signed-in account has a seat in, by local id. */
  accountGroups(): Promise<string[]>
}
