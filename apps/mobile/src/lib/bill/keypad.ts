import { toMajorString } from '@baaki/core/money'
import { evaluateAmount } from '@baaki/core/split'

/**
 * The bill screen's calculator keypad, as pure functions over the expression string.
 *
 * The site's amount field is a text input that takes `450+120*2`. A phone's number
 * keyboards have no `*` or `/` (and Android's decimal pad has no `+` either), and the full
 * keyboard buries the digits, so the app draws its own keypad instead. What it builds is the
 * same ASCII expression the site's field holds, so core's `evaluateAmount` reads both, and the
 * one float in the system stays inside that function, snapped to minor units on the way out.
 */

export type Key =
  | '0'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '.'
  | '+'
  | '-'
  | '*'
  | '/'
  | '('
  | ')'
  | 'back'
  | 'clear'
  | '='

/** The keypad's rows, top to bottom, as a phone calculator lays them out. */
export const KEYPAD_ROWS: Key[][] = [
  ['clear', '(', ')', '/'],
  ['7', '8', '9', '*'],
  ['4', '5', '6', '-'],
  ['1', '2', '3', '+'],
  ['.', '0', 'back', '='],
]

/** What each key shows. Operators use the proper signs; the expression keeps ASCII. */
export const KEY_LABELS: Record<Key, string> = {
  '0': '0',
  '1': '1',
  '2': '2',
  '3': '3',
  '4': '4',
  '5': '5',
  '6': '6',
  '7': '7',
  '8': '8',
  '9': '9',
  '.': '.',
  '+': '+',
  '-': '−',
  '*': '×',
  '/': '÷',
  '(': '(',
  ')': ')',
  back: '⌫',
  clear: 'C',
  '=': '=',
}

/** How a key is announced to a screen reader, where the glyph alone says little. */
export const KEY_NAMES: Partial<Record<Key, string>> = {
  '+': 'plus',
  '-': 'minus',
  '*': 'times',
  '/': 'divided by',
  '(': 'open bracket',
  ')': 'close bracket',
  back: 'delete',
  clear: 'clear',
  '=': 'equals',
  '.': 'point',
}

/**
 * Long enough for any receipt anyone types by hand, short enough that a stuck key cannot
 * build a number the evaluator would refuse as unsafe anyway.
 */
export const MAX_EXPRESSION_LENGTH = 40

const OPERATORS = new Set(['+', '-', '*', '/'])
const isDigit = (char: string | undefined) => char !== undefined && /[0-9]/.test(char)
const isOperator = (char: string | undefined) => char !== undefined && OPERATORS.has(char)

/** The number being typed at the end of the expression, if any ("12.5" in "3+12.5"). */
function trailingNumber(expression: string): string {
  return /[0-9.]*$/.exec(expression)?.[0] ?? ''
}

function openBrackets(expression: string): number {
  let depth = 0
  for (const char of expression) {
    if (char === '(') depth += 1
    else if (char === ')') depth -= 1
  }
  return depth
}

/**
 * The expression after one key press.
 *
 * The keypad refuses presses that could only make the expression unreadable (a second
 * decimal point in one number, an operator with nothing before it, a closing bracket with
 * nothing open), and a second operator in a row replaces the first, the way a pocket
 * calculator behaves. It does not try to keep every expression complete: `450+` is a fine
 * thing to be halfway through typing, and the screen says so until it is finished.
 *
 * `=` collapses the expression into its value in `currency`, rounded to minor units, so the
 * field can be tidied before saving. It leaves an unreadable expression as it is.
 */
export function pressKey(expression: string, key: Key, currency: string): string {
  const last = expression.slice(-1) || undefined

  if (key === 'clear') return ''
  if (key === 'back') return expression.slice(0, -1)
  if (key === '=') {
    const value = evaluateAmount(expression, currency)
    return value ? toMajorString(value) : expression
  }

  if (expression.length >= MAX_EXPRESSION_LENGTH) return expression

  if (isDigit(key)) {
    // A digit straight after a closing bracket would need an implied "times" the
    // evaluator does not read.
    if (last === ')') return expression
    return expression + key
  }

  if (key === '.') {
    if (last === ')') return expression
    if (trailingNumber(expression).includes('.')) return expression
    return expression + (isDigit(last) ? '.' : '0.')
  }

  if (isOperator(key)) {
    if (expression === '' || last === '(') {
      // Only a minus can start a bracket ("(−50)"). Nothing can start the whole amount,
      // which can never be negative.
      return key === '-' && last === '(' ? expression + key : expression
    }
    if (isOperator(last)) {
      const before = expression.slice(0, -1)
      // "(−" is a sign, not an operator to swap, and an operator cannot follow "(".
      if (before.slice(-1) === '(') return expression
      return before + key
    }
    if (last === '.') return expression.slice(0, -1) + key
    return expression + key
  }

  if (key === '(') {
    if (isDigit(last) || last === '.' || last === ')') return expression
    return expression + key
  }

  // key === ')'
  if (openBrackets(expression) <= 0) return expression
  if (!(isDigit(last) || last === ')')) return expression
  return expression + key
}

/** The expression as the screen shows it, with real minus, times and divide signs. */
export function displayExpression(expression: string): string {
  return expression.replace(/[-*/]/g, (char) => KEY_LABELS[char as Key])
}
