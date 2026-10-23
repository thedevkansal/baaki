import { router } from 'expo-router'
import type { ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { Button, Text } from '@/components/ui'
import { useColors } from '@/theme/theme'
import { radius, space } from '@/theme/tokens'

/**
 * Small pieces the settle and join screens share. Kept in this area rather
 * than in `components/ui`, which belongs to the design system.
 */

/**
 * A screen's own header: a way back and a title. The stack's header is off
 * app-wide, so every screen draws its own.
 */
export function Header({ title, kicker }: { title: string; kicker?: string }) {
  return (
    <View style={styles.header}>
      <View style={styles.back}>
        <Button
          kind="bare"
          label="‹ Back"
          accessibilityLabel="Go back"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        />
      </View>
      {kicker ? (
        <Text variant="label" tone="muted">
          {kicker}
        </Text>
      ) : null}
      <Text variant="title">{title}</Text>
    </View>
  )
}

/** A label above a run of content, in the site's small uppercase. */
export function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text variant="label" tone="muted">
        {label}
      </Text>
      {children}
    </View>
  )
}

/** Buttons side by side, each taking its share of the row. */
export function Row({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>
}

/** One button's share of a `Row`: `weight` 2 is twice as wide as 1. */
export function Grow({ weight = 1, children }: { weight?: number; children: ReactNode }) {
  return <View style={{ flex: weight }}>{children}</View>
}

/** Lets a button sit at its own width instead of stretching. */
export function Start({ children }: { children: ReactNode }) {
  return <View style={styles.start}>{children}</View>
}

/**
 * One of a set of choices, filled with ink when picked: the site's pill
 * buttons, with the app's square corners.
 */
export function Choice({
  label,
  picked,
  onPress,
}: {
  label: string
  picked: boolean
  onPress: () => void
}) {
  const colors = useColors()
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: picked }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.choice,
        {
          borderColor: picked ? colors.ink : colors.rule,
          backgroundColor: picked ? colors.ink : 'transparent',
          opacity: pressed ? 0.7 : 1,
        },
      ]}
    >
      <Text variant="small" style={{ color: picked ? colors.paper : colors.ink }}>
        {label}
      </Text>
    </Pressable>
  )
}

/** Choices that wrap onto as many lines as they need. */
export function Choices({ children }: { children: ReactNode }) {
  return <View style={styles.choices}>{children}</View>
}

const styles = StyleSheet.create({
  header: { gap: space.xs, marginBottom: space.sm },
  back: { alignSelf: 'flex-start', marginLeft: -space.sm },
  section: { gap: space.sm },
  row: { flexDirection: 'row', gap: space.sm },
  start: { alignSelf: 'flex-start' },
  choice: {
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderRadius: radius.hair,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    minHeight: 40,
    justifyContent: 'center',
  },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
})
