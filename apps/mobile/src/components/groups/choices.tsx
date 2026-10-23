import { Pressable, StyleSheet, View } from 'react-native'
import { Text } from '@/components/ui'
import { useColors } from '@/theme/theme'
import { radius, space } from '@/theme/tokens'

/**
 * Pick one of a few short options, laid out as a wrapping row of chips.
 *
 * Stands in for the site's `<select>`: Android's native picker is a modal list in the
 * system's look, and with a dozen currency codes or a handful of names every option fits on
 * screen at once, which is one tap instead of two. The chosen one is ink with paper text,
 * because the only colours in the system mean owed and owe.
 */
export function Choices({
  label,
  hint,
  options,
  value,
  onChange,
}: {
  label: string
  hint?: string
  options: readonly { value: string; label: string }[]
  value: string
  onChange: (value: string) => void
}) {
  const colors = useColors()
  return (
    <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text variant="label" tone="muted">
        {label}
      </Text>
      <View style={styles.row}>
        {options.map((option) => {
          const chosen = option.value === value
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: chosen }}
              onPress={() => onChange(option.value)}
              style={({ pressed }) => [
                styles.chip,
                {
                  borderColor: chosen ? colors.ink : colors.rule,
                  backgroundColor: chosen ? colors.ink : colors.paperRaised,
                  opacity: pressed ? 0.7 : 1,
                },
              ]}
            >
              <Text variant="small" style={{ color: chosen ? colors.paper : colors.ink }}>
                {option.label}
              </Text>
            </Pressable>
          )
        })}
      </View>
      {hint ? (
        <Text variant="small" tone="muted">
          {hint}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: space.xs },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.xs },
  chip: {
    minHeight: 40,
    paddingHorizontal: space.md,
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderRadius: radius.hair,
  },
})
