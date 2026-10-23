import { Text as RNText, type TextProps as RNTextProps } from 'react-native'
import { useColors } from '@/theme/theme'
import { type as typeScale, type TypeVariant, type Palette } from '@/theme/tokens'

export interface TextProps extends RNTextProps {
  variant?: TypeVariant
  /** One of the palette's colours by name. Ink unless said otherwise. */
  tone?: keyof Pick<Palette, 'ink' | 'muted' | 'pos' | 'neg' | 'paper'>
  /** Tabular figures, so amounts in a column line up. */
  tabular?: boolean
}

/**
 * Every piece of text in the app.
 *
 * Going through one component keeps the type scale and the six colours the
 * only choices on offer, which is what keeps the app looking like the site.
 */
export function Text({
  variant = 'body',
  tone = 'ink',
  tabular,
  style,
  ...rest
}: TextProps) {
  const colors = useColors()
  return (
    <RNText
      {...rest}
      style={[
        typeScale[variant],
        { color: colors[tone] },
        tabular && { fontVariant: ['tabular-nums'] },
        variant === 'label' && { textTransform: 'uppercase' },
        style,
      ]}
    />
  )
}
