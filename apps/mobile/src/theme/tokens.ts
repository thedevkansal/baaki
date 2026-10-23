/**
 * Baaki's design tokens, for the app.
 *
 * The same system as the site's `apps/web/src/styles/tokens.css`, and the same
 * idea: a balance is a signed number, so the palette is an axis with two poles,
 * teal when you are owed and plum when you owe, and everything that is not a
 * signed amount is ink on paper. Six colours and no seventh. If you reach for an
 * accent, the answer is ink.
 *
 * React Native has no CSS variables, so the values are copied here rather than
 * shared. A unit test reads tokens.css and fails if the two drift apart.
 */

export interface Palette {
  /** The ground. Warm, never neutral. */
  paper: string
  ink: string
  muted: string
  /** Hairlines and dividers. */
  rule: string
  /** Owed to you. */
  pos: string
  /** You owe. */
  neg: string
  paperRaised: string
  paperSunken: string
  /** The tint behind a positive balance: pos at 8%. */
  posWash: string
  /** The tint behind a negative balance: neg at 8%. */
  negWash: string
  /** The dim behind a sheet. Not derived from ink, which inverts between themes. */
  scrim: string
}

/** Pos or neg at 8% opacity, as the site's `color-mix(... 8%, transparent)`. */
const wash = (hex: string) => `${hex}14`

const lightBase = {
  paper: '#f7f5f0',
  ink: '#16151a',
  muted: '#6e6b75',
  rule: '#ddd9d0',
  pos: '#0b6e63',
  neg: '#8b3a62',
  paperRaised: '#fffdf8',
  paperSunken: '#edeae2',
  scrim: 'rgba(22, 21, 26, 0.3)',
}

const darkBase = {
  paper: '#141219',
  ink: '#eceae6',
  muted: '#948f9d',
  rule: '#2b2833',
  pos: '#3fa898',
  neg: '#c77399',
  paperRaised: '#1c1922',
  paperSunken: '#100e15',
  scrim: 'rgba(0, 0, 0, 0.6)',
}

export const light: Palette = {
  ...lightBase,
  posWash: wash(lightBase.pos),
  negWash: wash(lightBase.neg),
}

export const dark: Palette = {
  ...darkBase,
  posWash: wash(darkBase.pos),
  negWash: wash(darkBase.neg),
}

/**
 * Font families, by the name each loaded face is registered under.
 *
 * Android does not synthesise weights for custom fonts, so each weight is its
 * own family and is picked by name rather than with `fontWeight`.
 *
 * - display: Bricolage Grotesque. Balance figures and screen titles only.
 * - body: Schibsted Grotesk. Body and UI, with tabular figures for amounts.
 * - mono: IBM Plex Mono. Receipt lines, split maths, timestamps.
 * - devanagari: Anek Devanagari. Exactly one word: बाकी.
 */
export const fonts = {
  display: 'BricolageGrotesque_700Bold',
  displayMedium: 'BricolageGrotesque_500Medium',
  body: 'SchibstedGrotesk_400Regular',
  bodyMedium: 'SchibstedGrotesk_500Medium',
  bodyBold: 'SchibstedGrotesk_700Bold',
  mono: 'IBMPlexMono_400Regular',
  monoMedium: 'IBMPlexMono_500Medium',
  devanagari: 'AnekDevanagari_600SemiBold',
} as const

/** A 4-point spacing scale. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const

/** The site uses 2px corners: paper, not pills. */
export const radius = { hair: 2, card: 6, sheet: 14 } as const

/** Motion, in milliseconds. Zeroed when the system asks for reduced motion. */
export const duration = { quick: 140, settle: 900 } as const

export const type = {
  hero: { fontFamily: fonts.display, fontSize: 44, lineHeight: 48 },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 32 },
  heading: { fontFamily: fonts.displayMedium, fontSize: 20, lineHeight: 26 },
  body: { fontFamily: fonts.body, fontSize: 16, lineHeight: 22 },
  bodyStrong: { fontFamily: fonts.bodyMedium, fontSize: 16, lineHeight: 22 },
  small: { fontFamily: fonts.body, fontSize: 14, lineHeight: 19 },
  label: { fontFamily: fonts.bodyMedium, fontSize: 12, lineHeight: 16, letterSpacing: 0.6 },
  mono: { fontFamily: fonts.mono, fontSize: 14, lineHeight: 20 },
} as const

export type TypeVariant = keyof typeof type
