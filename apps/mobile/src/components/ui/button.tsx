import * as Haptics from 'expo-haptics'
import { ActivityIndicator, Pressable, StyleSheet, type PressableProps } from 'react-native'
import { useColors } from '@/theme/theme'
import { radius, space } from '@/theme/tokens'
import { Text } from './text'

export interface ButtonProps extends Omit<PressableProps, 'children' | 'style'> {
  label: string
  /**
   * `solid` is ink on paper inverted, for the one thing a screen is for.
   * `quiet` is an outlined secondary. `bare` is text only.
   */
  kind?: 'solid' | 'quiet' | 'bare'
  /** A destructive action reads in the plum pole, never in a new red. */
  danger?: boolean
  busy?: boolean
  /** Stretch to the width of the container. */
  block?: boolean
}

/**
 * A button. Ink, never an accent colour, because the only colours in the
 * system mean "owed" and "owe".
 */
export function Button({
  label,
  kind = 'solid',
  danger,
  busy,
  block,
  disabled,
  onPress,
  ...rest
}: ButtonProps) {
  const colors = useColors()
  const ink = danger ? colors.neg : colors.ink
  const off = disabled || busy

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(off), busy: Boolean(busy) }}
      disabled={off}
      onPress={(event) => {
        void Haptics.selectionAsync().catch(() => {})
        onPress?.(event)
      }}
      style={({ pressed }) => [
        styles.base,
        block && styles.block,
        kind === 'solid' && { backgroundColor: ink },
        kind === 'quiet' && { borderColor: ink, borderWidth: StyleSheet.hairlineWidth * 2 },
        kind === 'bare' && styles.bare,
        { opacity: off ? 0.4 : pressed ? 0.7 : 1 },
      ]}
      {...rest}
    >
      {busy ? (
        <ActivityIndicator color={kind === 'solid' ? colors.paper : ink} />
      ) : (
        <Text
          variant="bodyStrong"
          style={{ color: kind === 'solid' ? colors.paper : ink }}
          numberOfLines={1}
        >
          {label}
        </Text>
      )}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  base: {
    minHeight: 48,
    paddingHorizontal: space.xl,
    borderRadius: radius.hair,
    alignItems: 'center',
    justifyContent: 'center',
  },
  block: { alignSelf: 'stretch' },
  bare: { paddingHorizontal: space.sm, minHeight: 40 },
})
