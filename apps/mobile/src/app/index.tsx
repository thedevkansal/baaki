import { Link } from 'expo-router'
import { StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

/**
 * A placeholder home screen. It only proves the app starts; the groups list replaces it in
 * 2.5, and the design system (2.4) replaces these colours, copied from the web's paper and
 * ink tokens. Development builds also get a link to the engine checks.
 */
export default function Home() {
  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.body}>
        <Text style={styles.title}>Baaki</Text>
        <Text style={styles.text}>
          Bill splitting without the paywall. The app is on its way.
        </Text>
        {__DEV__ && (
          <Link href="/debug" style={styles.link}>
            Engine checks
          </Link>
        )}
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f7f5f0' },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  title: { fontSize: 40, fontWeight: '700', color: '#16151a' },
  text: { fontSize: 16, color: '#16151a', opacity: 0.7, textAlign: 'center' },
  link: { fontSize: 15, color: '#0f766e', textDecorationLine: 'underline', padding: 8 },
})
