import { StyleSheet, View } from 'react-native'
import Svg, { Rect } from 'react-native-svg'
import { Text } from '@/components/ui'
import { chartData, fractionOf, percentOf } from '@/lib/group/charts'
import { useColors } from '@/theme/theme'
import { space } from '@/theme/tokens'
import { formatMoney } from '@baaki/core/format'
import { money } from '@baaki/core/money'
import type { Expense, Person } from '@baaki/core/store/types'
import { SectionLabel } from './bits'

/**
 * One thin bar on a sunken track. A magnitude, so one hue and length does the
 * work; the poles are the only colours there are.
 */
function Bar({ fraction, tone }: { fraction: number; tone: 'pos' | 'neg' }) {
  const colors = useColors()
  return (
    <Svg width="100%" height={6}>
      <Rect x={0} y={0} width="100%" height={6} rx={3} fill={colors.paperSunken} />
      {fraction > 0 && (
        <Rect
          x={0}
          y={0}
          width={`${Math.max(fraction * 100, 1.5)}%`}
          height={6}
          rx={3}
          fill={tone === 'pos' ? colors.pos : colors.neg}
        />
      )}
    </Svg>
  )
}

/**
 * Charts, free, as on the site: where the money went, by category, and who has
 * been carrying it, paid against their share.
 */
export function GroupCharts({
  expenses,
  members,
  currency,
}: {
  expenses: Expense[]
  members: Person[]
  currency: string
}) {
  const colors = useColors()
  if (expenses.length === 0) {
    return (
      <View style={[styles.empty, { borderColor: colors.rule }]}>
        <Text variant="heading">Nothing to chart yet</Text>
        <Text variant="small" tone="muted">
          Add a bill and the shape appears here.
        </Text>
      </View>
    )
  }

  const data = chartData(expenses, members)
  const fmt = (minor: bigint) => formatMoney(money(minor, currency))

  return (
    <View style={styles.wrap}>
      <View style={styles.section}>
        <View style={styles.between}>
          <SectionLabel>Where it went</SectionLabel>
          <Text variant="mono" tone="muted">
            {fmt(data.total)}
          </Text>
        </View>
        {data.byCategory.map((row) => (
          <View
            key={row.label}
            style={styles.item}
            accessible
            accessibilityLabel={`${row.label}: ${fmt(row.value)} of ${fmt(data.total)}`}
          >
            <View style={styles.between}>
              <Text variant="small" numberOfLines={1} style={styles.grow}>
                {row.label}
              </Text>
              <Text variant="mono" tone="muted">
                {fmt(row.value)} · {percentOf(row.value, data.total)}%
              </Text>
            </View>
            <Bar fraction={fractionOf(row.value, data.categoryMax)} tone="pos" />
          </View>
        ))}
      </View>

      <View style={styles.section}>
        <SectionLabel>Who has been carrying it</SectionLabel>
        <View style={styles.legend}>
          <View style={styles.legendItem}>
            <View style={[styles.swatch, { backgroundColor: colors.pos }]} />
            <Text variant="small" tone="muted">
              paid
            </Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.swatch, { backgroundColor: colors.neg }]} />
            <Text variant="small" tone="muted">
              their share
            </Text>
          </View>
        </View>
        {data.byPerson.map(({ person, paid, consumed }) => (
          <View
            key={person.id}
            style={styles.item}
            accessible
            accessibilityLabel={`${person.name} paid ${fmt(paid)} and used ${fmt(consumed)}`}
          >
            <Text variant="small" numberOfLines={1}>
              {person.name}
            </Text>
            <Text variant="mono" tone="muted" style={styles.small}>
              {fmt(paid)} paid · {fmt(consumed)} used
            </Text>
            <Bar fraction={fractionOf(paid, data.personMax)} tone="pos" />
            <Bar fraction={fractionOf(consumed, data.personMax)} tone="neg" />
          </View>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: space.xxl },
  section: { gap: space.lg },
  item: { gap: space.xs },
  between: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: space.md,
  },
  grow: { flex: 1, minWidth: 0 },
  small: { fontSize: 12 },
  legend: { flexDirection: 'row', gap: space.lg },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  swatch: { width: 16, height: 8, borderRadius: 4 },
  empty: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 14,
    paddingVertical: space.xxxl,
    paddingHorizontal: space.xl,
    alignItems: 'center',
    gap: space.sm,
  },
})
