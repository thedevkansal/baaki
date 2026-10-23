// The app's entry point. Polyfills come first so every module, including the routes that
// expo-router loads next, sees the filled-in globals (crypto.randomUUID).
import './src/lib/polyfills'
import 'expo-router/entry'
