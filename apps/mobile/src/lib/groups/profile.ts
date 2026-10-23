import { isValidVpa } from '@baaki/core/upi/link'
import type { Person } from '@baaki/core/store/types'
import { isUnnamed } from './home'

/**
 * The profile form's state, from what is stored and what has been typed.
 *
 * A draft of null means untouched, so the field shows what is stored without an effect to
 * copy it in and without going stale when a pull changes it underneath. A UPI ID is only
 * flagged once something has been typed, and saving is refused while it looks wrong,
 * because a typo in one sends money to a stranger.
 */
export function profileForm(
  me: Pick<Person, 'name' | 'vpa'> | undefined,
  draft: { name: string | null; vpa: string | null },
) {
  const storedName = isUnnamed(me) ? '' : (me?.name ?? '')
  const storedVpa = me?.vpa ?? ''
  const name = draft.name ?? storedName
  const vpa = draft.vpa ?? storedVpa
  const vpaLooksWrong = vpa.trim() !== '' && !isValidVpa(vpa.trim())
  const dirty = name.trim() !== storedName || vpa.trim() !== storedVpa
  return {
    name,
    vpa,
    vpaLooksWrong,
    dirty,
    canSave: dirty && name.trim() !== '' && !vpaLooksWrong,
  }
}
