'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'

/**
 * What a screen shows when something under it throws.
 *
 * The ledger throws on purpose rather than show a balance it cannot vouch for:
 * an expense whose payers and shares disagree, two currencies added together.
 * Without a boundary that took the whole app to a blank page. This keeps the
 * header, says what happened in a sentence, and offers a way out. Nothing
 * stored is touched: the data is still there to retry against or export.
 */
export default function ErrorPage({
  error,
  retry,
}: {
  error: Error & { digest?: string }
  retry: () => void
}) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-6 py-16">
      <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted">
        Something went wrong
      </p>
      <h1 className="mt-4 font-display text-4xl leading-tight tracking-[-0.02em]">
        This screen could not be drawn.
      </h1>
      <p className="mt-4 text-sm leading-relaxed text-muted">
        Nothing has been changed or lost. If it keeps happening on one group, the
        numbers in it disagree somewhere, and Baaki will not show a balance it
        cannot add up.
      </p>
      <div className="mt-8 flex gap-2">
        <Button variant="primary" onClick={() => retry()}>
          Try again
        </Button>
        <Button asChild>
          <Link href="/app">Your groups</Link>
        </Button>
      </div>
    </main>
  )
}
