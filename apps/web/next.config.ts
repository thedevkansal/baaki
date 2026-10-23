import path from 'node:path'
import type { NextConfig } from 'next'

/**
 * The monorepo root, where the one lockfile and the hoisted node_modules live.
 * Turbopack guesses it from lockfiles, and a checkout nested inside another one
 * (a git worktree, say) has two to choose from, so it is stated rather than
 * guessed. Tracing uses the same root so Vercel bundles hoisted packages.
 */
const root = path.resolve(__dirname, '../..')

const nextConfig: NextConfig = {
  // The dev badge otherwise sits on top of the hero headline during review.
  devIndicators: false,
  turbopack: { root },
  outputFileTracingRoot: root,
  /**
   * @baaki/core ships TypeScript source with no build step, so the app it is
   * imported into compiles it, the same way Metro does on the phone.
   */
  transpilePackages: ['@baaki/core'],
}

export default nextConfig
