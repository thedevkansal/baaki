import { router } from 'expo-router'
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { Button, Text } from '@/components/ui'
import { space } from '@/theme/tokens'

/**
 * The top of a screen that is not home: a way back, a title and a line saying what the
 * screen is for. The stack draws no header of its own, so each screen brings this.
 *
 * Back goes home when there is nothing to go back to, which happens when a screen was
 * opened straight from a link or after a reload in development.
 */
export function ScreenHeader({
  title,
  subtitle,
  aside,
}: {
  title: string
  subtitle?: string
  /** Something small on the right, opposite the back button. */
  aside?: ReactNode
}) {
  return (
    <View style={styles.wrap}>
      <View style={styles.bar}>
        <View style={styles.back}>
          <Button
            kind="bare"
            label="‹ Back"
            accessibilityLabel="Back"
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          />
        </View>
        {aside}
      </View>
      <Text variant="title" accessibilityRole="header">
        {title}
      </Text>
      {subtitle ? <Text tone="muted">{subtitle}</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: space.sm },
  bar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  back: { marginLeft: -space.sm },
})
