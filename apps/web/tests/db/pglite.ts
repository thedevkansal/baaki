import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import * as schema from '@/db/schema'
import type { Db } from '@/db/queries'

/**
 * An in-process Postgres with every migration applied, as production has them.
 *
 * The same loading as sync.test.ts, shared by the tests written after it so the
 * migrations are read one way.
 */
export async function migratedDb(): Promise<{ client: PGlite; db: Db }> {
  const client = new PGlite()
  const dir = path.join(process.cwd(), 'drizzle')
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()
  for (const file of files) {
    const sql = await readFile(path.join(dir, file), 'utf8')
    for (const statement of sql.split('--> statement-breakpoint')) {
      const trimmed = statement.trim()
      if (trimmed) await client.exec(trimmed)
    }
  }
  return { client, db: drizzle(client, { schema }) as unknown as Db }
}
