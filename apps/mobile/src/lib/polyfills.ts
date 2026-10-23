import { randomUUID } from 'expo-crypto'

import { installRandomUUID, type CryptoHost } from './random-uuid'

/**
 * Engine gaps the app fills before anything else runs. Imported first by `index.ts`, the
 * entry point, so every module (including the shared store) sees the filled-in globals.
 */

/** Where `crypto.randomUUID` came from on this device: Hermes itself, or expo-crypto. */
export const randomUUIDSource = installRandomUUID(globalThis as CryptoHost, randomUUID)
