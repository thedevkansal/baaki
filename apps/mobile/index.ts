// The app's entry point. Polyfills come first so every module, including the routes that
// expo-router loads next, sees the filled-in globals (crypto.randomUUID). The store is bound
// to MMKV next, before any screen can read it.
import './src/lib/polyfills'
import './src/lib/bind-store'
import 'expo-router/entry'
