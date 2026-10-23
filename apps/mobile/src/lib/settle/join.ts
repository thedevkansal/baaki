import type { AppState } from '@baaki/core/store/types'
import { isValidVpa } from '@baaki/core/upi/link'

/**
 * The join screen's rules, kept free of React Native so they can be tested
 * under Node. They mirror the site's `apps/web/src/app/join/[token]/join-flow.tsx`.
 */

/** The longest name the site's join form accepts. */
export const NAME_LIMIT = 80

export interface JoinForm {
  name: string
  vpa: string
}

/**
 * What is wrong with the UPI ID as typed, said only once something is typed.
 *
 * The UPI ID is not optional: without it everybody who owes this person has to
 * leave the app, find them some other way and type an amount from memory,
 * which is the thing Baaki fixes. It is asked once, here, by the only person
 * who can get it right.
 */
export function vpaProblem(vpa: string): string | null {
  const typed = vpa.trim()
  if (typed === '' || isValidVpa(typed)) return null
  return 'That does not look like a UPI ID. Example: rahul@okhdfcbank'
}

/** Whether the form can be sent: a name and a valid UPI ID. */
export function canJoin(form: JoinForm): boolean {
  return form.name.trim() !== '' && isValidVpa(form.vpa.trim())
}

/**
 * The copy of this group already on this phone, when the server says this
 * device is already in it.
 *
 * An invite preview names the group but not its id, so the match is by what
 * the preview does say: a shared group of that name in which this device goes
 * by that name. Only an unambiguous match counts; anything else goes through
 * the form, which brings the group down again anyway.
 */
export function localCopyOf(
  state: Pick<AppState, 'groups' | 'people' | 'meId'>,
  preview: { groupName?: string; alreadyIn?: string },
): string | null {
  if (!preview.groupName || !preview.alreadyIn) return null
  const nameOf = new Map(state.people.map((p) => [p.id, p.name]))
  const matches = state.groups.filter(
    (group) =>
      group.shared &&
      group.name === preview.groupName &&
      nameOf.get(group.meId ?? state.meId) === preview.alreadyIn,
  )
  return matches.length === 1 ? matches[0].id : null
}
