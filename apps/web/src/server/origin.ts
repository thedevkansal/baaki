import 'server-only'

/**
 * The site's own address, as the request that reached it says it.
 *
 * Invite links are built from it, so a link minted on a preview deployment
 * points at that preview and one minted locally points at localhost. Taking
 * plain headers rather than reading them itself lets a server action and a
 * route handler build the same link from the same request.
 */
export function originFrom(headers: Headers): string {
  const host = headers.get('x-forwarded-host') ?? headers.get('host')
  if (host) {
    const proto =
      headers.get('x-forwarded-proto') ??
      (host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https')
    return `${proto}://${host}`
  }
  return (process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000').replace(/\/$/, '')
}
