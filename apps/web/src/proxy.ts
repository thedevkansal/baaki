import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'

/**
 * Keep the session alive.
 *
 * Supabase access tokens are short lived, and only a response can set the
 * refreshed cookies. Without this, a signed-in person quietly becomes signed
 * out an hour later and every seat they own stops answering to them.
 *
 * `proxy` is what Next 16 calls middleware; the old file name still ran, as a
 * deprecated convention.
 */
export async function proxy(request: NextRequest) {
  const response = NextResponse.next({ request })

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) return response

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          for (const { name, value, options } of list) {
            response.cookies.set(name, value, options)
          }
        },
      },
    },
  )

  /**
   * A paused or unreachable Supabase must not take every page down with it.
   * Give the refresh a few seconds, then let the request through regardless.
   */
  await Promise.race([
    supabase.auth.getUser().catch(() => null),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ])
  return response
}

export const config = {
  /**
   * Everything except static assets and the generated icons. Refreshing a
   * session on a favicon request is pure cost.
   *
   * The app's API is left out too. It is authenticated by headers, never by
   * the session cookie, so refreshing one there does nothing, and with
   * Supabase paused it would add three seconds to every call the app makes.
   */
  matcher: [
    '/((?!api/v1/|_next/static|_next/image|icon|apple-icon|manifest.webmanifest).*)',
  ],
}
