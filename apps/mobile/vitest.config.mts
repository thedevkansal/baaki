import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

/**
 * Unit tests for the app's pure TypeScript, run under Node. Anything that needs React Native
 * itself is mocked or kept out of these files; checks that need the real engine run on a
 * device from the debug screen.
 */
export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
})
