import { router } from 'expo-router'
import type { ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Svg, { Circle, Path } from 'react-native-svg'
import { Button, Text } from '@/components/ui'
import { useColors } from '@/theme/theme'
import { radius, space } from '@/theme/tokens'

/**
 * Back, where there is somewhere to go back to. A group opened from a link or
 * a notification has no screen under it, so it lands on the groups list rather
 * than closing the app.
 */
export function goBack() {
  if (router.canGoBack()) router.back()
  else router.replace('/')
}

/**
 * A screen's top line: back on the left, the title, and up to a couple of
 * actions on the right. Every screen draws its own header (the stack's is off).
 */
export function ScreenHeader({
  title,
  backLabel = 'Back',
  right,
}: {
  title: string
  backLabel?: string
  right?: ReactNode
}) {
  const colors = useColors()
  return (
    <View style={styles.header}>
      <Pressable
        onPress={goBack}
        accessibilityRole="button"
        accessibilityLabel={backLabel}
        hitSlop={12}
        style={({ pressed }) => [styles.icon, { opacity: pressed ? 0.6 : 1 }]}
      >
        <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
          <Path
            d="M15 5l-7 7 7 7"
            stroke={colors.ink}
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      </Pressable>
      <Text variant="title" numberOfLines={1} style={styles.title}>
        {title}
      </Text>
      {right ? <View style={styles.right}>{right}</View> : null}
    </View>
  )
}

/** Sliders, the site's glyph for a group's settings. */
export function SettingsButton({ onPress }: { onPress: () => void }) {
  const colors = useColors()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Group settings"
      hitSlop={10}
      style={({ pressed }) => [styles.icon, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
        <Path
          d="M4 7h5M13 7h7M4 12h11M19 12h1M4 17h3M11 17h9"
          stroke={colors.ink}
          strokeWidth={1.5}
          strokeLinecap="round"
        />
        <Circle cx={11} cy={7} r={2} stroke={colors.ink} strokeWidth={1.5} />
        <Circle cx={17} cy={12} r={2} stroke={colors.ink} strokeWidth={1.5} />
        <Circle cx={9} cy={17} r={2} stroke={colors.ink} strokeWidth={1.5} />
      </Svg>
    </Pressable>
  )
}

/** Initials in a circle, as the site's Avatar. */
export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  const colors = useColors()
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.avatar,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: colors.paperSunken,
          borderColor: colors.rule,
        },
      ]}
    >
      <Text variant="label" tone="muted">
        {initials || '?'}
      </Text>
    </View>
  )
}

/** A small uppercase caption above a section. */
export function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <Text variant="label" tone="muted">
      {children}
    </Text>
  )
}

/** A short tag beside a name, like "you" or "admin". */
export function Tag({ label, tone = 'muted' }: { label: string; tone?: 'muted' | 'pos' }) {
  const colors = useColors()
  return (
    <View style={[styles.tag, { borderColor: colors.rule }]}>
      <Text variant="label" tone={tone} style={styles.tagText}>
        {label}
      </Text>
    </View>
  )
}

/**
 * Two choices along the top of a group's content, as the site's segmented
 * control: the selected one is ink on paper inverted.
 */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  const colors = useColors()
  return (
    <View
      accessibilityRole="tablist"
      style={[
        styles.segmented,
        { borderColor: colors.rule, backgroundColor: colors.paperSunken },
      ]}
    >
      {options.map((option) => {
        const selected = option.value === value
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            style={[styles.segment, selected && { backgroundColor: colors.ink }]}
          >
            <Text
              variant="small"
              numberOfLines={1}
              style={{ color: selected ? colors.paper : colors.muted }}
            >
              {option.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

/**
 * The second step of a destructive action: keep it, or do it. Two taps, with
 * what is about to happen written above, rather than a system dialog.
 */
export function ConfirmRow({
  label,
  onCancel,
  onConfirm,
}: {
  label: string
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <View style={styles.row}>
      <View style={styles.fill}>
        <Button label="Keep it" kind="quiet" onPress={onCancel} block />
      </View>
      <View style={styles.fill}>
        <Button label={label} danger onPress={onConfirm} block />
      </View>
    </View>
  )
}

export const groupStyles = StyleSheet.create({
  /** A bordered row in a list: a person, a bill, a payment. */
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  grow: { flex: 1, minWidth: 0 },
  end: { alignItems: 'flex-end', flexShrink: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  stack: { gap: space.sm },
})

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  icon: { padding: space.xs },
  title: { flex: 1, minWidth: 0 },
  right: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  avatar: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  tag: {
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderRadius: radius.card,
    paddingHorizontal: space.xs + 2,
    paddingVertical: 1,
  },
  tagText: { fontSize: 10, lineHeight: 14 },
  segmented: {
    flexDirection: 'row',
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderRadius: radius.card,
    padding: 3,
    gap: 3,
  },
  segment: {
    flex: 1,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.hair + 2,
    paddingHorizontal: space.sm,
  },
  row: { flexDirection: 'row', gap: space.sm },
  fill: { flex: 1 },
})
