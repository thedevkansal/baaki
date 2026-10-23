import type { CheckResult } from './hermes-checks'
import { DEVICE_SECRET, getDeviceSecret } from './secure'
import { mmkvStorage } from './storage'

/**
 * Device checks for the two native stores, shown on the debug screen under the engine
 * checks: they prove MMKV and SecureStore are linked into the build (neither exists in Expo
 * Go). The device secret itself is never shown, only whether it has the right shape.
 */
export async function storageChecks(): Promise<CheckResult[]> {
  const results: CheckResult[] = []

  try {
    const storage = mmkvStorage()
    const key = 'baaki-debug-check'
    const value = String(Date.now())
    storage.setItem(key, value)
    const back = storage.getItem(key)
    storage.removeItem(key)
    const gone = storage.getItem(key) === null
    results.push({
      name: 'MMKV round trip',
      ok: back === value && gone,
      detail: back === value && gone ? 'set, get, remove' : `read ${back}, removed ${gone}`,
    })
  } catch (error) {
    results.push({ name: 'MMKV round trip', ok: false, detail: `threw ${String(error)}` })
  }

  try {
    const secret = await getDeviceSecret()
    const again = await getDeviceSecret()
    const ok = DEVICE_SECRET.test(secret) && secret === again
    results.push({
      name: 'Device secret in SecureStore',
      ok,
      detail: ok ? `${secret.length} characters, stable` : 'wrong shape or not stable',
    })
  } catch (error) {
    results.push({
      name: 'Device secret in SecureStore',
      ok: false,
      detail: `threw ${String(error)}`,
    })
  }

  return results
}
