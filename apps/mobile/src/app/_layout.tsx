import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'

/**
 * The root navigator. A plain stack for now; the real navigation (groups, a group, settle)
 * arrives with the screens in 2.5.
 */
export default function RootLayout() {
  return (
    <>
      <Stack screenOptions={{ headerShown: false }} />
      <StatusBar style="auto" />
    </>
  )
}
