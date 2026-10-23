import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { dark, light, type Palette } from '../src/theme/tokens'

/**
 * The app copies the site's colour tokens because React Native has no CSS
 * variables. This keeps the copy honest: change a colour in tokens.css and
 * this fails until the app is changed too.
 */
const css = readFileSync(
  fileURLToPath(new URL('../../web/src/styles/tokens.css', import.meta.url)),
  'utf8',
)

/** The custom properties declared in the first block that matches. */
function block(selector: RegExp): Record<string, string> {
  const match = selector.exec(css)
  if (!match) throw new Error(`no block for ${selector}`)
  const body = css.slice(match.index + match[0].length, css.indexOf('}', match.index))
  const vars: Record<string, string> = {}
  for (const [, name, value] of body.matchAll(/--([a-z-]+):\s*([^;]+);/g)) {
    vars[name] = value.trim()
  }
  return vars
}

const names: [keyof Palette, string][] = [
  ['paper', 'paper'],
  ['ink', 'ink'],
  ['muted', 'muted'],
  ['rule', 'rule'],
  ['pos', 'pos'],
  ['neg', 'neg'],
  ['paperRaised', 'paper-raised'],
  ['paperSunken', 'paper-sunken'],
]

describe('tokens', () => {
  it('match the light theme in tokens.css', () => {
    const vars = block(/^:root \{/m)
    for (const [key, css] of names) expect(light[key], key).toBe(vars[css])
  })

  it('match the dark theme in tokens.css', () => {
    const vars = block(/^:root\[data-theme='dark'\] \{/m)
    for (const [key, css] of names) expect(dark[key], key).toBe(vars[css])
  })

  it('wash each pole at 8%', () => {
    expect(light.posWash).toBe(`${light.pos}14`)
    expect(dark.negWash).toBe(`${dark.neg}14`)
    expect(Math.round((0x14 / 255) * 100)).toBe(8)
  })
})
