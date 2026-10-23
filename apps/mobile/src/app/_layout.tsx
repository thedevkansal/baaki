import { useFonts } from 'expo-font'
import { Stack } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import { useEffect } from 'react'
import { ThemeProvider, useColors, useIsDark } from '@/theme/theme'
import { fontFiles } from '@/theme/fonts'
import { useAppSync } from '@/lib/use-sync'

// Held until the fonts are in, so the first frame is already in Baaki's type
// rather than flashing the system font.
void SplashScreen.preventAutoHideAsync().catch(() => {})

function Navigator() {
  const colors = useColors()
  const isDark = useIsDark()
  useAppSync()
  return (
    <>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.paper },
          animation: 'slide_from_right',
        }}
      />
      <StatusBar style={isDark ? 'light' : 'dark'} />
    </>
  )
}

/**
 * The root: fonts, theme and one stack navigator.
 *
 * Every screen draws its own header (or none), so the stack's is off. A font
 * that fails to load is not a reason to show nothing: the app carries on in
 * the system font.
 */
export default function RootLayout() {
  const [loaded, failed] = useFonts(fontFiles)

  useEffect(() => {
    if (loaded || failed) void SplashScreen.hideAsync().catch(() => {})
  }, [loaded, failed])

  if (!loaded && !failed) return null

  return (
    <ThemeProvider>
      <Navigator />
    </ThemeProvider>
  )
}
