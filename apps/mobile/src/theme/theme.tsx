import { createContext, useContext, type ReactNode } from 'react'
import { useColorScheme } from 'react-native'
import { dark, light, type Palette } from './tokens'

const ThemeContext = createContext<Palette>(light)

/**
 * Light or dark, following the phone.
 *
 * The site lets people override the system setting; the app does not yet,
 * because Android already has a per-app theme switch in its settings.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const scheme = useColorScheme()
  return (
    <ThemeContext.Provider value={scheme === 'dark' ? dark : light}>
      {children}
    </ThemeContext.Provider>
  )
}

/** The palette for the current theme. */
export function useColors(): Palette {
  return useContext(ThemeContext)
}

/** Whether the app is drawing its dark palette, for the status bar and the like. */
export function useIsDark(): boolean {
  return useContext(ThemeContext) === dark
}
