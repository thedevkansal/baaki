import { defineConfig, globalIgnores } from 'eslint/config'
import nextVitals from 'eslint-config-next/core-web-vitals'
import nextTs from 'eslint-config-next/typescript'

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  /**
   * Core's store starts in memory until something binds localStorage, and the
   * two files in src/lib/store are what bind it. Reaching core's store any
   * other way could read it first and draw an empty app over real data.
   */
  {
    files: ['**/*.{ts,tsx}'],
    ignores: ['src/lib/store/store.ts', 'src/lib/store/use-store.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@baaki/core/store/store',
              message: 'Import @/lib/store/store, which binds localStorage first.',
            },
            {
              name: '@baaki/core/store/use-store',
              message: 'Import @/lib/store/use-store, which binds localStorage first.',
            },
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    '.next/**',
    'out/**',
    'build/**',
    'next-env.d.ts',
  ]),
])

export default eslintConfig
