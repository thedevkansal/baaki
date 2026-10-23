import { Screen, Text } from '@/components/ui'

/**
 * Settle up (`?with=<personId>`): UPI intent, QR fallback, cash; two-sided confirm.
 *
 * A placeholder so the routes exist while the screens are built (PLAN.md 2.5).
 */
export default function Settle() {
  return (
    <Screen>
      <Text variant="title">Settle</Text>
      <Text tone="muted">Coming soon.</Text>
    </Screen>
  )
}
