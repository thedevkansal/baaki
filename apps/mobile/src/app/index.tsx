import { seedSampleGroup } from '@baaki/core/store/store'
import { useAppState, useGroupSummaries } from '@baaki/core/store/use-store'
import { Link, router } from 'expo-router'
import { StyleSheet, View } from 'react-native'
import { GroupRow, NudgeRow } from '@/components/groups/rows'
import { Amount, Button, Card, Screen, Text } from '@/components/ui'
import { isUnnamed, overallPhrase, overallPositions } from '@/lib/groups/home'
import { useColors } from '@/theme/theme'
import { radius, space } from '@/theme/tokens'

/**
 * Home: every group on this phone and where you stand across them.
 *
 * Mirrors the site's `/app`. The one thing the screen is for, starting a group, sits in the
 * footer under the thumb; importing and the profile are a tap away at the top. An empty
 * phone gets the same three ways in as the site: make a group, try the sample trip, or
 * bring one over from Splitwise.
 */
export default function Home() {
  const state = useAppState()
  const summaries = useGroupSummaries()
  const colors = useColors()

  const me = state.people.find((p) => p.id === state.meId)
  const nudges = state.nudges ?? []
  const overall = overallPositions(summaries)
  const empty = summaries.length === 0

  return (
    <Screen
      footer={
        <Button
          block
          label={empty ? 'Create your first group' : 'New group'}
          onPress={() => router.push('/new-group')}
        />
      }
    >
      <View style={styles.header}>
        <View style={styles.grow}>
          <Text variant="label" tone="muted" numberOfLines={1}>
            {isUnnamed(me) ? 'You' : me?.name}
          </Text>
          <Text variant="title" accessibilityRole="header">
            Your groups
          </Text>
        </View>
        <Link href="/profile" asChild>
          <Button kind="quiet" label="Profile" />
        </Link>
      </View>

      {nudges.length > 0 && (
        <View style={styles.list}>
          {nudges.map((nudge) => (
            <NudgeRow
              key={nudge.id}
              nudge={nudge}
              onPress={() => router.push('/profile')}
            />
          ))}
        </View>
      )}

      {!empty && (
        <Card style={styles.overall}>
          {overall.totals.map((total) => (
            <View key={total.currency} style={styles.total}>
              <Amount
                variant="hero"
                value={total}
                signedTone
                adjustsFontSizeToFit
                numberOfLines={1}
              />
              <Text variant="small" tone="muted">
                {overallPhrase(total)}
              </Text>
            </View>
          ))}
        </Card>
      )}

      {!empty && (
        <View style={styles.list}>
          {summaries.map(({ group, members, expenseCount, yourNet }) => (
            <GroupRow
              key={group.id}
              group={group}
              people={members.length}
              expenses={expenseCount}
              yourNet={yourNet}
              onPress={() => router.push(`/g/${group.id}`)}
            />
          ))}
        </View>
      )}

      {empty ? (
        <View style={[styles.empty, { borderColor: colors.rule }]}>
          <Text variant="heading">No groups yet</Text>
          <Text tone="muted" style={styles.centre}>
            A group is a trip, a flat, or a set of people you keep spending with. Add one
            and start putting bills in it.
          </Text>
          <View style={styles.emptyActions}>
            <Button
              kind="quiet"
              block
              label="Try a sample trip"
              onPress={() => router.push(`/g/${seedSampleGroup().id}`)}
            />
            <Button
              kind="quiet"
              block
              label="Import from Splitwise"
              onPress={() => router.push('/import')}
            />
          </View>
          <Text variant="small" tone="muted" style={styles.centre}>
            The sample is a real group with real bills. Delete it whenever you like.
          </Text>
        </View>
      ) : (
        <Link href="/import" asChild>
          <Button kind="bare" label="Import from Splitwise" />
        </Link>
      )}

      {__DEV__ && (
        <Link href="/debug" asChild>
          <Button label="Engine checks" kind="bare" />
        </Link>
      )}
    </Screen>
  )
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.lg,
    marginTop: space.lg,
  },
  grow: { flex: 1, minWidth: 0 },
  list: { gap: space.md },
  overall: { alignItems: 'center', paddingVertical: space.xl, gap: space.lg },
  total: { alignItems: 'center', gap: space.xs, alignSelf: 'stretch' },
  empty: {
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.xl,
    paddingVertical: space.xxl,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderStyle: 'dashed',
    borderRadius: radius.card,
  },
  emptyActions: { alignSelf: 'stretch', gap: space.sm, marginTop: space.sm },
  centre: { textAlign: 'center' },
})
