import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Line, Rect } from 'react-native-svg'
import { Amount, Text } from '@/components/ui'
import { beamLayout, type BeamBar, type BeamSegment } from '@/lib/group/beam'
import { useColors } from '@/theme/theme'
import { space } from '@/theme/tokens'
import { formatMoney } from '@baaki/core/format'
import { add, money, zero, type CurrencyCode } from '@baaki/core/money'

const HEIGHT = 48
const BAR = 32
/** The gap between bars, and between the first bar and the centre. */
const GAP = 4

/**
 * The balance beam, the site's signature: one horizontal axis with zero at the
 * centre, plum to the left for what you owe and teal to the right for what you
 * are owed, the heavier side reaching further. Tap a bar to pick that person
 * out; tap it again to let go.
 *
 * Drawn with SVG at the measured width rather than with flex percentages, so
 * every bar is exactly where `beamLayout` says and a tiny balance keeps its
 * minimum length.
 */
export function BalanceBeam({
  segments,
  currency,
  selectedId,
  onSelect,
  caption,
}: {
  segments: BeamSegment[]
  currency: CurrencyCode
  selectedId: string | null
  onSelect: (id: string | null) => void
  caption: string
}) {
  const colors = useColors()
  const [width, setWidth] = useState(0)
  const net = segments.reduce((acc, s) => add(acc, s.amount), zero(currency))
  const layout = beamLayout(segments)
  const half = width / 2

  /**
   * Bars from the centre outwards. With many people the gaps alone could push
   * the outermost bar off the track, so the lengths shrink together to fit.
   */
  const place = (bars: BeamBar[], side: 'owe' | 'owed') => {
    const room = Math.max(half - GAP, 0)
    const lengths = bars.map((bar) => bar.fraction * half)
    const needed = lengths.reduce((a, b) => a + b, 0) + GAP * Math.max(bars.length - 1, 0)
    const scale = needed > room && needed > 0 ? room / needed : 1
    let cursor = GAP
    return bars.map((bar, index) => {
      const length = Math.max(lengths[index] * scale, 2)
      const x = side === 'owed' ? half + cursor : half - cursor - length
      cursor += length + GAP
      return { bar, x, length, side }
    })
  }

  const placed =
    width > 0 ? [...place(layout.owe, 'owe'), ...place(layout.owed, 'owed')] : []

  return (
    <View style={styles.wrap}>
      <View style={styles.centre}>
        <Amount variant="hero" value={net} signedTone />
        <Text variant="small" tone="muted">
          {caption}
        </Text>
      </View>

      <View
        style={styles.track}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        accessible
        accessibilityLabel={`Your balance: ${formatMoney(net)}`}
      >
        {width > 0 && (
          <Svg width={width} height={HEIGHT}>
            <Line x1={0} x2={width} y1={HEIGHT / 2} y2={HEIGHT / 2} stroke={colors.rule} />
            <Line
              x1={half}
              x2={half}
              y1={HEIGHT / 2 - 10}
              y2={HEIGHT / 2 + 10}
              stroke={colors.rule}
            />
            {placed.map(({ bar, x, length, side }) => {
              const selected = selectedId === bar.segment.id
              const dimmed = selectedId !== null && !selected
              const top = (HEIGHT - BAR) / 2
              return [
                selected ? (
                  <Rect
                    key={`${bar.segment.id}-ring`}
                    x={x - 3}
                    y={top - 3}
                    width={length + 6}
                    height={BAR + 6}
                    rx={4}
                    fill="none"
                    stroke={colors.ink}
                    strokeWidth={2}
                  />
                ) : null,
                <Rect
                  key={bar.segment.id}
                  x={x}
                  y={top}
                  width={length}
                  height={BAR}
                  rx={3}
                  fill={side === 'owe' ? colors.neg : colors.pos}
                  opacity={dimmed ? 0.35 : 1}
                  onPress={() => onSelect(selected ? null : bar.segment.id)}
                />,
              ]
            })}
          </Svg>
        )}
        {layout.settled && (
          <View style={[StyleSheet.absoluteFill, styles.settled]} pointerEvents="none">
            <Text
              variant="small"
              tone="muted"
              style={{ backgroundColor: colors.paperRaised }}
            >
              {' nothing outstanding '}
            </Text>
          </View>
        )}
      </View>

      <View style={styles.poles}>
        <Text variant="label" tone="muted">
          you owe
        </Text>
        <Text variant="label" tone="muted">
          owed to you
        </Text>
      </View>

      {/**
       * The bars can be small targets, so the same people are offered as a
       * row of names a screen reader can reach too.
       */}
      {segments.length > 0 && (
        <View style={styles.names}>
          {segments.map((s) => {
            const selected = selectedId === s.id
            const magnitude = money(
              s.amount.minor < 0n ? -s.amount.minor : s.amount.minor,
              currency,
            )
            return (
              <Text
                key={s.id}
                variant="small"
                tone={selected ? 'ink' : 'muted'}
                onPress={() => onSelect(selected ? null : s.id)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`${s.label}: ${
                  s.amount.minor < 0n ? 'you owe' : 'owed to you'
                } ${formatMoney(magnitude)}`}
                style={[styles.name, selected && { textDecorationLine: 'underline' }]}
              >
                {s.label}
              </Text>
            )
          })}
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: space.lg },
  centre: { alignItems: 'center', gap: space.xs },
  track: { height: HEIGHT, width: '100%', justifyContent: 'center' },
  settled: { alignItems: 'center', justifyContent: 'center' },
  poles: { flexDirection: 'row', justifyContent: 'space-between' },
  names: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: space.md,
  },
  name: { paddingVertical: space.xs },
})
