import * as Haptics from 'expo-haptics'
import { Pressable, StyleSheet, View } from 'react-native'
import { Text } from '@/components/ui'
import { KEYPAD_ROWS, KEY_LABELS, KEY_NAMES, pressKey, type Key } from '@/lib/bill/keypad'
import { useColors } from '@/theme/theme'
import { fonts, radius, space } from '@/theme/tokens'

/**
 * The calculator keypad under the bill's amount.
 *
 * All it does is feed key presses to `pressKey`; what an expression may become is decided
 * there, where it is tested. Operators are drawn muted so the digits, which are most of what
 * anyone presses, stand out.
 */
export function Keypad({
  value,
  currency,
  onChange,
}: {
  value: string
  /** The currency spent in, so `=` rounds to its minor unit. */
  currency: string
  onChange: (next: string) => void
}) {
  const colors = useColors()
  return (
    <View style={styles.pad}>
      {KEYPAD_ROWS.map((row, index) => (
        <View key={index} style={styles.row}>
          {row.map((key: Key) => {
            const isDigit = /[0-9.]/.test(key)
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityLabel={KEY_NAMES[key] ?? KEY_LABELS[key]}
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => {})
                  onChange(pressKey(value, key, currency))
                }}
                onLongPress={key === 'back' ? () => onChange('') : undefined}
                style={({ pressed }) => [
                  styles.key,
                  {
                    backgroundColor: pressed ? colors.paperSunken : colors.paperRaised,
                    borderColor: colors.rule,
                  },
                ]}
              >
                <Text
                  tone={isDigit ? 'ink' : 'muted'}
                  style={[
                    styles.label,
                    key === 'clear' && { fontFamily: fonts.bodyMedium },
                  ]}
                >
                  {KEY_LABELS[key]}
                </Text>
              </Pressable>
            )
          })}
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  pad: { gap: space.xs },
  row: { flexDirection: 'row', gap: space.xs },
  key: {
    flex: 1,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.hair,
    borderWidth: StyleSheet.hairlineWidth,
  },
  label: { fontFamily: fonts.mono, fontSize: 22, lineHeight: 28 },
})
