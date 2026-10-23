import { setStorage } from '@baaki/core/store/store'
import { mmkvStorage } from './storage'

/**
 * The shared store keeps the app's groups and sync outbox in MMKV.
 *
 * Core cannot reach for any storage itself, and until it is handed one it keeps
 * everything in memory, so this runs from the entry point, before expo-router
 * loads a single screen that might read the store.
 */
setStorage(mmkvStorage())
