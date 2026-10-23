import { useEffect, useMemo, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { runHermesChecks, type CheckResult } from '@/lib/hermes-checks'
import { randomUUIDSource } from '@/lib/polyfills'
import { storageChecks } from '@/lib/storage-checks'

/**
 * Runs the engine checks on the device and shows each result. This is the only way to learn
 * what Hermes actually does with BigInt, Intl and crypto: the unit tests run on Node. The
 * storage checks after them show that MMKV and SecureStore are linked into the build.
 * Linked from home in development builds only.
 */
export default function Debug() {
  const engineResults = useMemo(() => runHermesChecks({ randomUUIDSource }), [])
  const [storageResults, setStorageResults] = useState<CheckResult[]>([])
  useEffect(() => {
    let live = true
    void storageChecks().then((r) => {
      if (live) setStorageResults(r)
    })
    return () => {
      live = false
    }
  }, [])
  const results = [...engineResults, ...storageResults]
  const failed = results.filter((r) => !r.ok).length
  const engine = 'HermesInternal' in globalThis ? 'Hermes' : 'not Hermes'

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.title}>Engine checks</Text>
        <Text style={styles.summary}>
          {engine}: {failed === 0 ? 'all passed' : `${failed} of ${results.length} failed`}
        </Text>
        {results.map((r) => (
          <View key={r.name} style={styles.row}>
            <Text style={[styles.mark, r.ok ? styles.pass : styles.fail]}>
              {r.ok ? 'PASS' : 'FAIL'}
            </Text>
            <View style={styles.text}>
              <Text style={styles.name}>{r.name}</Text>
              <Text style={styles.detail} selectable>
                {r.detail}
              </Text>
            </View>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f7f5f0' },
  body: { padding: 20, gap: 12 },
  title: { fontSize: 24, fontWeight: '700', color: '#16151a' },
  summary: { fontSize: 16, color: '#16151a' },
  row: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  mark: { width: 44, fontWeight: '700', fontFamily: 'monospace' },
  pass: { color: '#0f766e' },
  fail: { color: '#9d174d' },
  text: { flex: 1, gap: 2 },
  name: { fontSize: 15, color: '#16151a' },
  detail: { fontSize: 13, color: '#16151a', opacity: 0.7, fontFamily: 'monospace' },
})
