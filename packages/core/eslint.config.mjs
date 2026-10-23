import js from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import tseslint from 'typescript-eslint'

/**
 * Core is shared by the Next.js site and the React Native app, so it may not
 * reach for anything only one of them has. TypeScript cannot say this on its
 * own: the DOM lib stays in tsconfig for `fetch` and `Headers`, so these rules
 * are what keep `window`, `localStorage` and friends out of the source.
 */
const platformImports = ['next', 'next/*', 'node:*', 'react-native', 'react-dom']
const platformGlobals = [
  'window',
  'document',
  'localStorage',
  'sessionStorage',
  'navigator',
  'location',
].map((name) => ({
  name,
  message: 'Core is platform-free. Take what you need as an argument or an adapter.',
}))

export default defineConfig([
  globalIgnores(['node_modules/**', 'coverage/**']),
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: platformImports,
              message: 'Core is platform-free: no Next, Node, DOM or React Native imports.',
            },
          ],
        },
      ],
      'no-restricted-globals': ['error', ...platformGlobals],
    },
  },
])
