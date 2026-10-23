import { balanceTone, formatMoney } from '@baaki/core/format'
import type { Money } from '@baaki/core/money'
import { Text, type TextProps } from './text'

export interface AmountProps extends Omit<TextProps, 'children' | 'tone'> {
  value: Money
  /**
   * Colour by sign: teal when positive (owed to you), plum when negative (you
   * owe). Off for amounts that are not balances, like a bill's total.
   */
  signedTone?: boolean
  /** Show a leading + on positive amounts. */
  signed?: boolean
  /** Leave the currency symbol out, when a header already says it. */
  bare?: boolean
}

/**
 * An exact amount, formatted by the same `formatMoney` the site uses.
 *
 * The value is a bigint of minor units all the way to the screen; nothing
 * here ever turns it into a float.
 */
export function Amount({ value, signedTone, signed, bare, ...rest }: AmountProps) {
  const tone = signedTone
    ? { positive: 'pos' as const, negative: 'neg' as const, settled: 'muted' as const }[
        balanceTone(value)
      ]
    : 'ink'
  return (
    <Text tabular tone={tone} {...rest}>
      {formatMoney(value, { signed, symbol: !bare })}
    </Text>
  )
}
