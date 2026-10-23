import type { GroupPayload, JoinLink } from './payload'

/**
 * What the server answers, in the shapes both the web's server actions and the
 * app's HTTP routes return.
 *
 * Kept in core rather than beside the server functions so a client can be typed
 * against them without importing anything that runs on a server.
 */

/** A plain yes or no, with the reason when it is a no. */
export interface Answer {
  ok: boolean
  message?: string
}

export interface ShareResult extends Answer {
  /** The one link for the whole group. */
  inviteUrl?: string
  /** Everybody in the group and whether they have turned up yet. */
  people?: JoinLink[]
}

export interface PullResult extends Answer {
  payload?: GroupPayload
  /** The local id of the person this device is in that group. */
  meId?: string
}

export interface InvitePreview extends Answer {
  groupName?: string
  /** Names already in the group that nobody has claimed yet. */
  freeSeats?: { personId: string; name: string }[]
  /** The name this device already goes by here, if it is already in. */
  alreadyIn?: string
  /** This account's UPI ID from another group, so it can be prefilled. */
  knownVpa?: string
}

/** Who somebody joining through a link says they are. */
export interface JoinInput {
  seatId?: string
  name: string
  vpa?: string
}
