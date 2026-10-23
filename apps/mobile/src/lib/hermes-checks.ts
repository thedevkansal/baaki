/**
 * Runtime checks for what the shared money code assumes about the JavaScript engine.
 *
 * The web runs on V8, where all of these hold. The app runs on Hermes, which has had gaps
 * in BigInt and Intl before, and the answer can only be read off a real device or emulator:
 * run them from the debug screen (`/debug`). The same functions run under Node in the unit
 * tests, which proves the checks themselves are right.
 *
 * Every check catches its own errors, so one missing feature never hides the others.
 */

import { formatMoney } from '@baaki/core/format'
import { money } from '@baaki/core/money'

export interface CheckResult {
  name: string
  ok: boolean
  detail: string
}

/** The formatter the money code builds in `formatMoney`, for rupees. */
export type RupeeFormatter = (exact: string) => string

/** Where `crypto.randomUUID` came from, as recorded by `installRandomUUID`. */
export type RandomUUIDSource = 'native' | 'polyfill' | 'missing'

export interface CheckEnvironment {
  /** Defaults to `Intl.NumberFormat('en-IN', …)` with the options `formatMoney` uses. */
  formatRupees?: RupeeFormatter
  /** Defaults to `globalThis.crypto`. */
  crypto?: { randomUUID?: () => string } | undefined
  /** Whether the engine had `randomUUID` before the app's polyfill ran. */
  randomUUIDSource?: RandomUUIDSource
}

/** Run one check, turning a throw into a failure that says what was thrown. */
function check(name: string, run: () => { ok: boolean; detail: string }): CheckResult {
  try {
    return { name, ...run() }
  } catch (error) {
    const message =
      error instanceof Error ? `${error.name}: ${error.message}` : String(error)
    return { name, ok: false, detail: `threw ${message}` }
  }
}

/** Compare a computed value against the expected one, describing both. */
function same(actual: string, expected: string) {
  return {
    ok: actual === expected,
    detail: actual === expected ? actual : `got ${actual}, expected ${expected}`,
  }
}

/**
 * BigInt, as the money core uses it: minor units well past 2^53, signed division (which
 * truncates toward zero), parsing from strings, and `10n ** n` for currency exponents. The
 * exponent check matters beyond the engine: a Babel transform that rewrites `**` into
 * `Math.pow` throws on BigInt.
 */
export function bigintChecks(): CheckResult[] {
  return [
    check('BigInt exists', () => ({
      ok: typeof BigInt === 'function' && typeof 1n === 'bigint',
      detail: `typeof 1n is ${typeof 1n}`,
    })),
    check('BigInt add and multiply past 2^53', () =>
      same(String(9007199254740993n * 1000n + 7n), '9007199254740993007'),
    ),
    check('BigInt division truncates', () =>
      same(`${1000n / 3n} ${1000n % 3n} ${-7n / 2n} ${-7n % 2n}`, '333 1 -3 -1'),
    ),
    check('BigInt negatives', () =>
      same(String(-123456789012345678n - 1n), '-123456789012345679'),
    ),
    check('BigInt from string', () =>
      same(BigInt('123456789012345678').toString(), '123456789012345678'),
    ),
    check('BigInt exponent', () => same(String(10n ** BigInt(18)), '1000000000000000000')),
    check('BigInt comparison with zero', () =>
      same(`${-5n < 0n} ${5n > 0n} ${-0n === 0n}`, 'true true true'),
    ),
  ]
}

/** The formatter `formatMoney` builds for an INR amount, symbol on. */
function defaultRupeeFormatter(): RupeeFormatter {
  const formatter = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  return (exact) => formatter.format(exact as Intl.StringNumericLiteral)
}

/**
 * `formatMoney` hands `Intl.NumberFormat` an exact decimal string. An engine that coerces
 * the string to a double first prints the wrong last digits for large amounts, and one
 * without en-IN data groups in thousands instead of lakhs. The large value is past 2^53,
 * where a double rounds 12345678901234567.89 to 12345678901234568.
 */
export function intlChecks(env: CheckEnvironment = {}): CheckResult[] {
  const format = () => env.formatRupees ?? defaultRupeeFormatter()
  return [
    check('Intl en-IN groups in lakhs', () =>
      same(format()('1234567.89'), '₹12,34,567.89'),
    ),
    check('Intl formats an exact decimal string', () =>
      same(format()('12345678901234567.89'), '₹12,34,56,78,90,12,34,567.89'),
    ),
    check('Intl keeps trailing zeros', () => same(format()('0.50'), '₹0.50')),
  ]
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

/**
 * The shared store names new records with `crypto.randomUUID` (falling back to Math.random
 * when it is missing). The app installs a polyfill from expo-crypto at startup, so this
 * checks both that the function works and where it came from.
 */
export function cryptoChecks(env: CheckEnvironment = {}): CheckResult[] {
  const target = 'crypto' in env ? env.crypto : globalThis.crypto
  const source = env.randomUUIDSource
  return [
    check('crypto.randomUUID works', () => {
      if (typeof target?.randomUUID !== 'function') {
        return { ok: false, detail: 'crypto.randomUUID is missing' }
      }
      const a = target.randomUUID()
      const b = target.randomUUID()
      const ok = UUID.test(a) && UUID.test(b) && a !== b
      return {
        ok,
        detail: ok ? `${a} (${source ?? 'unknown source'})` : `bad UUIDs ${a}, ${b}`,
      }
    }),
  ]
}

/**
 * The shared code itself, end to end: `formatMoney` from `@baaki/core` on bigint amounts.
 * The Intl checks above say whether the engine can; this says whether the code that
 * every screen will call actually does.
 */
export function coreChecks(): CheckResult[] {
  return [
    check('formatMoney formats rupees exactly', () =>
      same(formatMoney(money(123456789n, 'INR')), '₹12,34,567.89'),
    ),
    check('formatMoney keeps every digit past 2^53', () =>
      same(formatMoney(money(1234567890123456789n, 'INR')), '₹12,34,56,78,90,12,34,567.89'),
    ),
    check('formatMoney signs a balance', () =>
      same(formatMoney(money(-5000n, 'INR'), { signed: true }), '-₹50.00'),
    ),
  ]
}

/** Every check, in the order the debug screen shows them. */
export function runHermesChecks(env: CheckEnvironment = {}): CheckResult[] {
  return [...bigintChecks(), ...intlChecks(env), ...cryptoChecks(env), ...coreChecks()]
}
