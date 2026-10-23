// Set up by hand rather than through `expo lint`, which offers to install packages
// interactively. It only sees apps/mobile; apps/web has its own config.
const { defineConfig, globalIgnores } = require('eslint/config')
const expoConfig = require('eslint-config-expo/flat')

module.exports = defineConfig([
  expoConfig,
  globalIgnores(['dist/**', '.expo/**', 'android/**', 'ios/**', 'expo-env.d.ts']),
])
