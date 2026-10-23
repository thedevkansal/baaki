import type { Money } from '@baaki/core/money'

export interface BeamSegment {
  id: string
  label: string
  /** Signed: negative means you owe, positive means you are owed. */
  amount: Money
}

export interface BeamBar {
  segment: BeamSegment
  /** How much of its half of the track the bar covers, 0 to 1. */
  fraction: number
}

export interface BeamLayout {
  /** What you owe, drawn leftwards from the centre, largest nearest the middle. */
  owe: BeamBar[]
  /** What you are owed, drawn rightwards from the centre. */
  owed: BeamBar[]
  /** Nobody owes anybody anything. */
  settled: boolean
}

/**
 * How far the heavier side reaches, as a share of its half of the track. The
 * site uses 92%, which leaves a hair of room so a full beam never looks clipped.
 */
export const REACH = 0.92

/** A tiny balance still has to be visible and tappable: never under 2% of the half. */
export const MIN_FRACTION = 0.02

/**
 * Lay out the balance beam: one axis, zero at the centre, plum to the left for
 * what you owe and teal to the right for what you are owed.
 *
 * The lengths are a drawing, not money, but they are still worked out from the
 * bigints with integer division (to a ten-thousandth) so a balance past 2^53
 * minor units cannot lose its proportion on the way to a float.
 */
export function beamLayout(segments: BeamSegment[]): BeamLayout {
  const magnitude = (m: Money) => (m.minor < 0n ? -m.minor : m.minor)
  const oweSegments = segments.filter((s) => s.amount.minor < 0n)
  const owedSegments = segments.filter((s) => s.amount.minor > 0n)
  const weight = (list: BeamSegment[]) =>
    list.reduce((acc, s) => acc + magnitude(s.amount), 0n)

  const left = weight(oweSegments)
  const right = weight(owedSegments)
  const heaviest = left > right ? left : right

  const fractionOf = (m: Money) => {
    if (heaviest === 0n) return 0
    const ratio = Number((magnitude(m) * 10000n) / heaviest) / 10000
    return Math.max(ratio * REACH, MIN_FRACTION)
  }

  return {
    owe: oweSegments.map((segment) => ({ segment, fraction: fractionOf(segment.amount) })),
    owed: owedSegments.map((segment) => ({
      segment,
      fraction: fractionOf(segment.amount),
    })),
    settled: segments.every((s) => s.amount.minor === 0n),
  }
}

/**
 * The line under the big number on the group screen, as the site words it.
 */
export function netCaption(net: Money, billCount: number): string {
  if (billCount === 0) return 'nothing added yet'
  if (net.minor < 0n) return 'is what you owe in this group'
  if (net.minor > 0n) return 'is what this group owes you'
  return 'you are square with everyone'
}
