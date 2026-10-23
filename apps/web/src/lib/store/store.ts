'use client'

import { setStorage } from '@baaki/core/store/store'

/**
 * The site's store is core's store, kept in localStorage.
 *
 * Core cannot reach for `localStorage` itself (the app has none), so it is
 * handed over here, while this module is first evaluated. Every screen
 * imports the store through this file (lint refuses the core path anywhere
 * else), which is what guarantees the binding happens before the first read.
 * On the server there is no window, and core's in-memory default stands.
 */
if (typeof window !== 'undefined') {
  try {
    setStorage(window.localStorage)
  } catch {
    // Reading `localStorage` throws when site data is blocked. Core's
    // in-memory default stays: the session works, it just won't last.
  }
}

export * from '@baaki/core/store/store'
