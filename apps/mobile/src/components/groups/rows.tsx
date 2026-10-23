import type { Money } from '@baaki/core/money'
import type { Group, Nudge } from '@baaki/core/store/types'
import type { ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { Amount, Text } from '@/components/ui'
import { groupMeta, rowPhrase } from '@/lib/groups/home'
import { useColors } from '@/theme/theme'
import { fonts, radius, space } from '@/theme/tokens'

/** A raised, tappable row with a hairline edge, the shape of the site's group cards. */
function Row({
  onPress,
  accessibilityLabel,
  children,
}: {
  onPress: () => void
  accessibilityLabel: string
  children: ReactNode
}) {
  const colors = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: colors.paperRaised,
          borderColor: pressed ? colors.ink : colors.rule,
        },
      ]}
    >
      {children}
    </Pressable>
  )
}

/**
 * One group on the home screen: its name, how many people and bills, and where you stand
 * in it. A shared group says so, since that is the difference between "only on this phone"
 * and "everybody sees this".
 */
export function GroupRow({
  group,
  people,
  expenses,
  yourNet,
  onPress,
}: {
  group: Group
  people: number
  expenses: number
  yourNet: Money
  onPress: () => void
}) {
  return (
    <Row onPress={onPress} accessibilityLabel={`${group.name}, ${rowPhrase(yourNet)}`}>
      <View style={styles.grow}>
        <View style={styles.titleLine}>
          <Text variant="bodyStrong" numberOfLines={1} style={styles.shrink}>
            {group.name}
          </Text>
          {group.shared ? (
            <Text variant="label" tone="muted">
              Shared
            </Text>
          ) : null}
        </View>
        <Text variant="small" tone="muted" numberOfLines={1}>
          {groupMeta(people, expenses)}
        </Text>
      </View>
      <View style={styles.end}>
        <Amount value={yourNet} signedTone />
        <Text variant="label" tone="muted">
          {rowPhrase(yourNet)}
        </Text>
      </View>
    </Row>
  )
}

/**
 * Something somebody has asked you to do. Not a notification: it goes away by being done
 * (adding the UPI ID), never by being dismissed, so it opens the place to do it.
 */
export function NudgeRow({ nudge, onPress }: { nudge: Nudge; onPress: () => void }) {
  return (
    <Row
      onPress={onPress}
      accessibilityLabel={`${nudge.fromName} asked you to add your UPI ID`}
    >
      <View style={styles.grow}>
        <Text variant="small">
          <Text variant="small" style={styles.strong}>
            {nudge.fromName}
          </Text>{' '}
          asked you to add your UPI ID so they can pay you back.
        </Text>
        <Text variant="label" tone="muted">
          {nudge.groupName}
        </Text>
      </View>
      <Text variant="bodyStrong" accessibilityElementsHidden>
        Add ›
      </Text>
    </Row>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.lg,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth * 2,
  },
  grow: { flex: 1, minWidth: 0, gap: 2 },
  shrink: { flexShrink: 1 },
  titleLine: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
  end: { alignItems: 'flex-end', gap: 2 },
  strong: { fontFamily: fonts.bodyMedium },
})
