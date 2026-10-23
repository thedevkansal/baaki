import { Link } from 'expo-router'
import { StyleSheet, View } from 'react-native'
import { Amount, Button, Card, Screen, Text } from '@/components/ui'
import { fonts, space } from '@/theme/tokens'
import { money } from '@baaki/core/money'

/**
 * A placeholder home screen in the design system, until the groups list
 * replaces it (PLAN.md 2.5). It shows the type and both poles, so a first
 * look on a phone says whether the fonts and colours made it into the build.
 */
export default function Home() {
  return (
    <Screen>
      <View style={styles.hero}>
        <Text variant="hero">Baaki</Text>
        <Text style={{ fontFamily: fonts.devanagari, fontSize: 28 }}>बाकी</Text>
      </View>
      <Text tone="muted">Bill splitting without the paywall.</Text>
      <Card>
        <Text variant="label" tone="muted">
          Owed to you
        </Text>
        <Amount variant="title" value={money(123456n, 'INR')} signedTone signed />
        <Text variant="label" tone="muted">
          You owe
        </Text>
        <Amount variant="title" value={money(-45000n, 'INR')} signedTone />
      </Card>
      {__DEV__ && (
        <Link href="/debug" asChild>
          <Button label="Engine checks" kind="quiet" />
        </Link>
      )}
    </Screen>
  )
}

const styles = StyleSheet.create({
  hero: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: space.md,
    marginTop: space.xxl,
  },
})
