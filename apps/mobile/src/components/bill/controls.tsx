import { useState, type ReactNode } from 'react'
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from 'react-native'
import { Button, Rule, Sheet, Text } from '@/components/ui'
import { useColors } from '@/theme/theme'
import { radius, space, type as typeScale } from '@/theme/tokens'

/**
 * Small controls the bill screen needs and `components/ui` does not have yet. They are local
 * to the bill on purpose (other screens are being built at the same time); `Chip` and
 * `Choice` are the ones worth promoting to `ui` once a second screen wants them.
 */

/** A small uppercase heading for a part of the form, like the site's mono labels. */
export function SectionLabel({ children, right }: { children: string; right?: ReactNode }) {
  return (
    <View style={styles.sectionLabel}>
      <Text variant="label" tone="muted">
        {children}
      </Text>
      {right}
    </View>
  )
}

/**
 * A pill to pick one of a few things: ink when chosen, a hairline when not. The site's payer
 * buttons and segmented controls, which on a phone wrap rather than squeeze.
 */
export function Chip({
  label,
  on,
  onPress,
  accessibilityLabel,
}: {
  label: string
  on: boolean
  onPress: () => void
  accessibilityLabel?: string
}) {
  const colors = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: on ? colors.ink : 'transparent',
          borderColor: on ? colors.ink : colors.rule,
          opacity: pressed ? 0.7 : 1,
        },
      ]}
    >
      <Text
        variant="small"
        style={{ color: on ? colors.paper : colors.ink }}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Pressable>
  )
}

/** A wrapping row of chips. */
export function ChipRow({ children }: { children: ReactNode }) {
  return <View style={styles.chipRow}>{children}</View>
}

/**
 * A field showing the current choice that opens a sheet of the options, for lists too long
 * to lay out as chips (categories, currencies). The site uses a native `<select>`.
 */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  title,
  compact,
}: {
  label?: string
  value: T
  options: readonly T[]
  onChange: (next: T) => void
  /** The sheet's heading. */
  title: string
  /** Just the value and a caret, to sit beside another input. */
  compact?: boolean
}) {
  const colors = useColors()
  const [open, setOpen] = useState(false)
  return (
    <View style={[styles.field, compact && styles.compact]}>
      {label ? (
        <Text variant="label" tone="muted">
          {label}
        </Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}: ${value}`}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          styles.input,
          styles.choice,
          {
            borderColor: colors.rule,
            backgroundColor: colors.paperRaised,
            opacity: pressed ? 0.7 : 1,
          },
        ]}
      >
        <Text numberOfLines={1} style={styles.choiceText}>
          {value}
        </Text>
        <Text tone="muted">▾</Text>
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} title={title}>
        {options.map((option, index) => (
          <View key={option}>
            {index > 0 ? <Rule /> : null}
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: option === value }}
              onPress={() => {
                onChange(option)
                setOpen(false)
              }}
              style={({ pressed }) => [styles.option, { opacity: pressed ? 0.6 : 1 }]}
            >
              <Text variant={option === value ? 'bodyStrong' : 'body'}>{option}</Text>
              {option === value ? <Text>✓</Text> : null}
            </Pressable>
          </View>
        ))}
      </Sheet>
    </View>
  )
}

/**
 * Whether someone is in the split: their initial in a circle, filled when they are in. The
 * site's toggle, the same size as a fingertip needs.
 */
export function InitialToggle({
  name,
  on,
  onPress,
}: {
  name: string
  on: boolean
  onPress: () => void
}) {
  const colors = useColors()
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={`${on ? 'Remove' : 'Include'} ${name}`}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [
        styles.initial,
        {
          backgroundColor: on ? colors.ink : 'transparent',
          borderColor: on ? colors.ink : colors.rule,
          opacity: pressed ? 0.7 : 1,
        },
      ]}
    >
      <Text variant="label" style={{ color: on ? colors.paper : colors.muted }}>
        {name.slice(0, 1).toUpperCase()}
      </Text>
    </Pressable>
  )
}

/** A short right-aligned mono input for an amount, percentage or share count in a row. */
export function RowInput({ style, ...rest }: TextInputProps) {
  const colors = useColors()
  return (
    <TextInput
      placeholderTextColor={colors.muted}
      selectionColor={colors.ink}
      selectTextOnFocus
      {...rest}
      style={[
        typeScale.mono,
        styles.input,
        styles.rowInput,
        {
          color: colors.ink,
          borderColor: colors.rule,
          backgroundColor: colors.paperRaised,
        },
        style,
      ]}
    />
  )
}

/**
 * The bill's date: typed as `YYYY-MM-DD`, or stepped a day either way. There is no native
 * date picker in the build (one would need a new native module), and most bills are today
 * or a day or two back, which the arrows reach in a tap.
 */
export function DateField({
  value,
  onChange,
  onStep,
  onToday,
  error,
}: {
  value: string
  onChange: (next: string) => void
  onStep: (days: number) => void
  onToday: () => void
  error?: string
}) {
  const colors = useColors()
  return (
    <View style={styles.field}>
      <SectionLabel right={<Button kind="bare" label="Today" onPress={onToday} />}>
        Date
      </SectionLabel>
      <View style={styles.dateRow}>
        <Button
          kind="quiet"
          label="‹"
          accessibilityLabel="A day earlier"
          onPress={() => onStep(-1)}
        />
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder="2026-10-23"
          placeholderTextColor={colors.muted}
          selectionColor={colors.ink}
          maxLength={10}
          autoCorrect={false}
          accessibilityLabel="Date, as year-month-day"
          style={[
            typeScale.mono,
            styles.input,
            styles.dateInput,
            {
              color: colors.ink,
              borderColor: error ? colors.neg : colors.rule,
              backgroundColor: colors.paperRaised,
            },
          ]}
        />
        <Button
          kind="quiet"
          label="›"
          accessibilityLabel="A day later"
          onPress={() => onStep(1)}
        />
      </View>
      {error ? (
        <Text variant="small" tone="neg">
          {error}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  sectionLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 24,
  },
  chip: {
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderRadius: 999,
    paddingHorizontal: space.md + 2,
    minHeight: 40,
    justifyContent: 'center',
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  field: { gap: space.xs },
  compact: { width: 96 },
  input: {
    minHeight: 48,
    paddingHorizontal: space.md,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderRadius: radius.hair,
  },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  choiceText: { flexShrink: 1 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
  },
  initial: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth * 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowInput: { width: 104, textAlign: 'right' },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dateInput: { flex: 1, textAlign: 'center' },
})
